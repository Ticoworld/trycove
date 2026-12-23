# Phase 4 browser-based CKB experimentation

## Capability audit

Trycove already contains three relevant building blocks. The guided Trial Room provides session cookies, versioned definitions, private receipts and expiry. The private scenario worker already creates isolated CKB devnets, prepared identities, baseline and replay transactions, and content-addressed comparison receipts. The browser Fiber implementation provides session-scoped browser identities, durable payment journals, managed funding and recovery. The new workbench reuses the private scenario worker and CCC transaction model instead of creating a second chain or a browser-side node.

CCC already provides the browser SDK, connector, code-first Playground, transaction construction, cell lookup and rendering. OffCKB remains the supported developer environment for a full local Devnet and debugger. The official CCC Playground is the right place for arbitrary SDK experiments. Trycove’s workbench is deliberately bounded to a reviewed ordinary-cell transfer and its reproducible receipt. [CCC Playground](https://live.ckbccc.com) · [CCC Playground guide](https://docs.ckbccc.com/en/docs/guides/playground) · [OffCKB](https://github.com/ckb-devrel/offckb)

## Implemented Phase 4 foundation

An opt-in Trial Room link opens **CKB workbench**. A private worker lease prepares a fresh devnet with a 123 CKB ordinary cell and two isolated identities. The browser can inspect the live input, select a bounded amount and destination, review the transaction hash, execute it, observe the consumed input and live outputs, and download a receipt containing the genesis, locks, capacities, canonical commit and SHA-256 digest. The worker uses a per-session owner token and deletes the devnet when the lease expires. It never accepts user code or a private key.

The exact failure was a client metadata omission. OffCKB’s `system-scripts --network devnet --export-style ccc` export contains `NervosDao` metadata with code hash `0x82d76d…e13f2e` and its code cell dependency. Trycove’s devnet client had registered only `Secp256k1Blake160`. CCC resolved `NervosDao` during signing and threw before broadcast. This was independent of CKB 0.208 versus 0.210. The client now registers the exact OffCKB DAO metadata and the signer uses the prepared secp dependency list. The runtime qualification uses the pinned CKB 0.210.0 binary.

With that correction, a real 61 CKB transfer committed on an isolated devnet. The browser worker inspected the consumed input and both live outputs, retained a 2,962-byte receipt after destroying the devnet process, rejected a repeated execution request, and ran two independent owners concurrently on different genesis hashes. A controlled `TRYCOVE_CKB_WORKBENCH_SIMULATE_ACK_LOSS=1` run is available for the next reconciliation qualification. The browser UI path is implemented, but the local Next development server was slow compiling the Trial Room route during this run, so the API and worker runtime evidence is recorded separately from a completed UI click-through.

## Next runtime gate

Run the worker with the existing pinned CKB 0.210.0 binary, then qualify prepare, cell inspection, draft, commit, receipt download, reload, expiry and two concurrent owners. Add the resulting receipt to `evidence/` and bind it to a Trial Room session. Keep the Cloudflare Quick Tunnel disposable for development only. Cloudflare documents that its hostname changes each run, has no uptime guarantee, and is intended for testing rather than production. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

Phase 5 can build on the worker’s lease and receipt boundaries. Shared environments need durable reset snapshots, a capacity budget, per-session ownership, a recovery journal and a server-side policy for every supported action. Automatic Khie pairing can be reduced separately by publishing the approved relay in a compatible app’s connector configuration. No third-party application is modified by this branch.

The first Phase 5 boundary is now present in the worker. A committed lease can be reset into a fresh devnet, while its prior receipt remains in the lease history. The reset action is session-owned and protected by the same preview origin and authorization checks. Durable shared snapshots and multi-user reset policy remain future work.

## Hosted browser acceptance

The protected Vercel preview at revision `237942f` compiled after correcting the workbench stylesheet path. The previous hosted build log identified that module resolution error. The older local Next process also logged PostgreSQL connection failures after compilation. The isolated preview used a fresh catalog database and the existing authenticated scenario gateway to a scoped temporary worker tunnel.

Chrome at 390 CSS pixels opened the Trial Room, started a session, prepared a devnet, inspected the 123 CKB live cell, reviewed a 61 CKB transfer, executed it on CKB 0.210.0, inspected both live outputs and downloaded its receipt. The browser verified the receipt digest and restored the result after reload. Reset produced genesis `0x4535e23a5e5c78083904a82e2950de950ce4d7e7f56d411880fcf4a716ba7081` from `0x290d225c8d9e72b7b23b0021f2d30f4878529371b3b0593d43737f407ee417c1`. [Downloaded receipt](../evidence/phase4-hosted-ckb-receipt.json)
