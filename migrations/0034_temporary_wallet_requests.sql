CREATE TABLE temporary_wallet_requests (
  id uuid PRIMARY KEY,
  resource_id text NOT NULL REFERENCES prepared_resources(id),
  session_id text NOT NULL REFERENCES guided_trial_sessions(id),
  request_key text NOT NULL UNIQUE,
  transaction_digest text NOT NULL,
  state text NOT NULL DEFAULT 'signing',
  signed_transaction text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX temporary_wallet_requests_resource_idx ON temporary_wallet_requests(resource_id, created_at);
CREATE UNIQUE INDEX temporary_wallet_requests_session_unique ON temporary_wallet_requests(session_id);
