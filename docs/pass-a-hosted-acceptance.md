# Hosted acceptance Pass A

## QuotaCell recovery

The owner journal contained the close in `prepared`, without a signed entry. QuotaCell's live pre-signing validation performs canonical indexer, input and dependency reads before persisting the signature. The operator path could time out on those reads and stop before submission. It now labels preparation and pre-signing validation failures separately and falls back once to the other known Pudge endpoint on a read transport error. The change leaves all liveness, fee, signature, dry-run and pool-acceptance checks in place. Broadcasts use the existing signed journal without an added retry. A database guard prevents a missing managed connection from silently sending the operator into local PGlite.

The original close hash committed on both RPC endpoints and its 134 CKB terminal output is live. The close released 466 CKB of policy capacity and the 73 CKB protected remainder. The owner also recovered the 61.99870960 CKB delegate sweep and the 61 CKB recipient output. The recipient sweep used a separate owner fee input, with 72.999 CKB ordinary change. The close and both sweeps cost 217,860 shannons (0.00217860 CKB) together. The preview's recovery record is set. [Independent Pudge evidence](../evidence/pass-a-pudge-recovery.json)

## Hosted PostgreSQL admission and capital limits

The protected Ubuntu job passed against a disposable PostgreSQL database on the isolated restoration branch. The test used simulated inventory and no chain writes or signer credentials. Two concurrent claims produced one assignment. An owner retry returned the same identity. Lifting concurrency alone left the daily admission cap in force. The test also raced two inventory reservations against the terminal cap, observed one committed reservation and one clean rejection, then lifted the terminal cap and verified that the working capital cap still rejected a further reservation. Exactly one new inventory record existed. [Hosted PostgreSQL run](https://github.com/Ticoworld/trycove/actions/runs/51595766840)

## Managed Fiber rollover

The expired pool had two paid 565 CKB allocations and two recorded returns, with zero reserved or signed payouts. Both Pudge transactions from each allocation were confirmed before closing the old ledger. Direct reuse of the old signer address is prevented by the unique pool address constraint. The original dedicated address held 1,191.49494564 CKB. A journaled sweep sent 1,191.49491564 CKB to the designated recovery signer and paid 3,000 shannons. Both endpoints agreed on the sweep. The old ledger keeps its recovery transaction. The new isolated version uses the recovered address with two 565 CKB payouts and a 61 CKB reserve. No faucet or other source funded the rollover.

The protected Ubuntu replay is run against that one pool. It refuses new funding if the rollover already has reservations. The runner seals the disposable browser recovery state with an operator public key before requesting money and updates that encrypted backup at channel and payment milestones. The private decryption key stays off the runner. [Funded replay run](https://github.com/Ticoworld/trycove/actions/runs/51596640804)
