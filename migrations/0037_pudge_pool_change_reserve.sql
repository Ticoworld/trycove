ALTER TABLE pudge_pools ADD COLUMN change_reserve_ckb integer NOT NULL DEFAULT 0;
ALTER TABLE pudge_pools ADD CONSTRAINT pudge_pool_change_reserve_check CHECK (change_reserve_ckb IN (0, 61));
