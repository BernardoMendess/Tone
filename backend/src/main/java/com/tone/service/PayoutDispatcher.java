package com.tone.service;

import com.tone.domain.entity.Payout;
import com.tone.domain.enums.PayoutStatus;
import com.tone.payment.PayoutGateway;
import com.tone.repository.PayoutRepository;
import com.tone.service.event.PayoutRequestedEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;

/**
 * C5: Dispatches payout transfers strictly AFTER database commit so a rolled-back transaction
 * can never trigger an outbound PIX transfer, and supports idempotent reconciliation for stale
 * PROCESSING payouts while keeping DB transactions short (external gateway calls run outside write locks).
 */
@Component
public class PayoutDispatcher {

    private static final Logger log = LoggerFactory.getLogger(PayoutDispatcher.class);

    private final PayoutRepository payoutRepository;
    private final PayoutGateway payoutGateway;
    private final Clock clock;
    private final TransactionTemplate readOnlyTx;
    private final TransactionTemplate requiresNewTx;

    public PayoutDispatcher(
            PayoutRepository payoutRepository,
            PayoutGateway payoutGateway,
            Clock clock,
            PlatformTransactionManager transactionManager
    ) {
        this.payoutRepository = payoutRepository;
        this.payoutGateway = payoutGateway;
        this.clock = clock;
        this.readOnlyTx = new TransactionTemplate(transactionManager);
        this.readOnlyTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx.setReadOnly(true);
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onPayoutRequested(PayoutRequestedEvent event) {
        dispatchPayout(event.payoutId());
    }

    /**
     * Dispatches a newly committed PROCESSING payout directly to the gateway.
     */
    public boolean dispatchPayout(UUID payoutId) {
        PayoutSnapshot snapshot = loadProcessingSnapshot(payoutId);
        if (snapshot == null) {
            return false;
        }
        return executeAndPersist(snapshot);
    }

    /**
     * Reconciles a stale PROCESSING payout: first queries the gateway for terminal status
     * to avoid duplicate transfers, and re-dispatches idempotently only if the provider has no record of it.
     */
    public boolean reconcilePayout(UUID payoutId) {
        PayoutSnapshot snapshot = loadProcessingSnapshot(payoutId);
        if (snapshot == null) {
            return false;
        }
        Optional<PayoutGateway.TransferStatus> remoteStatus = Optional.empty();
        try {
            remoteStatus = payoutGateway.queryTransferStatus(snapshot.id());
        } catch (Exception ex) {
            log.warn("Falha ao consultar status remoto do saque {} no provedor: {}", snapshot.id(), ex.getMessage());
            return false;
        }

        if (remoteStatus.isPresent()) {
            return switch (remoteStatus.get()) {
                case COMPLETED -> finalizeStatus(snapshot.id(), true);
                case FAILED -> finalizeStatus(snapshot.id(), false);
                case PROCESSING -> {
                    log.info("Saque {} segue em processamento no provedor; aguardando próxima reconciliação.", snapshot.id());
                    yield false;
                }
                case NOT_FOUND -> executeAndPersist(snapshot);
            };
        }
        return executeAndPersist(snapshot);
    }

    private PayoutSnapshot loadProcessingSnapshot(UUID payoutId) {
        return readOnlyTx.execute(status -> payoutRepository.findById(payoutId)
                .filter(p -> p.getStatus() == PayoutStatus.PROCESSING)
                .map(p -> new PayoutSnapshot(p.getId(), p.getPixKey(), p.getAmount()))
                .orElse(null));
    }

    private boolean executeAndPersist(PayoutSnapshot snapshot) {
        boolean accepted;
        try {
            PayoutGateway.TransferResult res = payoutGateway.executePixTransfer(
                    snapshot.id(), snapshot.pixKey(), snapshot.amount());
            accepted = res != null && res.accepted();
        } catch (Exception ex) {
            log.error("Falha ao despachar saque {}", snapshot.id(), ex);
            accepted = false;
        }
        return finalizeStatus(snapshot.id(), accepted);
    }

    private boolean finalizeStatus(UUID payoutId, boolean completed) {
        Boolean updated = requiresNewTx.execute(status -> {
            Payout payout = payoutRepository.findByIdForUpdate(payoutId).orElse(null);
            if (payout == null || payout.getStatus() != PayoutStatus.PROCESSING) {
                return false;
            }
            if (completed) {
                payout.markCompleted(clock.instant());
            } else {
                payout.markFailed();
            }
            payoutRepository.save(payout);
            return true;
        });
        return Boolean.TRUE.equals(updated);
    }

    private record PayoutSnapshot(UUID id, String pixKey, BigDecimal amount) {}
}
