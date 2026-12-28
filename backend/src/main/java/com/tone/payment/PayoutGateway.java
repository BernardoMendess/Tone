package com.tone.payment;

import java.math.BigDecimal;
import java.util.Optional;
import java.util.UUID;

public interface PayoutGateway {

    TransferResult executePixTransfer(UUID payoutId, String pixKey, BigDecimal amount);

    /**
     * Queries the current transfer status at the payment provider for reconciliation of stale payouts.
     * Implementations that do not support status lookup may return {@link Optional#empty()}.
     */
    default Optional<TransferStatus> queryTransferStatus(UUID payoutId) {
        return Optional.empty();
    }

    record TransferResult(boolean accepted, String externalReference) {}

    enum TransferStatus {
        COMPLETED,
        PROCESSING,
        FAILED,
        NOT_FOUND
    }
}
