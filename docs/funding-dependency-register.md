# Funding qualification and dependencies

TC-06 remains deferred. This release covers Pudge testnet funding and device guidance using the existing Netlify, Neon and GitHub Actions services.

| Dependency | Status and next action |
| --- | --- |
| Hosted enrollment | One operator-prepared slot per deployment. Provision a dedicated signer, a pool-scoped database role and the existing protected workflow environment. Configure the public slot and matching worker pool ID and expiry. Owners select a published trial and confirm limits. No signer key is collected by Trycove. |
| Revocation and recovery | An owner can revoke hosted signing. New reservations and broadcasts stop. Committed signed payouts can still reconcile. An unknown signed payout stays locked for operator investigation. Resolve reservations, close the pool, sweep to its saved recovery address, and verify the sweep. Removing slot configuration alone only hides new enrollment. |
| Spending | Reservation totals are capped by the pool budget. The worker checks the signer address, per-tester amount, total allocation, ordinary inputs, change destination and fee limit. The dedicated balance must remain within the budget plus one CKB. Testnet capacity and fees still depend on the application. |
| Scheduled execution | GitHub Actions is configured at minutes 17 and 47. Check for actual `schedule` events on the default branch. Manual dispatch qualifies the worker path only. GitHub may delay or disable scheduled runs. |
| Devices | Viewport hints are approximate. Physical mobile wallet signing and extension compatibility require a real device and wallet. |
| Recovery | Encrypted application-schema backups use the private recovery repository. Keep the private recovery key separately. Managed authentication recovery remains with its provider. |

## Production qualification

On 16 December 2026, migration `0033` was applied to the production Neon branch after an [encrypted backup](https://github.com/Ticoworld/trycove-recovery/actions/runs/49750188109) was downloaded and authenticated. Netlify [production deploy](https://app.netlify.com/sites/trycove/deploys/6b224d104a77f5ee7bb64992) ran commit `24367ac`. TypeScript, the production build and all 183 tests in 46 files passed, including the isolated PostgreSQL cases.

The builder enrolled a dedicated 122 CKB Pudge pool for a published trial and authorized 61 CKB per tester. The scoped role could see only its own pool and could neither insert pools nor change their addresses. A different signer was rejected before writing. A signed-in tester requested 61 CKB. Separate [preparation](https://github.com/Ticoworld/trycove/actions/runs/49755135410), [broadcast](https://github.com/Ticoworld/trycove/actions/runs/49755307233) and [reconciliation](https://github.com/Ticoworld/trycove/actions/runs/49757331372) runs used the same [payout](https://pudge.explorer.nervos.org/transaction/0x306e7be968f2880671ce26b3c7462e10e65f678907f7d443439d3ccc9e8e11ab).

The owner revoked signing while the payout awaited reconciliation. A fresh tester session showed requests closed. The original tester saw the confirmed payout and finished the private receipt. The owner closed the pool and verified the [recovery sweep](https://pudge.explorer.nervos.org/transaction/0x912fdc4c952a598305db8435b0ac68e6542c1a140c3ddbeb131a37e903a16bb6) with zero ordinary CKB remaining. The temporary listing was unpublished and its trial paused. The temporary slot configuration, GitHub credentials, database role and policies were removed. Existing production slots were retained.

The 390-pixel view displayed the desktop guidance. The production browser used one account for both roles, so independent tester behavior remains unverified. Scheduled runs were checked after the 08:47 and 09:17 UTC intervals. None had appeared by 09:21 UTC. The three qualification runs were manual dispatches.
