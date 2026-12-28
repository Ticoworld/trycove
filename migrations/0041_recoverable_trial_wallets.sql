CREATE TABLE recoverable_trial_wallets (
  resource_id text PRIMARY KEY REFERENCES prepared_resources(id),
  session_id text NOT NULL UNIQUE REFERENCES guided_trial_sessions(id),
  sealed_key text NOT NULL,
  retired_at timestamptz,
  signed_sweep text,
  recovered_at timestamptz,
  CHECK (signed_sweep IS NULL OR retired_at IS NOT NULL),
  CHECK (recovered_at IS NULL OR retired_at IS NOT NULL)
);

ALTER TABLE recoverable_trial_wallets ENABLE ROW LEVEL SECURITY;
