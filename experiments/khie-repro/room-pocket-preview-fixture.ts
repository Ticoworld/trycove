import {db} from '../../lib/db';
import {projects} from '../../lib/schema';
import {saveTrialDraft,setTrialPackState} from '../../lib/trials/trial-packs';

async function main(){
 const pack=process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK;
 const origin=process.env.TRYCOVE_POCKET_PREVIEW_ORIGIN;
 const revision=process.env.TRYCOVE_POCKET_PREVIEW_REVISION;
 if(!pack||!origin||!revision||!/^[0-9a-f]{40}$/.test(revision)||process.env.DATABASE_URL||
   process.env.TRYCOVE_MIGRATION_DATABASE_URL||!process.env.TRYCOVE_PGLITE_PATH)throw new Error('An explicitly isolated Pocket preview database and receiver are required.');
 const url=new URL('/app',origin);
 if(url.protocol!=='https:'||url.origin!==origin)throw new Error('Set the exact HTTPS receiver origin.');
 const product=pack+'-product';
 await db.insert(projects).values({id:product,name:'QuotaCell',description:'Prepared Pudge Pocket qualification.',sourceUrl:'https://github.com/Ticoworld/QuotaCell',revision,observedAt:new Date()}).onConflictDoNothing();
 const draft=await saveTrialDraft({
  id:pack,productId:product,description:'Pay 61 testnet CKB from a prepared Pocket and verify the receipt.',
  prerequisites:['Use a browser on the prepared Pudge testnet session.'],
  application:{name:'QuotaCell',url:url.href,network:'CKB Pudge Testnet',version:revision},
  request:{kind:'builder-declared',text:'Verify one bounded delegate payment through Trycove.'},
  tasks:[{id:'pay',title:'Make the prepared payment',instructions:'Open the prepared Pocket. Pair the Trycove temporary wallet. Confirm the 61 CKB payment, then return to verify it here.',observe:['A confirmed delegated payment.']}],
  safety:['Use the prepared identity on Pudge testnet. Never share a private key.'],
  preparedResource:{description:'A funded Pocket with one payment and its preapproved recipient.',allocationMinutes:60,applicationId:'quotacell-playground',launchLabel:'Open prepared Pocket'},
 },db);
 await setTrialPackState(pack,draft.latestVersion,'published',db);
 console.log(JSON.stringify({pack,path:'/trials/rooms/'+pack}));
}

void main().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});
