CREATE TABLE managed_quota_cell_wallets (
  resource_id text PRIMARY KEY REFERENCES prepared_resources(id),
  pocket text UNIQUE,
  recipient text,
  delegate_address text NOT NULL UNIQUE,
  sealed_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  recovered_at timestamptz,
  CHECK ((pocket IS NULL AND recipient IS NULL) OR
    (pocket IS NOT NULL AND recipient IS NOT NULL AND
     pocket ~ '^0x[0-9a-f]{64}$' AND recipient ~ '^0x[0-9a-f]{40}$'))
);
