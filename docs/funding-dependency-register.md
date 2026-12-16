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

Production qualification results and any remaining blockers are recorded below as they are observed.
