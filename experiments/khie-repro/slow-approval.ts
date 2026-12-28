// Local control: a person takes longer to approve than one relayed circuit lives.
// Uses the shipped KhieSignerSession and CCC's own SignerJsonRpc client. No keys, database or chain access.
export {};
const [,,mode='forward',delay='45',duration='120',drop='0']=process.argv;
const approvalMs=Number(delay)*1000, started=Date.now();
const log=(...args:unknown[])=>console.log(((Date.now()-started)/1000).toFixed(1).padStart(6),...args);

async function main(){
  const {createLibp2p}=await import('libp2p');
  const {webSockets}=await import('@libp2p/websockets');
  const {circuitRelayServer,circuitRelayTransport}=await import('@libp2p/circuit-relay-v2');
  const {noise}=await import('@chainsafe/libp2p-noise');
  const {yamux}=await import('@chainsafe/libp2p-yamux');
  const {identify,identifyPush}=await import('@libp2p/identify');
  const {Libp2p}=await import('@ckb-ccc/libp2p');
  const {multiaddr}=await import('@multiformats/multiaddr');
  const ccc=await import('@ckb-ccc/core');
  const {KhieSignerSession}=await import('../../lib/trials/khie-signer-session');
  const relay:any=await createLibp2p({addresses:{listen:['/ip4/127.0.0.1/tcp/0/ws']},transports:[webSockets()],
    connectionEncrypters:[noise()],streamMuxers:[yamux()],services:{identify:identify(),identifyPush:identifyPush(),
      circuitRelay:circuitRelayServer({reservations:{defaultDurationLimit:Number(duration)*1000}})}} as any);
  const relayAddress=relay.getMultiaddrs()[0].toString();
  const connector:any=await createLibp2p({addresses:{listen:['/p2p-circuit']},transports:[webSockets(),circuitRelayTransport()],
    peerStore:{maxAddressAge:Infinity},connectionEncrypters:[noise()],streamMuxers:[yamux()],services:{identify:identify(),identifyPush:identifyPush(),
      pairing:Libp2p.pairingService({protocol:'/nervos-ckb/khie/pairing/0.0.1',pairedPeerTimeoutMs:1_800_000},()=>true)}} as any);
  const connectorRelay=new Libp2p.RelayConnectionController(connector,[relayAddress]);
  await connectorRelay.connect();
  await connector.components.transportManager.listen([multiaddr('/p2p-circuit')]);

  const signer=new ccc.SignerCkbPrivateKey(new ccc.ClientPublicTestnet(),'0x'+'11'.repeat(32));
  let approvals=0;
  const provider=ccc.SignerJsonRpcProviderSession.open({getSigner:()=>signer,connect:async()=>signer,
    getSignerMetadata:()=>({name:'control'}),
    confirmRequest:async request=>{
      if(request.method==='connect')return true;
      approvals++;
      log('approval requested',request.method);
      await new Promise(resolve=>setTimeout(resolve,approvalMs));
      log('approved');
      return true;
    }});
  let endpoint='';
  const session=KhieSignerSession.open({endpointUrl:'http://127.0.0.1/control',handler:provider.value.handle,
    onEndpointChange:value=>{endpoint=value;},onPaired:()=>log('provider paired'),onUnpaired:()=>log('provider UNPAIRED'),
    onRemotePeerChange:peer=>log('provider sees connector',peer.active?'active':'inactive'),onError:error=>log('provider error',error.message)});
  if(!await session.value.connectRelay(relayAddress))throw Error('provider relay');
  connector.addEventListener('connection:close',(e:any)=>log('connector connection closed',e.detail.remoteAddr.toString().slice(0,90)));
  let peer:any;
  if(mode==='forward'){
    const target=await Libp2p.decodePairingEndpoint(endpoint,'provider');
    peer=await connector.services.pairing.pair(target,{signal:AbortSignal.timeout(15_000)});
  }else{
    const paired=new Promise(resolve=>connector.services.pairing.onPaired(resolve));
    const code=await Libp2p.encodePairingEndpoint('http://127.0.0.1/control',connector.getMultiaddrs(),connector.services.pairing.secret,'connector');
    if(!await session.value.pair(code))throw Error('reverse pair');
    peer=await paired;
  }
  await new Promise(resolve=>setTimeout(resolve,1500));
  log(mode,'paired; connector knows',(await connector.peerStore.get(peer)).addresses.map((a:any)=>a.multiaddr.toString().replace(/12D3\w+(\w{4})/g,'…$1')));
  const transport=new Libp2p.JsonRpcTransportLibp2p(connector,peer,{protocol:'/nervos-ckb/khie/json-rpc/0.0.1'});
  const remote=await ccc.SignerJsonRpc.new(new ccc.ClientPublicTestnet(),{transport} as any);
  await remote.connect();
  log('connected; requesting signature');
  if(Number(drop))setTimeout(()=>{log('relay restarts every connection');for(const c of relay.getConnections())void c.abort(new Error('relay reset'));},Number(drop)*1000);
  const outcome=await Promise.race([remote.signMessageRaw('hello').then(v=>'SIGNED '+String(v).slice(0,12),(e:Error)=>'FAILED '+e.message),
    new Promise(resolve=>setTimeout(()=>resolve('STALLED'),approvalMs+75_000))]);
  log(outcome,'approvals',approvals);
  process.exit(0);
}
main().catch(error=>{console.error(error);process.exit(1);});
