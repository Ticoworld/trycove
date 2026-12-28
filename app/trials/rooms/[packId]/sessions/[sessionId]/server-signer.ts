import {Address,ClientPublicTestnet,Signer,SignerCkbPublicKey,SignerSignType,SignerType,Transaction,type BytesLike,type TransactionLike} from '@ckb-ccc/core';

export type WalletResource={packId:string;sessionId:string;resourceId:string};
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

/** A CCC signer whose key stays on Trycove's server. */
export class ServerSigner extends Signer {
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

  /**
   * Khie remembers a failed answer for good, so one dropped connection would end the application's request.
   * The server returns the same signature for the same transaction, which makes repeating it safe.
   */
  private async call(operation:string,body:Record<string,unknown>) {
    const deadline = Date.now()+90_000;
    for (let attempt=0;;attempt++) {
      let failure = new Error('Temporary wallet request rejected.');
      try {
        const response = await fetch(this.endpoint+'/sign',{
          method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(30_000),
          body:JSON.stringify({...body,...this.resource,operation,sessionToken:''}),
        });
        const result = await response.json().catch(()=>({}));
        if (response.ok) return result;
        failure = new Error(result.error ?? failure.message);
        if (response.status<500) throw Object.assign(failure,{final:true});
      } catch (error) {
        if ((error as {final?:boolean}).final) throw error;
        if (error instanceof Error) failure = error;
      }
      if (Date.now()>=deadline) throw failure;
      await pause(Math.min(1500*(attempt+1),5000));
    }
  }
}
