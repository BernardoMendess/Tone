-- Tone Marketplace V5: Distributed scheduler lock table (ShedLock) and payout reconciliation index
-- Compatible with PostgreSQL 17 and H2 PostgreSQL Mode

CREATE TABLE shedlock (
    name VARCHAR(64) NOT NULL,
    lock_until TIMESTAMP WITH TIME ZONE NOT NULL,
    locked_at TIMESTAMP WITH TIME ZONE NOT NULL,
    locked_by VARCHAR(255) NOT NULL,
    PRIMARY KEY (name)
);

CREATE INDEX idx_payouts_status_requested_at ON payouts(status, requested_at);
