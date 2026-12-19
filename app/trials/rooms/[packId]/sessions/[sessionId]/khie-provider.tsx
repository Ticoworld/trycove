'use client';
import {useEffect,useRef,useState} from 'react';
import {Address,ClientPublicTestnet,Signer,SignerJsonRpcProviderSession,Transaction,type BytesLike,type Signature,type TransactionLike} from '@ckb-ccc/core';

class ServerSigner extends Signer {
  constructor(client:ClientPublicTestnet,private readonly props:{packId:string;sessionId:string;resourceId:string}){super(client);}
  get type(){return 0 as never}
  get signType(){return 0 as never}
  async connect(){}
  async isConnected(){return true}
  async getInternalAddress(){return (await this.address()).toString()}
  async getAddressObjs(){return [await this.address()]}
  async signMessageRaw(message:string|BytesLike){const response=await this.call('message',{message});return String(response.signature)}
  async signOnlyTransaction(tx:TransactionLike){const transaction=JSON.parse(JSON.stringify(Transaction.from(tx),(_,value)=>typeof value==='bigint'?`0x${value.toString(16)}`:value));const response=await this.call('sign',{transaction});return Transaction.from(response.transaction as TransactionLike)}
  async prepareTransaction(tx:TransactionLike){return Transaction.from(tx)}
  private async address(){const response=await fetch(`/api/temporary-wallet/address?packId=${encodeURIComponent(this.props.packId)}&sessionId=${encodeURIComponent(this.props.sessionId)}&resourceId=${encodeURIComponent(this.props.resourceId)}`,{cache:'no-store'});if(!response.ok)throw new Error('Temporary wallet unavailable.');const body=await response.json();return Address.fromString(body.address,this.client)}
  private async call(operation:string,body:Record<string,unknown>){const response=await fetch('/api/temporary-wallet/sign',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...body,operation,packId:this.props.packId,sessionId:this.props.sessionId,resourceId:this.props.resourceId,sessionToken:''})});const result=await response.json();if(!response.ok)throw new Error(result.error??'Temporary wallet request rejected.');return result}
}

export function KhieTemporaryWalletProvider(props:{packId:string;sessionId:string;resourceId:string}){
 const [endpoint,setEndpoint]=useState('');const [status,setStatus]=useState('Starting wallet provider…');const owner=useRef<{dispose:()=>Promise<void>}|undefined>(undefined);
 useEffect(()=>{let active=true;void import('../../../../../../lib/trials/khie-signer-session').then(async({KhieSignerSession,DEFAULT_KHIE_RELAY_ADDRESS})=>{if(!active)return;const client=new ClientPublicTestnet();const signer=new ServerSigner(client,props);const provider=SignerJsonRpcProviderSession.open({getSigner:()=>signer,connect:async()=>signer,confirmRequest:async request=>window.confirm(request.method==='sign_transaction'?'Approve this transaction with the temporary Trycove wallet?':'Approve this wallet request?'),getSignerMetadata:()=>({name:'Trycove temporary wallet'})});const session=KhieSignerSession.open({endpointUrl:window.location.href,handler:provider.value.handle,onEndpointChange:setEndpoint,onPaired:()=>setStatus('Wallet paired. Approve requests here when the application asks.'),onUnpaired:()=>setStatus('Wallet disconnected.'),onError:error=>setStatus(error.message)});owner.current=session as unknown as {dispose:()=>Promise<void>};setStatus('Connecting wallet provider relay…');await (session as any).value.connectRelay(DEFAULT_KHIE_RELAY_ADDRESS);if(active)setStatus('Wallet provider ready. Open the CCC demonstration and pair this wallet.');});return()=>{active=false;void owner.current?.dispose()};},[props]);
 return <section className="studio-resource"><h3>Trycove temporary wallet</h3><p>{status}</p>{endpoint&&<details><summary>Pair a compatible CKB application</summary><p>Open the application’s Khie pairing flow and scan or paste this code.</p><textarea readOnly value={endpoint} aria-label="Khie pairing code"/></details>}</section>;
}
