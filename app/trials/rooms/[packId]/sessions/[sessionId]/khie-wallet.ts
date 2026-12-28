import {ClientPublicTestnet,SignerJsonRpcProviderSession} from '@ckb-ccc/core';
import {DEFAULT_KHIE_RELAY_ADDRESS,KhieSignerSession} from '../../../../../../lib/trials/khie-signer-session';
import {ServerSigner,type WalletResource} from './server-signer';

export type KhieRequest={kind:'connect'}|{kind:'payment';transaction:string};
export type KhieWallet={pair(code:string):Promise<boolean>;dispose():Promise<void>};

/** Put the prepared wallet on Khie. `approve` resolves once the tester has decided. */
export async function openKhieWallet(resource:WalletResource,on:{
  approve(request:KhieRequest,signal?:AbortSignal):Promise<boolean>;
  paired(paired:boolean):void;
  code(code:string):void;
  problem(message:string):void;
}):Promise<KhieWallet> {
  let disposed=false,paired=false;
  const signer=new ServerSigner(new ClientPublicTestnet(),resource);
  const provider=SignerJsonRpcProviderSession.open({
    getSigner:()=>signer,
    connect:async()=>{await signer.connect();return signer;},
    confirmRequest:async(request,options)=>{
      if(request.method==='sign_message')return false;
      if(request.method==='connect'){
        if(request.networkId!=='ckb-testnet'){on.problem('The app asked for a different network. Choose CKB testnet there and connect again.');return false;}
        return on.approve({kind:'connect'},options?.signal);
      }
      return on.approve({kind:'payment',transaction:request.transaction.toHex()},options?.signal);
    },
    getSignerMetadata:()=>({name:'Trycove temporary wallet'}),
  });
  const session=KhieSignerSession.open({
    endpointUrl:window.location.href,handler:provider.value.handle,
    onEndpointChange:code=>{if(!disposed)on.code(code);},
    onPaired:()=>{paired=true;if(!disposed)on.paired(true);},
    onUnpaired:()=>{paired=false;if(!disposed)on.paired(false);},
  });
  const relays=[...new Set([DEFAULT_KHIE_RELAY_ADDRESS,process.env.NEXT_PUBLIC_TRYCOVE_KHIE_RELAY_ADDRESS].filter((value):value is string=>Boolean(value)))];
  const connectRelay=async()=>{
    for(const relay of relays)if(!disposed&&await session.value.connectRelay(relay).catch(()=>false))return true;
    return false;
  };
  let relay=connectRelay();
  return {
    async pair(code){
      if(!await relay){relay=connectRelay();await relay;}
      if(paired)await session.value.unpair();
      return !disposed&&session.value.pair(code);
    },
    async dispose(){
      disposed=true;
      try{await session.dispose();}finally{await provider.dispose();}
    },
  };
}
