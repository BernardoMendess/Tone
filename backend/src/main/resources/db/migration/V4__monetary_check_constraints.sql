-- Tone Marketplace V4: Database-level monetary CHECK constraints (PostgreSQL 17 & H2 PostgreSQL Mode)

ALTER TABLE products
    ADD CONSTRAINT chk_products_price_range CHECK (price >= 1.00 AND price <= 50000.00);

ALTER TABLE orders
    ADD CONSTRAINT chk_orders_amounts_valid CHECK (
        total_amount > 0
        AND platform_fee_total >= 0
        AND creator_net_total >= 0
        AND platform_fee_total + creator_net_total = total_amount
    );

ALTER TABLE order_items
    ADD CONSTRAINT chk_order_items_amounts_valid CHECK (
        unit_price >= 1.00
        AND take_rate_percent >= 1.00
        AND take_rate_percent <= 40.00
        AND platform_fee_amount >= 0
        AND creator_net_amount >= 0
    );

ALTER TABLE payment_splits
    ADD CONSTRAINT chk_payment_splits_amounts_valid CHECK (
        gross_amount > 0
        AND platform_fee_amount >= 0
        AND creator_net_amount >= 0
        AND take_rate_percent >= 1.00
        AND take_rate_percent <= 40.00
    );

ALTER TABLE payouts
    ADD CONSTRAINT chk_payouts_amount_range CHECK (amount >= 10.00 AND amount <= 100000.00);
