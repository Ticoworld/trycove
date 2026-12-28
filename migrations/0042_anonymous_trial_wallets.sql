ALTER TABLE pudge_allocations ALTER COLUMN tester_id DROP NOT NULL;
ALTER TABLE recoverable_trial_wallets ADD COLUMN transaction_policy text NOT NULL DEFAULT 'transfer'
  CHECK (transaction_policy IN ('transfer', 'crowdcell-create'));
ALTER TABLE recoverable_trial_wallets ADD COLUMN campaign_accounting jsonb;
