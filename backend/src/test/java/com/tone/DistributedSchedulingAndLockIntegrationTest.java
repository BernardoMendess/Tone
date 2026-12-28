package com.tone;

import com.tone.domain.entity.CartItem;
import com.tone.domain.entity.CreatorProfile;
import com.tone.domain.entity.Order;
import com.tone.domain.entity.Payout;
import com.tone.domain.entity.Product;
import com.tone.domain.entity.User;
import com.tone.domain.enums.CreatorStatus;
import com.tone.domain.enums.OrderStatus;
import com.tone.domain.enums.PaymentMethod;
import com.tone.domain.enums.PayoutStatus;
import com.tone.domain.enums.UserRole;
import com.tone.payment.PayoutReconciliationJob;
import com.tone.payment.PixExpirationJob;
import com.tone.repository.CreatorProfileRepository;
import com.tone.repository.OrderRepository;
import com.tone.repository.PayoutRepository;
import com.tone.repository.ProductRepository;
import com.tone.repository.UserRepository;
import net.javacrumbs.shedlock.core.LockConfiguration;
import net.javacrumbs.shedlock.core.LockProvider;
import net.javacrumbs.shedlock.core.SimpleLock;
import net.javacrumbs.shedlock.provider.jdbctemplate.JdbcTemplateLockProvider;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import javax.sql.DataSource;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class DistributedSchedulingAndLockIntegrationTest {

    @Autowired private DataSource dataSource;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private PixExpirationJob pixExpirationJob;
    @Autowired private PayoutReconciliationJob payoutReconciliationJob;
    @Autowired private OrderRepository orderRepository;
    @Autowired private PayoutRepository payoutRepository;
    @Autowired private ProductRepository productRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private CreatorProfileRepository creatorProfileRepository;

    @Test
    void shedlockSerializesConcurrentLockAcquisitionAcrossMultipleReplicas() throws Exception {
        String lockName = "test-multi-replica-" + UUID.randomUUID().toString().substring(0, 8);
        LockProvider replica1 = newReplicaLockProvider("replica-pod-1");
        LockProvider replica2 = newReplicaLockProvider("replica-pod-2");

        try {
            int contenders = 8;
            ExecutorService pool = Executors.newFixedThreadPool(contenders);
            CountDownLatch start = new CountDownLatch(1);
            AtomicInteger acquiredCount = new AtomicInteger();

            List<Future<Optional<SimpleLock>>> futures = IntStream.range(0, contenders).mapToObj(i -> pool.submit(() -> {
                start.await();
                LockProvider provider = (i % 2 == 0) ? replica1 : replica2;
                LockConfiguration cfg = new LockConfiguration(
                        Instant.now(), lockName, Duration.ofMinutes(2), Duration.ofSeconds(30));
                Optional<SimpleLock> lock = provider.lock(cfg);
                if (lock.isPresent()) {
                    acquiredCount.incrementAndGet();
                }
                return lock;
            })).toList();

            start.countDown();
            for (Future<Optional<SimpleLock>> future : futures) {
                future.get(15, TimeUnit.SECONDS);
            }
            pool.shutdown();

            // Strictly ONE replica across all contenders may acquire the lock
            assertThat(acquiredCount.get()).isEqualTo(1);

            String lockedBy = jdbcTemplate.queryForObject(
                    "SELECT locked_by FROM shedlock WHERE name = ?", String.class, lockName);
            assertThat(lockedBy).isIn("replica-pod-1", "replica-pod-2");
        } finally {
            jdbcTemplate.update("DELETE FROM shedlock WHERE name = ?", lockName);
        }
    }

    @Test
    void pixExpirationJobSkipsWhileAnotherReplicaHoldsLockAndExpiresOnceReleased() {
        User buyer = userRepository.findByEmailIgnoreCase("buyer@tone.com").orElseThrow();
        Product product = productRepository.findBySlugWithCreator("jc120-lush-ambient-swells").orElseThrow();
        CartItem ci = new CartItem();
        ci.setUser(buyer);
        ci.setProduct(product);

        Instant now = Instant.now();
        Order expiredOrder = Order.place(
                buyer,
                "shedlock-pix-" + UUID.randomUUID(),
                PaymentMethod.PIX,
                List.of(ci),
                new BigDecimal("15.00"),
                now.minusSeconds(1200)
        );
        expiredOrder.attachChargeIfAbsent(
                "TN_GW_LOCK_" + UUID.randomUUID().toString().substring(0, 8),
                "000201",
                now.minusSeconds(300),
                null,
                now.minusSeconds(1200)
        );
        expiredOrder = orderRepository.save(expiredOrder);

        LockProvider peerReplica = newReplicaLockProvider("peer-replica-pix");
        try {
            // Expire any startup lock row cleanly (preserving ShedLock's lock-record registry) so peer replica acquires it
            expireLockRow(PixExpirationJob.LOCK_NAME);
            Optional<SimpleLock> peerLock = peerReplica.lock(new LockConfiguration(
                    Instant.now(), PixExpirationJob.LOCK_NAME, Duration.ofMinutes(2), Duration.ZERO));
            assertThat(peerLock).isPresent();

            // Local replica triggers scheduled method -> ShedLock AOP skips execution cleanly
            pixExpirationJob.expireUnpaidPixOrders();
            assertThat(orderRepository.findById(expiredOrder.getId()).orElseThrow().getStatus())
                    .isEqualTo(OrderStatus.PENDING_PAYMENT);

            // Peer replica unlocks (and lock expires) -> local replica acquires lock and expires the order
            peerLock.get().unlock();
            expireLockRow(PixExpirationJob.LOCK_NAME);
            pixExpirationJob.expireUnpaidPixOrders();

            assertThat(orderRepository.findById(expiredOrder.getId()).orElseThrow().getStatus())
                    .isEqualTo(OrderStatus.EXPIRED);

            Integer lockRowCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM shedlock WHERE name = ?", Integer.class, PixExpirationJob.LOCK_NAME);
            assertThat(lockRowCount).isEqualTo(1);
        } finally {
            expireLockRow(PixExpirationJob.LOCK_NAME);
        }
    }

    @Test
    void payoutReconciliationJobSkipsWhileLockedAndReconcilesOnlyStaleProcessingPayouts() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        User admin = userRepository.findByEmailIgnoreCase("admin@tone.com").orElseThrow();

        User creatorUser = new User();
        creatorUser.setEmail("reconcile-creator-" + suffix + "@tone.com");
        creatorUser.setPasswordHash("$2a$10$7EqJtq98hPqEX7fNZaFWoOhi5E0g6E5vW6f2M7kQ7J3j8x8y3G2zW");
        creatorUser.setFullName("Reconcile Creator " + suffix);
        creatorUser.setRole(UserRole.CREATOR);
        creatorUser = userRepository.save(creatorUser);

        CreatorProfile creator = new CreatorProfile();
        creator.setUser(creatorUser);
        creator.setDisplayName("Reconcile Studio " + suffix);
        creator.setSlug("reconcile-studio-" + suffix);
        creator.setBio("Isolated payout reconciliation fixture");
        creator.setMainGear("Helix");
        creator.setPixKey("reconcile-" + suffix + "@tone.com");
        creator.setStatus(CreatorStatus.APPROVED);
        creator.setReviewedBy(admin);
        creator.setReviewedAt(Instant.now());
        creator = creatorProfileRepository.save(creator);

        // Stale payout (15 min old, past PT5M threshold) simulates a replica crash before async dispatch
        Payout stalePayout = Payout.request(
                creator,
                new BigDecimal("42.50"),
                creator.getPixKey(),
                "stale-payout-" + suffix,
                Instant.now().minus(Duration.ofMinutes(15))
        );
        stalePayout = payoutRepository.save(stalePayout);

        // Fresh payout (30 sec old, within PT5M grace window) must NOT be touched by reconciliation yet
        Payout freshPayout = Payout.request(
                creator,
                new BigDecimal("20.00"),
                creator.getPixKey(),
                "fresh-payout-" + suffix,
                Instant.now().minusSeconds(30)
        );
        freshPayout = payoutRepository.save(freshPayout);

        LockProvider peerReplica = newReplicaLockProvider("peer-replica-payout");
        try {
            expireLockRow(PayoutReconciliationJob.LOCK_NAME);
            Optional<SimpleLock> peerLock = peerReplica.lock(new LockConfiguration(
                    Instant.now(), PayoutReconciliationJob.LOCK_NAME, Duration.ofMinutes(2), Duration.ZERO));
            assertThat(peerLock).isPresent();

            // Locked by peer replica -> reconciliation is skipped
            payoutReconciliationJob.reconcileStalePayouts();
            assertThat(payoutRepository.findById(stalePayout.getId()).orElseThrow().getStatus())
                    .isEqualTo(PayoutStatus.PROCESSING);

            // Peer replica unlocks -> local replica acquires lock and reconciles ONLY the stale payout
            peerLock.get().unlock();
            expireLockRow(PayoutReconciliationJob.LOCK_NAME);
            payoutReconciliationJob.reconcileStalePayouts();

            Payout reconciledStale = payoutRepository.findById(stalePayout.getId()).orElseThrow();
            Payout untouchedFresh = payoutRepository.findById(freshPayout.getId()).orElseThrow();

            assertThat(reconciledStale.getStatus()).isEqualTo(PayoutStatus.COMPLETED);
            assertThat(reconciledStale.getCompletedAt()).isNotNull();
            assertThat(untouchedFresh.getStatus()).isEqualTo(PayoutStatus.PROCESSING);

            Integer lockRowCount = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM shedlock WHERE name = ?", Integer.class, PayoutReconciliationJob.LOCK_NAME);
            assertThat(lockRowCount).isEqualTo(1);
        } finally {
            expireLockRow(PayoutReconciliationJob.LOCK_NAME);
        }
    }

    private void expireLockRow(String lockName) {
        jdbcTemplate.update(
                "UPDATE shedlock SET lock_until = DATEADD('SECOND', -60, CURRENT_TIMESTAMP) WHERE name = ?",
                lockName
        );
    }

    private LockProvider newReplicaLockProvider(String replicaId) {
        return new JdbcTemplateLockProvider(
                JdbcTemplateLockProvider.Configuration.builder()
                        .withJdbcTemplate(new JdbcTemplate(dataSource))
                        .withLockedByValue(replicaId)
                        .usingDbTime()
                        .build()
        );
    }
}
