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
const directory = join(homedir(),'.trycove',ownerWallet,'quotacell',allocation);
const storagePath = join(directory,'operations.json');
const rpcModule = resolve(process.env.TRYCOVE_QUOTACELL_CHECKOUT ?? '../QuotaCell','frontend/src/browserPudge.ts');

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

async function main() {
  if (process.argv.includes('--help')) {
    console.log('Run from Trycove with the checked-out QuotaCell receiver and funded isolated Pudge wallets.');
    console.log('Set TRYCOVE_QUOTACELL_ALLOCATION to a unique ID. Use --prepare-only to create, fund and verify one allocation without paying or closing it.');
    console.log('Use the same allocation ID without --prepare-only to qualify payment and recover the remaining funds.');
    console.log('Set TRYCOVE_QUOTACELL_CHECKOUT, TRYCOVE_QUOTACELL_OWNER_WALLET, TRYCOVE_QUOTACELL_OWNER_ADDRESS, TRYCOVE_QUOTACELL_DELEGATE_WALLET and TRYCOVE_QUOTACELL_DELEGATE_ADDRESS to override local defaults.');
    return;
  }
  await checkPudge();
  await mkdir(directory,{recursive:true});
  // One operator owns the local journal. Leave it in place after an unclean exit
  // until the previous process is confirmed stopped.
  const lockPath = join(directory,'run.lock');
  const lock = await open(lockPath,'wx',0o600);
  try {
    await lock.writeFile(String(process.pid));
    const keys = await persisted('test-actors.json',() => ({
      secondDelegate:'0x'+randomBytes(32).toString('hex'),
      firstRecipient:'0x'+randomBytes(32).toString('hex'),
      secondRecipient:'0x'+randomBytes(32).toString('hex'),
    }));
    const ids = await persisted('request-ids.json',() => ({
      genesis:randomUUID(),deposit:randomUUID(),payment:randomUUID(),close:randomUUID(),
    }));
    const [owner,delegate] = await Promise.all([
      qualificationWallet(ownerWallet,process.env.TRYCOVE_QUOTACELL_OWNER_ADDRESS ?? ownerAddress),
      qualificationWallet(delegateWallet,process.env.TRYCOVE_QUOTACELL_DELEGATE_ADDRESS ?? delegateAddress),
    ]);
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
          const prepared = await readWithFreshIndex(prepare);
          await app.validateBeforeSigning(scope,prepared);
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

    const payment = {id:ids.payment,publicKey:delegateKey,amount:'61',recipient:recipient.script.args,role:'alice' as const};
    if (process.argv.includes('--prepare-only')) {
      const state = await readWithFreshIndex(() => app.browserState(pocket,delegateKey));
      const grant = state.delegates?.find(item => item.role === 'alice');
      if (state.closed || state.fundShannons !== '13400000000' || state.sharedUsed !== '0' ||
        !grant?.enabled || grant.publicKey !== delegateKey || grant.recipient !== recipient.script.args ||
        grant.limit !== minimum || grant.perPayment !== minimum) throw new Error('Fresh allocation is not ready.');
      console.log(JSON.stringify({stage:'ready',pocket,delegate:await delegate.getRecommendedAddress(),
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
    await lock.close();
    await unlink(lockPath);
  }
}

void main().catch(error => {console.error(error);process.exitCode=1;});
