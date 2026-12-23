# Scenario workspace and prepared entry

For the Trial Room workbench, see the [hosted Phase 4 acceptance](phase4-browser-ckb.md#hosted-browser-acceptance) and the [durable Phase 5 worker](phase5-durable-environments.md).

Trycove’s **Trials** catalog links to the scenario workspace when an operator enables the preview. The browser prepares a funded delegate, waits for the participant to send the baseline payment, verifies its rejection, and lets the participant reset and send the corrected payment on another devnet. Trycove retains the Trial Pack versions, coordinated roles and guided receipt digests. The participant controls each transaction. A disposable signer executes on the prepared chain.

The workspace also offers **Prepare Fiber workspace** when configured. The worker waits for both channel views and verifies committed, live funding on its CKB node. After the user chooses **Pay 1 CKB invoice**, the worker dry-runs the route, submits one payment, then checks sender `Success`, receiver `Paid`, and matching one-CKB balance changes. [Fiber transfer guide](https://www.fiber.world/docs/quick-start/basic-transfer) · [OffCKB](https://github.com/ckb-devrel/offckb)

## Browser-native Fiber on Pudge

The protected [Fiber preview](https://trycove-phase1-preview-git-0c1078-timothy-chinecherems-projects.vercel.app/fiber) runs Fiber JS `0.10.1` in browser workers. Separate HTTPS origins ran distinct nodes and connected to Bottle. A separate faucet-funded wallet allocated 565 testnet CKB to each node. Both reached `ChannelReady` with 400 CKB outbound and 150 CKB inbound after the funding transactions committed. [Browser A funding](https://pudge.explorer.nervos.org/transaction/0x36802288f537bac1dca8e8e3c33bc4f22e45ac41ccef70eb6315c8813d7dd24d) · [Browser B funding](https://pudge.explorer.nervos.org/transaction/0x11535572ca9c610a572ad5690e0c51bb32889db7a88d12d283230250838ab062)

The 1 CKB invoice `0x400f52ae9b547355970d777b955429b0cba8561fd1d0961fad4344403e0ab1f3` reached sender `Success` and receiver `Paid`. The sender's channel balance decreased by 1.005 CKB and the receiver's increased by 1 CKB. Sender reload restored the same address, channel and payment receipt. A second submission of the same invoice was refused. Both cooperative close transactions committed and returned spendable funds to their corresponding browser wallet. [Browser A settlement](https://pudge.explorer.nervos.org/transaction/0x7ac85844714ca8d9d01b0de69f05649b2a6f6540fc9bf69db12ca2c5ad68a3b5) · [Browser B settlement](https://pudge.explorer.nervos.org/transaction/0x55d183db906ab3a854e9e96c65d019836102300bdcb623b0de252c6cba08f853)

An operator can opt a Trial Pack into the browser flow with `TRYCOVE_FIBER_TRIAL_PACK`. In the [isolated managed preview](https://trycove-phase1-preview-git-7090ce-timothy-chinecherems-projects.vercel.app/trials/rooms/phase2-fiber-payment), two authenticated testers each reserved 565 CKB for a distinct browser-local wallet. The worker restart reconciled the original signed payout. The second payout required a separate 61 CKB change reserve to preserve a valid CKB cell at the pool. [First payout](https://pudge.explorer.nervos.org/transaction/0x6c09e3f2934e7cd066bfc4f1b72861eb14c65a335208ac04e04ab57a5f578f63) · [Second payout](https://pudge.explorer.nervos.org/transaction/0x446847ec4e5540fc673627a90a6a4bf9f061c1ec8d31fcae3a38ed860f3257e2)

The managed nodes exchanged the 1 CKB invoice `0x10855126b0d140fb66c961eff1cf83142440fb2184803c8de553bfdc49959017`, with sender `Success` and receiver `Paid`. Both funding outputs held 750 CKB, consisting of 500 CKB from the browser and 250 CKB from Bottle. Both cooperative closes committed and the spendable balances returned to the original pool. [First channel funding](https://pudge.explorer.nervos.org/transaction/0x4f6f12257cbd8dfc62b4ecc5bc527e9fc4edae7eb07d32866f1027417cd61984) · [Second channel funding](https://pudge.explorer.nervos.org/transaction/0xc4bb934185df3ac546c4c1b4460309d7c4ebcc7aa0daa088eb65439cb306e3c5) · [First close](https://pudge.explorer.nervos.org/transaction/0x26337b666736b6149cf5edae45ebd75e8300ecd241a3e2dc8bb89152e242fde1) · [Second close](https://pudge.explorer.nervos.org/transaction/0xb34b4e2a645c2f02d50cb7e15860c32dcc5687fd0a5144af7883fa3406e4377a)

Trycove recorded the two returns at six or more confirmations. One browser lost the acknowledgement after Pudge accepted its transfer. It reloaded and reconciled that hash with one broadcast. An aged hosted session still showed recovery access and offered no funding request. The pool started with 1,191.5 CKB including a 61 CKB change reserve and 0.5 CKB fee margin, paid 1,130 CKB, and received 1,129.99496420 CKB in verified returns. Payouts less returns were 0.00503580 CKB. The pool also paid 0.00001944 CKB across the two payout transactions, bringing the lifecycle cost to 0.00505524 CKB and leaving 1,191.49494476 CKB. The independent ledger records fees for each transaction and separates those paid by the seeding wallet and peer. Recovered CKB replenishes the balance while the approved budget still counts gross payouts. Browser recovery depends on access to the saved wallet. [Transaction ledger](../evidence/phase2-fiber-ledger-reconciliation.json)

## Automatic prepared entry

A builder can opt a version of a Trial Pack into assigning prepared access on **Start**. Trycove uses the same allocation, provider readiness, origin checks, and throttling as the manual access flow. A local browser fixture exercised enrollment with a single available environment. Reload kept the original allocation, and a separate browser could neither acquire the same item nor open the private session. An additional hosted application integration remains to qualify.

## Run a local preview

Clear database connection variables, set `TRYCOVE_PGLITE_PATH` to an isolated catalog directory, and run the normal migrations. Configure the same worker origin and high-entropy base64url secret in both terminals:

```powershell
$env:TRYCOVE_SCENARIO_WORKER_URL = 'http://127.0.0.1:31891'
$env:TRYCOVE_SCENARIO_WORKER_SECRET = '<same generated secret in both terminals>'
# Worker terminal
pnpm scenario:serve 'C:\tools\ckb.exe'
# Trycove terminal, with the isolated catalog
pnpm exec next dev -H 127.0.0.1 -p 31890
```

Open `http://127.0.0.1:31890/trials`. The worker binds to loopback and accepts only reviewed scenario actions. The browser’s HTTP-only ownership cookie lets the participant resume after reload. Each CKB workspace has its own runner process and database. Each Fiber workspace has its own container. Set `TRYCOVE_SCENARIO_WORKSPACES` to the active workspace budget on that worker (default two). The activity deadline releases abandoned leases. Private comparisons survive in the gitignored `.data` directory. The [CLI fallback](private-scenario.md) still uses conventional prepared inventory and works without the browser service.

For Fiber, have Docker and the pinned Fiber 0.10.1 image from the host adapter available locally. Set `TRYCOVE_FIBER_TOOLS` to an absolute directory containing a Linux Node binary named `node` and the portable Linux CKB 0.210.0 release. Set `TRYCOVE_FIBER_CKB_PATH` to the relative path to `ckb` inside that directory. Set `TRYCOVE_FIBER_OFFCKB_ROOT` to an absolute directory containing `node_modules/@offckb/cli` installed at 0.5.1. The worker mounts these inputs read-only, starts the container with networking disabled, and removes the container on completion. Browser-authorized payment receipts are retained under `.data/fiber-scenarios`. [CKB release](https://github.com/nervosnetwork/ckb/releases/tag/v0.210.0) · [OffCKB release](https://github.com/ckb-devrel/offckb/releases/tag/v0.5.1) · [Fiber release](https://github.com/nervosnetwork/fiber/releases/tag/v0.10.1)

### Hosted preview configuration

The frontend has an explicit authenticated preview mode. Set `TRYCOVE_SCENARIO_PREVIEW_ORIGIN` to the staging HTTPS origin and `TRYCOVE_SCENARIO_PREVIEW_USERS` to the authorized Trycove user UUIDs. Serve the worker as a private sidecar or through an operator-controlled TLS reverse proxy, with the worker secret stored server-side. On a shared staging host the frontend can use the loopback sidecar. A serverless frontend needs a separately hosted HTTPS worker. The page and every gateway request check the existing Trycove identity against the allowlist. Hosted ownership cookies use Secure and an account-specific name. Requests that change a workspace must originate from the configured preview origin.

The browser and containerized Fiber service were qualified locally. Remote staging with real authentication, hosting capacity under load, process-loss recovery, and physical-device behavior need separate qualification before broader access.

## Automatic app preparation

Operators configure `provisionPacks` on an existing `TRYCOVE_PLAYGROUND_APPLICATIONS` entry. List only the approved pack slugs. When one of those packs has no prepared inventory, the guided room’s **Open application** action can prepare and launch test access in one click. The regular prepared inventory flow remains available.

The receiver implements authenticated `POST /__playground/provision` in addition to the existing readiness check, ticket redemption and browser acknowledgment. Provisioning receives `applicationId`, `packId`, `packVersion`, an opaque `idempotencyKey`, and the requested `minutes`. Return `resourceId` as a UUID, the exact application launch URL supplied in the pack, and UTC `expiresAt`. Return the same identity, state and deadline for a repeated key. The receiver authorizes the pack and version, allocates only its approved fixture, and enforces expiry. Trycove verifies readiness and persists the retired identity assignment. The approved provider can set `provisionClaimLimit` for requests per connection per ten-minute window. The default is six. In-stock resources retain the existing inventory-based limit. Use durable receiver-side idempotency and an app-wide provisioning budget for a hosted app.

The reference receiver at `scripts/instant-access-fixture.ts` warms a fresh devnet with a 123 CKB wallet, exchanges the ticket through Trycove’s real redemption endpoint, and acknowledges only after reading a live funded cell. It uses an isolated catalog and development wallet, with an in-process idempotency map for preview use. [Builder onboarding](private-scenario-builder-onboarding.md) · [PG04B contract](PG04B.md)

To try the reference receiver, set `TRYCOVE_INSTANT_FIXTURE_ORIGIN` (loopback app), `TRYCOVE_INSTANT_FIXTURE_TRYCOVE` (loopback Trycove), `TRYCOVE_INSTANT_FIXTURE_SECRET`, and `TRYCOVE_PLAYGROUND_LOCAL=1` in the local fixture environment. Run `node --import tsx scripts/instant-access-fixture.ts <absolute-ckb-binary> --seed` once against the migrated isolated catalog, then run the same command without `--seed` to start the receiver. In Trycove, configure application ID `instant-wallet-fixture` with that receiver origin and secret, and approve pack `instant-wallet-preview` in `provisionPacks`. Open the published pack from Trials. The browser launch protocol expects the provider and Trycove to have distinct origins.

## Event-driven funding

In an authorized isolated installation, set `TRYCOVE_PUDGE_EVENT_WAKEUPS=1` to wake workers after a hosted-pool reservation commits. Start the existing scoped funding worker with its protected configuration and `--listen`. Set `TRYCOVE_PUDGE_LISTEN_URL` to the direct PostgreSQL URL for the same restricted role and database. The empty notification carries no user data. Startup and periodic scans handle missed notifications and reconnects. The worker shares the existing one-pass payout state machine, with signer, cap, destination, ordinary input, fee, expiry, revocation and six-confirmation checks. Signed bytes commit to the existing journal before broadcast. On an ambiguous response the worker resolves the recorded hash. The scheduled worker remains available. [PostgreSQL LISTEN](https://www.postgresql.org/docs/current/sql-listen.html) · [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)

`scripts/qualify-event-funding.ts` requires a disposable loopback PostgreSQL database named `trycove_funding_*` and the CKB binary. It makes an authorized reservation, checks the journal from another connection before broadcast, simulates losing the acknowledgment after one real submission, revokes the pool, and restarts the listener without another notification. The observed private-chain run journaled in 341 ms, recovered the original hash with exactly one submission and reconciled at eight confirmations. This measures isolated behavior. Pudge latency to spendability and the scoped hosted worker remain separate gates.

## Runtime acceptance

The following retained artifacts are gitignored and remain on the operator machine. The browser checks used real HTTP pages, browser clicks, walletless fixture actions and chain or node reads.

| Journey | Observed result | Local record |
| --- | --- | --- |
| CKB baseline and corrected replay at 1,280 and 390 CSS pixels | A real rejection and a corrected commit on separate genesis hashes at both widths. The mobile-width run resumed on reload and neither viewport overflowed. | `.data/browser-scenario-test/browser-1280.json` and `.data/browser-scenario-test/browser-390.json` |
| Concurrent desktop CKB and mobile-width Fiber | Separate browsers prepared both workspaces concurrently. CKB replay committed. The Fiber funding cell was live and the browser-authorized invoice settled with one CKB deducted and credited on opposite channel views. A third browser could not download either receipt. | `.data/browser-scenario-test/parallel-ckb-desktop.json` (SHA-256 `6b956fea5dc5144b1cbdd2ce5be231bf82a82ae3f7079a242632ac458174b215`) and `.data/browser-scenario-test/parallel-fiber-mobile.json` (SHA-256 `49a997d8f1bd01ff34f1f6a68fbcfff2f6b4e671f9774059363d30f3fba2d458`) |
| One-click app preparation in independently opened browser visits | Each visit started the published preview trial and opened the app with a single launch button. The app acknowledged redemption after verifying the 123 CKB cell. Desktop and mobile-width visits received different wallet addresses. The launch URL carried no ticket. | `.data/instant-fixture-test/one-click-evidence.json` |
| Event-driven funding and restart | The 61 CKB payout was journaled and submitted once. A replacement listener read the existing hash and reconciled it after revocation. | `.data/browser-scenario-test/event-funding.json` |

The app receiver test uncovered two hurdles. A pre-hydration click could be lost, so the launch controls now wait until their handlers are active. The static inventory throttle also capped dynamic provisioning to one request from a shared connection. The provider-specific limit resolves that case while keeping the stock-inventory policy in force.

A separate Chromium touch-emulated visit also provisioned and opened a 123 CKB wallet at 390 CSS pixels. Its record is `.data/instant-fixture-test/mobile-touch-evidence.json`. A cross-origin start request was denied. The unchanged CLI entry ran another complete baseline and replay, recorded at `.data/private-scenarios/handoff-sGujwY/comparison.json`. The Next.js production build and 17 focused tests passed.
