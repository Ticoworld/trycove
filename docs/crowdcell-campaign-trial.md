# CrowdCell campaign trial

The room definition is `crowdcell-campaign-creation`. Create the draft with `crowdCellCampaignDraft()` using organizer attribution. The draft defaults to unavailable. The public opening requires a matching dedicated Pudge pool and an explicitly enabled prepared-wallet profile.

## Campaign funding and ownership

CrowdCell puts 65 fixed bytes before its metadata. Title and description use two-byte UTF-8 length prefixes. The category uses one byte. The app calculates the campaign deposit as `ceil((170 + data bytes) × 1.2)` CKB. The pilot allows 48 title bytes and 72 description bytes, with no Vellum identity. At 190 total bytes, the deposit is 432 CKB. The 494 CKB wallet also covers an ordinary change output and up to 0.01 CKB in network fees. The funding goal is a threshold for subsequent pledges.

Trycove accepts a single Pudge campaign creation from ordinary cells owned by the assigned signer. It checks the deployed scripts, the initial campaign state, owner, deadline, metadata, capacity, Type ID and change. The browser sends the signed transaction through CrowdCell. The private Trycove room checks its hash against Pudge and links the initial output after six confirmations. CrowdCell's indexer may take longer to show the page.

Creation records the campaign creator's lock hash. After verified creation, maintenance can sweep only the original ordinary change output. A split sweep leaves 62 CKB with the creator and requires a valid ordinary output of at least 61 CKB for the return. Smaller change stays with the creator. The journal distinguishes the campaign deposit, retained ordinary capacity, returned ordinary capacity and fees. The full anonymous allocation remains charged against the pool's outstanding ceiling.

After reconciliation, the private room offers a download of the dedicated Pudge creator key. Save it before the 60-day Trycove session expires. Import it into a compatible Pudge wallet to reconnect to CrowdCell for later management. CrowdCell permits finalization after the deadline. A fee-paying ordinary input may be needed. Pledge release and refund depend on the campaign outcome and require the applicable authorization. The creator can destroy a settled campaign after the deadline plus 1,944,000 blocks to reclaim its capacity, less fees. Trycove's creation wallet authorizes one creation. Later management uses the exported wallet.

- [Pinned CrowdCell creation flow](https://github.com/alesfer001/CrowdCell/blob/8034d12a4bc369f14f3cf5fbb4fc514a320f4ce2/off-chain/frontend/src/app/campaigns/new/page.tsx)
- [Pinned CrowdCell lifecycle transactions](https://github.com/alesfer001/CrowdCell/blob/8034d12a4bc369f14f3cf5fbb4fc514a320f4ce2/off-chain/frontend/src/lib/campaignActions.ts)
- [Pinned Pudge deployments](https://github.com/alesfer001/CrowdCell/blob/8034d12a4bc369f14f3cf5fbb4fc514a320f4ce2/deployment/deployed-contracts-testnet.json)

## Onboard another compatible CCC app

1. Verify the app's live Khie connector and Pudge deployment. Capture the actual transaction shape, fee and change behavior and who controls each output after the transaction.
2. Write a trial draft and a server-side transaction policy for the app's intended operation. Test the allowed output and rejection cases, including wrong owner, destination and network. Add a policy-specific receipt and a recovery rule for any capacity the operation locks.
3. Create a dedicated pool with an explicit daily and outstanding funding budget, an expiry and an allocation matching the policy. Configure the room under `TRYCOVE_FUNDED_KHIE_PACKS` with `room|pool UUID|exact origin|admission mode|policy|concurrency`. The existing three-field form preserves the account-bound CCC transfer profile. Anonymous access requires a policy with durable approvals and lifecycle handling. Configure the trusted-IP throttle and run the payout and recovery workers against the dedicated pool.
4. Test account-free entry, explicit approvals, tab reload, one confirmed Pudge action, isolation and recovery in a preview before switching the public room to available. Keep evidence of the exact path used.

Unmodified apps use the standard Khie connector. Developers who support the embedded first-party flow can use the [Trycove receiver integration](trycove-receiver.md).

If connecting from CrowdCell stalls, copy CrowdCell's own Khie application code. In the Trycove session, paste it into **Application pairing code**, choose **Pair from Trycove**, and review the connection request. This uses Khie's existing pairing protocol from the other direction.

## Maintenance release checks

The free GitHub Actions Playground operations workflow already runs on the default branch. The deployed workflow has observer and payout steps. The wallet recovery step is present in the working checkout, and the hosted environment still needs a scoped recovery database credential and private vault access. Keep the Windows task active until the hosted workflow reconciles and verifies a real recovery with the workstation offline.

For the CrowdCell pool, run recovery with `TRYCOVE_RECOVERY_POOL_ID` set to its UUID. A healthy run verifies Pudge and records a pool-specific heartbeat. Anonymous admissions close if that heartbeat is missing, more than 70 minutes old, or cleared by a failed run. Existing sessions and receipts do not depend on the heartbeat.

Keep the campaign room unavailable until a hosted funded run verifies the unmodified frontend, a reloaded receipt, the creator wallet handover and change sweep. Automatic capped replenishment from the owner wallet remains a separate maintenance prerequisite for continued availability.

## Isolated qualification

The local Next.js trial used an isolated PostgreSQL instance and a dedicated Pudge pool. The room admitted an anonymous mobile-viewport browser, funded one 494 CKB wallet, restored the exact pending approval after reload, and denied a separate browser read and backup access. Repeating the approved signing request returned the same signed bytes. The unmodified CrowdCell frontend connected to a disposable read-only wallet in a separate test. The funded browser attempts timed out during relay reservation or before the connection request reached the room.

The real campaign used the isolated test driver's transaction builder, the local Trycove approval screens and signing policy, and Pudge submission. CrowdCell served the campaign page metadata after indexing. Both the campaign and change sweep were committed. The backup key derived the creator lock recorded in the confirmed campaign and the sweep left 62 CKB with that creator. This qualification covers the local signing, receipt and recovery implementation.

| Pudge accounting | CKB |
| --- | ---: |
| Wallet funding | 494 |
| Committed to campaign | 340 |
| Returned to pool | 91.99899281 |
| Retained for creator | 62 |
| Creation fee | 0.00000719 |
| Recovery fee | 0.001 |

- [CrowdCell campaign](https://crowdcell.vercel.app/campaigns/0xb464a579150a808b8c1144c82b182c6ec3e7002a82f8fb1d223bdeeb7a07aa0d_0)
- [Pudge campaign transaction](https://pudge.explorer.nervos.org/transaction/0xb464a579150a808b8c1144c82b182c6ec3e7002a82f8fb1d223bdeeb7a07aa0d)
- [Pudge campaign change sweep](https://pudge.explorer.nervos.org/transaction/0xf57743c7bb279e1b36471173ae72b1df71606143db3d3c2594e61ae831d39056)

## Unmodified frontend qualification

The live CrowdCell form connected to the funded Trycove wallet through Khie and built the campaign using its live indexer tip. Trycove received the exact campaign request over Khie and recorded explicit approval. When the original browser request stalled after approval, the private room submitted the same approved transaction from its journal. Pudge confirmed it, Trycove showed the receipt after reload, and CrowdCell served the indexed campaign page.

The campaign committed 339 CKB. Recovery returned 92.99899282 CKB to the pool and kept 62 CKB with the creator. Creation cost 0.00000718 CKB and recovery cost 0.001 CKB.

- [CrowdCell campaign](https://crowdcell.vercel.app/campaigns/0xd272da1a6d2b8db47e9efb82e0be01c95723c88958e6b3d2210da9d3e072ade7_0)
- [Campaign transaction](https://pudge.explorer.nervos.org/transaction/0xd272da1a6d2b8db47e9efb82e0be01c95723c88958e6b3d2210da9d3e072ade7)
- [Campaign change sweep](https://pudge.explorer.nervos.org/transaction/0xb64f2e190fd4838041aeb4e91de1a90dbbec32a9512b87cbcb7fd8bf429f1776)
