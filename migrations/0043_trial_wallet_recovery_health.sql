CREATE TABLE trial_wallet_recovery_health (
  pool_id uuid PRIMARY KEY REFERENCES pudge_pools(id),
  checked_at timestamptz NOT NULL
);
ALTER TABLE trial_wallet_recovery_health ENABLE ROW LEVEL SECURITY;
