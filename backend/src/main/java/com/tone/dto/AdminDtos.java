package com.tone.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public final class AdminDtos {
    private AdminDtos() {}

    public record RejectCreatorRequest(
            @NotBlank @Size(max = 1000) String reason
    ) {}

    public record SuspendCreatorRequest(
            @NotBlank @Size(max = 1000) String reason
    ) {}

    public record RefundOrderRequest(
            @NotBlank @Size(max = 500) String reason
    ) {}

    public record UpdateTakeRateRequest(
            @NotNull @DecimalMin("1.00") @DecimalMax("40.00") @Digits(integer = 2, fraction = 2) BigDecimal takeRatePercent
    ) {}

    public record AdminOverviewDto(
            long totalUsers,
            long approvedCreators,
            long pendingCreators,
            long activeProducts,
            long paidOrdersCount,
            BigDecimal gmvTotal,
            BigDecimal platformRevenueTotal,
            BigDecimal currentTakeRatePercent,
            List<CreatorDtos.CreatorProfileDto> pendingQueue
    ) {}
}
