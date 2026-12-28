package com.tone.payment;

import com.tone.domain.enums.PayoutStatus;
import com.tone.observability.CorrelationIdFilter;
import com.tone.repository.PayoutRepository;
import com.tone.service.PayoutDispatcher;
import net.javacrumbs.shedlock.core.LockAssert;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Reconciles payouts stuck in {@link PayoutStatus#PROCESSING} beyond the grace window
 * (e.g. if an application replica crashed right after committing a payout request).
 * Protected by ShedLock so only one replica runs reconciliation across the cluster.
 */
@Component
public class PayoutReconciliationJob {

    public static final String LOCK_NAME = "payoutReconciliationJob";

    private static final Logger log = LoggerFactory.getLogger(PayoutReconciliationJob.class);

    private final PayoutRepository payoutRepository;
    private final PayoutDispatcher payoutDispatcher;
    private final Clock clock;
    private final Duration staleAfter;
    private final int batchSize;

    public PayoutReconciliationJob(
            PayoutRepository payoutRepository,
            PayoutDispatcher payoutDispatcher,
            Clock clock,
            @Value("${app.payout.reconciliation-stale-after:PT5M}") Duration staleAfter,
            @Value("${app.payout.reconciliation-batch-size:50}") int batchSize
    ) {
        this.payoutRepository = payoutRepository;
        this.payoutDispatcher = payoutDispatcher;
        this.clock = clock;
        this.staleAfter = staleAfter;
        this.batchSize = Math.max(1, batchSize);
    }

    @Scheduled(fixedDelayString = "${app.payout.reconciliation-job-delay-ms:60000}")
    @SchedulerLock(
            name = LOCK_NAME,
            lockAtLeastFor = "${app.payout.reconciliation-job-lock-at-least-for:PT15S}",
            lockAtMostFor = "${app.payout.reconciliation-job-lock-at-most-for:PT3M}"
    )
    public void reconcileStalePayouts() {
        LockAssert.assertLocked();
        boolean setTrace = MDC.get(CorrelationIdFilter.MDC_TRACE_ID) == null;
        if (setTrace) {
            MDC.put(CorrelationIdFilter.MDC_TRACE_ID, "job-payout-rec-" + UUID.randomUUID());
        }
        try {
            Instant cutoff = clock.instant().minus(staleAfter);
            List<UUID> staleIds = payoutRepository.findStaleIdsByStatus(
                    PayoutStatus.PROCESSING, cutoff, PageRequest.of(0, batchSize));
            if (staleIds.isEmpty()) {
                return;
            }
            int reconciled = 0;
            for (UUID payoutId : staleIds) {
                try {
                    if (payoutDispatcher.reconcilePayout(payoutId)) {
                        reconciled++;
                    }
                } catch (Exception ex) {
                    log.error("Erro ao reconciliar saque pendente {}", payoutId, ex);
                }
            }
            if (reconciled > 0) {
                log.info("Saques pendentes reconciliados automaticamente: {}/{}", reconciled, staleIds.size());
            }
        } finally {
            if (setTrace) {
                MDC.remove(CorrelationIdFilter.MDC_TRACE_ID);
            }
        }
    }
}
