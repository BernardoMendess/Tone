package com.tone.payment;

import com.tone.domain.enums.OrderStatus;
import com.tone.repository.OrderRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * C4: Marks unpaid PIX/card orders past their expiration timestamp — as well as orphan
 * unattached PENDING_PAYMENT orders past the charge-attachment grace window — as EXPIRED.
 */
@Component
public class PixExpirationJob {

    private static final Logger log = LoggerFactory.getLogger(PixExpirationJob.class);
    private static final Duration UNATTACHED_ORDER_GRACE = Duration.ofMinutes(3);

    private final OrderRepository orderRepository;
    private final Clock clock;

    public PixExpirationJob(OrderRepository orderRepository, Clock clock) {
        this.orderRepository = orderRepository;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${app.payment.expiration-job-delay-ms:60000}")
    @Transactional
    public void expireUnpaidPixOrders() {
        Instant now = clock.instant();
        int expired = orderRepository.expirePendingOrders(
                now, now.minus(UNATTACHED_ORDER_GRACE), OrderStatus.PENDING_PAYMENT, OrderStatus.EXPIRED);
        if (expired > 0) {
            log.info("Pedidos pendentes expirados automaticamente: {}", expired);
        }
    }
}
