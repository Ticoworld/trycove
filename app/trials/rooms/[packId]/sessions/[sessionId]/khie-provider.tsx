'use client';

import {useEffect,useRef,useState} from 'react';
import {Address,ClientPublicTestnet,Signer,SignerCkbPublicKey,SignerJsonRpcProviderSession,SignerSignType,SignerType,Transaction,type BytesLike,type TransactionLike} from '@ckb-ccc/core';

type WalletResource = {packId:string;sessionId:string;resourceId:string};
type Approval={kind:'connect'|'payment';state:'pending'|'approved'|'rejected';hash:string|null};
type WalletState={approvals:Approval[];campaign:{title:string;capacity:string}|null;
  receipt:{status:string;hash:string;confirmations:number;campaignUrl:string|null}|null;
  accounting?:{retainedShannons:string;recoveredShannons:string;creationFeeShannons:string;recoveryFeeShannons:string;sweepTx:string|null}|null};
const walletRequests=(packId:string,sessionId:string)=>
  `/trials/rooms/${encodeURIComponent(packId)}/sessions/${encodeURIComponent(sessionId)}/wallet/requests`;

async function requestWalletApproval(endpoint:string,body:object,signal?:AbortSignal) {
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error??'Wallet approval unavailable.');
  return result as {state:Approval['state'];hash?:string};
}

class ServerSigner extends Signer {
  private identity:Promise<{address:string;publicKey:string}>|undefined;
  constructor(client:ClientPublicTestnet,private readonly resource:WalletResource) {
    super(client);
  }

  get type() {return SignerType.CKB}
  get signType() {return SignerSignType.CkbSecp256k1}
  private get endpoint() {
    return '/trials/rooms/'+encodeURIComponent(this.resource.packId)+'/sessions/'+encodeURIComponent(this.resource.sessionId)+'/wallet';
  }
  async connect() {await this.walletIdentity()}
  async isConnected() {return true}
  async getInternalAddress() {return (await this.walletIdentity()).address}
  async getIdentity() {return (await this.walletIdentity()).publicKey}
  async getAddressObjs() {return [await Address.fromString(await this.getInternalAddress(),this.client)]}

  async prepareTransaction(tx:TransactionLike) {
    return new SignerCkbPublicKey(this.client,await this.getIdentity()).prepareTransaction(tx);
  }

  async signMessageRaw(message:string|BytesLike) {
    const response = await this.call('message',{message});
    return String(response.signature);
  }

  async signOnlyTransaction(tx:TransactionLike) {
    const transaction = JSON.parse(JSON.stringify(Transaction.from(tx),(_,value) =>
      typeof value === 'bigint' ? '0x'+value.toString(16) : value));
    const response = await this.call('sign',{transaction});
    return Transaction.from(response.transaction as TransactionLike);
  }

  private walletIdentity():Promise<{address:string;publicKey:string}> {
    return this.identity??=this.fetchWalletIdentity().catch(error=>{
      this.identity=undefined;
      throw error;
    });
  }

  private async fetchWalletIdentity():Promise<{address:string;publicKey:string}> {
    const query = new URLSearchParams(this.resource);
    const response = await fetch(this.endpoint+'/address?'+query,{cache:'no-store'});
    if (!response.ok) throw new Error('Temporary wallet unavailable.');
    return response.json();
  }

  private async call(operation:string,body:Record<string,unknown>) {
    const response = await fetch(this.endpoint+'/sign',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({...body,...this.resource,operation,sessionToken:''}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Temporary wallet request rejected.');
    return result;
  }
}

export function KhieTemporaryWalletProvider({packId,sessionId,resourceId,showRelay=false,durableApprovals=false,receiptOnly=false}:
  WalletResource&{showRelay?:boolean;durableApprovals?:boolean;receiptOnly?:boolean}) {
  const [endpoint,setEndpoint] = useState('');
  const [status,setStatus] = useState('Starting wallet provider…');
  const [copyStatus,setCopyStatus] = useState('');
  const configuredRelay = process.env.NEXT_PUBLIC_TRYCOVE_KHIE_RELAY_ADDRESS;
  const [relayInUse,setRelayInUse] = useState('');
  const [wallet,setWallet]=useState<WalletState>();
  const [approvalError,setApprovalError]=useState('');
  const [deciding,setDeciding]=useState(false);
  const [relayAttempt,retryRelay]=useState(0);
  const [relayUnavailable,setRelayUnavailable]=useState(false);
  const pairWithApplication=useRef<((code:string)=>Promise<boolean>)|null>(null);
  const [applicationCode,setApplicationCode]=useState('');
  const [pairing,setPairing]=useState(false);
  const requests=walletRequests(packId,sessionId);

  useEffect(()=>{
    if(!durableApprovals)return;
    const controller=new AbortController();
    async function refresh(){
      if(document.hidden||controller.signal.aborted)return;
      try{
        const response=await fetch(requests,{cache:'no-store',signal:controller.signal});
        if(response.ok)setWallet(await response.json());
      }catch { /* Retain the last known state while the connection is unavailable. */ }
    }
    void refresh();
    document.addEventListener('visibilitychange',refresh);
    const timer=window.setInterval(refresh,8000);
    return ()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[durableApprovals,requests]);

  useEffect(() => {
    if(receiptOnly)return;
    let active = true;
    let dispose = async () => {};
    const updateStatus = (value:string) => {if (active) setStatus(value);};

    void import('../../../../../../lib/trials/khie-signer-session').then(async ({KhieSignerSession,DEFAULT_KHIE_RELAY_ADDRESS}) => {
      if (!active) return;
      const signer = new ServerSigner(new ClientPublicTestnet(),{packId,sessionId,resourceId});
      const provider = SignerJsonRpcProviderSession.open({
        getSigner:() => signer,
        connect:async () => {await signer.connect();return signer;},
        confirmRequest:async (request,options) => {
          if(!durableApprovals)return window.confirm(request.method === 'sign_transaction'
            ? 'Approve this transaction with the temporary Trycove wallet?' : 'Approve this wallet request?');
          if(request.method==='sign_message')return false;
          if(request.method==='connect'&&request.networkId!=='ckb-testnet'){
            updateStatus('The application requested a different network. Select CKB testnet in its wallet connector and reconnect.');
            return false;
          }
          const kind=request.method==='connect'?'connect':'payment';
          const result=await requestWalletApproval(requests,request.method==='connect'?{action:kind}:
            {action:kind,transaction:request.transaction.toHex()},options?.signal).catch(error=>{
              updateStatus('Trycove could not save the wallet approval. Retry the request from the application.');
              throw error;
            });
          if(result.state==='pending')updateStatus('Wallet approval ready for review.');
          while(active&&!options?.signal?.aborted&&result.state==='pending'){
            const response=await fetch(requests,{cache:'no-store',signal:options?.signal});
            if(response.ok){
              const next:WalletState=await response.json();
              setWallet(next);
              const approval=next.approvals.find(item=>item.kind===kind&&(kind==='connect'||item.hash===result.hash));
              if(approval&&approval.state!=='pending')return approval.state==='approved';
            }
            await new Promise(resolve=>setTimeout(resolve,3500));
          }
          return active&&!options?.signal?.aborted&&result.state==='approved';
        },
        getSignerMetadata:() => ({name:'Trycove temporary wallet'}),
      });
      const session = KhieSignerSession.open({
        endpointUrl:window.location.href,
        handler:provider.value.handle,
        onEndpointChange:value => {if (active) setEndpoint(value);},
        onPaired:() => updateStatus('Wallet paired. Approve requests here when the application asks.'),
        onUnpaired:() => updateStatus('Wallet disconnected.'),
        onError:error => updateStatus(error.message),
      });
      pairWithApplication.current=code=>session.value.pair(code);
      dispose = async () => {
        try {await session.dispose();}
        finally {await provider.dispose();}
      };
      updateStatus('Connecting wallet provider relay…');
      for (const relay of new Set([DEFAULT_KHIE_RELAY_ADDRESS,configuredRelay].filter((value):value is string=>Boolean(value)))) {
        if(!active)return;
        if(await session.value.connectRelay(relay)){
          if(active)setRelayInUse(relay);
          updateStatus('Wallet provider ready. Pair it from the application.');
          return;
        }
      }
      if(active)setRelayUnavailable(true);
    }).catch(() => {
      updateStatus('Wallet provider unavailable.');
      if(active)setRelayUnavailable(true);
    });

    return () => {active = false;pairWithApplication.current=null;void dispose().catch(() => undefined);};
  },[packId,sessionId,resourceId,configuredRelay,durableApprovals,receiptOnly,requests,relayAttempt]);

  const pending=wallet?.approvals.find(approval=>approval.state==='pending');
  const receipt=wallet?.receipt;
  const accounting=wallet?.accounting;
  const approvedPayment=wallet?.approvals.find(item=>item.kind==='payment'&&item.state==='approved');
  return <section className="stack">
    {!receiptOnly&&<><h3>Trycove temporary wallet</h3><p>{status}</p></>}
    {!receiptOnly&&relayUnavailable&&<button type="button" className="button secondary" onClick={()=>{
      setEndpoint('');
      setRelayUnavailable(false);
      retryRelay(attempt=>attempt+1);
    }}>Retry wallet connection</button>}
    {!receiptOnly&&pending&&<section className="stack" aria-label="Wallet approval">
      <h4>{pending.kind==='connect'?'Connect the prepared Pudge wallet?':'Approve campaign creation?'}</h4>
      {pending.kind==='payment'&&wallet?.campaign&&
        <p>“{wallet.campaign.title}” will lock {Number(wallet.campaign.capacity)/100_000_000} testnet CKB in the campaign. Network fee up to 0.01 testnet CKB.</p>}
      <div>{[true,false].map(approve=><button type="button" key={String(approve)} className="button secondary"
        disabled={deciding} onClick={async()=>{
          setDeciding(true);
          setApprovalError('');
          try {
            const result=await requestWalletApproval(requests,{action:'decide',kind:pending.kind,hash:pending.hash,approve});
            setWallet(previous=>previous&&({...previous,approvals:previous.approvals.map(item=>
              item.kind===pending.kind&&item.hash===pending.hash?{...item,state:result.state}:item)}));
          }catch(error){setApprovalError(error instanceof Error?error.message:'Wallet approval unavailable.');}
          finally{setDeciding(false);}
        }}>{approve?'Approve':'Reject'}</button>)}</div>
      {approvalError&&<p role="alert">{approvalError}</p>}
    </section>}
    {!receiptOnly&&approvedPayment?.hash&&(!receipt||['unknown','unavailable'].includes(receipt.status))&&
      <section className="stack" aria-label="Approved campaign submission">
        <p>If CrowdCell paused after approval, submit the same approved transaction from Trycove.</p>
        <button type="button" className="button secondary" disabled={deciding} onClick={async()=>{
          setDeciding(true);
          setApprovalError('');
          try{
            await requestWalletApproval(requests,{action:'resume-payment',hash:approvedPayment.hash});
            setCopyStatus('The approved transaction was sent to Pudge. Trycove is checking confirmation.');
          }catch{setApprovalError('Trycove could not confirm the submission. Retry the same approved transaction.');}
          finally{setDeciding(false);}
        }}>Submit approved campaign</button>
        {approvalError&&<p role="alert">{approvalError}</p>}
      </section>}
    {receipt&&<section className="stack" aria-label="Campaign receipt">
      <h4>{receipt.status==='verified'?'Campaign verified on Pudge':'Waiting for Pudge confirmation'}</h4>
      {receipt.status==='unknown'&&<p>Return to CrowdCell to finish submitting. Trycove will verify this transaction when Pudge receives it.</p>}
      {receipt.status==='unavailable'&&<p>Pudge is temporarily unavailable. This room will check the saved transaction again.</p>}
      {receipt.campaignUrl&&<a href={receipt.campaignUrl} target="_blank" rel="noreferrer">Open campaign on CrowdCell</a>}
      <a href={`https://pudge.explorer.nervos.org/transaction/${receipt.hash}`} target="_blank" rel="noreferrer">View transaction on Pudge Explorer</a>
      {receipt.campaignUrl&&wallet?.campaign&&<p>{Number(wallet.campaign.capacity)/100_000_000} testnet CKB committed to the campaign contract.</p>}
      {accounting&&<>
        <p>{Number(accounting.recoveredShannons)/100_000_000} CKB returned to Trycove. {Number(accounting.retainedShannons)/100_000_000} CKB remains in the creator wallet.</p>
        <p>Creation fee {Number(accounting.creationFeeShannons)/100_000_000} CKB. Recovery fee {Number(accounting.recoveryFeeShannons)/100_000_000} CKB.</p>
        {accounting.sweepTx&&<a href={`https://pudge.explorer.nervos.org/transaction/${accounting.sweepTx}`} target="_blank" rel="noreferrer">View wallet recovery on Pudge Explorer</a>}
        <details>
          <summary>Keep the campaign creator wallet</summary>
          <p>Save this Pudge-only wallet key somewhere private before your Trycove session expires. Import it into a compatible wallet to manage this campaign in CrowdCell. Anyone with the file can control the campaign wallet.</p>
          <button type="button" className="button secondary" onClick={async()=>{
            setApprovalError('');
            try{
              const response=await fetch(requests,{method:'POST',headers:{'content-type':'application/json'},
                body:JSON.stringify({action:'export-creator'})});
              if(!response.ok)throw new Error('The creator wallet backup is unavailable.');
              const url=URL.createObjectURL(await response.blob());
              const link=document.createElement('a');
              link.href=url;
              link.download='pudge-campaign-creator.key';
              link.click();
              setTimeout(()=>URL.revokeObjectURL(url),1000);
            }catch{setApprovalError('The creator wallet backup is unavailable.');}
          }}>Download creator wallet key</button>
          {approvalError&&<p role="alert">{approvalError}</p>}
        </details>
      </>}
    </section>}
    {endpoint && <details>
      <summary>Pair a compatible CKB application</summary>
      <p>Open the application’s Khie pairing flow and scan or paste this code.</p>
      {showRelay&&relayInUse&&<>
        <p>If the app asks for a relay, open its advanced Khie settings, paste this address, and connect before entering the pairing code.</p>
        <label>Khie relay address <textarea readOnly value={relayInUse} onFocus={event=>event.currentTarget.select()}/></label>
      </>}
      <button type="button" className="button secondary" onClick={async () => {
        try {await navigator.clipboard.writeText(endpoint);setCopyStatus('Pairing code copied.');}
        catch {setCopyStatus('Select the pairing code below to copy it.');}
      }}>Copy pairing code</button>
      {copyStatus&&<p role="status">{copyStatus}</p>}
      <textarea readOnly value={endpoint} aria-label="Khie pairing code" onFocus={event=>event.currentTarget.select()}/>
      {durableApprovals&&<div className="stack">
        <label>Application pairing code
          <textarea value={applicationCode} autoComplete="off" spellCheck={false} maxLength={8192}
            onChange={event=>setApplicationCode(event.currentTarget.value)}/>
        </label>
        <button type="button" className="button secondary" disabled={pairing||!applicationCode.trim()}
          onClick={async()=>{
            const pair=pairWithApplication.current;
            if(!pair)return;
            setPairing(true);
            const value=applicationCode.trim();
            setApplicationCode('');
            setCopyStatus('');
            try {
              if(!await pair(value))setCopyStatus('The application could not be paired. Copy its current Khie code and retry.');
            }catch{setCopyStatus('The application could not be paired. Copy its current Khie code and retry.');}
            finally{setPairing(false);}
          }}>{pairing?'Pairing…':'Pair from Trycove'}</button>
      </div>}
    </details>}
  </section>;
}
