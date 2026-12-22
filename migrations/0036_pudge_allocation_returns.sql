ALTER TABLE pudge_allocations ADD COLUMN return_tx text UNIQUE;
ALTER TABLE pudge_allocations ADD COLUMN returned_shannons text;
ALTER TABLE pudge_allocations ADD CONSTRAINT pudge_allocation_return_receipt_check CHECK (
  (return_tx IS NULL AND returned_shannons IS NULL) OR (
    return_tx IS NOT NULL AND returned_shannons IS NOT NULL AND state = 'paid'
    AND return_tx ~ '^0x[0-9a-f]{64}$' AND returned_shannons ~ '^[1-9][0-9]*$'
  )
);
