import {readFileSync} from 'node:fs';
async function main(){
if(new URL(process.env.DATABASE_URL??'http://invalid').hostname!=='ep-plain-flower-bj9pk02x.c-3.eu-west-2.aws.neon.tech')throw new Error('Wrong fixture target.');
const {db}=await import('../lib/db');
const {projects,preparedResources}=await import('../lib/schema');
const {saveTrialDraft,setTrialPackState}=await import('../lib/trials/trial-packs');
const id=readFileSync('C:/Users/timot/AppData/Local/Temp/quotacell-pg02-fresh-TKFdhO/resource-id.txt','utf8');
await db.insert(projects).values({id:'pg02-local-fixture',name:'QuotaCell test fixture',description:'Isolated Playground acceptance',sourceUrl:'https://example.com',revision:'fixture',observedAt:new Date()});
await saveTrialDraft({id:'pg02-local-fixture',productId:'pg02-local-fixture',description:'Try a delegated payment on Pudge.',prerequisites:[],request:{kind:'builder-declared',text:'Can a tester complete a delegated payment?'},application:{name:'QuotaCell',url:'https://example.com',network:'Pudge testnet',version:'isolated fixture'},tasks:[{id:'pay',title:'Make a delegated payment',instructions:'Open the Playground and review a 61 CKB testnet payment.',observe:['Record what happened.']}],safety:['Use testnet only.'],preparedResource:{description:'A dedicated testnet identity and Pocket.',allocationMinutes:120}});
await setTrialPackState('pg02-local-fixture',1,'published');
await db.insert(preparedResources).values({id,packId:'pg02-local-fixture',packVersion:1,label:'Dedicated test scenario',kind:'identity',launchUrl:'http://127.0.0.1:5173/'});
console.log('Isolated Playground fixture prepared.');process.exit(0);
}
main().catch(()=>{console.error('Isolated fixture setup failed.');process.exit(1)});
