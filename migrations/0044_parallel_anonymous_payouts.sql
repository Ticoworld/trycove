-- Anonymous sessions may confirm payouts side by side: each is prepared under the pool lock from cells no other signed payout spends.
-- Account-bound pools keep one signed payout in flight.
DROP INDEX pudge_one_pending_signed_payout;
CREATE UNIQUE INDEX pudge_one_pending_signed_payout
  ON pudge_allocations(pool_id) WHERE state = 'reserved' AND signed_payout IS NOT NULL AND tester_id IS NOT NULL;
