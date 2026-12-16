ALTER TABLE pudge_allocations ADD COLUMN signed_payout text;
CREATE UNIQUE INDEX pudge_one_pending_signed_payout
  ON pudge_allocations (pool_id) WHERE state = 'reserved' AND signed_payout IS NOT NULL;
