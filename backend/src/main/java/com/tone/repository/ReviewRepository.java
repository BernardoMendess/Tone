package com.tone.repository;

import com.tone.domain.entity.Review;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ReviewRepository extends JpaRepository<Review, UUID> {

    @Query("SELECT r FROM Review r JOIN FETCH r.user WHERE r.product.id = :productId ORDER BY r.createdAt DESC")
    List<Review> findByProductIdWithUser(UUID productId, Pageable pageable);

    default List<Review> findByProductIdWithUser(UUID productId) {
        return findByProductIdWithUser(productId, PageRequest.of(0, 100));
    }

    Optional<Review> findByProductIdAndUserId(UUID productId, UUID userId);

    @Query("SELECT AVG(r.rating) FROM Review r WHERE r.product.id = :productId")
    Double calculateAverageRating(UUID productId);

    int countByProductId(UUID productId);
}
