package com.tone.payment.sandbox;

import com.tone.domain.enums.UserRole;
import com.tone.dto.OrderDtos;
import com.tone.exception.ApiException;
import com.tone.security.UserPrincipal;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/sandbox/orders")
@Profile({"dev", "test"})
@ConditionalOnProperty(name = "app.payment.sandbox-enabled", havingValue = "true")
public class PaymentSandboxController {

    private final PaymentSandboxService sandboxService;
    private final boolean adminOnly;

    public PaymentSandboxController(
            PaymentSandboxService sandboxService,
            @Value("${app.payment.sandbox-admin-only:false}") boolean adminOnly
    ) {
        this.sandboxService = sandboxService;
        this.adminOnly = adminOnly;
    }

    @PostMapping("/{orderId}/confirm-payment")
    public OrderDtos.BuyerOrderDto confirmPayment(
            @PathVariable UUID orderId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        if (adminOnly && principal.getRole() != UserRole.ADMIN) {
            throw ApiException.forbidden("Confirmação sandbox restrita a administradores.");
        }
        return sandboxService.simulatePaymentConfirmation(principal.getId(), orderId);
    }
}
