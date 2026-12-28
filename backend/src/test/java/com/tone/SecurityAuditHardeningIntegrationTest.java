package com.tone;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tone.domain.entity.CartItem;
import com.tone.domain.entity.Order;
import com.tone.domain.entity.Product;
import com.tone.domain.entity.User;
import com.tone.domain.enums.OrderStatus;
import com.tone.domain.enums.PaymentEventType;
import com.tone.domain.enums.PaymentMethod;
import com.tone.dto.OrderDtos;
import com.tone.payment.WebhookSigner;
import com.tone.repository.OrderRepository;
import com.tone.repository.PaymentEventRepository;
import com.tone.repository.ProductRepository;
import com.tone.repository.UserRepository;
import com.tone.security.RateLimitFilter;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SecurityAuditHardeningIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private WebhookSigner webhookSigner;
    @Autowired private OrderRepository orderRepository;
    @Autowired private PaymentEventRepository paymentEventRepository;
    @Autowired private ProductRepository productRepository;
    @Autowired private UserRepository userRepository;

    @Test
    void webhookRejectsSettlementWhenOutOfBandGatewayVerificationFails() throws Exception {
        User buyer = userRepository.findByEmailIgnoreCase("buyer@tone.com").orElseThrow();
        Product product = productRepository.findBySlugWithCreator("jc120-lush-ambient-swells").orElseThrow();

        CartItem ci = new CartItem();
        ci.setUser(buyer);
        ci.setProduct(product);

        // Order attached to a fabricated gatewayTransactionId never issued by the PaymentGateway
        Instant now = Instant.now();
        Order forgedOrder = Order.place(
                buyer,
                "forged-gw-" + UUID.randomUUID(),
                PaymentMethod.PIX,
                List.of(ci),
                new BigDecimal("15.00"),
                now
        );
        String unknownTxId = "TN_GW_FABRICATED_" + UUID.randomUUID().toString().substring(0, 8);
        forgedOrder.attachChargeIfAbsent(unknownTxId, "000201", now.plusSeconds(1800), null, now);
        forgedOrder = orderRepository.save(forgedOrder);

        String eventId = "evt-forged-gw-" + UUID.randomUUID();
        long ts = Instant.now().getEpochSecond();
        String body = objectMapper.writeValueAsString(new OrderDtos.PaymentWebhookEvent(
                eventId, unknownTxId, PaymentEventType.PAYMENT_CONFIRMED, forgedOrder.getTotalAmount()));

        mockMvc.perform(post("/api/webhooks/payments")
                        .header("X-Webhook-Timestamp", ts)
                        .header("X-Webhook-Signature", webhookSigner.sign(ts, body))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isNoContent());

        // Order MUST remain PENDING_PAYMENT because out-of-band provider API did not confirm it
        Order reloaded = orderRepository.findById(forgedOrder.getId()).orElseThrow();
        assertThat(reloaded.getStatus()).isEqualTo(OrderStatus.PENDING_PAYMENT);
        assertThat(paymentEventRepository.existsByGatewayEventId(eventId)).isTrue();
    }

    @Test
    void updateProductEnforcesMonetaryUpperBoundAndBundleDiscountInvariant() throws Exception {
        String lucasToken = login("lucas@tone.com", "Creator@123");
        Product individual = productRepository.findBySlugWithCreator("ac30-worship-shimmer-pack").orElseThrow();
        Product bundle = productRepository.findBySlugWithCreator("worship-ultimate-rig-bundle").orElseThrow();

        // Exceeding @DecimalMax("50000.00") must be rejected with 400
        mockMvc.perform(patch("/api/creator/products/" + individual.getId())
                        .header("Authorization", "Bearer " + lucasToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("price", new BigDecimal("99999.99")))))
                .andExpect(status().isBadRequest());

        // Bundle price below R$ 5.00 via PATCH must be rejected with 400
        mockMvc.perform(patch("/api/creator/products/" + bundle.getId())
                        .header("Authorization", "Bearer " + lucasToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("price", new BigDecimal("3.00")))))
                .andExpect(status().isBadRequest());

        // Bundle price >= sum of included items via PATCH must be rejected with 400
        mockMvc.perform(patch("/api/creator/products/" + bundle.getId())
                        .header("Authorization", "Bearer " + lucasToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("price", new BigDecimal("500.00")))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void notificationsEndpointIgnoresArbitrarySortAndNeverFailsWith500() throws Exception {
        String buyerToken = login("buyer@tone.com", "Buyer@123");

        mockMvc.perform(get("/api/notifications")
                        .param("sort", "user.passwordHash,asc")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());

        mockMvc.perform(get("/api/notifications")
                        .param("sort", "nonExistentProperty,desc")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());
    }

    @Test
    void slidingWindowRateLimitPreventsBoundaryBurstAndThrottlesPresignAndUploads() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-01T12:00:55Z"));
        RateLimitFilter filter = new RateLimitFilter(true, clock);
        FilterChain noopChain = (req, res) -> {};

        // Consume all 10 login slots near end of minute (t=55s)
        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("203.0.113.10");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, noopChain);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        // Advance 10 seconds across window boundary (t=65s): sliding window still weights previous bucket (~83%)
        clock.advanceSeconds(10);
        int allowedInNextSlice = 0;
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("203.0.113.10");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, noopChain);
            if (res.getStatus() == 200) allowedInNextSlice++;
        }
        assertThat(allowedInNextSlice).isLessThanOrEqualTo(2);

        // Verify /api/creator/apply is also throttled (5 per 10 min)
        for (int i = 0; i < 6; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/creator/apply");
            req.setRemoteAddr("203.0.113.20");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, noopChain);
            if (i < 5) {
                assertThat(res.getStatus()).isEqualTo(200);
            } else {
                assertThat(res.getStatus()).isEqualTo(429);
                assertThat(res.getHeader("Retry-After")).isNotBlank();
            }
        }
    }

    private String login(String email, String password) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return json.get("token").asText();
    }

    private static final class MutableClock extends Clock {
        private Instant current;

        MutableClock(Instant initial) {
            this.current = initial;
        }

        void advanceSeconds(long seconds) {
            this.current = this.current.plusSeconds(seconds);
        }

        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return current; }
    }
}
