// @ts-nocheck
async function main(){
const { createLibp2p } = await import('libp2p');
const { webSockets } = await import('@libp2p/websockets');
const { circuitRelayTransport } = await import('@libp2p/circuit-relay-v2');
const { noise } = await import('@chainsafe/libp2p-noise');
const { yamux } = await import('@chainsafe/libp2p-yamux');
const { identify, identifyPush } = await import('@libp2p/identify');
const { Libp2p } = await import('@ckb-ccc/libp2p');
const relay='/dns4/relay.ckbccc.com/tcp/443/wss';
const node=await createLibp2p({
  addresses:{listen:['/p2p-circuit','/webrtc']},
  transports:[webSockets(),circuitRelayTransport()],
  connectionEncrypters:[noise()],streamMuxers:[yamux()],
  services:{identify:identify(),identifyPush:identifyPush()}
});
console.log('status-before',node.status,'id',node.peerId.toString(),'multiaddrs',node.getMultiaddrs().map(String));
if(node.status!=='started') await node.start();
console.log('status-started',node.status,'multiaddrs',node.getMultiaddrs().map(String));
const controller=new Libp2p.RelayConnectionController(node,[relay],{onConnectionChange:(c:any)=>console.log('connection-change',c?.status,c?.remotePeer?.toString(),c?.remoteAddr?.toString())});
try{
 const c=await Promise.race([controller.connect(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('relay-controller-timeout')),15000))]) as any;
 console.log('connect-return',c?.status,c?.remotePeer?.toString(),c?.remoteAddr?.toString());
 console.log('multiaddrs-after',node.getMultiaddrs().map(String));
 console.log('connections',node.getConnections().map((x:any)=>({status:x.status,remote:x.remotePeer?.toString(),remoteAddr:x.remoteAddr?.toString(),direct:x.direct}))); 
 console.log('peer-addrs', (await node.peerStore.get(c.remotePeer)).addresses.map((x:any)=>String(x.multiaddr)));
} catch(e){console.error('connect-error',e)}
try {
 await Promise.race([(node as any).components.transportManager.listen([`${relay}/p2p-circuit`] as any),new Promise((_,reject)=>setTimeout(()=>reject(new Error('reservation-timeout')),15000))]);
 console.log('reservation-listen-ok',node.getMultiaddrs().map(String));
} catch(e){console.error('reservation-error',e)}
await new Promise(r=>setTimeout(r,3000));
console.log('multiaddrs-later',node.getMultiaddrs().map(String));
console.log('connections-later',node.getConnections().map((x:any)=>({status:x.status,remote:x.remotePeer?.toString(),remoteAddr:x.remoteAddr?.toString(),direct:x.direct})));
await controller.stop(); await node.stop();
}
main().catch(e=>{console.error(e);process.exit(1)});
