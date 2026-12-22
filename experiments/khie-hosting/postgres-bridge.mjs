import { randomBytes } from 'node:crypto';
import { Duplex } from 'node:stream';
import pg from 'pg';

const ingress = 'khie_lab_ingress_v1';
const lock = 158741327;
const keyPattern = /^[a-f0-9]{24}$/;
const maxStreams = 12;
const chunkSize = 4096;
const bufferLimit = 128 * 1024;
const channelFor = key => 'khie_lab_' + key;

export async function connectRelayBridge(connectionString, localConnection, onFailure) {
  const url = new URL(connectionString);
  if (url.hostname.includes('-pooler') || url.pathname !== '/khie_relay_lab' || url.searchParams.get('sslmode') !== 'verify-full') {
    throw new Error('Use the direct TLS-verified isolated relay database.');
  }
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000, query_timeout: 5000 });
  const key = randomBytes(12).toString('hex');
  const edges = new Map();
  const destinations = new Map();
  let owner = false;
  let election;
  let ownerPid;
  let closed = false;
  let heartbeat;
  let idleTimer;
  let bytesSent = 0;
  let bytesReceived = 0;

  function send(channel, packet) {
    return client.query('select pg_notify($1, $2)', [channel, JSON.stringify(packet)]);
  }

  function pipe(channel, id, origin, streams) {
    const transport = new Duplex({
      read() {},
      async write(data, _encoding, done) {
        try {
          for (let offset = 0; offset < data.length; offset += chunkSize) {
            await send(channel, { id, origin, data: data.subarray(offset, offset + chunkSize).toString('base64') });
          }
          bytesSent += data.length;
          done();
        } catch (error) {
          done(error);
        }
      },
      destroy(error, done) {
        streams.delete(id);
        if (!closed) void send(channel, { id, origin, close: true }).catch(fail);
        scheduleIdle();
        done(error);
      },
    });
    transport.on('error', () => {});
    streams.set(id, transport);
    return transport;
  }

  function fail() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(idleTimer);
    for (const stream of [...edges.values(), ...destinations.values()]) stream.destroy();
    void client.end().catch(() => {});
    onFailure();
  }

  function scheduleIdle() {
    clearTimeout(idleTimer);
    if (!closed && !edges.size && !destinations.size) idleTimer = setTimeout(fail, 2000);
  }

  client.on('error', fail);
  client.on('end', fail);
  client.on('notification', ({ channel, payload }) => {
    if (closed) return;
    let packet;
    try { packet = JSON.parse(payload); } catch { return; }
    if (!packet || !keyPattern.test(packet.id) || !keyPattern.test(packet.origin)) return;
    const fromEdge = channel === ingress;
    if (fromEdge && !owner) return;
    const streams = fromEdge ? destinations : edges;
    if (fromEdge && packet.open && !streams.has(packet.id)) {
      const reply = channelFor(packet.origin);
      if (streams.size >= maxStreams) {
        void send(reply, { id: packet.id, origin: key, close: true }).catch(fail);
        return;
      }
      const stream = pipe(reply, packet.id, key, streams);
      stream.labOrigin = packet.origin;
      clearTimeout(idleTimer);
      void localConnection(stream).catch(() => stream.destroy());
      return;
    }
    const stream = streams.get(packet.id);
    if (!stream || (fromEdge && stream.labOrigin !== packet.origin)) return;
    if (packet.close) {
      stream.destroy();
    } else if (typeof packet.data === 'string' && packet.data.length <= 5464) {
      if (stream.readableLength > bufferLimit) stream.destroy();
      else {
        const bytes = Buffer.from(packet.data, 'base64');
        bytesReceived += bytes.length;
        stream.push(bytes);
      }
    }
  });
  try {
    await client.connect();
    // A frozen instance must release ownership. Live clients keep the direct
    // session active, without allocating state in the shared database.
    await client.query("set idle_session_timeout = '18s'");
    await client.query(`listen ${channelFor(key)}`);
    heartbeat = setInterval(() => {
      const query = ownerPid
        ? client.query("select pid from pg_locks where locktype = 'advisory' and classid = 0 and objid = $1 and objsubid = 1 and granted and database = (select oid from pg_database where datname = current_database())", [lock])
        : client.query('select 1');
      void query.then(result => {
        if (ownerPid && !result.rows.some(row => row.pid === ownerPid)) fail();
      }).catch(fail);
    }, 5500);
    scheduleIdle();
  } catch (error) {
    fail();
    throw error;
  }

  return {
    async open(stream) {
      clearTimeout(idleTimer);
      try {
        election ??= (async () => {
          // Listen before attempting election so a winner can receive opens
          // as soon as the lock becomes visible to another contender.
          await client.query(`listen ${ingress}`);
          const result = await client.query('select pg_try_advisory_lock($1) as owner', [lock]);
          owner = result.rows[0].owner;
          if (!owner) {
            await client.query(`unlisten ${ingress}`);
            const existing = await client.query("select pid from pg_locks where locktype = 'advisory' and classid = 0 and objid = $1 and objsubid = 1 and granted and database = (select oid from pg_database where datname = current_database())", [lock]);
            ownerPid = existing.rows[0]?.pid;
            if (!ownerPid) throw new Error('Relay owner changed during discovery.');
          }
        })();
        await election;
        if (owner) {
          // Even a local socket uses a tracked Duplex so the owner lease
          // cannot be released while that socket is still in use.
          const id = randomBytes(12).toString('hex');
          destinations.set(id, stream);
          stream.once('close', () => {
            destinations.delete(id);
            scheduleIdle();
          });
          await localConnection(stream);
          return 'owner';
        }
        const id = randomBytes(12).toString('hex');
        const routed = pipe(ingress, id, key, edges);
        await send(ingress, { id, origin: key, open: true });
        stream.pipe(routed).pipe(stream);
        stream.once('close', () => routed.destroy());
        routed.once('close', () => stream.destroy());
        return 'edge';
      } catch (error) {
        stream.destroy();
        fail();
        throw error;
      }
    },
    status: () => ({ owner, edgeSockets: edges.size, ownerSockets: destinations.size, bytesSent, bytesReceived }),
  };
}
