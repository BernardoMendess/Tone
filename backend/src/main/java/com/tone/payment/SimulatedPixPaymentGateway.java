package com.tone.payment;

import com.tone.domain.enums.PaymentMethod;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * RF03 (PIX prioritário) + RF13 (Motor de Split de Pagamento):
 * Gateway simulado restrito estritamente aos perfis 'dev' e 'test' (fail-closed em produção).
 * Gera payload EMVCo BR Code (PIX Copia e Cola com CRC16-CCITT válido) e registra as
 * cobranças emitidas para verificação out-of-band no processamento de webhooks.
 */
@Service
@Profile({"dev", "test"})
public class SimulatedPixPaymentGateway implements PaymentGateway {

    private static final int MAX_TRACKED_CHARGES = 10_000;

    private final String pixKey;
    private final String merchantName;
    private final String merchantCity;
    private final Clock clock;
    private final ConcurrentHashMap<String, BigDecimal> issuedCharges = new ConcurrentHashMap<>();

    public SimulatedPixPaymentGateway(
            @Value("${app.payment.pix-key:pix@tone.com.br}") String pixKey,
            @Value("${app.payment.pix-merchant-name:TONE MARKETPLACE}") String merchantName,
            @Value("${app.payment.pix-merchant-city:SAO PAULO}") String merchantCity,
            Clock clock
    ) {
        this.pixKey = pixKey;
        this.merchantName = merchantName;
        this.merchantCity = merchantCity;
        this.clock = clock;
    }

    @Override
    public GatewayChargeResult createChargeWithSplit(
            String orderCode,
            BigDecimal totalAmount,
            PaymentMethod method,
            List<SplitInstruction> splitInstructions
    ) {
        String txId = "TN_GW_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16).toUpperCase();
        Map<UUID, String> splitRefs = new LinkedHashMap<>();
        int idx = 1;
        for (SplitInstruction instr : splitInstructions) {
            splitRefs.put(instr.creatorId(), "SPL_" + txId.substring(6, 14) + "_" + idx++);
        }

        String pixCode = null;
        Instant chargeExpires;
        if (method == PaymentMethod.PIX) {
            pixCode = buildEmvPixBrCode(orderCode, totalAmount);
            chargeExpires = clock.instant().plus(Duration.ofMinutes(30));
        } else {
            chargeExpires = clock.instant().plus(Duration.ofMinutes(15));
        }

        if (issuedCharges.size() >= MAX_TRACKED_CHARGES) {
            issuedCharges.clear();
        }
        issuedCharges.put(txId, totalAmount);

        return new GatewayChargeResult(txId, pixCode, chargeExpires, splitRefs);
    }

    @Override
    public ChargeVerification verifyChargeStatus(String gatewayTransactionId) {
        if (gatewayTransactionId == null || gatewayTransactionId.isBlank()) {
            return ChargeVerification.unconfirmed("MISSING_TRANSACTION_ID");
        }
        BigDecimal recordedAmount = issuedCharges.get(gatewayTransactionId);
        if (recordedAmount == null) {
            return ChargeVerification.unconfirmed("UNKNOWN_TRANSACTION");
        }
        return ChargeVerification.confirmed(recordedAmount);
    }

    private String buildEmvPixBrCode(String txRef, BigDecimal amount) {
        String gui = emv("00", "br.gov.bcb.pix");
        String keyField = emv("01", pixKey);
        String merchantAccountInfo = emv("26", gui + keyField);

        String cleanName = merchantName.length() > 25 ? merchantName.substring(0, 25) : merchantName;
        String cleanCity = merchantCity.length() > 15 ? merchantCity.substring(0, 15) : merchantCity;
        String cleanRef = txRef.replaceAll("[^A-Za-z0-9]", "");
        if (cleanRef.length() > 25) cleanRef = cleanRef.substring(0, 25);

        StringBuilder sb = new StringBuilder();
        sb.append(emv("00", "01"));
        sb.append(merchantAccountInfo);
        sb.append(emv("52", "0000"));
        sb.append(emv("53", "986"));
        sb.append(emv("54", String.format(Locale.US, "%.2f", amount)));
        sb.append(emv("58", "BR"));
        sb.append(emv("59", cleanName));
        sb.append(emv("60", cleanCity));
        sb.append(emv("62", emv("05", cleanRef)));
        sb.append("6304");

        String crc = crc16Ccitt(sb.toString());
        return sb.append(crc).toString();
    }

    private String emv(String id, String value) {
        return id + String.format("%02d", value.length()) + value;
    }

    private String crc16Ccitt(String payload) {
        int crc = 0xFFFF;
        for (byte b : payload.getBytes(StandardCharsets.UTF_8)) {
            crc ^= (b & 0xFF) << 8;
            for (int i = 0; i < 8; i++) {
                if ((crc & 0x8000) != 0) {
                    crc = (crc << 1) ^ 0x1021;
                } else {
                    crc <<= 1;
                }
                crc &= 0xFFFF;
            }
        }
        return String.format("%04X", crc);
    }
}
