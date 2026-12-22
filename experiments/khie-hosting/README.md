# Native WebSocket relay experiment

This isolated experiment runs the existing libp2p relay stack behind a provider's HTTP upgrade. The WebSocket adapter forwards binary traffic only to its own loopback relay. The deployment has no application database, funded wallet, or signing keys. Its separate Ed25519 relay identity is supplied through server-side environment settings.

## Cross-instance experiment

An isolated Postgres database delivers ordered opaque frame chunks to one active libp2p owner. A session advisory lock elects that owner. The stock relay holds its normal reservations and live connections in memory. Alternate ingress instances forward live bytes through direct TLS-verified `LISTEN`/`NOTIFY` sessions. The database stores no frames or wallet state. The lab closes streams when the owner session is lost.

| Check | Observed result |
| --- | --- |
| Process-local baseline | With one authenticated peer ID across two processes, the provider reserved on one process and a connector routed to the other received `NO_RESERVATION`. |
| Live routing | Two distinct Vercel ingresses exchanged bytes with the elected owner while only the owner held reservations. Service logs recorded instance UUID, route role and connection ordinal. |
| Official browser | The unmodified CCC browser displayed the disposable provider's exact address after preconnecting through its built-in relay settings. The first attempt without preconnection timed out. |
| Simultaneous users and renewal | Two independent native CCC sessions returned their separate identities and answered fresh RPCs at 90, 180, 270 and 315 seconds in the same run. A concurrent run before preconnection had one success and one duplicate request ID error. |
| Owner replacement | Redeployment changed the Vercel instance UUID and kept the relay peer ID. The first redeploy and owner-session cut rebuilt the reservations, but the existing pairing's next RPC returned `Request ID already exists`. A repeat of the same interruption returned the correct identity from the existing pairing at 90 seconds. The optional read-only retry was enabled and did not fire. A separate owner-session cut without redeploy also passed. |
| Funded Trial Room | The isolated HTTPS room automatically assigned a fresh Pocket. QuotaCell rejected 62 CKB. The official CCC connector signed the permitted 61 CKB using the existing protected Trycove signer. Trycove independently matched the receipt at six confirmations. |

Funded testnet evidence:

- [61 CKB payment](https://pudge.explorer.nervos.org/transaction/0x3ffce906cf51e42c1e3e0bd6006e354d50251e673626b0225b3871fd7681bc5a)
- [Pocket close](https://pudge.explorer.nervos.org/transaction/0x54647250f1fecba5276c54cc79997516d222553649c8be895840b441279d183a)
- [Delegate fee-cell recovery](https://pudge.explorer.nervos.org/transaction/0xaf1e99eae425e076802a1b889c6d87e5fff41889745f7d7a851500cb489f36bb)
- [Recipient recovery](https://pudge.explorer.nervos.org/transaction/0x2fa795fb5d891e4d7a4f3faed935fee55f94630070013418226f9145346f37eb)

The Pocket retained 134 CKB in its terminal cell. The QuotaCell preview used the official connector's deployment-specific relay option from commit `774075f`.

### Request recovery follow-up

Trycove commit `638143c` preserves structured CCC errors across the CommonJS and ESM entry points and commits the signing result with its reservation. The old mixed-entry-point service emitted `-32603` when the provider raised `-32005`. Two hosted split-ingress sessions independently recovered deliberately dropped identity replies through the original request ID and `get_result`. The local signing regression dropped a signed response and checked that the recovered result used one authorization and one signing operation.

In a real owner-session interruption, both existing native CCC pairings read their own identities 90 and 100 seconds after pairing without the optional read-only retry firing. In a repeat, redeploying the primary ingress changed its instance UUID and preserved the relay peer ID. The existing pairings returned their own identities at 90, 180 and 185 seconds after two owner-session cuts. An earlier run during redeployment had one pairing recover and one fresh pairing fail with an end-to-end Noise stream reset. Another single fresh run returned a timeout. After the final replacement, a new session logged successful provider reservation, connector authentication, pairing and app authorization in 23 seconds. Funded payment interruption in the hosted browser remains open.

The newer Vercel meter snapshots totaled 156 invocations, 53 seconds of active CPU and 2.45 GB-hours of provisioned memory across both lab projects. They include probes and multiple runs. The shared Neon preview project reported 1,552 compute-unit seconds (0.431 CU-hours), 6,112 active seconds and 5,698,895 bytes of transfer. Neon Free did not expose a branch billing breakdown. The isolated relay database was about 7.79 MB and used a 0.25 CU endpoint. The rotated test branch owner credential is separate from the Vercel relay credential. Both relay projects use an encrypted environment value scoped to an unprivileged role on the test database, with client-verified TLS.

The primary Vercel usage meter showed 89 function invocations, 21 seconds of active CPU and 1.00 GB-hour of provisioned memory. The alternate ingress showed 13 invocations, 9 seconds of CPU and 0.46 GB-hours. The combined snapshots include baseline tests and probes. Hobby includes 4 CPU-hours and 360 GB-hours a month. Two continuously active 2.05 GB instances would consume that memory allowance in about 88 hours. Neon metering was still reporting project-level totals without a reliable test-only delta. The relay branch ran at 0.25 CU on the existing Free project, where 100 CU-hours cover up to 400 hours at that allocation before other branch usage.

To reproduce the forced split, configure two test deployments with the same dedicated relay identity, primary advertised hostname and `KHIE_LAB_BRIDGE_DATABASE`. Use the direct `verify-full` endpoint for the dedicated `khie_relay_lab` database. Set `TRYCOVE_KHIE_LAB_CONNECTOR_INGRESS` to the second public multiaddr with the same peer ID. The controls use the second ingress before pairing. The optional read-only retry flag `TRYCOVE_KHIE_LAB_RETRY_IDENTITY=1` issues a fresh identity request after an interruption.

## Single-instance experiment

### Hosted observations

| Check | Observed result |
| --- | --- |
| Netlify Server | Server bundled successfully. Deploy `6b2a509815a0e1f36035cb79` returned HTTP 422 with “Netlify Server is only available on credit-based plans”. The existing workspace reports `credit_features: false`. |
| Vercel WebSocket and identity | Native libp2p dial established an authenticated direct connection. Identify advertised the lab's public WSS hostname. The pinned peer ID survived deployment and instance replacement. |
| CCC browser | The unmodified application at `app.ckbccc.com` paired with the disposable provider and displayed the same testnet address. The provider independently recorded its paired event. |
| Concurrent sessions | Two concurrent native CCC JSON-RPC clients verified their separate wallet identities in about 21 seconds on one run with a longer experimental dial timeout. Other two-session runs returned `NO_RESERVATION`, including after the Cape Town deployment. |
| Connection renewal | An authenticated socket closed after 304 seconds. In a separate single-session run the same native pairing answered fresh identity requests at 90, 180, 270 and 315 seconds. The same Vercel instance counted one more accepted socket between the 270- and 315-second observations. |
| Instance replacement | A fresh pairing succeeded after replacement with the same relay peer ID. Automatic recovery of an already-paired session across instance replacement remains unqualified. |
| Usage | Project Usage showed 53 function invocations, 8 seconds of active CPU and 0.26 GB-hours of provisioned memory at capture. Observability separately showed average memory usage of 229 MB against about 2.05 GB allocated. These figures include deployment probes and failed attempts. |

Vercel documents that independent sockets may reach separate instances. The relay's circuit reservations and destination streams are process-local. The shared peer ID is insufficient to recover those streams. The observed `NO_RESERVATION` is consistent with the routing model. Individual sockets were not traced to particular instances in those failed runs.

The Vercel lab is available for controlled testing at `trycove-khie-vercel-lab.vercel.app`. It has not been wired into the funded Trial Room.

The measured Vercel experiment fit within Hobby. At the observed 2.05 GB allocation, 360 GB-hours would cover roughly 175 hours per month of one continuously active Function instance, before other project usage. On a Netlify credit-based workspace, the 1 GB Server size uses 3 credits per active hour. The rejected deploy provides no measured Netlify Server runtime usage.

- [Vercel WebSocket behavior](https://vercel.com/docs/functions/websockets)
- [Vercel Hobby allowances](https://vercel.com/docs/plans/hobby)
- [Netlify Server plan eligibility and metering](https://docs.netlify.com/build/server/)
- [Neon Free allowances](https://neon.com/docs/introduction/plans)

## Reproduce

Run the host as a standalone package with `npm ci`. Vercel must include the dependency tree in the function artifact. Without that setting, the deployed function failed to import `interface-store`. Netlify CLI should run from a copy of this directory outside the parent Next.js checkout so its framework detection selects Server.

Supply `KHIE_LAB_HOST` and the base64 protobuf of a dedicated relay identity in `KHIE_LAB_IDENTITY`. Pin the peer ID obtained from the local identity when setting `TRYCOVE_KHIE_RELAY_ADDRESS`.

From the Trycove root:

```sh
pnpm exec tsx experiments/khie-repro/remote-relay-probe.ts
pnpm exec tsx experiments/khie-repro/hosted-relay-qualification.ts
pnpm exec tsx experiments/khie-repro/hosted-relay-browser-control.ts
```

Set `TRYCOVE_KHIE_RELAY_PROBE_HOLD_SECONDS=320` to observe authenticated connection expiry. The qualification control defaults to two simultaneous pairings. Use `TRYCOVE_KHIE_LAB_ADDRESS_DIAL_MS=18000` for the extended timeout experiment. The browser control emits a one-use pairing code for its unfunded identity and permits only a connection request. Use CCC's **Connect wallet → Khie** flow to compare the address it displays with the control's output.
