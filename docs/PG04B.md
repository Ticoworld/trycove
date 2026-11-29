# PG04B implementation evidence

## Scope and provenance

This continues the PG04A resource inventory and shared handoff implementation on the `codex/pg04b-playground-operations` branches. The Trycove baseline is `67ed063afa89687c150fa352f80934bb013370da`; the QuotaCell baseline is `337fdffa920c2f026f5dc494aaab661f7feba872`. Existing PG04A fallback branches and unrelated working-tree changes are retained.

The PG03B hosted access acceptance is documented in [PG03B.md](PG03B.md): the isolated Trycove room opened the hosted QuotaCell receiver, the receiver confirmed Pudge test identity access, and Trycove recorded the handoff task. That check did not prepare or submit a transaction. The earlier local PG02 payment and its transaction evidence are separately retained in [pg02-local-playground.md](../evidence/pg02-local-playground.md). They are not evidence for a later hosted payment.

The project owner reports a hosted 61 CKB payment, a protected balance change from 256 to 195 CKB, and friction with RPC preparation and recovery. The matching session is [`quotacell-delegated-payment`](https://trycove-pg03b-isolated.netlify.app/trials/rooms/quotacell-delegated-payment/sessions/Zd0f9gGuqo5kQpYsL5LWyobL), session ID `Zd0f9gGuqo5kQpYsL5LWyobL`. Its six receipts run from 2026-11-28 10:32:48Z through 11:09:13Z. Receipt v6 SHA-256 is `1fa4dd92919cf041cc06ae9cba8a8d6a266745974b5381201ee158e73df5a939`; task-set ID `quotacell-delegated-payment`, version 1, SHA-256 `32cc0f2149699fa041a155d8f49eba1126654924008088e9633e36bdf19c2854`. The receipt records all four outcomes as completed and self-reported: open Pocket, review payment, send one payment, check updated Pocket. It has no task notes and is not a chain transaction receipt. The payment amount, balance change, and RPC/preparation friction remain owner-reported; the receipt does not independently verify them. The finished session exposes no note to include in a feedback report, so the friction is retained here and is not attached to a different task or presented as a stored session note. No payment was repeated.

## Implemented operations

- The existing Builder workspace separates published and draft room versions and reports counts for available, allocated, disabled, unavailable, expired, and retired resources.
- Bulk registration respects the selected activation preference. Readiness checks are explicit and bounded; the Builder receives resource IDs and safe errors, never private access material. Enable, disable, explicit reset, retry, and selected-resource verification controls remain in the existing workspace.
- Provider readiness verifies that the stored identity can enter its live Pudge Pocket. Application-specific checks stay inside QuotaCell.
- Publishing a compatible room version carries forward only unused, non-retired resources with matching resource and application configuration. Allocations and historical snapshots stay attached to their original version.
- Expired assignments stay bound until an explicit reset. Refresh or resume reuses the same assignment and preserves its original expiry.
- QuotaCell inventory replenishment writes to the existing strongly consistent Netlify Blobs store. Site ID and origin are private environment configuration; the importer verifies both. Replenishment requires no frontend redeploy.

## Integrated guide and recovery

Trycove derives the app guide from the authorized session's versioned definition. A builder can provide up to 12 companion instructions across the room; when omitted, the task instruction is used. The message contains only instruction IDs, titles, instruction text, observation points, and the return path. It is sent only after an exact-origin, exact-window, current-launch acknowledgement confirms application activation. QuotaCell accepts it only for that activated launch, validates the return origin and bounded payload, and renders a responsive manual guide. Guide position does not write task outcomes; Trycove remains the outcome and feedback source of truth. Ordinary rooms retain the existing Trycove Trial Studio flow.

The launcher distinguishes preparation, connection, confirmed access, and failure; it detects blocked popups, closed receivers, expired tickets, and missing or failed acknowledgements with bounded recovery. Resume reuses the authorized session and allocation. Existing transaction reconciliation remains responsible for avoiding duplicate submissions.

## Verification

The focused Trycove suite passed: 4 files, 8 tests covering registration activation preference, six lifecycle states, compatible publication, allocation expiry, retry behavior, and inventory preservation. `pnpm exec tsc --noEmit` and `pnpm build` passed.

The QuotaCell receiver and guide suites passed: 11 Node tests covering private inventory binding, preview rejection, readiness verification, authenticated redemption, idempotent existing inventory, exact return destinations, and bounded guide data. `npm run build --prefix frontend` passed TypeScript and Vite production compilation. Vite reported the existing large application chunk and dynamic import warnings.

Both checkouts passed `git diff --check`. No new schema migration was needed. No inventory import, production catalog edit, production deployment, transaction, or feedback submission was performed during this implementation.

## Current hosted link and operating steps

The existing isolated Trycove Netlify project is linked to `Ticoworld/trycove`, with production branch `codex/pg03b-hosted` and automatic publishing enabled. Its published deployment remains commit `67ed063afa89687c150fa352f80934bb013370da`; Deploy Previews are configured for pull requests against that branch. PG04B has no hosted deploy yet. The QuotaCell receiver project `trycove-quotacell-playground` remains on the published PG04A dedicated receiver deployment `6b0a75d2a9c9652b00c31d00`; builds are stopped and the dashboard disables its deploy trigger. Its runbook records that builds were stopped because Netlify Blobs are shared across deploy contexts. I left those project settings intact. No PR was opened, no Netlify deployment was started, and the main Trycove and QuotaCell production sites remain unchanged.

The public isolated PG04A payment session is [QuotaCell delegated payment](https://trycove-pg03b-isolated.netlify.app/trials/rooms/quotacell-delegated-payment/sessions/Zd0f9gGuqo5kQpYsL5LWyobL). The separate handoff-only PG03B room remains [QuotaCell Playground](https://trycove-pg03b-isolated.netlify.app/trials/rooms/pg03b-quotacell-playground); it is not the payment session. Neither URL is a PG04B deployment. The production Trial Room URL is unchanged.

To replenish the existing isolated provider inventory, use the operator steps in QuotaCell's `frontend/PG04A.md`: import a new identity batch into the current private Blobs store using the configured site ID and exact origin, then open Trycove Builder, register the resource IDs for the intended published or draft version, verify readiness, and enable them. For an integrated journey with one overall outcome, enter its sequence in the Builder's optional **Companion steps** field, one short instruction per line. The importer prints IDs only and does not require redeployment.

Production remains unchanged pending integrated tester acceptance. Deployment IDs and the final production Trial Room URL must be recorded after that accepted release; they are intentionally not claimed here.
