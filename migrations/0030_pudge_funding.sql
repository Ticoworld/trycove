CREATE TABLE pudge_pools (
  id uuid PRIMARY KEY,
  pack_id text NOT NULL,
  pack_version integer NOT NULL,
  address text UNIQUE NOT NULL,
  recovery_address text NOT NULL,
  budget_ckb integer NOT NULL CHECK (budget_ckb BETWEEN 61 AND 100000),
  allocation_ckb integer NOT NULL CHECK (allocation_ckb BETWEEN 61 AND budget_ckb),
  closed_at timestamptz,
  recovery_tx text UNIQUE,
  UNIQUE (pack_id, pack_version),
  FOREIGN KEY (pack_id, pack_version) REFERENCES trial_pack_versions(pack_id, version)
);

CREATE TABLE pudge_allocations (
  session_id text PRIMARY KEY REFERENCES guided_trial_sessions(id),
  pool_id uuid NOT NULL REFERENCES pudge_pools(id),
  tester_id uuid NOT NULL REFERENCES app_users(id),
  address text NOT NULL,
  amount_ckb integer NOT NULL CHECK (amount_ckb BETWEEN 61 AND 100000),
  reserved_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL CHECK (state IN ('reserved','paid','cancelled')),
  payout_tx text,
  output_index integer NOT NULL DEFAULT 0,
  CHECK ((state = 'paid') = (payout_tx IS NOT NULL)),
  UNIQUE (pool_id, tester_id),
  UNIQUE (pool_id, address),
  UNIQUE (payout_tx, output_index)
);
