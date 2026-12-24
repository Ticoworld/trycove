import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {createCipheriv,publicEncrypt,randomBytes,constants} from 'node:crypto';
import {writeFile,rename} from 'node:fs/promises';

const require=createRequire(join(process.env.RUNNER_TEMP,'trycove-browser','package.json'));
const {chromium}=require('playwright-core');
const {Client}=require('pg');
const origin='https://trycove-phase1-preview-git-4737b2-timothy-chinecherems-projects.vercel.app';
const cookieSecret=process.env.TC_PREVIEW_ACCESS?.trim();
const users=JSON.parse(process.env.TC_AUTH_USERS??'[]');
const dsn=process.env.TC_DB_URL;
const quotaAccess=process.env.TC_QUOTA_ACCESS?.trim();
const passB=process.env.TC_PASS_B;
const passBCode=process.env.TC_PASS_B_CODE?.trim();
const releaseCheck=passB==='paused'||passB==='open';
const resume=process.env.TC_PASS_A_FIBER==='true'&&process.env.TC_PASS_A_FIBER_RESUME
 ? JSON.parse(process.env.TC_PASS_A_FIBER_RESUME) : null;
for(const name of ['TC_PREVIEW_ACCESS','TC_AUTH_USERS','TC_DB_URL','TC_QUOTA_ACCESS','TC_PASS_A_FIBER_RESUME','TC_PASS_B_CODE']) delete process.env[name];
assert(cookieSecret&&users.length===2&&dsn,'Isolated acceptance environment is incomplete');
const safeLog=(stage,fields={})=>console.log(JSON.stringify({stage,...fields}));
const errorType=e=>e?.name==='TimeoutError'?'TimeoutError':e?.code??'check-failed';
let failure=false;
let runCheckpoint;
async function check(stage,fn){
  try{await fn();}
  catch(error){failure=true;safeLog(stage,{result:'FAIL',error:errorType(error)});}
}

if(!releaseCheck)await check('postgres',async()=>{
 const direct=new URL(dsn);
 assert(direct.hostname.endsWith('.neon.tech')&&direct.pathname==='/trycove_integration'&&
  direct.username==='phase15_preview'&&direct.searchParams.get('sslmode')==='verify-full');
 const pooled=new URL(direct);pooled.hostname=pooled.hostname.replace('.', '-pooler.');
 for(const [endpoint,url] of [['direct',direct],['pooled',pooled]]){
  const client=new Client({connectionString:url.href,connectionTimeoutMillis:30000});
  const ms=()=>Math.round(performance.now()-start);
  const start=performance.now(), timing={};
  client.connection.stream.once('lookup',()=>timing.dns=ms());
  client.connection.once('connect',()=>timing.tcp=ms());
  client.connection.once('sslconnect',()=>client.connection.stream.once('secureConnect',()=>timing.tls=ms()));
  try{
   await client.connect();timing.ready=ms();
   assert(client.connection.stream.authorized);
   const first=ms();
   const db=await client.query('select current_database() db,current_user role');
   timing.firstQuery=ms()-first;assert.equal(db.rows[0].role,'phase15_preview');
   const warm=ms();
   await client.query('begin read only');
   const rooms=await client.query("select id from trial_packs where id in ('integration-fiber','integration-quotacell')");
   assert.equal(rooms.rowCount,2);await client.query('rollback');
   timing.warmTransaction=ms()-warm;
   safeLog('postgres',{endpoint,...timing});
  }finally{await client.end();}
 }
});

const browser=await chromium.launch({headless:true,args:['--disable-background-timer-throttling',
 '--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
try{
 async function previewContext(){
  const context=await browser.newContext();
  const entry=await context.request.get(origin+'/',{headers:{
   'x-vercel-protection-bypass':cookieSecret,'x-vercel-set-bypass-cookie':'true',
  },maxRedirects:0,timeout:30000});
  const cookies=await context.cookies(origin);
  safeLog('preview-cookie-establishment',{status:entry.status(),secureCookies:cookies.filter(item=>item.secure).length});
  assert(entry.status()<400);
  assert(cookies.some(item=>item.secure),'Deployment protection cookie unavailable');
  const probe=await context.request.get(origin+'/trials',{maxRedirects:0});
  safeLog('preview-cookie-only',{status:probe.status()});
  assert.equal(probe.status(),200);
  return context;
 }
 async function session(account){
  const context=await previewContext();
  const loginAt=performance.now();
  const login=await context.request.post(origin+'/api/auth/sign-in/email',{
   headers:{origin,referer:origin+'/account'},data:{email:account.email,password:account.password},maxRedirects:0});
  assert.equal(login.status(),200);
  safeLog('neon-auth',{ms:Math.round(performance.now()-loginAt)});
  return context;
 }
 if(releaseCheck)await check('pass-b',async()=>{
  const [anon,owner,other]=await Promise.all([previewContext(),...users.map(session)]);
  const room='/trials/rooms/integration-fiber';
  const khie='/trials/rooms/integration-ccc';
  for(const path of ['/','/projects','/trials',khie,room]){
   const response=await anon.request.get(origin+path,{maxRedirects:0});
   assert.equal(response.status(),200,path);
  }
  safeLog('pass-b-public-discovery',{result:'PASS'});
  assert.equal((await owner.request.get(origin+'/api/scenario-preview')).status(),404);
  safeLog('pass-b-native-worker-disabled',{result:'PASS'});
  const startButton=page=>page.getByRole('button',{name:'Start',exact:true});
  const load=async(context,path)=>{const page=await context.newPage();await page.goto(origin+path);return page;};
  const ownerPage=await load(owner,room);
  if(passB==='paused'){
   await ownerPage.getByText('This can’t be started right now.',{exact:true}).waitFor();
   assert.equal(await startButton(ownerPage).count(),0);
   safeLog('pass-b-restored-admission-paused',{result:'PASS'});
   return;
  }
  for(const visitor of [anon,other]){
   const page=await load(visitor,room);
   await page.getByText(/Funded access is by invitation/).waitFor();
   assert.equal(await startButton(page).count(),0);
  }
  assert(passBCode);
  const enter=async(page,code)=>{
   await page.getByLabel('Preview access code').fill(code);
   await startButton(page).click();
  };
  await enter(ownerPage,'invalid-admission');
  await ownerPage.getByRole('alert').filter({hasText:'Enter the preview access code to start.'}).waitFor();
  const actionPromise=ownerPage.waitForRequest(request=>request.method()==='POST'&&
   request.url()===origin+room&&Boolean(request.headers()['next-action']));
  await enter(ownerPage,passBCode);
  await ownerPage.waitForURL('**/sessions/*');
  const action=await actionPromise;
  const sessionUrl=new URL(ownerPage.url());
  assert.equal(sessionUrl.origin,origin);
  const access=(await owner.cookies(sessionUrl.href)).find(cookie=>cookie.name==='trycove_trial_access');
  assert(access?.secure&&access.httpOnly);
  const fiberLink=ownerPage.getByRole('link',{name:'Open Fiber playground'});
  const fiberUrl=new URL(await fiberLink.getAttribute('href'),sessionUrl);
  assert.equal(fiberUrl.origin,origin);
  for(const visitor of [anon,other]){
   const denial=await visitor.request.post(origin+room,{
    headers:{origin,'next-action':action.headers()['next-action'],'content-type':action.headers()['content-type']},
    data:action.postDataBuffer(),maxRedirects:0,
   });
   const output=await denial.text();
   assert(denial.status()>=400||(/^1:null$/m.test(output)&&!output.includes('"sessionId"')));
   await visitor.addCookies([access]);
   for(const url of [sessionUrl,fiberUrl]){
    const res=await visitor.request.get(url.href,{maxRedirects:0});
    assert(res.status()===404||/NEXT_HTTP_ERROR_FALLBACK;404/.test(await res.text()));
   }
  }
  safeLog('pass-b-restored-admission-open',{result:'PASS',invalidCodeRejected:true,crossUserCookieRejected:true});
  await check('pass-b-structured-trial',async()=>{
  const structured=await load(anon,'/trials/rooms/integration-ckb');
  await startButton(structured).click();
  await structured.waitForURL('**/sessions/*');
  for(let step=0;step<20;step++){
   await structured.getByRole('button',{name:'It worked',exact:true}).click();
   await structured.getByText('Saved',{exact:true}).waitFor();
   const review=structured.getByRole('button',{name:'Check my answers',exact:true});
   if(await review.isVisible()){await review.click();break;}
   await structured.getByRole('button',{name:'Next step',exact:true}).click();
  }
  await structured.getByRole('button',{name:'Finish trial',exact:true}).click();
  await structured.getByRole('heading',{name:'You went all the way down.'}).waitFor();
  await structured.reload();
  await structured.getByRole('heading',{name:'You went all the way down.'}).waitFor();
  await structured.getByText('Receipts',{exact:true}).click();
  await structured.getByText(/Latest receipt SHA-256 verified/).waitFor();
  safeLog('pass-b-structured-trial',{result:'PASS'});
  });
  await check('pass-b-fiber',async()=>{
  await ownerPage.goto(fiberUrl.href);
  await ownerPage.getByRole('button',{name:'Start browser Fiber node'}).click();
  await ownerPage.getByText('Connected to Bottle',{exact:true}).waitFor({timeout:150000});
  const bundle=await ownerPage.evaluate(()=>performance.getEntriesByType('resource')
   .filter(entry=>entry.name.includes('/_next/static/')&&entry.decodedBodySize>5_000_000)
   .sort((left,right)=>right.decodedBodySize-left.decodedBodySize)
   .map(entry=>({url:entry.name,decodedBytes:entry.decodedBodySize}))[0]);
  assert(bundle&&new URL(bundle.url).origin===origin);
  const cached=await owner.request.get(bundle.url,{maxRedirects:0});
  assert.equal(cached.status(),200);
  assert.match(cached.headers()['cache-control']??'',/\bimmutable\b/i);
  safeLog('pass-b-fiber',{result:'PASS',peer:true,wasmImmutable:true,decodedBytes:bundle.decodedBytes});
  });
  await check('pass-b-ccc',async()=>{
  const ccc=await load(owner,khie);
  ccc.on('dialog',dialog=>dialog.type()==='confirm'&&dialog.message()==='Approve this wallet request?'
   ? dialog.accept() : dialog.dismiss());
  await enter(ccc,passBCode);
  await ccc.waitForURL('**/sessions/*');
  const link=ccc.getByRole('link',{name:'Open CCC App',exact:true}).first();
  const destination=new URL(await link.getAttribute('href'));
  assert.equal(destination.origin,'https://app.ckbccc.com');
  const external=await browser.newContext();
  const receiver=await external.newPage();
  await receiver.goto(destination.href);
  await ccc.bringToFront();
  await ccc.getByText('Pair a compatible CKB application',{exact:true}).click({timeout:90000});
  const pairing=await ccc.getByLabel('Khie pairing code').inputValue();
  assert(pairing.length>30);
  const relay=await ccc.getByLabel('Khie relay address').inputValue();
  assert.match(relay,/^\/dns4\/trycove-khie-vercel-lab\.vercel\.app\/tcp\/443\/wss\/p2p\//);
  safeLog('pass-b-ccc-provider-reserved');
  await receiver.bringToFront();
  await receiver.getByText('Transfer',{exact:true}).first().click();
  await receiver.getByRole('button',{name:/connect wallet/i}).first().click();
  await receiver.getByRole('button',{name:/Khie/i}).last().click();
  await receiver.getByRole('button',{name:/^Advanced settings$/i}).click();
  await receiver.getByRole('textbox',{name:'Relay multiaddr'}).fill(relay);
  await receiver.getByRole('button',{name:/^(Connect relay|Reconnect)$/i}).click();
  await receiver.getByText('Tap to copy pairing code',{exact:true}).waitFor({timeout:90000});
  safeLog('pass-b-ccc-receiver-reserved');
  await receiver.getByRole('textbox',{name:'Wallet pairing code',exact:true}).fill(pairing);
  await receiver.getByRole('button',{name:'Connect',exact:true}).click();
  await ccc.getByText(/Wallet paired\. Approve requests here/).waitFor({timeout:90000});
  await receiver.getByRole('button',{name:/Open wallet/i}).first().waitFor({timeout:90000});
  await external.close();
  safeLog('pass-b-ccc',{result:'PASS',paired:true});
  });
 });
 if(!releaseCheck&&quotaAccess)await check('quota-browser',async()=>{
  const expected='0x14188ca496ea84c3c3ce2e1e9073be033f801fc87d0233d8a3e9dcbe48d258c7';
  const receiver='https://trycove-quotacell-app-lab.vercel.app';
  const db=new Client({connectionString:dsn,connectionTimeoutMillis:30000});
  try{
   await db.connect();
   const {rows}=await db.query(`select r.enabled,r.assigned_session_id is not null as assigned,r.launch_url,w.recovered_at is not null as recovered
    from prepared_resources r join managed_quota_cell_wallets w on w.resource_id=r.id
    where r.pack_id='integration-quotacell' and w.pocket=$1`,[expected]);
   assert.equal(rows.length,1);
   if(rows[0].assigned||rows[0].recovered||!rows[0].enabled){
    safeLog('quota-journal',{assigned:rows[0].assigned,recovered:rows[0].recovered,eligible:false});
    return;
   }
   assert.equal(new URL(rows[0].launch_url).origin,receiver);
  }finally{await db.end();}
  const context=await session(users[0]);
  const external=await browser.newContext();
  const app=await external.newPage();
  // Check the real receiver before spending the single-use admission.
  const opened=await app.goto(receiver+'/?pocket='+expected,{waitUntil:'domcontentloaded'});
  safeLog('quota-receiver-http',{status:opened?.status()});
  await app.getByRole('button',{name:'Connect wallet',exact:true}).click({timeout:30000});
  await app.getByRole('button',{name:/Khie/}).click({timeout:30000});
  safeLog('quota-receiver',{khie:true});
  const page=await context.newPage();
  let approvals=0;
  page.on('dialog',async dialog=>{
   if(dialog.type()==='confirm' && /^Approve this (wallet request|transaction with the temporary Trycove wallet)\?$/.test(dialog.message())){
    if(dialog.message().includes('transaction'))approvals++;
    await dialog.accept();
   }else await dialog.dismiss();
  });
  await page.goto(origin+'/trials/rooms/integration-quotacell',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Preview access code').fill(quotaAccess);
  await page.getByRole('button',{name:'Start',exact:true}).click();
  await page.waitForURL('**/sessions/*',{waitUntil:'domcontentloaded'});
  const href=await page.getByRole('link',{name:'Open prepared Pocket'}).getAttribute('href',{timeout:30000});
  const target=new URL(href);
  assert.equal(target.origin,receiver);assert.equal(target.searchParams.get('pocket'),expected);
  safeLog('quota-enrolled');
  await page.getByText('Pair a compatible CKB application',{exact:true}).click({timeout:80000});
  const pairing=await page.getByLabel('Khie pairing code').inputValue();
  await app.getByText('Tap to copy pairing code',{exact:true}).waitFor({timeout:80000});
  await app.getByRole('textbox',{name:'Wallet pairing code',exact:true}).first().fill(pairing);
  await app.getByRole('button',{name:'Connect',exact:true}).click();
  const amount=app.getByLabel('Payment amount (CKB)');
  const pay=app.getByRole('button',{name:'Pay',exact:true}).first();
  await amount.or(pay).first().waitFor({timeout:110000});
  if(!await amount.isVisible())await pay.click();
  if(await amount.isEditable())await amount.fill('61');
  else assert.equal(await amount.inputValue(),'61');
  const sign=app.getByRole('button',{name:'Sign and send payment',exact:true});
  for(let attempt=0;attempt<3;attempt++){
   await app.getByRole('button',{name:/^(Review payment|Resume preparation)$/}).click();
   if(await sign.waitFor({timeout:25000}).then(()=>true,()=>false))break;
  }
  await sign.click();
  const verify=page.getByRole('button',{name:'Verify Pocket payment',exact:true});
  const result=page.getByText(/Verified 61 CKB on Pudge/);
  for(let attempt=0;attempt<12;attempt++){
   if(await result.isVisible())break;
   await verify.click();
   await result.waitFor({timeout:5000}).catch(()=>{});
  }
  assert.equal(approvals,1);
  const hash=(await result.textContent({timeout:20000})).match(/0x[0-9a-f]{64}/)?.[0];
  assert(hash);safeLog('quota-payment',{hash,approvals});
  await page.getByRole('button',{name:'It worked',exact:true}).click();
  await page.getByRole('button',{name:'Check my answers',exact:true}).click();
  await page.getByRole('button',{name:'Finish trial',exact:true}).click();
  await page.getByRole('heading',{name:'You went all the way down.'}).waitFor();
  safeLog('quota-finished');await external.close();
 });
 if(!releaseCheck)await check('fiber-browser',async()=>{
  const [owner,other]=await Promise.all(users.map(session));
  const page=await owner.newPage();
  if(!resume){
  await page.goto(origin+'/trials/rooms/integration-fiber',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Start',exact:true}).click({timeout:45000});
  await page.waitForURL('**/sessions/*',{waitUntil:'domcontentloaded'});
  const target=new URL(await page.getByRole('link',{name:'Open Fiber playground'}).getAttribute('href'),page.url());
  assert.equal(target.origin,origin);
  const denied=await other.request.get(target.href,{maxRedirects:0});
  assert(denied.status()===404||/NEXT_HTTP_ERROR_FALLBACK;404/.test(await denied.text()));
  safeLog('hosted-admission',{ownerAccepted:true,unrelatedBrowserDenied:true});
  for(const kind of ['cold','warm']){
   await page.goto(target.href,{waitUntil:'domcontentloaded'});
   const started=performance.now();
   await page.getByRole('button',{name:'Start browser Fiber node'}).click({timeout:30000});
   await page.getByText('Fiber node',{exact:true}).waitFor({timeout:150000});
   const nodeVisibleMs=Math.round(performance.now()-started);
   const peer=await page.getByText('Connected to Bottle',{exact:true}).waitFor({timeout:30000}).then(()=>true,()=>false);
   const sample=await page.evaluate(()=>({
    stages:performance.getEntriesByType('measure').filter(e=>e.name.startsWith('Trycove Fiber'))
     .map(e=>({name:e.name,ms:Math.round(e.duration)})),
    largestAsset:performance.getEntriesByType('resource').filter(e=>e.name.includes('/_next/static/'))
     .sort((a,b)=>b.decodedBodySize-a.decodedBodySize).slice(0,1)
     .map(e=>({transferred:e.transferSize,encoded:e.encodedBodySize,ms:Math.round(e.duration)}))[0],
   }));
   safeLog('fiber',{kind,nodeVisibleMs,peer,...sample});
  }
  }
  if(process.env.TC_PASS_A_FIBER!=='true')return;
  const pg=new Client({connectionString:dsn,connectionTimeoutMillis:30000});
  try{
   await pg.connect();
   const result=await pg.query(`select count(a.session_id)::int allocations
    from pudge_pools p left join pudge_allocations a on a.pool_id=p.id
    where p.id=$1 and p.pack_id='integration-fiber' and p.pack_version=2 and p.budget_ckb=1130 and p.allocation_ckb=565
    and p.hosted_expires_at>now() and p.closed_at is null group by p.id`,['25399258-00d2-49de-8b50-e233d4bb88eb']);
   assert.equal(result.rows[0]?.allocations,resume?2:0,'Replay requires the expected rollover reservations');
  }finally{await pg.end();}
  const b=await other.newPage(), button=(p,name)=>p.getByRole('button',{name,exact:true});
  const pair=[page,b];
  if(resume){
   assert.equal(resume.length,2);
   await Promise.all(pair.map(async(p,i)=>{
    const recovered=resume[i],url=new URL(recovered.url);
    assert.equal(url.origin,origin);
    assert.match(url.pathname,/^\/trials\/rooms\/integration-fiber\/sessions\/[A-Za-z0-9_-]+\/fiber$/);
    assert.equal(recovered.cookie.name,'trycove_trial_access');
    assert.equal(recovered.cookie.domain,url.hostname);
    assert.equal(recovered.cookie.path,url.pathname.slice(0,-6));
    await p.context().addCookies([recovered.cookie]);
    await p.addInitScript(({expectedOrigin,records})=>{
      if(location.origin!==expectedOrigin)return;
      for(const {name,value} of records)if(!localStorage.getItem(name))localStorage.setItem(name,value);
    },{expectedOrigin:origin,records:recovered.local});
    await p.goto(url.href,{waitUntil:'domcontentloaded'});
    await button(p,'Start browser Fiber node').click();
   }));
  }else{
  await b.goto(origin+'/trials/rooms/integration-fiber',{waitUntil:'domcontentloaded'});
  await button(b,'Start').click();await b.waitForURL('**/sessions/*');
  await b.getByRole('link',{name:'Open Fiber playground'}).click();
  await button(b,'Start browser Fiber node').click();
  await Promise.all(pair.map(p=>button(p,'Request 565 testnet CKB').waitFor({timeout:60000})));
  }
  const checkpoint=async()=>{
   for(const [i,p] of pair.entries()){
    const state=await p.context().storageState({indexedDB:true});
    const key=randomBytes(32),iv=randomBytes(12);
    const sealedKey=publicEncrypt({key:process.env.TC_RECOVERY_PUBLIC_KEY,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
    const cipher=createCipheriv('aes-256-gcm',key,iv);
    const data=Buffer.concat([cipher.update(JSON.stringify({url:p.url(),state})),cipher.final()]);
    const dest=join(process.env.RUNNER_TEMP,'fiber-'+i+'.sealed');
    await writeFile(dest+'.tmp',JSON.stringify([sealedKey,iv,cipher.getAuthTag(),data].map(part=>part.toString('base64'))),{mode:0o600});
    await rename(dest+'.tmp',dest);
   }
  };
  await checkpoint();
  runCheckpoint=checkpoint;
  const begin=performance.now();
  const hashFrom=value=>value?.match(/0x[0-9a-f]{64}/)?.[0];
  await Promise.all(pair.map(async(p,index)=>{
   const payoutAt=performance.now();
   if(!resume)await button(p,'Request 565 testnet CKB').click();
   const payout=await p.getByRole('link',{name:'View verified trial payout'}).getAttribute('href',{timeout:240000});
   safeLog('fiber-payout',{index,ms:Math.round(performance.now()-payoutAt),hash:hashFrom(payout)});
   const at=performance.now();await button(p,'Open 500 CKB channel').click({timeout:90000});
   await p.getByText('ChannelReady',{exact:true}).waitFor({timeout:210000});
   safeLog('fiber-channel',{index,ms:Math.round(performance.now()-at)});
  }));
  await checkpoint();
  await button(b,'Create 1 CKB invoice').click();
  const invoice=b.getByLabel(/Latest receive invoice/);
  await page.getByLabel('Fiber testnet invoice',{exact:true}).fill(await invoice.inputValue());
  const payAt=performance.now();await button(page,'Pay 1 CKB invoice').click();
  const [sent,received]=await Promise.all([
   page.getByText(/Sent\s*·\s*Success\s*·/).textContent({timeout:130000}),
   b.getByText(/Received\s*·\s*Paid\s*·/).textContent({timeout:130000}),
  ]);
  const payment=hashFrom(sent);assert(payment&&received.includes(payment));
  safeLog('fiber-payment',{ms:Math.round(performance.now()-payAt),hash:payment});
  await checkpoint();
  await Promise.all(pair.map(async(p,index)=>{
   const at=performance.now();await button(p,'Close channel to browser wallet').click();
   const hash=hashFrom(await p.getByText(/0x[0-9a-f]{64}\s*·\s*committed/).first().textContent({timeout:210000}));
   assert(hash);safeLog('fiber-close',{index,ms:Math.round(performance.now()-at),hash});
  }));
  await Promise.all(pair.map(p=>button(p,'Return spendable CKB to funding pool').click()));
  await Promise.all(pair.map(async(p,index)=>{
   const link=p.getByRole('link',{name:'View verified return'});
   for(let attempt=0;attempt<60&&!await link.isVisible();attempt++){
    const verify=button(p,'Check return to funding pool');
    if(await verify.isEnabled({timeout:3000}).catch(()=>false))await verify.click();
    await p.waitForTimeout(5000);
   }
   const hash=hashFrom(await link.getAttribute('href',{timeout:20000}));assert(hash);
   safeLog('fiber-return',{index,hash});
  }));
  safeLog('fiber-funded-complete',{ms:Math.round(performance.now()-begin)});
 });
}finally{
 if(runCheckpoint)await runCheckpoint().catch(()=>safeLog('fiber-checkpoint',{result:'previous sealed backup retained'}));
 await browser.close();
}
if(failure)process.exitCode=1;
