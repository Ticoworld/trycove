// The upstream Khie implementation spans libp2p's rapidly moving type surface.
// Runtime behavior is intentionally kept identical to the pinned CCC source.
// @ts-nocheck
import * as ccc from "@ckb-ccc/core";
import type { Libp2p } from "@ckb-ccc/libp2p";
import type { Identify, IdentifyPush } from "@libp2p/identify";
import type {
  Connection,
  IdentifyResult,
  Peer,
  PeerId,
} from "@libp2p/interface";
import type { multiaddr } from "@multiformats/multiaddr";
import {waitForKhieAdvertisedAddress} from './khie-network';

type BrowserJsonRpcComponents = Libp2p.JsonRpcServiceComponents & {
  pairing: Libp2p.PairingService;
};
type KhieSignerServices = {
  identify: Identify;
  identifyPush: IdentifyPush;
  jsonRpc: Libp2p.JsonRpcService<BrowserJsonRpcComponents>;
  pairing: Libp2p.PairingService;
};
type KhieSignerNode = Awaited<ReturnType<typeof createKhieSignerNode>>;
type KhieSignerJsonRpcHandler = (payload: ccc.JsonRpcPayload) => unknown;

type KhieSignerSessionResources = {
  abortController: AbortController;
  disconnectedAt?: number;
  node?: KhieSignerNode;
  nodeSubscriptions: Array<() => void>;
  pairingController?: AbortController;
  pairedPeer?: PeerId;
  pairedPeerName?: string;
  relayController?: Libp2p.RelayConnectionController;
  relayAddress?: ReturnType<typeof multiaddr>;
  relayPeer?: PeerId;
};

export type KhieSignerSessionConfig = {
  endpointUrl: string;
  handler: KhieSignerJsonRpcHandler;
  onEndpointChange?: (endpoint: string) => void;
  onError?: (error: Error) => void;
  onPaired?: () => void;
  onRemotePeerChange?: (peer: KhieRemotePeer) => void;
  onReady?: (session: KhieSignerSession) => void;
  onRelayConnectionChange?: (connected: boolean) => void;
  onUnpaired?: () => void;
  pairedPeerTimeoutMs?: number;
};

export type KhieRemotePeer = {
  active: boolean;
  agentVersion?: string;
  direct?: boolean;
  id: string;
  lastSeenAt?: number;
  name?: string;
};

export const DEFAULT_KHIE_RELAY_ADDRESS = "/dns4/relay.ckbccc.com/tcp/443/wss";

const KHIE_PAIRING_PROTOCOL = "/nervos-ckb/khie/pairing/0.0.1";
const KHIE_JSON_RPC_PROTOCOL = "/nervos-ckb/khie/json-rpc/0.0.1";
const DEFAULT_PAIRED_PEER_TIMEOUT_MS = 30 * 60 * 1000;
const KHIE_RELAY_CONNECT_TIMEOUT_MS = 27_000;

export class KhieSignerSession {
  private readonly resources: KhieSignerSessionResources = {
    abortController: new AbortController(),
    nodeSubscriptions: [],
  };
  private events?: KhieSignerSessionConfig;
  private endpointUpdateId = 0;
  private remotePeerUpdateId = 0;
  private readonly nodeReady: Promise<KhieSignerNode>;
  private resolveNodeReady!: (node: KhieSignerNode) => void;
  private rejectNodeReady!: (error: unknown) => void;

  private constructor(private readonly config: KhieSignerSessionConfig) {
    this.events = config;
    this.nodeReady = new Promise((resolve, reject) => {
      this.resolveNodeReady = resolve;
      this.rejectNodeReady = reject;
    });
    void this.nodeReady.catch(() => undefined);
  }

  static open(config: KhieSignerSessionConfig) {
    const session = new KhieSignerSession(config);
    void session.start();
    return new ccc.OwnerUnique(session, (session) => session.close());
  }

  async connectRelay(relayAddress: string) {
    const address = relayAddress.trim();
    const node = this.resources.node ?? await Promise.race([
      this.nodeReady,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Khie provider node startup timed out.')), 15_000)),
    ]);
    if (!node || !address || this.resources.abortController.signal.aborted) {
      return false;
    }

    const previous = this.resources.relayController;
    let controller: Libp2p.RelayConnectionController | undefined;
    try {
      const [{Libp2p}, {multiaddr}] = await Promise.all([
        import('@ckb-ccc/libp2p'), import('@multiformats/multiaddr'),
      ]);
      controller = new Libp2p.RelayConnectionController(node, [address], {
        onConnectionChange: (connection) => {
          if (this.resources.relayController !== controller) {
            return;
          }
          this.resources.relayAddress = connection?.remoteAddr;
          this.resources.relayPeer = connection?.remotePeer;
          this.events?.onRelayConnectionChange?.(connection !== undefined);
          void this.syncEndpoint(node).catch(error=>this.events?.onError?.(asError(error)));
        },
      });
      this.resources.relayController = controller;
      await previous?.stop();
      this.resources.relayAddress = undefined;
      this.resources.relayPeer = undefined;
      await Promise.race([
        controller.connect(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Khie relay connection timed out.')), KHIE_RELAY_CONNECT_TIMEOUT_MS)),
      ]);
      const connection = (controller as any).connection;
      if (connection) {
        this.resources.relayAddress ??= connection.remoteAddr;
        this.resources.relayPeer ??= connection.remotePeer;
      }
      await (node as any).components.transportManager.listen([multiaddr('/p2p-circuit')]);
      await waitForKhieAdvertisedAddress(() => node.getMultiaddrs(), 15_000);
      await this.syncEndpoint(node);
      return true;
    } catch (cause) {
      void controller?.stop().catch(() => undefined);
      if (
        (controller && this.resources.relayController !== controller) ||
        this.resources.abortController.signal.aborted
      ) {
        return false;
      }
      this.events?.onError?.(asError(cause));
      return false;
    }
  }

  async pair(endpoint: string) {
    const address = endpoint.trim();
    const resources = this.resources;
    const node = resources.node;
    if (
      !node ||
      !address ||
      resources.pairedPeer ||
      resources.pairingController
    ) {
      return false;
    }

    const pairingController = new AbortController();
    resources.pairingController = pairingController;
    const signal = ccc.abortSignalAny([
      resources.abortController.signal,
      pairingController.signal,
    ]);

    try {
      let target: Libp2p.PairingTarget;
      try {
        const {Libp2p} = await import('@ckb-ccc/libp2p');
        target = await Libp2p.decodePairingEndpoint(address, "connector");
      } catch (cause) {
        this.events?.onError?.(asError(cause));
        return false;
      }

      try {
        await node.services.pairing.pair(target, { signal });
        return true;
      } catch {
        // PairingService reports its own errors through onError.
        return false;
      }
    } finally {
      if (resources.pairingController === pairingController) {
        resources.pairingController = undefined;
      }
    }
  }

  cancelPairing() {
    const controller = this.resources.pairingController;
    if (!controller) {
      return;
    }

    const error = new Error("Pairing canceled");
    error.name = "AbortError";
    controller.abort(error);
  }

  async unpair() {
    const node = this.resources.node;
    const peerId = this.resources.pairedPeer;
    if (!node || !peerId) {
      return;
    }

    await node.services.pairing.unpair(peerId);
  }

  private async start() {
    const { abortController } = this.resources;
    try {
      const node = await createKhieSignerNode(
        () => !abortController.signal.aborted && !this.resources.pairedPeer,
        (peerId) => this.resources.pairedPeer?.equals(peerId) === true,
        this.config.handler,
        this.config.pairedPeerTimeoutMs ?? DEFAULT_PAIRED_PEER_TIMEOUT_MS,
        abortController.signal,
      );
      this.resources.node = node;
      this.resolveNodeReady(node);
      this.observeNode(node);
      this.events?.onReady?.(this);
    } catch (cause) {
      this.rejectNodeReady(cause);
      this.events?.onError?.(asError(cause));
    }
  }

  private observeNode(node: KhieSignerNode) {
    const syncEndpoint = () => {
      void this.syncEndpoint(node).catch((cause: unknown) => {
        this.events?.onError?.(asError(cause));
      });
    };
    const syncIdentifiedPeer = (event: CustomEvent<IdentifyResult>) => {
      const peerId = this.resources.pairedPeer;
      if (!peerId?.equals(event.detail.peerId)) {
        return;
      }

      void this.syncRemotePeer(node, peerId, event.detail);
    };
    const refreshPairedPeer = (event: CustomEvent<PeerId>) => {
      if (!this.resources.pairedPeer?.equals(event.detail)) {
        return;
      }

      node.services.pairing.refresh(event.detail);
      if (event.type === "peer:connect") {
        this.resources.disconnectedAt = undefined;
      } else {
        this.resources.disconnectedAt = Date.now();
      }
      void this.syncRemotePeer(node, event.detail);
    };
    const syncPeerConnections = (event: CustomEvent<Connection>) => {
      const peerId = this.resources.pairedPeer;
      if (!peerId?.equals(event.detail.remotePeer)) {
        return;
      }

      void this.syncRemotePeer(node, peerId);
    };

    node.addEventListener("self:peer:update", syncEndpoint);
    node.addEventListener("peer:identify", syncIdentifiedPeer);
    node.addEventListener("peer:connect", refreshPairedPeer);
    node.addEventListener("peer:disconnect", refreshPairedPeer);
    node.addEventListener("connection:open", syncPeerConnections);
    node.addEventListener("connection:close", syncPeerConnections);
    this.resources.nodeSubscriptions.push(
      () => node.removeEventListener("self:peer:update", syncEndpoint),
      () => node.removeEventListener("peer:identify", syncIdentifiedPeer),
      () => node.removeEventListener("peer:connect", refreshPairedPeer),
      () => node.removeEventListener("peer:disconnect", refreshPairedPeer),
      () => node.removeEventListener("connection:open", syncPeerConnections),
      () => node.removeEventListener("connection:close", syncPeerConnections),
      node.services.pairing.onSecretChanged(syncEndpoint),
      node.services.pairing.onError((error) => {
        const signal = this.resources.pairingController?.signal;
        if (signal?.aborted && error === signal.reason) {
          return;
        }

        this.events?.onError?.(error);
      }),
      node.services.jsonRpc.onError((error) => {
        this.events?.onError?.(error);
      }),
      node.services.pairing.onPaired((peerId, name) => {
        if (this.resources.pairedPeer) {
          return;
        }

        this.resources.pairedPeer = peerId;
        this.resources.pairedPeerName = name;
        this.resources.disconnectedAt = undefined;
        this.events?.onPaired?.();
        void this.syncRemotePeer(node, peerId);
      }),
      node.services.pairing.onUnpaired((peerId) => {
        if (!this.resources.pairedPeer?.equals(peerId)) {
          return;
        }

        this.resources.pairedPeer = undefined;
        this.resources.pairedPeerName = undefined;
        this.resources.disconnectedAt = undefined;
        this.remotePeerUpdateId += 1;
        this.events?.onUnpaired?.();
      }),
    );
    syncEndpoint();
  }

  private async syncRemotePeer(
    node: KhieSignerNode,
    peerId: PeerId,
    identified?: IdentifyResult,
  ) {
    const updateId = ++this.remotePeerUpdateId;
    let peer: Peer | undefined;
    try {
      peer = await node.peerStore.get(peerId);
    } catch {
      // A connection is still useful before identify has populated the peer store.
    }

    if (
      updateId !== this.remotePeerUpdateId ||
      !this.resources.pairedPeer?.equals(peerId)
    ) {
      return;
    }

    const connections = node
      .getConnections(peerId)
      .filter(({ status }) => status === "open");
    const active = connections.length > 0;
    if (active) {
      this.resources.disconnectedAt = undefined;
    } else {
      this.resources.disconnectedAt ??= Date.now();
    }

    const metadataText = (key: string) => {
      const value = peer?.metadata.get(key);
      return value ? ccc.bytesTo(value, "utf8") : undefined;
    };

    this.events?.onRemotePeerChange?.({
      active,
      agentVersion: identified?.agentVersion ?? metadataText("AgentVersion"),
      direct: active ? connections.some(({ direct }) => direct) : undefined,
      id: peerId.toString(),
      lastSeenAt: active ? undefined : this.resources.disconnectedAt,
      name: this.resources.pairedPeerName,
    });
  }

  private async syncEndpoint(node: KhieSignerNode) {
    const {Libp2p} = await import('@ckb-ccc/libp2p');
    const updateId = ++this.endpointUpdateId;
    const relayPeer = this.resources.relayPeer?.toString();
    const addresses = relayPeer ? node.getMultiaddrs().filter(address =>
      address.toString().includes('/p2p/'+relayPeer+'/p2p-circuit/')) : [];
    const endpoint =
      addresses.length === 0
        ? ""
        : await Libp2p.encodePairingEndpoint(
            this.config.endpointUrl,
            addresses,
            node.services.pairing.secret,
            "provider",
          );
    if (updateId !== this.endpointUpdateId) {
      return;
    }
    this.events?.onEndpointChange?.(endpoint);
  }

  private close() {
    this.events = undefined;
    return this.releaseResources();
  }

  private async releaseResources() {
    const { abortController, node, nodeSubscriptions, relayController } =
      this.resources;
    abortController.abort();
    nodeSubscriptions.splice(0).forEach((unsubscribe) => unsubscribe());

    try {
      if (node && this.resources.pairedPeer) {
        await node.services.pairing.unpair(this.resources.pairedPeer);
      }
    } finally {
      try {
        await relayController?.stop();
      } finally {
        await node?.stop();
      }
    }
  }
}

async function createKhieSignerNode(
  canPair: Libp2p.PairingGuard,
  isSelectedPeer: (peerId: PeerId) => boolean,
  handler: KhieSignerJsonRpcHandler,
  pairedPeerTimeoutMs: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const [
    { noise },
    { yamux },
    { circuitRelayTransport },
    { identify, identifyPush },
    { webSockets },
    { createLibp2p },
    { Libp2p },
    { JsonRpcError: TransportJsonRpcError },
  ] = await Promise.all([
    import("@chainsafe/libp2p-noise"),
    import("@chainsafe/libp2p-yamux"),
    import("@libp2p/circuit-relay-v2"),
    import("@libp2p/identify"),
    import("@libp2p/websockets"),
    import("libp2p"),
    import("@ckb-ccc/libp2p"),
    import("@ckb-ccc/core"),
  ]);
  signal.throwIfAborted();

  let node:
    Awaited<ReturnType<typeof createLibp2p<KhieSignerServices>>> | undefined;
  try {
    node = await createLibp2p<KhieSignerServices>({
      // Reserve the relay circuit explicitly. The browser control uses the
      // standards-compatible WebSocket path while qualifying Khie remotely.
      addresses: { listen: ["/p2p-circuit"] },
      connectionManager: { addressDialTimeout: 24_000, dialTimeout: KHIE_RELAY_CONNECT_TIMEOUT_MS },
      peerStore: { maxAddressAge: Infinity },
      transports: [webSockets(), circuitRelayTransport()],
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      services: {
        identify: identify(),
        identifyPush: identifyPush(),
        pairing: Libp2p.pairingService(
          { protocol: KHIE_PAIRING_PROTOCOL, pairedPeerTimeoutMs },
          canPair,
        ),
        jsonRpc: Libp2p.jsonRpcService<BrowserJsonRpcComponents>(
          { protocol: KHIE_JSON_RPC_PROTOCOL },
          async function (request) {
            const { pairing } = this.components;
            if (
              !pairing.isPaired(request.peerId) ||
              !isSelectedPeer(request.peerId)
            ) {
              throw new TransportJsonRpcError({
                code: ccc.SignerJsonRpcErrorCode.ServerError,
                message: "Peer is not paired for Khie access",
              });
            }

            pairing.refresh(request.peerId);
            try {
              return await handler(request.payload);
            } catch (error) {
              // The service may use the ESM copy of CCC while the wallet
              // handler uses CJS. Keep CCC's protocol codes across that boundary.
              if (error instanceof ccc.JsonRpcError && !(error instanceof TransportJsonRpcError)) {
                throw new TransportJsonRpcError({ code: error.code, message: error.message, data: error.data });
              }
              throw error;
            }
          },
        ),
      },
    });
    if ((node as any).status !== "started") {
      await node.start();
    }
    signal.throwIfAborted();
    return node;
  } catch (cause) {
    await node?.stop();
    throw cause;
  }
}

function asError(cause: unknown) {
  return cause instanceof Error
    ? cause
    : new Error("Khie signer session failed");
}
