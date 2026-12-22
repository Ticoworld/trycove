# Phase 1 browser-first qualification

**Working status:** Awaiting human acceptance. An isolated HTTPS Trial Room completed a funded QuotaCell payment with the official CCC connector. A separate automated run lost the Pudge broadcast acknowledgement and recovered the original result after a receiver reload. The distributed Vercel relay preserves its peer ID. A new CCC pairing can still time out during relay replacement. The funded phone allocation remains available.

This document records browser-first qualification after redesign commit `0d1fb74`.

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
| Khie relay | Official CCC paired with the routed HTTPS relay. Two simultaneous native CCC sessions recovered their own identities after the lab owner connection was stopped. An earlier replacement run had one success and a stream reset during the other session's setup. | Track fresh-pair setup failures across relay replacement |
| Prepared identity | Hosted Trial Room assigned isolated fee wallets and Pockets for the control and interruption runs. The phone allocation remained funded and unassigned. | Concurrent funded browser sessions and expiry exercise |
| Temporary signing policy | The hosted receiver rejected 62 CKB. CCC signed the permitted 61 CKB. After loss of the real Pudge broadcast acknowledgement, QuotaCell recorded an uncertain status and reconciled the original transaction after reload. The test observed one approval and one broadcast. | Physical-browser confirmation |
| QuotaCell Pocket | Pudge confirmed the trial payment, Pocket close, and both fee-wallet and recipient recovery. The closed Pocket retained 134 CKB. | Repeat on a physical phone |
| HTTPS preview | The `codex/phase1-hosted-vercel` branch deployment at `638143c` showed its enrollment code field and rejected an invalid code in the browser. | Complete the [protected phone preview](https://trycove-phase1-preview-git-ae77e5-timothy-chinecherems-projects.vercel.app/trials/rooms/phase1-quotacell-payment) on cellular data |

The [hosting experiment](../experiments/khie-hosting/README.md) links the independently checked Pudge transactions.

The [automated interruption control](../experiments/khie-repro/hosted-payment-interruption.mjs) runs against a separately funded protected room. It forwards `send_transaction` once, saves the chain hash from the upstream acknowledgement, and drops the acknowledgement before it reaches the browser. QuotaCell preserved the uncertain entry across reload, reconciled it to committed and Trycove verified the original 61 CKB receipt. Direct Pudge RPC independently confirmed the transaction. [Interrupted payment](https://pudge.explorer.nervos.org/transaction/0xb3850344efaba6283f6f1f20acb82603592de74aa11e0657ad5bf5a548a6a072)

The interrupted Pocket closed with 134 CKB in its terminal cell. The delegate fee and recipient sweeps committed to their designated recovery outputs. The automated runner used a separate Pocket and did not enroll in the phone preview. [Pocket close](https://pudge.explorer.nervos.org/transaction/0x9cc2f0fe24220f48b02d45d77751c3c817230e5bc7372d73d03d4f1859e1be3c) · [Delegate fee sweep](https://pudge.explorer.nervos.org/transaction/0x7b4736e4efdb3aaf7f1aca85d7339880c1f3958d8331b921a3822780ff7e400b) · [Recipient sweep](https://pudge.explorer.nervos.org/transaction/0x55e367b8ef6175b7e981d22f0288d3dc257b8580fa2dde9fee1734ca08707925)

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

Phase 1 stays open for human acceptance. Preserve the funded phone allocation while browser-based Fiber WASM develops in parallel from the existing OffCKB/Fiber experiments. The phone check is a Phase 1 acceptance gate only.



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

The isolated Vercel relay uses a stable peer ID and a dedicated Neon database
to route live streams to one elected relay owner. Its database and credentials
are separate from managed wallets. Free-tier usage has been measured for
testing. Sustained capacity depends on active connection hours. The upstream
proposal remains in [Khie remote pairing investigation](khie-upstream-proposal.md).
