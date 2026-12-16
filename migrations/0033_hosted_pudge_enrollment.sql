ALTER TABLE pudge_pools ADD COLUMN hosted_expires_at timestamptz;
ALTER TABLE pudge_pools ADD COLUMN hosted_revoked_at timestamptz;
