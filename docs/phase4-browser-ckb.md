# Phase 4 browser-based CKB experimentation

## Capability audit

Trycove already contains three relevant building blocks. The guided Trial Room provides session cookies, versioned definitions, private receipts and expiry. The private scenario worker already creates isolated CKB devnets, prepared identities, baseline and replay transactions, and content-addressed comparison receipts. The browser Fiber implementation provides session-scoped browser identities, durable payment journals, managed funding and recovery. The new workbench reuses the private scenario worker and CCC transaction model instead of creating a second chain or a browser-side node.

CCC already provides the browser SDK, connector, code-first Playground, transaction construction, cell lookup and rendering. OffCKB remains the supported developer environment for a full local Devnet and debugger. The official CCC Playground is the right place for arbitrary SDK experiments. Trycove’s workbench is deliberately bounded to a reviewed ordinary-cell transfer and its reproducible receipt. [CCC Playground](https://live.ckbccc.com) · [CCC Playground guide](https://docs.ckbccc.com/en/docs/guides/playground) · [OffCKB](https://github.com/ckb-devrel/offckb)

## Implemented Phase 4 foundation

An opt-in Trial Room link opens **CKB workbench**. A private worker lease prepares a fresh devnet with a 123 CKB ordinary cell and two isolated identities. The browser can inspect the live input, select a bounded amount and destination, review the transaction hash, execute it, observe the consumed input and live outputs, and download a receipt containing the genesis, locks, capacities, canonical commit and SHA-256 digest. The worker uses a per-session owner token and deletes the devnet when the lease expires. It never accepts user code or a private key.

The worker was exercised locally with the installed OffCKB CKB binary. Preparation completed over the local worker and produced a fresh genesis, a 123 CKB live input, and a deterministic 61 CKB draft with 61.9999 CKB change. The execution attempt exposed a real compatibility issue in the local CKB 0.208.0 runtime, where the installed CCC dependency asks for `NervosDao` script information during signing. The existing scenario qualification is pinned to CKB 0.210.0 and remains the reference runtime. The workbench does not claim a committed receipt until that pinned runtime is available. This is an explicit runtime blocker, not a passing-test claim.

## Next runtime gate

Run the worker with the existing pinned CKB 0.210.0 binary, then qualify prepare, cell inspection, draft, commit, receipt download, reload, expiry and two concurrent owners. Add the resulting receipt to `evidence/` and bind it to a Trial Room session. Keep the Cloudflare Quick Tunnel disposable for development only. Cloudflare documents that its hostname changes each run, has no uptime guarantee, and is intended for testing rather than production. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

Phase 5 can build on the worker’s lease and receipt boundaries. Shared environments need durable reset snapshots, a capacity budget, per-session ownership, a recovery journal and a server-side policy for every supported action. Automatic Khie pairing can be reduced separately by publishing the approved relay in a compatible app’s connector configuration. No third-party application is modified by this branch.
