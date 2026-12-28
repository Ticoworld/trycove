# QuotaCell Pass 1

The Trycove application baseline is production commit `ab16410`. The production relay boundary checks added in `a2ae529` are retained. Pass 1 covers the public Pudge QuotaCell trial.

## Production gate

The initial production inspection found zero managed Pockets. The earlier phone payment used the isolated preview and did not supply production access. Pass 1 uses the managed version of `quotacell-pocket-walkthrough`.

Both Pudge RPCs confirmed 8,143.98003780 CKB in ordinary live cells controlled by the existing Phase 1 owner. The open production feedback payout pool had 61.00198984 CKB and no pending reservation. Its funds and both recorded production recovery destinations were excluded from Pass 1. The funding moved 858 CKB internally to a separate production owner. The additional ordinary change was needed to build the Pocket and did not count as deployed Pocket capital. Both nodes confirmed the 600 CKB policy, 134 CKB deposit and 62 CKB delegate fee cell before admission. No external funding was used. [Owner funding](https://pudge.explorer.nervos.org/transaction/0x1ff27070fbdab1e6aead6ff58a02428d752469ab93319f37ad396621823b9f44) · [Policy](https://pudge.explorer.nervos.org/transaction/0x3804988443ab4708fb7e08faecb05c2187b61a001fcb2d1773f1af82d0451910) · [Deposit](https://pudge.explorer.nervos.org/transaction/0x34b2d811c3c6fe8b158754d510eb5d4b07af2e2a54eaabef5ce97d60ff25a23b)

Production room version 3 uses application ID `quotacell-playground`, the production receiver and a 60-minute allocation. Existing sessions retain their version snapshots. The dedicated Pocket is registered only in production.

Migration `0040` is applied in production. The current runtime uses the database owner, and `quota_cell_approvals` has row-level security enabled with no public access policy. The application checks the private session or its scoped receiver capability before accessing an approval.

QuotaCell receiver deploy `6b30e4425bb5e1f562d00968` and Trycove production deploy `6b30dc305778ef8edb5d17bf` serve the [live QuotaCell trial](https://trycove.netlify.app/trials/rooms/quotacell-pocket-walkthrough). Netlify kept the deploy-preview runtime context after promotion of the original Trycove draft. A direct production-context release passed the receiver check. The first live admission revealed that the production claim-throttle secret had no value. The final Trycove release picked up the new production value and kept the configured limits.

For a rollback, pause admissions first and reconcile outstanding approvals, signatures and Pudge outcomes before removing the receiver route or disabling the handoff.

## First activation limits

These values are configured in production. Admission also requires an unused, prepared Pocket.

| Limit | Value |
| --- | --- |
| `TRYCOVE_MANAGED_QUOTA_CELL_PER_CONNECTION` | 1 admission attempt per trusted client IP per 10 minutes |
| `TRYCOVE_QUOTA_CELL_CONCURRENT_ADMISSIONS` | 1 active Pocket |
| `TRYCOVE_QUOTA_CELL_DAILY_ADMISSIONS` | 1 Pocket per UTC day |
| `TRYCOVE_QUOTA_CELL_DAILY_CAPITAL_CKB` | 797 CKB per UTC day, budgeted at 797 CKB per admission |
| `TRYCOVE_QUOTA_CELL_COMMITTED_CAPITAL_CKB` | 797 CKB in managed inventory |
| `TRYCOVE_QUOTA_CELL_TERMINAL_BUDGET_CKB` | 134 CKB in cumulative terminal capacity |
| `TRYCOVE_QUOTA_CELL_READY_TARGET` | 1 pre-funded Pocket for the first window |
| Session | 1 Pocket, 1 connection decision, 1 payment decision |
| Payment envelope | One 61 CKB delegated payment, fee capped at 0.01 CKB |

The room lock serializes admission checks. Session creation and assignment roll back together if capacity is exhausted. A single-use assignment stays attached after expiry. Admission and signing do not provision or fund Pocket inventory.

## Five-Pocket replenishment

Trycove production deploy `6b30f27ae78c0a3c86d6979e` applied the updated limits. Published room version 5 reopened admissions after both Pudge nodes verified five new 600 CKB policy cells, five 134 CKB protected deposits and five 62 CKB delegate fee cells. The production database reported five ready entries and one earlier admission. The public page rendered **Try QuotaCell** without a capacity or enrollment-code screen.

The production limits are one attempt per trusted client IP per 10 minutes, two simultaneous active admissions, five admissions per UTC day, 3,985 CKB daily capital, 4,782 CKB committed capital, 804 CKB cumulative terminal capacity and a ready inventory target of five. The original Pocket's policy and 73 CKB protected remainder were still live and the allocation stayed open on-chain. Its earlier admission counted against the day's limit. The Phase 1 owner funded the new Pockets internally without the faucet. Verification consumed no slot. [Internal 4,046 CKB transfer](https://pudge.explorer.nervos.org/transaction/0x3ffeece54a1186b4d65a84990fa1c3908fd1bd4ecd7b14b74cf5cbf0409a91ba)

## Handoff and recovery

Start opens a private Trycove page with QuotaCell in a sandboxed cross-origin frame. The launch fragment passes a session-bound capability to QuotaCell, which removes the fragment from its URL. The framed app can ask for the prepared wallet or submit a payment for review. The approval controls sit above the app in the top-level Trycove page and use its first-party session cookie. The frame has neither the cookie nor permission to read or operate those controls. Trycove itself refuses framing on the private session route. No third-party cookies or tab changes are needed.

Connection and payment use distinct PostgreSQL rows. Reloading or discarding the page restores the pending approval. QuotaCell polls for the decision and uses the existing signing journal for a single replayable signature. It broadcasts via its regular Pudge flow. Trycove checks the original transaction on Pudge and retains the verified receipt. Feedback is optional.

CCC's standard connector emits a deep link in the connector-to-wallet direction. The installed connector has no generic app entry point that accepts a wallet-to-connector pairing fragment. The dedicated receiver uses the durable Trycove wallet for Pass 1. Other applications keep their existing CCC/Khie experience, including the connector's pairing UI.

## Verification

The local suite covered concurrent admission, daily capital, IP throttling, receiver origin and capability checks, and denial of another session's approval requests. Migration `0040` applied and verified in PGlite and in a fresh TLS-enabled PostgreSQL instance. The mobile-width browser fixture opened the receiver without a code, restored a pending connection request after reload, and rejected the second browser's private read. The browser exposed a same-origin proxy URL mismatch in the decision endpoint. The corrected guard passed the server regression test. A full browser rerun timed out in the local development server, so a physical-device payment through the new handoff remains a release check.

On the first Android run the cellular network was unvalidated and both the admission request and a regular Trycove GET timed out. After cellular recovered and the production throttle configuration was deployed, the same phone opened QuotaCell with **Try QuotaCell**, without an account, code or tab switch. Both the connection approval and the separate 61 CKB payment approval returned after reload. The payment frame needed **Resume preparation** and **Sign and send payment** again after reload. The existing prepared transaction was reused. An intermittent network failure during that retry displayed a misleading prompt to start a local service.

The production journal recorded one assignment, one connection approval, one payment approval, one signature and one verified receipt. Two Pudge RPCs independently confirmed the payment spent the production deposit, sent exactly 61 CKB to the approved recipient and left 73 CKB in the protected Pocket. After a full Android reload, the Trycove receipt linked the same transaction and QuotaCell showed the confirmed payment after its RPC refresh. The initial one-Pocket slot is now used. [Production payment](https://pudge.explorer.nervos.org/transaction/0xb1357cbba0791188176960a7416b61df53b7fda7a005ed1aecf9f7ae3ed3637b)

The live QuotaCell receiver responds with `frame-ancestors 'self' https://trycove.netlify.app` and no conflicting `X-Frame-Options` at `/app`. Trycove's private session route sends `frame-ancestors 'none'` and `X-Frame-Options: DENY`. The receiver API allows its configured QuotaCell origin without credentials and denies an unrelated origin. On Android, Chrome partitioned the frame's storage, the frame could not read the parent page, and the observed approval request sent no cookie. In the 411 × 755 CSS-pixel viewport the idle approval bar was 43 pixels tall, expanding to 169 for connection and 200 for payment. Another browser received the capacity fallback and was denied access to the first browser's private page and approval API. The standard Khie connector remains in place for other CCC apps. A fresh relay check timed out before pairing.

The follow-up receiver release reconnects a previously requested Trycove payment to its original prepared transaction after reload. It matches the exact serialized transaction and the Trycove session before retrying. Trycove still requires its explicit payment approval. QuotaCell now directs the visitor to the approval bar and shows a Pudge retry message for network failures. The regression fixture verified a reload, different session, changed witness and rejected approval without broadcasting. The live headers and receiver bundle passed validation, and Android still displayed the original receipt after reloading the updated release. The new pending-payment recovery was tested with fixtures because the production slot had already been used.

## Two-minute Android check after activation

Use this sequence when a prepared slot is available.

1. In a fresh Chrome profile, open the production QuotaCell trial and tap **Try QuotaCell**. Check that QuotaCell opens in the same tab without a code.
2. Reload before tapping **Approve** on **Connect the trial wallet?** above the app. Wait for **Delegate 1** in QuotaCell.
3. In the app, tap **Pay**, **Review payment** and **Sign and send payment**. Check the fixed amount and approved recipient. Tap **Approve** on the separate **61 CKB testnet payment** request above QuotaCell.
4. Wait for Pudge to commit the payment, even if that takes longer than two minutes. Reload and check that **Payment · 61 CKB** is **Confirmed** and the same transaction is linked in the Trycove receipt. Skip feedback if desired. From a second profile, try the public room after the first Pocket is assigned and confirm that the first profile's private URL gives no access.
