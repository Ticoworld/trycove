import {randomBytes,randomUUID} from 'node:crypto';
import {mkdir,open,readFile,unlink,writeFile} from 'node:fs/promises';
import {readFileSync,renameSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {SignerCkbPrivateKey,Transaction,type ScriptLike} from '@ckb-ccc/core';
import {checkPudge,inspectPudgeTransaction,pudgeBalance} from '../../lib/trials/pudge-chain';
import {signTemporaryWalletTransaction} from '../../lib/trials/temporary-wallet';
import {client,qualificationWallet,withTrycoveKhie} from './qualification-khie';
import {delegateAddress,ownerAddress} from './standard-transfer-control';

// The operator can survive a failed discovery transport. Keep sends, simulations
// and policy rejections on the original path. A fallback is only for RPC reads.
function installOperatorReadFallback() {
  const fetchPrimary=globalThis.fetch;
  globalThis.fetch=async (input,init)=>{
    const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const alternate=url==='https://testnet.ckb.dev/'?'https://testnet.ckbapp.dev/':
      url==='https://testnet.ckbapp.dev/'?'https://testnet.ckb.dev/':null;
    if(!alternate||init?.method!=='POST'||typeof init.body!=='string')
      return fetchPrimary(input,init);
    const request=JSON.parse(init.body);
    if(typeof request.method!=='string'||!request.method.startsWith('get_'))return fetchPrimary(input,init);
    try{return await fetchPrimary(input,{...init,redirect:'error',signal:AbortSignal.timeout(7000)});}
    catch(error){
      if(!(error instanceof TypeError)&&!(error instanceof DOMException&&error.name==='TimeoutError'))throw error;
      console.warn('QuotaCell discovery transport fallback',request.method);
      try{return await fetchPrimary(alternate,{...init,redirect:'error',signal:AbortSignal.timeout(15000)});}
      catch(cause){throw new Error('Both Pudge transports failed for '+request.method,{cause});}
    }
  };
  return ()=>{globalThis.fetch=fetchPrimary;};
}

type Prepared = {id:string;transaction:string;publicKey:string;genesis:string;fee:string};
type Grant = {publicKey:string;limit:string;perPayment:string;recipient:ScriptLike};
type QuotaCell = {
  actorCreationScope(actor:string):string;
  prepareBrowserOwner(scope:string,request:{id:string;publicKey:string} & (
    {operation:'genesis';sharedLimit:string;delegates:Grant[]} |
    {operation:'deposit';amount:string} | {operation:'close'})):Promise<Prepared>;
  prepareBrowserPayment(pocket:string,payment:{id:string;publicKey:string;amount:string;recipient:string;role:'alice'}):Promise<Prepared>;
  validateBeforeSigning(pocket:string,request:Prepared):Promise<void>;
  persistBrowserSignature(pocket:string,id:string,bytes:string):Promise<void>;
  submitBrowserPayment(pocket:string,id:string,bytes:string,consent:{hash:string;publicKey:string;verifySigner:()=>Promise<string>}):Promise<{state:string}>;
  reconcileBrowser(pocket:string,actor:string,hash:string):Promise<{outcomes:{state:string;txHash:string;pocket:string}[]}>;
  browserState(pocket:string,actor:string):Promise<{
    closed?:boolean;hasFund?:boolean;fundShannons?:string;sharedUsed?:string;policyCapacity?:string;
    delegates?:{role:string;publicKey:string;limit:string;perPayment:string;recipient:string;enabled:boolean}[];
  }>;
};
const minimum = '6100000000';

class DelegateSigner extends SignerCkbPrivateKey {
  constructor(privateKey:string, private readonly pocket:string, private readonly recipient:string) {
    super(client,privateKey);
  }

  override async signOnlyTransaction(transaction:Parameters<SignerCkbPrivateKey['signOnlyTransaction']>[0]) {
    return signTemporaryWalletTransaction({
      resourceId:this.pocket,privateKey:this.privateKey,transaction,client,
      quotaCellGrant:{pocket:this.pocket,recipient:this.recipient},
      policy:{expiresAt:new Date(Date.now()+120_000),maxSpendShannons:BigInt(minimum),maxFeeShannons:1_000_000n},
    });
  }
}
const allocation = process.env.TRYCOVE_QUOTACELL_ALLOCATION ?? '';
if (allocation && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(allocation)) throw new Error('Invalid Pocket allocation name.');
const ownerWallet = process.env.TRYCOVE_QUOTACELL_OWNER_WALLET ?? 'phase1-pudge-owner';
const delegateWallet = process.env.TRYCOVE_QUOTACELL_DELEGATE_WALLET ?? 'phase1-pudge';
if (![ownerWallet,delegateWallet].every(name=>/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))) throw new Error('Invalid isolated wallet directory.');
const ownerDirectory = join(homedir(),'.trycove',ownerWallet,'quotacell');
const directory = join(ownerDirectory,allocation);
const storagePath = join(directory,'operations.json');
const rpcModule = resolve(process.env.TRYCOVE_QUOTACELL_CHECKOUT ?? '../QuotaCell','frontend/src/browserPudge.ts');
const register = process.argv.includes('--register');
const recover = process.argv.includes('--recover-only');

async function readWithFreshIndex<T>(read:()=>Promise<T>):Promise<T> {
  for (let retry=0;;retry++) {
    try { return await read(); }
    catch (error) {
      if (retry>=11 || !(error instanceof Error) || !/Protected fund index changed|awaiting Pocket synchronization|index advanced/i.test(error.message)) throw error;
      await new Promise(resolve => setTimeout(resolve,350+retry*120));
    }
  }
}

async function persisted<T>(filename: string, create: () => T): Promise<T> {
  const file = join(directory,filename);
  try { return JSON.parse(await readFile(file,'utf8')) as T; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const value = create();
  await writeFile(file,JSON.stringify(value),{flag:'wx',mode:0o600});
  return value;
}

function useQuotaCellJournal() {
  let storage: Record<string,string> = {};
  try { storage = JSON.parse(readFileSync(storagePath,'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string,value: string) => {
      const next = {...storage,[key]:value};
      writeFileSync(storagePath+'.new',JSON.stringify(next),{mode:0o600});
      renameSync(storagePath+'.new',storagePath);
      storage = next;
    },
  }});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
    locks:{request:(_scope:string,operation:()=>Promise<unknown>) => operation()},
  }});
  return () => Object.values(storage).flatMap(value => JSON.parse(value) as {
    hash:string;state:string;targetPocket?:string;signed?:string;payment:{id:string};
  }[]);
}

async function moveManagedFeeCell(label:string,from:SignerCkbPrivateKey,to:SignerCkbPrivateKey,amount?:bigint,sponsor?:SignerCkbPrivateKey) {
  const destination=await to.getRecommendedAddressObj();
  const journal=join(directory,label+'.json');
  const previous=await readFile(journal,'utf8').catch(error=>{
    if(error.code!=='ENOENT')throw error;
    return null;
  });
  const fee=100_000n;
  let payment:Transaction;
  if(previous)payment=Transaction.fromBytes(JSON.parse(previous).transaction);
  else {
    const source=await from.getRecommendedAddressObj();
    const {cells}=await client.findCellsPaged({script:source.script,scriptType:'lock',scriptSearchMode:'exact'},'asc',64);
    const threshold=(amount??6_100_000_000n)+(sponsor?0n:fee)+(amount?6_100_000_000n:0n);
    const cell=cells.find(cell=>!cell.cellOutput.type&&cell.outputData==='0x'&&cell.cellOutput.capacity>=threshold);
    if(!cell&&sponsor&&!cells.length)return;
    if(!cell)throw new Error('The isolated wallet cannot cover '+label+'.');
    const payout=amount??cell.cellOutput.capacity-(sponsor?0n:fee);
    const outputs=[{lock:destination.script,capacity:payout}];
    if(amount) outputs.push({lock:source.script,capacity:cell.cellOutput.capacity-payout-fee});
    const inputs=[{previousOutput:cell.outPoint}];
    if(sponsor){
      const feeSource=await sponsor.getRecommendedAddressObj();
      const available=await client.findCellsPaged({script:feeSource.script,scriptType:'lock',scriptSearchMode:'exact'},'asc',64);
      const feeCell=available.cells.find(item=>!item.cellOutput.type&&item.outputData==='0x'&&item.cellOutput.capacity>=6_100_000_000n+fee);
      if(!feeCell)throw new Error('The recovery owner has no eligible fee cell.');
      inputs.push({previousOutput:feeCell.outPoint});
      outputs.push({lock:feeSource.script,capacity:feeCell.cellOutput.capacity-fee});
    }
    let tx=await from.prepareTransaction(Transaction.from({inputs,outputs,outputsData:outputs.map(()=> '0x')}));
    if(sponsor)tx=await sponsor.prepareTransaction(tx);
    payment=await from.signOnlyTransaction(tx);
    if(sponsor)payment=await sponsor.signOnlyTransaction(payment);
    await writeFile(journal,JSON.stringify({transaction:payment.toHex()}),{mode:0o600,flag:'wx'});
  }
  const hash=payment.hash();
  if(!payment.outputs[0].lock.eq(destination.script)||payment.outputs[0].type||
    (amount!==undefined&&payment.outputs[0].capacity!==amount))throw new Error('Journaled '+label+' does not match its destination.');
  const expected={address:destination.toString(),shannons:payment.outputs[0].capacity.toString()};
  const initial=await inspectPudgeTransaction(hash,expected);
  if(initial.status==='unknown'){
    await client.estimateCycles(payment);
    if(await client.sendTransaction(payment)!==hash)throw new Error('Pudge returned a different fee-cell transaction.');
  }
  for(let attempt=0;attempt<50;attempt++){
    const receipt=await inspectPudgeTransaction(hash,expected);
    if(receipt.status==='committed'&&receipt.confirmations>=2){
      if(receipt.expectedAction!=='matched')throw new Error('The confirmed '+label+' does not match.');
      console.log(JSON.stringify({stage:label,hash,...receipt}));
      return;
    }
    if(receipt.status==='rejected')throw new Error(label+' was rejected by Pudge.');
    await new Promise(resolve=>setTimeout(resolve,4_000));
  }
  throw new Error(label+' is awaiting confirmation. Rerun to reuse the journal.');
}

const fundManagedDelegate=(owner:SignerCkbPrivateKey,delegate:SignerCkbPrivateKey)=>
  moveManagedFeeCell('delegate-funding',owner,delegate,6_200_000_000n);
const recoverManagedWallet=(delegate:SignerCkbPrivateKey,owner:SignerCkbPrivateKey)=>
  moveManagedFeeCell('delegate-recovery',delegate,owner);

async function main() {
  if (process.argv.includes('--help')) {
    console.log('Run from Trycove with the checked-out QuotaCell receiver and funded isolated Pudge wallets.');
    console.log('Set TRYCOVE_QUOTACELL_ALLOCATION to a unique ID. Use --prepare-only to create, fund and verify one allocation without paying or closing it.');
    console.log('Use the same allocation ID without --prepare-only to qualify payment and recover the remaining funds.');
    console.log('Use --register with a unique allocation ID to replenish the configured room, or --recover-only after the room allocation ends.');
    console.log('Set TRYCOVE_QUOTACELL_CHECKOUT, TRYCOVE_QUOTACELL_OWNER_WALLET, TRYCOVE_QUOTACELL_OWNER_ADDRESS, TRYCOVE_QUOTACELL_DELEGATE_WALLET and TRYCOVE_QUOTACELL_DELEGATE_ADDRESS to override local defaults.');
    return;
  }
  if ((register||recover)&&!allocation) throw new Error('Managed room operations require a unique allocation ID.');
  if ((register||recover)&&!process.env.DATABASE_URL&&process.env.TRYCOVE_ROOM_PREVIEW_PGLITE!=='1')
    throw new Error('Managed Pocket operations require an explicit PostgreSQL connection or isolated PGlite preview.');
  await mkdir(directory,{recursive:true});
  // One operator owns the local journal. Leave it in place after an unclean exit
  // until the previous process is confirmed stopped.
  const lockPath = join(ownerDirectory,'run.lock');
  const lock = await open(lockPath,'wx',0o600);
  const restoreFetch=installOperatorReadFallback();
  try {
    await checkPudge();
    await lock.writeFile(String(process.pid));
    const keys = await persisted('test-actors.json',() => ({
      secondDelegate:'0x'+randomBytes(32).toString('hex'),
      firstRecipient:'0x'+randomBytes(32).toString('hex'),
      secondRecipient:'0x'+randomBytes(32).toString('hex'),
    }));
    const ids = await persisted('request-ids.json',() => ({
      genesis:randomUUID(),deposit:randomUUID(),payment:randomUUID(),close:randomUUID(),
    }));
    const owner = await qualificationWallet(ownerWallet,process.env.TRYCOVE_QUOTACELL_OWNER_ADDRESS ?? ownerAddress);
    const room = register||recover ? await import('./room-pocket-inventory') : undefined;
    const managed = room ? await persisted('managed-identity.json',()=>({id:randomUUID(),key:'0x'+randomBytes(32).toString('hex')})) : null;
    const delegate = managed ? new SignerCkbPrivateKey(client,managed.key) :
      await qualificationWallet(delegateWallet,process.env.TRYCOVE_QUOTACELL_DELEGATE_ADDRESS ?? delegateAddress);
    if (room&&managed) {
      if (recover) await room.retireRoomPocket(managed.id);
      else {
        await room.reserveRoomPocket({resourceId:managed.id,delegateAddress:await delegate.getRecommendedAddress(),privateKey:managed.key});
        await fundManagedDelegate(owner,delegate);
      }
    }
    const [ownerKey,delegateKey,secondKey] = await Promise.all([
      owner.getIdentity(),delegate.getIdentity(),new SignerCkbPrivateKey(client,keys.secondDelegate).getIdentity(),
    ]);
    const [recipient,secondRecipient] = await Promise.all([
      new SignerCkbPrivateKey(client,keys.firstRecipient).getRecommendedAddressObj(),
      new SignerCkbPrivateKey(client,keys.secondRecipient).getRecommendedAddressObj(),
    ]);
    const records = useQuotaCellJournal();
    if (!records().length) {
      const [ownerFunds,delegateFunds] = await Promise.all([
        pudgeBalance(await owner.getRecommendedAddress()),pudgeBalance(await delegate.getRecommendedAddress()),
      ]);
      if (ownerFunds < 79_502_000_000n || delegateFunds < 6_101_000_000n) {
        throw new Error('Isolated funds do not cover the Pocket, deposit, ordinary change, and bounded fees.');
      }
    }
    const app: QuotaCell = await import(pathToFileURL(rpcModule).href);
    const creation = app.actorCreationScope(ownerKey);
    async function execute(
      scope:string,id:string,label:string,prepare:()=>Promise<Prepared>,signer:SignerCkbPrivateKey,
      expected?:{address:string;shannons:string},
    ) {
      const previous = records().find(entry => entry.payment.id === id);
      const publicKey = await signer.getIdentity();
      let hash = previous?.hash;
      if (!previous || previous.state === 'prepared' || previous.state === 'signed') {
        let signed = previous?.signed;
        if (!signed) {
          let prepared:Prepared;
          try{prepared=await readWithFreshIndex(prepare);}
          catch(cause){throw new Error(label+' preparation failed',{cause});}
          try{await app.validateBeforeSigning(scope,prepared);}
          catch(cause){throw new Error(label+' live input validation failed before signing',{cause});}
          const transaction = Transaction.fromBytes(prepared.transaction);
          hash = transaction.hash();
          if (label === 'payment') {
            signed = await withTrycoveKhie(signer,request => request.toHex() === transaction.toHex(),
              async connector => {
                if (await connector.getIdentity() !== publicKey) throw new Error('Unexpected Khie delegate identity.');
                return (await connector.signOnlyTransaction(transaction)).toHex();
              });
          } else {
            signed = (await signer.signOnlyTransaction(transaction)).toHex();
          }
          await app.persistBrowserSignature(scope,id,signed);
        }
        if (!hash) throw new Error('Missing signed transaction hash.');
        const submitted = await app.submitBrowserPayment(scope,id,signed,{hash,publicKey,verifySigner:() => signer.getIdentity()});
        if (submitted.state === 'error' || submitted.state === 'rejected') throw new Error(JSON.stringify(submitted));
        console.log(JSON.stringify({stage:label,status:submitted.state,hash}));
      }
      if (!hash) throw new Error('Missing journaled transaction hash.');
      for (let attempt=0; attempt<50; attempt++) {
        const receipt = await inspectPudgeTransaction(hash,expected);
        if (receipt.status === 'committed' && receipt.confirmations >= 2) {
          if (expected && receipt.expectedAction !== 'matched') throw new Error(label+' receipt verification failed.');
          const result = await app.reconcileBrowser(scope,publicKey,hash);
          const outcome = result.outcomes.find(item => item.txHash === hash && item.state === 'committed');
          if (!outcome) throw new Error('QuotaCell did not reconcile '+label+'.');
          console.log(JSON.stringify({stage:label,hash,...receipt,pocket:outcome.pocket}));
          return outcome.pocket;
        }
        if (receipt.status === 'rejected') throw new Error(label+' rejected by Pudge.');
        await new Promise(resolve => setTimeout(resolve,4_000));
      }
      throw new Error(label+' confirmation pending. Rerun to reconcile the existing request.');
    }
    const pocket = await execute(creation,ids.genesis,'genesis',() => app.prepareBrowserOwner(creation,{
      id:ids.genesis,publicKey:ownerKey,operation:'genesis',sharedLimit:minimum,
      delegates:[{publicKey:delegateKey,recipient:recipient.script,limit:minimum,perPayment:minimum},
        {publicKey:secondKey,recipient:secondRecipient.script,limit:minimum,perPayment:minimum}],
    }),owner);
    if (!/^0x[0-9a-f]{64}$/.test(pocket)) throw new Error('Unexpected Pocket identifier.');
    await execute(pocket,ids.deposit,'deposit',() => app.prepareBrowserOwner(pocket,{
      id:ids.deposit,publicKey:ownerKey,operation:'deposit',amount:'134',
    }),owner);

    if (recover&&room&&managed) {
      await execute(pocket,ids.close,'close',() => app.prepareBrowserOwner(pocket,{
        id:ids.close,publicKey:ownerKey,operation:'close',
      }),owner);
      const state=await readWithFreshIndex(()=>app.browserState(pocket,ownerKey));
      if(!state.closed||state.hasFund||state.policyCapacity!=='13400000000')throw new Error('Pocket recovery is not yet confirmed.');
      await recoverManagedWallet(delegate,owner);
      await moveManagedFeeCell('recipient-recovery',new SignerCkbPrivateKey(client,keys.firstRecipient),owner,undefined,owner);
      await room.recordRoomPocketRecovery(managed.id,pocket);
      return;
    }

    const payment = {id:ids.payment,publicKey:delegateKey,amount:'61',recipient:recipient.script.args,role:'alice' as const};
    if (register||process.argv.includes('--prepare-only')) {
      const state = await readWithFreshIndex(() => app.browserState(pocket,delegateKey));
      const grant = state.delegates?.find(item => item.role === 'alice');
      if (state.closed || state.fundShannons !== '13400000000' || state.sharedUsed !== '0' ||
        !grant?.enabled || grant.publicKey !== delegateKey || grant.recipient !== recipient.script.args ||
        grant.limit !== minimum || grant.perPayment !== minimum) throw new Error('Fresh allocation is not ready.');
      if (room&&managed) await room.publishRoomPocket(managed.id,{pocket,recipient:recipient.script.args});
      console.log(JSON.stringify({stage:'ready',pocket,resourceId:managed?.id,delegate:await delegate.getRecommendedAddress(),
        recipient:recipient.toString(),paymentCkb:61,allocation,signingGrant:{pocket,recipient:recipient.script.args}}));
      return;
    }
    if (!records().some(entry => entry.payment.id === ids.close && entry.state === 'committed')) {
      const state = await readWithFreshIndex(() => app.browserState(pocket,delegateKey));
      if (!state.closed) {
        const grant = state.delegates?.find(item => item.role === 'alice');
        if (!grant?.enabled || grant.publicKey !== delegateKey || grant.limit !== minimum ||
          grant.perPayment !== minimum || grant.recipient !== recipient.script.args) {
          throw new Error('Canonical Pocket delegate terms did not match.');
        }
        try {
          await readWithFreshIndex(() => app.prepareBrowserPayment(pocket,{...payment,id:randomUUID(),amount:'62'}));
          throw new Error('Over-limit payment unexpectedly prepared.');
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'Payment exceeds per-payment limit') throw error;
          console.log(JSON.stringify({stage:'per-payment-limit',rejectedCkb:62}));
        }
      }
    }
    const delegateSigner = new DelegateSigner(delegate.privateKey,pocket,recipient.script.args);
    await execute(pocket,ids.payment,'payment',() => app.prepareBrowserPayment(pocket,payment),delegateSigner,
      {address:recipient.toString(),shannons:minimum});
    if (!records().some(entry => entry.payment.id === ids.close && entry.state === 'committed')) {
      const state = await readWithFreshIndex(() => app.browserState(pocket,delegateKey));
      if (!state.closed && (state.sharedUsed !== minimum || state.fundShannons !== '7300000000')) {
        throw new Error('Canonical Pocket counters or recoverable capacity did not match.');
      }
      if (!state.closed) {
        try {
          await readWithFreshIndex(() => app.prepareBrowserPayment(pocket,{...payment,id:randomUUID()}));
          throw new Error('Second payment unexpectedly prepared.');
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'payment exceeds limits or output minimum') throw error;
          console.log(JSON.stringify({stage:'cumulative-limit',rejectedCkb:61}));
        }
      }
    }
    await execute(pocket,ids.close,'close',() => app.prepareBrowserOwner(pocket,{
      id:ids.close,publicKey:ownerKey,operation:'close',
    }),owner,{address:await owner.getRecommendedAddress(),shannons:'7300000000'});
    const recovered = await readWithFreshIndex(() => app.browserState(pocket,ownerKey));
    if (!recovered.closed || recovered.hasFund || recovered.policyCapacity !== '13400000000') {
      throw new Error('Canonical Pocket recovery state did not match.');
    }
    console.log(JSON.stringify({stage:'recovered',pocket,returnedProtectedCkb:73,remainingPolicyCkb:134}));
  } finally {
    restoreFetch();
    await lock.close();
    await unlink(lockPath);
  }
}

void main().then(()=>process.exit(0)).catch(error => {console.error(error);process.exit(1);});
