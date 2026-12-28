package com.tone.payment;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Gateway de repasse simulado — estritamente isolado aos perfis 'dev' e 'test'
 * para impedir liquidações fictícias em produção (fail-closed).
 */
@Service
@Profile({"dev", "test"})
public class SimulatedPayoutGateway implements PayoutGateway {

    private static final Logger log = LoggerFactory.getLogger(SimulatedPayoutGateway.class);
    private static final int MAX_TRACKED_TRANSFERS = 10_000;

    private final ConcurrentHashMap<UUID, TransferStatus> transferStatuses = new ConcurrentHashMap<>();

    @Override
    public TransferResult executePixTransfer(UUID payoutId, String pixKey, BigDecimal amount) {
        String ref = "PIX_OUT_" + payoutId.toString().replace("-", "").substring(0, 12).toUpperCase();
        if (transferStatuses.size() >= MAX_TRACKED_TRANSFERS) {
            transferStatuses.clear();
        }
        transferStatuses.put(payoutId, TransferStatus.COMPLETED);
        log.info("Saque PIX despachado ao gateway: payoutId={}, amount={}, ref={}", payoutId, amount, ref);
        return new TransferResult(true, ref);
    }

    @Override
    public Optional<TransferStatus> queryTransferStatus(UUID payoutId) {
        return Optional.of(transferStatuses.getOrDefault(payoutId, TransferStatus.NOT_FOUND));
    }
}
