# CrowdCell campaign trial

The room definition is `crowdcell-campaign-creation`. Create the draft with `crowdCellCampaignDraft()` using organizer attribution. The draft defaults to unavailable. The public opening requires a matching dedicated Pudge pool and an explicitly enabled prepared-wallet profile.

## Campaign funding and ownership

CrowdCell puts 65 fixed bytes before its metadata. Title and description use two-byte UTF-8 length prefixes. The category uses one byte. The app calculates the campaign deposit as `ceil((170 + data bytes) × 1.2)` CKB. The pilot allows 48 title bytes and 72 description bytes, with no Vellum identity. At 190 total bytes, the deposit is 432 CKB. The 494 CKB wallet also covers an ordinary change output and up to 0.01 CKB in network fees. The funding goal is a threshold for subsequent pledges.

Trycove accepts a single Pudge campaign creation from ordinary cells owned by the assigned signer. It checks the deployed scripts, the initial campaign state, owner, deadline, metadata, capacity, Type ID and change. The browser sends the signed transaction through CrowdCell. The private Trycove room checks its hash against Pudge and links the initial output after six confirmations. CrowdCell's indexer may take longer to show the page.

Creation records the campaign creator's lock hash. After verified creation, maintenance can sweep only the original ordinary change output. A split sweep leaves 62 CKB with the creator and requires a valid ordinary output of at least 61 CKB for the return. Smaller change stays with the creator. The journal distinguishes the campaign deposit, retained ordinary capacity, returned ordinary capacity and fees. The pool's outstanding ceiling counts each anonymous allocation in full until a return confirms, then only the part that did not come back.

After reconciliation, the private room offers a download of the dedicated Pudge creator key. Save it before the 60-day Trycove session expires. Import it into a compatible Pudge wallet to reconnect to CrowdCell for later management. CrowdCell permits finalization after the deadline. A fee-paying ordinary input may be needed. Pledge release and refund depend on the campaign outcome and require the applicable authorization. The creator can destroy a settled campaign after the deadline plus 1,944,000 blocks to reclaim its capacity, less fees. Trycove's creation wallet authorizes one creation. Later management uses the exported wallet.

- [Pinned CrowdCell creation flow](https://github.com/alesfer001/CrowdCell/blob/8034d12a4bc369f14f3cf5fbb4fc514a320f4ce2/off-chain/frontend/src/app/campaigns/new/page.tsx)
- [Pinned CrowdCell lifecycle transactions](https://github.com/alesfer001/CrowdCell/blob/8034d12a4bc369f14f3cf5fbb4fc514a320f4ce2/off-chain/frontend/src/lib/campaignActions.ts)
- [Pinned Pudge deployments](https://github.com/alesfer001/CrowdCell/blob/8034d12a4bc369f14f3cf5fbb4fc514a320f4ce2/deployment/deployed-contracts-testnet.json)

## Onboard another compatible CCC app

1. Verify the app's live Khie connector and Pudge deployment. Capture the actual transaction shape, fee and change behavior and who controls each output after the transaction.
2. Write a trial draft and a server-side transaction policy for the app's intended operation. Test the allowed output and rejection cases, including wrong owner, destination and network. Add a policy-specific receipt and a recovery rule for any capacity the operation locks.
3. Create a dedicated pool with an explicit daily and outstanding funding budget, an expiry and an allocation matching the policy. Configure the room under `TRYCOVE_FUNDED_KHIE_PACKS` with `room|pool UUID|exact origin|admission mode|policy|concurrency`. The existing three-field form preserves the account-bound CCC transfer profile. Anonymous access requires a policy with durable approvals and lifecycle handling. Configure the trusted-IP throttle and run payout and recovery for the dedicated pool, hosted or with the workers.
4. Test account-free entry, explicit approvals, tab reload, one confirmed Pudge action, isolation and recovery in a preview before switching the public room to available. Keep evidence of the exact path used.

Unmodified apps use the standard Khie connector. Developers who support the embedded first-party flow can use the [Trycove receiver integration](trycove-receiver.md).

## Session page

The session opens on one action: open CrowdCell, copy its Khie code, paste it and connect. The page then follows the saved wallet state (connected, requested, approved, signed, on Pudge, confirmed). Connection and campaign requests are pinned at the top and survive a reload. Feedback appears only after the campaign confirms.

Signing checks Pudge before it takes the wallet lock and retries transient network errors, because Khie treats one provider error as final. If the app never sends an approved campaign, the session signs and submits the same transaction from its journal. The campaign's hash is fixed at approval, so a retry cannot create a second campaign.

An open session also moves its own payout and leftover sweep forward. It can act only on its own allocation, within the pool's caps.

## Hosted maintenance

`netlify/functions/maintain-trial-pools.mts` runs at minutes 5 and 35 on Netlify and calls `POST /api/operations/maintain`. The endpoint requires `Authorization: Bearer <TRYCOVE_MAINTENANCE_SECRET>` and answers 404 without it. For each recoverable room it advances every waiting payout, resumes approved campaigns, sweeps finished or expired wallets and records the pool heartbeat. Anonymous admissions close when that heartbeat is missing or more than 70 minutes old.

`TRYCOVE_HOSTED_POOL_SIGNERS` holds `pool UUID|signer key` for each pool the host may pay from. This is an approved exception to keeping signer keys outside hosted configuration (28 December 2026). Use it only for a dedicated, capped testnet pool, stored as a production-only secret. The caps are enforced by Trycove's server, not by the chain, so a leaked key exposes the whole pool balance. Without the key, the host still sweeps wallets back but does not pay new ones or refresh the heartbeat.

The first hosted production run completed on 28 December 2026 at 11:05:32 UTC. It refreshed the heartbeat and recorded the return of 493.999 CKB from an expired session, 15 minutes after the workstation task had last run.

GitHub Actions was not used for this schedule because its cron runs arrived three to seven hours apart, too far apart for a 70-minute heartbeat. QuotaCell and CCC maintenance still run from the owner's workstation, which no longer runs CrowdCell steps.

## Capacity

The pool admits up to 5 sessions at once and 25 a UTC day (12,350 CKB), with one start per connection every 10 minutes. A tester can end an unused trial early, which frees its place at once and lets recovery sweep the test CKB; this is refused once a payment is approved, and it does not reset the 10-minute turn or a funded session's share of the daily count. A refused start does not use that turn; a connection may try 20 times a minute. The same 12,350 CKB also caps what is outstanding. A completed campaign leaves about 406 CKB in its deposit and creator wallet for good, so roughly 30 completed campaigns fill that cap whatever the day. An abandoned session returns almost everything.

Payouts confirm side by side. Each is prepared under the pool lock from cells that no other signed payout spends, preferring the smallest cell that covers 494 CKB plus change. Up to four smaller cells are folded into the change, because the pool must stay under 100 live cells. Keep ready cells of about 556 CKB. Migration `0044` allows parallel signed payouts for anonymous sessions only, so account-bound pools still send one at a time.

Payouts stop if the pool holds more than its cap plus 62 CKB. Claim faucet funds to the refill wallet and send the pool only what it needs.

On 28 December 2026 five local sessions requested real Pudge payouts together. All five confirmed after 86 seconds from eight distinct cells, and a sixth session was refused.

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

## Session page qualification, 28 December 2026

Two local sessions used the new page with the live CrowdCell app, Khie over the public relay and Pudge. In the first, the page was reloaded while the campaign approval was pending. The approval stayed pinned, and the room submitted the approved transaction itself in about four seconds. In the second, with no reload, CrowdCell received the signature and submitted the transaction itself. Trycove reported it on Pudge about nine seconds after approval. Each campaign holds 344 CKB, 62 CKB stayed with the creator and 87.999 CKB returned to the pool automatically.

- First: [campaign transaction](https://pudge.explorer.nervos.org/transaction/0xe65f6f6dcf5e548ca835808bae60d358cf92e4b120017477cb2f2e7b00ea6468) and [return](https://pudge.explorer.nervos.org/transaction/0x735fefd57505eadbabedc7386edf724053cbc4b2d48f40b2ae762ba1065aaaea)
- Second: [campaign transaction](https://pudge.explorer.nervos.org/transaction/0x259dd96eeee7f8205b18e4897cf94a1a5d84d73d5fec9d3a8178c077f423ee6a) and [return](https://pudge.explorer.nervos.org/transaction/0x6d979851c24bfc99f295b18cafe48a0b9a3069b5dfeef4d4e17fdb23a2dd5428)

One anonymous session then ran on production (`trycove.netlify.app`) in a fresh desktop browser, with screenshots at 1280×720 and 375×667. Netlify paid the wallet from the pool. The page was reloaded while the approval was pending, and the campaign reached six confirmations about 42 seconds after approval. The leftover returned without operator action and the creator key downloaded. No physical phone was tested.

- Production: [campaign](https://crowdcell.vercel.app/campaigns/0xd671b83833cc34f472b39c7a3aa2aca5b081f2b674650de3f65fbcd4d4189710_0), [campaign transaction](https://pudge.explorer.nervos.org/transaction/0xd671b83833cc34f472b39c7a3aa2aca5b081f2b674650de3f65fbcd4d4189710) and [return](https://pudge.explorer.nervos.org/transaction/0x8658454f8fc0a53d4c92948dee36241cc09362b240346cb873129b9969171b84)

A second production session ran after the capacity change and font fix, without a reload. CrowdCell submitted the campaign itself, it reached six confirmations about 80 seconds after approval, and 87.999 CKB returned automatically. A second start from the same connection was refused.

- After the capacity change: [campaign](https://crowdcell.vercel.app/campaigns/0x577af15d3636634a358d524e4287c3d9578b38d2f9bb17f56d424e3567530d63_0), [campaign transaction](https://pudge.explorer.nervos.org/transaction/0x577af15d3636634a358d524e4287c3d9578b38d2f9bb17f56d424e3567530d63) and [return](https://pudge.explorer.nervos.org/transaction/0x32e349fe356290b5f648be2e021d1e9323c803e674d5f24a67d6ab164fb89a5c)

## Feedback

Pressing "Send to CrowdCell" saves the answer and delivers it to the product's owner in one step, finished or not. A
session keeps one live report, so sending again updates it. Only notes the tester pressed Send on are included. The owner
reads it in their product workspace or through its unlisted link, and organizers see all of them at `/organizer/feedback`.
The tester can take it back. The public reports page still needs its own separate consent.
