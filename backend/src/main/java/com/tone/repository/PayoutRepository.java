package com.tone.repository;

import com.tone.domain.entity.Payout;
import com.tone.domain.enums.PayoutStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PayoutRepository extends JpaRepository<Payout, UUID> {

    List<Payout> findByCreatorIdOrderByRequestedAtDesc(UUID creatorId);

    Optional<Payout> findByCreatorIdAndIdempotencyKey(UUID creatorId, String idempotencyKey);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM Payout p WHERE p.id = :id")
    Optional<Payout> findByIdForUpdate(UUID id);

    @Query("SELECT p.id FROM Payout p WHERE p.status = :status AND p.requestedAt < :cutoff ORDER BY p.requestedAt ASC")
    List<UUID> findStaleIdsByStatus(PayoutStatus status, Instant cutoff, Pageable pageable);

    @Query("SELECT COALESCE(SUM(p.amount), 0) FROM Payout p WHERE p.creator.id = :creatorId AND p.status IN :statuses")
    BigDecimal sumAmountByCreatorAndStatusIn(UUID creatorId, List<PayoutStatus> statuses);
}
