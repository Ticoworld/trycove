# Phase 1–5 integration

The integration branch is based on `2d34b45`. It already contains production `main` at `34b6969`, including the homepage, layout, count queries and responsive styles. Phases 6–8 remain on hold.

| Checkpoint | Tip | Behind/ahead of main | Integration decision |
| --- | --- | --- | --- |
| Phase 1 qualification | `47e694d` | 13 / 0 | Inherited |
| Phase 1 Khie and Pudge | `03bc448` | 5 / 11 | Inherited |
| Phase 1 hosted relay | `638143c` | 5 / 14 | Inherited |
| Phase 1 interruption | `6c7c0b9` | 5 / 15 | Same tree as `638143c`. Harness and evidence independently inherited from `cfb1812`. |
| Phase 2 browser Fiber | `cfb1812` | 5 / 18 | Inherited |
| Phase 2 managed funding | `a25572e` | 5 / 22 | Inherited |
| Phase 3 prepared entry | `dc665b4` | 5 / 23 | Inherited |
| Phase 3 hosted acceptance | `2b19ef8` | 0 / 27 | Inherited |
| Phase 4 CKB workbench | `a883de4` | 0 / 34 | Inherited |
| Phase 5 durable environments | `2d34b45` | 0 / 35 | Baseline |

## Product and funds

The Trial Room owns enrollment, session access and links to the application, Fiber node or workbench. The server reads private session ownership through the same check for the room, wallet, Fiber allocation and workbench. Fiber also requires the authenticated account that reserved the payout. A workbench lease additionally requires the scenario preview allowlist. A managed QuotaCell room requires its enrollment code. Testnet verification checks the expected action or funding destination. Devnet receipts record the generation and committed transaction, with a checksum that remains checkable offline.

Keep the ordinary temporary-wallet inventory, QuotaCell owner and Fiber payout pool separate. The first constrains each signer to a prepared transfer. QuotaCell needs a delegate fee cell, a bounded allowance, and 134 CKB of capacity retained in each terminal Pocket. Fiber needs channel liquidity, a change reserve and a separate payout budget. Verified returns replenish available CKB. Gross payouts remain charged against the approved budget. An expired session can still surface applicable recovery actions.

The previous managed Fiber ledger records 0.00503580 CKB of payouts less verified returns and 0.00001944 CKB of payout fees. The total pool lifecycle cost was 0.00505524 CKB. The separate seeding wallet and peer also paid transaction fees. [Independent Pudge ledger](../evidence/phase2-fiber-ledger-reconciliation.json)

## Integrated qualification

The [protected integration preview](https://trycove-phase1-preview-git-4737b2-timothy-chinecherems-projects.vercel.app) uses a scoped Neon database, dedicated Pudge inventories, the existing distributed relay and a separate SQLite worker. It rendered the live catalog count and fit both 390 px and 1,440 px viewports. Visitor checks denied an unauthorized Fiber session, Khie diagnostics, the standalone Fiber lab, and QuotaCell enrollment with an absent code.

| Journey | Integration observation |
| --- | --- |
| Phase 1 · funded Khie | A fresh QuotaCell Pocket enrolled automatically and paired through the hosted relay. The browser lost its acknowledgement, reloaded, and reconciled the same payment with one signature and one submission. Trycove verified the result and the tester finished the room. The worker closed the Pocket, swept both ordinary wallets and recorded recovery. Terminal capacity was 134 CKB. [Delegated payment](https://pudge.explorer.nervos.org/transaction/0x0dd814ea8080bebce9a604f0e2b19beb2652ed663038e87ecd42c1685f70edaa) · [Pocket close](https://pudge.explorer.nervos.org/transaction/0x5ab12e4dafc4186e3ff0ea07e1d692697359d0f1c4b6567856d0b4e834cbf98e) · [Delegate sweep](https://pudge.explorer.nervos.org/transaction/0x1ace3ffe071fc04fbc48738891d969b620be123226409808e9c9d2782ff557e5) · [Recipient sweep](https://pudge.explorer.nervos.org/transaction/0x2511d3ae56c906a85c51c5a28b3730c0316d05544d393501b2200bc5cb0b722a) |
| Phase 2 · Fiber | Two authenticated Trial Rooms reserved and received 565 CKB each, opened separate channels, restored them after browser reload, and settled 1 CKB with matching sender and receiver records. Both cooperative closes and returns were verified. One return reconciled after loss of the acknowledgement with one broadcast. The two runs had the same payouts less returns. This replay's payout fees were 0.00001856 CKB and its total lifecycle cost was 0.00505436 CKB. [Replay transactions and accounting](../evidence/phase15-fiber-managed-replay.json) |
| Phase 3 · prepared external application | The visitor selected official CCC, received the prepared identity, paired through Khie, made a 61 CKB transfer and returned for verification. Two Pudge RPC endpoints confirmed the payment and recovery. The sender and receiver were empty after the sweep of 122.99989720 CKB. An unrelated session received 403 from the wallet endpoint. [Payment](https://pudge.explorer.nervos.org/transaction/0xdda730ea280ba3c91b20b37b2db677663427293d9ba2c099fddb1a3aaee4986c) · [Recovery](https://pudge.explorer.nervos.org/transaction/0xf398a3e0c4e36316919d5947a92fdd64d09c4637bd0e991697ddad3fe991c0c4) |
| Phase 4 · CKB workbench | The hosted browser prepared a devnet, inspected live cells, reviewed and executed the transfer, inspected its outputs, verified the downloaded receipt checksum, and reloaded. [Hosted receipt](../evidence/phase15-hosted-workbench-receipt.json) |
| Phase 5 · durable environment | Hosted reset produced a different genesis, preserved the prior receipt in history, and denied an unrelated browser that history. A separate worker restart run verified overlapping reset rejection, two concurrent owners, interruption after broadcast, expiry, receipt retention and process cleanup. [Worker evidence](../evidence/phase15-durable-worker-qualification.json) |

## Hosting

| Component | Placement | Sizing and qualification |
| --- | --- | --- |
| Catalog, authentication, Trial Rooms | Keep the existing frontend host. Use a scoped pooled PostgreSQL connection for web traffic. | Measure connections, database compute, queries, and auth and room request latency on a staging traffic mix. |
| Khie relay | Existing Vercel relay is the compatible fallback. A long-lived WebSocket process on a managed worker or VPS is also viable. | Measure concurrent reservations and streams, disconnect frequency, bytes, reconnect latency, compute and relay database operations. Vercel Hobby limits WebSocket lifetime and a reconnect can land on a different instance. Constrain users per host until replacement recovery is measured at the planned concurrency. [Vercel WebSockets](https://vercel.com/docs/functions/websockets) · [Vercel limits](https://vercel.com/docs/limits) |
| Netlify WebSockets | Evaluate against the same CCC workload if there is a reason to consolidate operator accounts. | Server WebSockets are Early Access. A rolling restart and concurrent reservation test is required before relying on it. [Netlify Server real-time docs](https://docs.netlify.com/build/server/real-time/) |
| Fiber browser and funding worker | Keep the node and channel storage in the browser. Run the key-bearing funding worker independently on a supervised process with restricted outbound access and read/write access to its own journal. | Use a scoped PostgreSQL writer and a direct listener for wakeups, with periodic reconciliation. Size for chain confirmation delay and simultaneous allocations. Track channel capital, reserve, payout/return fees, and recovery tails separately. |
| Private CKB devnets | Use a managed worker or VPS with persistent local disk, supervision, CKB 0.210.0 and per-devnet resource quotas. | Start at the tested two leases. The guardian audits a 768 MiB per-generation disk limit. Reserve at least 1.5 GiB for two active generations plus room for the OS, SQLite, logs and snapshots. Benchmark native process RSS, CPU, reset latency and disk I/O under the selected OS before raising admission. |
| Builder compute | Keep an opt-in boundary for reviewed workloads after a worker trust and isolation review. | Hold Trycove keys and ledgers outside builder infrastructure. Require tenant isolation, network limits, bounded leases and receipt provenance. Browser execution is proven for Fiber. It does not currently replace the native CKB devnet process or relay. |

The local Windows process sample during qualification showed about 158–162 MiB resident per CKB node and 25–27 MiB per companion process. That sample excludes the web app, worker runtime and any relay processes. The protected preview can assess compatibility. Production placement still requires a load run and a cost estimate against actual provider usage, including idle relay memory, PostgreSQL usage, and resource monitoring for a persistent devnet host. A paid worker or VPS remains in scope for that decision.

## Migration and rollback

1. Back up PostgreSQL and retain its role grants. Back up the workbench SQLite store and chain volumes separately with no active writes, or use a consistent SQLite backup together with quiesced chain volumes. A restored SQLite v2 snapshot retained the hosted receipt and its valid checksum. Rehearse a combined PostgreSQL and chain-volume restore with a restricted staging operator.
2. Verify the migration journal before replacing the app. The production baseline is `0034`. Apply `0035–0037` with the direct PostgreSQL migration role. These migrations add managed Pocket records, Fiber return fields, and a pool change-reserve field. Run `pnpm exec tsx scripts/migrate.ts --check` again with the migration role. The isolated PGlite upgrade from `0034` to `0037` and the fresh isolated PostgreSQL migration passed.
3. Direct and pooled PostgreSQL connections to the isolated Neon database both completed an authenticated read and row-lock transaction with client certificate verification. Terminating an idle app backend produced SQLSTATE `57P01`. The app pool evicted that connection and served the next query on a new backend. The runtime role cannot read the migration journal under its RLS policies. Use the migration role for journal verification. Check Phase 5 independently by reopening its SQLite store, restarting its worker and verifying historical receipts.
4. Bring up the restricted journeys and reconcile outstanding payouts, signed requests and pending recovery before widening admission. For rollback, pause new claims and payouts, preserve the live ledgers and journals, keep recovery available, and restore the prior application build. The changes in `0035–0037` are additive. Leave their schema in place. Rehearse rollback against a restored snapshot and keep the forward worker revision for draining any journeys it already started.

The catalog and public provenance can be considered for public access. Fund-bearing Trial Rooms and private devnets require restricted access and monitored resource budgets. Standalone Fiber and the Khie diagnostics stay restricted. QuotaCell Pocket reuse, cross-host relay failover under sustained load and automatic onboarding for external apps without a builder-supplied expected action remain experimental. The physical-device acceptance and production restore rehearsal are independent release gates. Production deployment is out of scope for this branch.
