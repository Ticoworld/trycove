# TC-01 through TC-05 engineering closure

16 December 2026 · Production commit `0264765` · Netlify deploy `6b2213e05b4ea39c01852139` · Neon migration `0031`.

| Area | Verified | Remaining |
| --- | --- | --- |
| TC-01 | Hosted GitHub sign-in, builder registry and trial publishing, discovery, unpublishing, private session continuity, and a positive personal repository ownership check on isolated preview. | Hosted organization challenge and positive verification against the production database. |
| TC-02 | Production versioned steps, expected and actual results, written failure evidence and approved builder reports. | Edit-dialog refresh issue from the production qualification remains recorded in the TC-02 handoff. |
| TC-03 | Live Pudge allocation, cap enforcement, payout proof and recovery. | Unattended capped funding and live physical-device signing. |
| TC-04 | Production availability and Pudge confirmation. Preview verified both matching and mismatched expected outputs on committed transactions. | Generic contract-action semantics remain application-specific. |
| TC-05 | Active CrowdCell Pudge campaign with two independent wallets, a real contention retry and both saved outcomes on isolated Postgres. Production shared start, read-only observer and outcome entry. | A browser-to-wallet CrowdCell pledge on a physical mobile device and unattended signing for counterparties. |

## Unattended funding

Trycove reserves capacity against the dedicated pool, enforces the lifetime cap in Postgres, and reconciles a builder-signed payout against Pudge. The account and address uniqueness rules apply per pool. Reserved allocations count against capacity. Operators should resolve ambiguous broadcasts before cancelling a reservation.

QuotaCell's current deployed profile has fixed approved recipients and a bounded allowance. New testers bring previously unknown addresses. CrowdCell's pledge session uses a browser-held key and per-transaction limits, and its upstream code states that its browser expiry does not close the on-chain session. The existing evidence qualifies neither provider for unattended payouts to arbitrary tester addresses. [QuotaCell source](https://github.com/Ticoworld/QuotaCell) · [CrowdCell pledge session](https://github.com/alesfer001/CrowdCell/blob/cd84b2ca6dea353c3ca03b63a9072fb3f799b13e/off-chain/frontend/src/lib/pledgeSession.ts)

A bounded executor would need a dedicated Pudge-only balance or on-chain grant with separate authority, authenticated reservation recipients, expiry and revocation, and a durable journal of immutable signed transactions before submission. Retries must resolve the saved hash before replacing any transaction. The production path continues using wallet-approved payouts and verified recovery.

## Mobile and counterparty automation

The prior hosted mobile viewport and JoyID entry-point checks cover layout and wallet discovery. No Android handset was connected during closure. Local CKB signers qualified CrowdCell's two-transaction chain behavior independently of the browser wallet. Actual mobile qualification requires signing and confirming on Pudge with a physical device and recording the wallet, browser, operating system and transaction hash. [CKB wallet connector documentation](https://docs.nervos.org/docs/integrate-wallets/ccc-wallet)

The production read-only counterparty observer uses the fixed Pudge RPC, checks after the shared start and stops rechecking a committed result. Transient RPC errors respect the same cooldown. The observer depends on an authorized open room and confirms a supplied hash. Participants supply their own action evidence.

## Database, security and tests

Migration `0031` is additive and ran through the existing transactional migration runner. The Neon free-plan branch limit prevented creating another backup branch. The production preflight recorded the WAL LSN `0/75ABB20` within the project's six-hour PITR retention window. Production verification checked the journal, table constraints, and existing project and trial-version counts. Rolling the application back leaves the additive table available and preserves coordinated records.

The test run passed all 181 tests with both previously skipped PostgreSQL cases explicitly targeted at the existing isolated branch. TypeScript passed. The closure update removed an unused action variant and repeated observer checks after commit. Dependency updates cleared the reported critical, high and moderate production advisories. The remaining low-severity advisory is a transitive dependency with no published patched version. [Elliptic advisory](https://github.com/advisories/GHSA-848j-6mx2-7j84)

Earlier milestone handoffs record the evidence and known limitations. [TC-01 registry](TC-01-builder-registry.md) · [TC-02](TC-02.md) · [TC-03](TC-03.md) · [TC-04](TC-04.md) · [TC-05](TC-05.md)
