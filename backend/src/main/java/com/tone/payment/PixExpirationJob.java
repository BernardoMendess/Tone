package com.tone.payment;

import com.tone.domain.enums.OrderStatus;
import com.tone.observability.CorrelationIdFilter;
import com.tone.repository.OrderRepository;
import net.javacrumbs.shedlock.core.LockAssert;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/**
 * C4: Marks unpaid PIX/card orders past their expiration timestamp — as well as orphan
 * unattached PENDING_PAYMENT orders past the charge-attachment grace window — as EXPIRED.
 * Protected by ShedLock so only one replica executes the sweep across a cluster.
 */
@Component
public class PixExpirationJob {

    public static final String LOCK_NAME = "pixExpirationJob";

    private static final Logger log = LoggerFactory.getLogger(PixExpirationJob.class);
    private static final Duration UNATTACHED_ORDER_GRACE = Duration.ofMinutes(3);

    private final OrderRepository orderRepository;
    private final Clock clock;

    public PixExpirationJob(OrderRepository orderRepository, Clock clock) {
        this.orderRepository = orderRepository;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${app.payment.expiration-job-delay-ms:60000}")
    @SchedulerLock(
            name = LOCK_NAME,
            lockAtLeastFor = "${app.payment.expiration-job-lock-at-least-for:PT10S}",
            lockAtMostFor = "${app.payment.expiration-job-lock-at-most-for:PT2M}"
    )
    @Transactional
    public void expireUnpaidPixOrders() {
        LockAssert.assertLocked();
        boolean setTrace = MDC.get(CorrelationIdFilter.MDC_TRACE_ID) == null;
        if (setTrace) {
            MDC.put(CorrelationIdFilter.MDC_TRACE_ID, "job-pix-exp-" + UUID.randomUUID());
        }
        try {
            Instant now = clock.instant();
            int expired = orderRepository.expirePendingOrders(
                    now, now.minus(UNATTACHED_ORDER_GRACE), OrderStatus.PENDING_PAYMENT, OrderStatus.EXPIRED);
            if (expired > 0) {
                log.info("Pedidos pendentes expirados automaticamente: {}", expired);
            }
        } finally {
            if (setTrace) {
                MDC.remove(CorrelationIdFilter.MDC_TRACE_ID);
            }
        }
    }
}
