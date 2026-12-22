# Phase 3 hosted prepared access

## Verified visitor journey

The acceptance run used a protected Trycove HTTPS preview at `4a89b02` on `codex/phase3-hosted-acceptance`, an isolated PostgreSQL database, and the independently hosted CCC App. A Trycove organizer authorized and published the trial, then registered a disposable funded wallet for its published version. The CCC team’s participation was not established. [CCC App](https://app.ckbccc.com/) · [Trycove acceptance room](https://trycove-phase1-preview-cjmmfj487-timothy-chinecherems-projects.vercel.app/trials/rooms/phase3-ccc-transfer)

1. A guest selected **CCC App** from Trycove’s trial catalog and clicked **Start**. The room immediately showed the assigned 123 CKB wallet. A separate browser context could not read the wallet through the session URL or its address API.
2. **Open CCC App** opened the official app in a separate tab. In CCC, the visitor opened **Transfer**, then **Connect wallet → Khie**. Under **Advanced settings**, the visitor connected to the established Trycove relay, waited for CCC’s reservation, and pasted the room’s pairing code. CCC connected to the prepared Pudge signer without a wallet extension, key import, or faucet interaction.
3. The visitor entered the room’s recipient and 61 CKB in CCC and approved one signing request in Trycove. The signing journal held one completed request. **Verify your prepared payment** resolved the transaction directly from that session’s journal and checked the committed recipient and amount through Pudge RPC.
4. The operator advanced expiry on that single allocation. The address and signing endpoints both returned HTTP 403. After reload, the visitor verified the same payment and used the normal **It worked → Check my answers → Finish trial** controls to complete the private trial.
5. The operator swept the two disposable outputs back to the dedicated test pool. A separate Pudge RPC confirmed the payment and the sweep at 13 and six confirmations respectively. Both disposable addresses had zero ordinary spendable capacity afterward. The trial was paused after the allocated wallet was recovered.

| Transaction | Pudge block | Fee in shannons |
| --- | ---: | ---: |
| [123 CKB funding](https://pudge.explorer.nervos.org/transaction/0x7b546cac3f64181538e19afd5d22ded7ca0384a468d5fe77f4f951a9b8125c18) | 23,472,442 | 464 |
| [61 CKB CCC transfer](https://pudge.explorer.nervos.org/transaction/0xddd8f9de4ba41aa44b6f05ed584888f7586e8922d9d404000e1bb28ef6acfde2) | 23,472,548 | 9,280 |
| [122.99989720 CKB recovery](https://pudge.explorer.nervos.org/transaction/0x1ceea14c8827e58543431e9fc95c539914d1e43ee8fbdd151346251c132abebc) | 23,472,555 | 1,000 |

Total testnet fees were 10,744 shannons. Allocation was automatic from prepared inventory. Funding that inventory and recovering the disposable outputs were operator actions. The run covered desktop Chromium and homepage checks at 390 and 1440 CSS pixels. A physical-phone run is still outstanding.

## Builder integration

- **Existing Khie-compatible app.** Register its exact public HTTPS launch URL, a Pudge transfer target, and a bounded temporary identity. The visitor still connects through the app’s Khie UI. No CCC source change or app receiver was needed for the transfer. A builder can eliminate the relay settings step by shipping the approved relay as the connector default. [CCC wallet connector configuration](https://docs.ckbccc.com/en/docs/guides/connect-wallets)
- **App-specific state or automatic return.** Register the app’s exact origin and agree on the test-state lifecycle with the builder. The app implements the existing readiness and provision calls with durable idempotency, redeems the single-use handoff, acknowledges readiness in the browser, and expires or recovers its state. Define how the result is verified for that app. The ordinary CKB transfer checker verifies only its configured output and the session’s completed signature. The hosted CCC run does not exercise this app receiver contract. [Prepared app contract](PG04B.md) · [Builder onboarding](private-scenario-builder-onboarding.md)

## Integration plan

1. Start the integration review from current `main` and keep the homepage route, `app/home`, chart and count sources, and shared layout styles from that revision. The acceptance branch was compared with `34b6969`; those paths matched. Recheck desktop and mobile and compare the rendered counts with the published catalog while reviewing the Trial Room changes.
2. Review the Phase 1 signer and relay changes and the Phase 2 managed Fiber changes in separate groups before enabling Phase 3. Validate migrations and server-role access in an isolated database. The room transaction takes row locks on the pack and version and requires policies that permit those locks for the scoped server role. Give each protected preview its own database and public-data cache namespace.
3. Review Phase 3 as opt-in room configuration. Re-run the hosted browser journey with a fresh bounded wallet, including expiry, depleted inventory and failed or repeated signing. Use an operator-owned test pool and record funding, fee and return amounts. Define stock replenishment and recovery ownership before opening routine enrollment.
4. For the next acceptance case, work with a participating builder whose app holds its own test state. Qualify its hosted receiver and result verification separately. Keep production deployment subject to a separate review.
