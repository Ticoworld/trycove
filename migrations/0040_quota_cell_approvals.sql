CREATE TABLE quota_cell_approvals (
  session_id text NOT NULL REFERENCES guided_trial_sessions(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('connect', 'payment')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  unsigned_transaction text,
  hash text,
  confirmed_at timestamptz,
  PRIMARY KEY (session_id, kind),
  CHECK ((kind = 'payment') = (unsigned_transaction IS NOT NULL AND hash IS NOT NULL)),
  CHECK (confirmed_at IS NULL OR (kind = 'payment' AND state = 'approved'))
);
ALTER TABLE quota_cell_approvals ENABLE ROW LEVEL SECURITY;
