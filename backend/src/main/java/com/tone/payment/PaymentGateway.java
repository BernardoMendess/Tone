package com.tone.payment;

import com.tone.domain.enums.PaymentMethod;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public interface PaymentGateway {

    GatewayChargeResult createChargeWithSplit(
            String orderCode,
            BigDecimal totalAmount,
            PaymentMethod method,
            List<SplitInstruction> splitInstructions
    );

    /**
     * Out-of-band verification against the payment provider API to confirm the real settlement
     * status and paid amount before fulfilling an order from a webhook notification.
     */
    ChargeVerification verifyChargeStatus(String gatewayTransactionId);

    record SplitInstruction(
            UUID creatorId,
            String creatorPixKey,
            BigDecimal grossAmount,
            BigDecimal creatorNetAmount,
            BigDecimal platformFeeAmount,
            BigDecimal takeRatePercent
    ) {}

    record GatewayChargeResult(
            String gatewayTransactionId,
            String pixCopyPaste,
            Instant pixExpiresAt,
            Map<UUID, String> creatorSplitReferences
    ) {}

    record ChargeVerification(
            boolean confirmedPaid,
            BigDecimal verifiedAmount,
            String providerStatus
    ) {
        public static ChargeVerification confirmed(BigDecimal amount) {
            return new ChargeVerification(true, amount, "CONFIRMED");
        }

        public static ChargeVerification unconfirmed(String providerStatus) {
            return new ChargeVerification(false, null, providerStatus);
        }
    }
}
