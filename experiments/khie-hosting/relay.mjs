import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { pipeline } from 'node:stream';
import { noise } from '@chainsafe/libp2p-noise';
import { yamux } from '@chainsafe/libp2p-yamux';
import { circuitRelayServer } from '@libp2p/circuit-relay-v2';
import { privateKeyFromProtobuf } from '@libp2p/crypto/keys';
import { identify, identifyPush } from '@libp2p/identify';
import { webSockets } from '@libp2p/websockets';
import { createLibp2p } from 'libp2p';
import WebSocket, { WebSocketServer, createWebSocketStream } from 'ws';
import { connectRelayBridge } from './postgres-bridge.mjs';

export function createRelayServer() {
  const host = process.env.KHIE_LAB_HOST;
  const identity = process.env.KHIE_LAB_IDENTITY;
  if (!host || !/^[a-z0-9.-]+$/.test(host) || !identity) {
    throw new Error('Set the lab public hostname and isolated relay identity.');
  }

  const instance = randomUUID();
  const busUrl = process.env.KHIE_LAB_BRIDGE_DATABASE;
  let bridge;
  let startup;
  async function start() {
    const node = await createLibp2p({
      privateKey: privateKeyFromProtobuf(Buffer.from(identity, 'base64')),
      addresses: {
        listen: ['/ip4/127.0.0.1/tcp/0/ws'],
        announce: ['/dns4/' + host + '/tcp/443/wss'],
      },
      transports: [webSockets()],
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      services: { identify: identify(), identifyPush: identifyPush(), circuitRelay: circuitRelayServer() },
    });
    const localAddress = node.components.transportManager.getAddrs().find(address => address.toString().startsWith('/ip4/127.0.0.1/'));
    const localPort = localAddress?.getComponents().find(component => component.name === 'tcp')?.value;
    if (!localPort) {
      await node.stop();
      throw new Error('Relay has no WebSocket listener.');
    }
    return { peer: node.peerId.toString(), localPort, node };
  }
  function relay() {
    startup ??= start().catch(error => {
      startup = undefined;
      throw error;
    });
    return startup;
  }
  async function localConnection(inbound) {
    const { localPort } = await relay();
    if (inbound.destroyed) return;
    const upstream = new WebSocket('ws://127.0.0.1:' + localPort, { handshakeTimeout: 5000, perMessageDeflate: false, maxPayload: 1024 * 1024 });
    const outbound = createWebSocketStream(upstream);
    pipeline(inbound, outbound, () => inbound.destroy());
    pipeline(outbound, inbound, () => upstream.terminate());
  }
  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 * 1024 });
  let accepted = 0;
  const routes = { owner: 0, edge: 0 };
  const server = createServer(async (req, res) => {
    if (req.method !== 'GET') {
      res.writeHead(405).end();
      return;
    }
    try {
      const { peer, node } = await relay();
      const bus = bridge && await bridge.catch(() => undefined);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ instance, peer, connected: sockets.clients.size, accepted, routes,
        reservations: node.services.circuitRelay.reservations.size, bridge: bus?.status(),
        rssBytes: process.memoryUsage().rss, uptime: process.uptime() }));
    } catch {
      res.writeHead(503).end();
    }
  });
  server.on('upgrade', (req, socket, head) => {
    if (sockets.clients.size >= 12 || !['/', '/api/relay'].includes(req.url)) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, downstream => {
      accepted++;
      const inbound = createWebSocketStream(downstream);
      // Buffer the first Noise bytes while the local relay starts.
      inbound.on('error', () => downstream.terminate());
      if (!busUrl) {
        void localConnection(inbound).catch(() => downstream.terminate());
        return;
      }
      bridge ??= connectRelayBridge(busUrl, localConnection, () => { bridge = undefined; });
      const trace = accepted;
      void bridge.then(bus => bus.open(inbound)).then(route => {
        routes[route]++;
        console.info(JSON.stringify({ stage: 'socket-route', instance, trace, route }));
      }).catch(() => downstream.terminate());
    });
  });
  return server;
}
