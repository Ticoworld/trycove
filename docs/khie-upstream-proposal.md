# Khie remote pairing investigation

This is a focused maintainer proposal based on runtime evidence from the Trycove checkout.

## Reproduction

- CCC packages are `@ckb-ccc/libp2p@0.3.6` and `@ckb-ccc/connector-react@2.3.3`.
- The compatible libp2p generation is `libp2p@3.5.6` with `@multiformats/multiaddr@12.5.1`.
- `experiments/khie-repro/local-relay-pairing.ts` starts a disposable circuit-relay-v2 server and two peers, exchanges the official Khie endpoint and asserts pairing on both peers.
- `experiments/khie-repro/remote-relay-probe.ts` connects once through a Cloudflare WSS tunnel, confirms the relay peer ID, open connection, remote address and peer-store address.
- `app/khie-probe` confirms the same WebSocket, Noise and Yamux connection in a browser. A delayed reservation later publishes the tunneled circuit address.

## Findings

1. The earlier Trycove stack mixed libp2p 2.10.0 with the CCC Khie dependency generation. The mismatch produced `stringTuples is not a function` in the address manager and concealed the transport failure behind relay retries.
2. With aligned dependencies, native and browser transport authentication succeed through WSS and the relay peer identity matches the requested `/p2p` component.
3. Relay reservation is asynchronous. `getMultiaddrs()` is initially empty and becomes populated later. A caller must await the first advertised circuit address before encoding a Khie endpoint.
4. Trycove also had an application startup race where `connectRelay()` could run before the browser node existed. The session now waits for node readiness.
5. A separate request recovery failure reproduced with CCC Core `1.25.1` loaded through both package entry points. The CommonJS `JsonRpcError` and ESM `JsonRpcError` have distinct constructors. A provider throwing the CommonJS duplicate-request error was serialized by the ESM Khie service as `-32603`. CCC retries the original request ID and uses `get_result` only after receiving `-32005`. Normalizing the provider's known typed errors at the service boundary restored that exchange on both hosted test sessions.

## Proposed upstream improvements

- Document the supported libp2p and multiaddr version matrix for `@ckb-ccc/libp2p` and expose a checked startup diagnostic when incompatible generations are loaded.
- Make relay reservation completion explicit in the public Khie setup path, or expose a promise/event for the first advertised circuit address.
- Expose structured stages for relay dial, authenticated connection, reservation and address publication so applications can show the actual failed stage instead of a generic retry state.
- Add a browser/WSS relay fixture to the CCC Khie test suite covering delayed reservation and a `/p2p-circuit/p2p/<peer>` advertised address.
- Provide a supported way to serialize typed CCC JSON-RPC errors across package entry points. Preserve the numeric code for recognized provider errors and retain the generic internal-error response for unexpected exceptions. That changes no wire format. `tests/khie-rpc-recovery.test.ts` is a control: discard the first signed response, retry the original ID, observe `-32005` and `get_result`, and assert one approval and one signing operation.

These are proposals, not claims of an upstream defect. The local reproduction and browser evidence are retained in this repository.
