CREATE TABLE trial_account_owners (
  session_id text PRIMARY KEY REFERENCES guided_trial_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
);
ALTER TABLE trial_account_owners ENABLE ROW LEVEL SECURITY;
