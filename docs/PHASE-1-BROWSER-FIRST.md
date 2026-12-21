# Phase 1 browser-first qualification

**Working status:** Khie public relay is blocked, but Khie itself is not abandoned. A disposable standards-compatible local relay now pairs two CCC-compatible peers with the aligned libp2p dependency generation. Remote browser qualification and the bounded Pudge transaction remain open.

This document is the current handoff for the browser-first access phase after redesign commit `0d1fb74`. It preserves the product-to-people and product-to-product paths and records evidence states separately.

## Existing implementation

- Khie provider sessions create an isolated CCC JSON-RPC signer per Trial Room session. The relay endpoint and paired peer are held in the session owner and released on unmount. Requests are accepted only from the selected paired peer.
- Prepared identities are assigned to one session and resource, expire independently, and are never returned in a public response. The temporary signer checks Pudge genesis, input ownership, ordinary lock cells, output shape, fee and spend limits before signing.
- Temporary-wallet signing is serialized per resource and has an append-only request journal. A completed request can be replayed by its digest. A second signing request for the same session is rejected.
- Hosted Pudge funding uses a pool-scoped signer, reservation cap, expiry, revocation, signed-payout journal, confirmation checks and a separately recorded recovery sweep.
- QuotaCell prepared Pocket provisioning is a separate application handoff. Trycove sends only bounded, versioned guide data after the receiver acknowledges the exact launch. The receiver must complete its own policy, canonical-state, fund and unresolved-operation checks before acknowledgement.
- Trial sessions are cookie-bound and version-pinned. Browser reload and resume reuse the same session and assignment. Expired assignments remain bound until an explicit reset.

## Verified capability and limits

| Area | Current state | Acceptance still required |
| --- | --- | --- |
| Khie relay reproduction | Implemented locally from pinned CCC/libp2p dependencies | Pair with the official CCC application in an isolated HTTPS preview and retain the peer, request and disconnect evidence |
| Prepared identity | Implemented with assignment and expiry checks | Independent browser run with two concurrent sessions, reload, interrupted connection and expiry |
| Temporary signing policy | Unit-tested and enforced at the route boundary | Real Pudge transaction through the intended application flow, with the signed request and chain receipt retained |
| Pudge funding | Production payout, cap, revocation and recovery evidence exists in the funding register | Repeat the browser-first journey with the current release and independently inspect the transaction and recovery sweep |
| QuotaCell Pocket | Prepared provisioning and receiver checks exist. Earlier hosted receipt is owner-reported for the application payment | Deploy the corrected receiver, complete the same-session walkthrough and independently verify the application state and transaction |
| Physical phone | Responsive layouts and device guidance exist | Human test on a physical handset, recording browser, OS, wallet and transaction evidence |
| HTTPS preview | Existing isolated Netlify previews are documented | Run the complete journey on the current commit and record the preview URL and exact deployment revision |

A build, unit suite, deployment, observer result or owner report cannot close these rows by itself. The acceptance record must distinguish source claims, implementation, independent chain checks, human actions and adoption.

## Runtime acceptance run

Use a fresh isolated HTTPS preview and a disposable database branch. Keep two tester sessions in separate browser profiles.

1. Open the published Trial Room on phone profile A and profile B. Confirm each receives a different session and prepared resource.
2. Start Khie pairing from each session and pair the official CCC application. Record the peer IDs and endpoint origin. Confirm a request from the other peer is rejected.
3. Open the prepared QuotaCell handoff. Confirm the receiver does not report access until its Pocket, policy, canonical checkpoint, funds and unresolved-operation checks finish.
4. Submit one approved Pudge action. Retain the Trycove request receipt, application receipt and Pudge transaction hash. Inspect the transaction independently through Pudge RPC or Explorer.
5. Refresh the application tab, resume the same Trycove session and confirm no second identity or transaction is created.
6. Interrupt the receiver and relay, then resume. Confirm bounded recovery and no duplicate signing request.
7. Let a session expire. Confirm the old cookie and handoff cannot reopen it, while the other session remains usable.
8. Revoke the funding pool, resolve any pending journal entry, close it and inspect the recovery sweep to the saved recovery address.
9. Repeat the journey on a physical phone. Record device and browser details and mark every step as completed, failed, skipped or stuck.

Phase 1 passes only when the rows above have current evidence from this run and the physical-device check. Phase 2 is browser-based Fiber WASM, starting from the existing qualified OffCKB/Fiber experiments after that gate.



## Managed QuotaCell Trial Room

The managed pack is opt-in through `TRYCOVE_MANAGED_QUOTA_CELL_PACK`. The room
allocates a verified Pocket and isolated fee wallet from its inventory. Wallet
requests stay under the private session path, so the session cookie reaches the
signing route without broadening its scope. Browser access is limited to the
assigned Pocket, approved recipient, and one 61 CKB payment. The result check
verifies the saved transaction against Pudge.

The operator runs `pnpm exec tsx experiments/khie-repro/maintain-room-pockets.ts`
on the existing provisioning host. Set the managed wallet encryption key,
the dedicated owner wallet, the existing PostgreSQL connection, the inventory
target, and the lifetime terminal capacity budget. The worker first resumes
incomplete setups, then recovers finished or expired allocations, and finally
replenishes below the configured target. The isolated PGlite preview uses the
same provisioner directly with `--register` and `--recover-only`. Keep its wallet
journals and keys outside the checkout.

Each new Pocket reserves 134 CKB against the lifetime budget before genesis.
An active Pocket needs 600 CKB for the policy, 134 CKB for its fund, a separate
62 CKB delegate fee cell, and fees and ordinary change. Closing releases 466 CKB
of policy capacity and returns the protected balance, while 134 CKB remains in
the terminal policy. A terminal Pocket cannot reopen. The deployed admin
operation can increase counters and reactivate existing delegates, but preserves
the delegate keys and payout locks. Reusing it would share an identity across
testers, so managed Pocket assignments are single use.

The relay can hold a stable peer ID with `TRYCOVE_KHIE_RELAY_KEY_FILE` and
advertise the configured public WSS hostname through
`TRYCOVE_KHIE_RELAY_PUBLIC_HOST`. Keep this process separate from the wallet
worker. A Cloudflare Quick Tunnel is suitable for acceptance runs. An
always-on host and a stable hostname are still needed for reliable public
operation. The upstream proposal remains in [Khie remote pairing investigation](khie-upstream-proposal.md).
