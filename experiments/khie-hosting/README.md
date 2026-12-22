# Native WebSocket relay experiment

This isolated experiment runs the existing libp2p relay stack behind a provider's HTTP upgrade. The WebSocket adapter forwards binary traffic only to its own loopback relay. The deployment has no application database, funded wallet, or signing keys. Its separate Ed25519 relay identity is supplied through server-side environment settings.

## Hosted observations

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
