import assert from 'node:assert/strict';
import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// This control spends 61 testnet CKB. Use only a separate, freshly provisioned
// phase1-quotacell-interruption allocation and verify its expected Pocket ID.
// PHASE1_INTERRUPTION_RUN_DIR is a private directory. Put the isolated preview
// enrollment code in access.key and supported Vercel preview browser auth in
// deployment-auth.json. Keep both and the browser journal outside the repo.
// Install playwright-core@1.61.1 in this directory, or provide its absolute
// entry path in PHASE1_INTERRUPTION_PLAYWRIGHT. Chrome must be installed.
const runDir=process.env.PHASE1_INTERRUPTION_RUN_DIR;
assert.ok(runDir, 'Set PHASE1_INTERRUPTION_RUN_DIR to a private directory');
const localFile = name => pathToFileURL(resolve(runDir,name));
const playwright=pathToFileURL(process.env.PHASE1_INTERRUPTION_PLAYWRIGHT || resolve(runDir,'node_modules/playwright-core/index.mjs'));
const { chromium } = await import(playwright.href);

const site = new URL(process.env.PHASE1_INTERRUPTION_PREVIEW);
const app = 'https://trycove-quotacell-app-lab.vercel.app';
const room = '/trials/rooms/phase1-quotacell-interruption';
const expectedPocket = process.env.PHASE1_INTERRUPTION_POCKET;
const hashFile = localFile('payment-hash.json');
const attemptFile = localFile('broadcast-attempt.json');
for (const file of [hashFile, attemptFile]) {
  assert.equal(await access(file).then(()=>true,()=>false),false,'This run already attempted a payment. Reconcile it before starting another run.');
}
assert.match(site.hostname, /^trycove-phase1-preview-[a-z0-9]+-timothy-chinecherems-projects\.vercel\.app$/);
assert.equal(site.protocol, 'https:');
assert.match(expectedPocket, /^0x[0-9a-f]{64}$/);

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
});
const statePath = localFile('browser-state.json');
const resume = process.env.PHASE1_INTERRUPTION_RESUME === '1';
const context = await browser.newContext({ locale: 'en-US', storageState:resume?fileURLToPath(statePath):undefined });
context.setDefaultTimeout(45000);
const trycove = await context.newPage();
let pocket;
const log = (stage, details = {}) => console.log(JSON.stringify({ stage, ...details }));
const diagnostic = error => String(error).split('\n')[0]
  .replace(/https?:\/\/\S+/g, '[URL]')
  .replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]');
let signaturePrompts = 0;
trycove.on('dialog', async dialog => {
  if (dialog.type() === 'confirm' && /^Approve this (wallet request|transaction with the temporary Trycove wallet)\?$/.test(dialog.message())) {
    if (dialog.message().includes('transaction')) signaturePrompts++;
    await dialog.accept();
    log('approved', { signaturePrompts });
  } else {
    await dialog.dismiss();
    log('unexpected-dialog', { type:dialog.type() });
  }
});

let broadcastCount = 0;
let hash;
let landed;
const rpcAccepted = new Promise((resolve, reject) => { landed = { resolve, reject }; });
let reconciled;
const observedCommitted = new Promise(resolve => { reconciled = resolve; });
try {
  const credentials = JSON.parse(await readFile(localFile('deployment-auth.json'),'utf8'));
  if (credentials.share) {
    const share = new URL(credentials.share);
    assert.equal(share.origin, site.origin);
    await trycove.goto(share.href);
  } else {
    assert.ok(credentials.cookies?.length);
    await context.addCookies(credentials.cookies);
  }

  let begin = Date.now();
  if(resume){
    const saved = new URL(await readFile(localFile('session-url.txt'),'utf8'));
    assert.equal(saved.origin,site.origin);
    await trycove.goto(saved.href);
  }else{
    await trycove.goto(site.origin + room);
    await trycove.getByLabel('Preview access code').fill((await readFile(localFile('access.key'),'utf8')).trim());
    await trycove.getByRole('button',{ name:'Start', exact:true }).click();
    await trycove.waitForURL(new RegExp(room+'/sessions/'));
  }
  const savedRoom = trycove.url();
  await writeFile(localFile('session-url.txt'),savedRoom,{ mode:0o600 });
  await context.storageState({path:fileURLToPath(statePath)});
  log('enrolled', { elapsedMs:Date.now()-begin });

  const pocketLink = trycove.getByRole('link',{ name:'Open prepared Pocket' });
  const target = new URL(await pocketLink.getAttribute('href'));
  assert.equal(target.origin, app);
  assert.equal(target.searchParams.get('pocket'),expectedPocket);
  pocket = await context.newPage();
  pocket.on('pageerror', error => log('receiver-page-error',{message:diagnostic(error)}));
  trycove.on('pageerror', error => log('room-page-error',{message:diagnostic(error)}));
  await pocket.goto(target.href);
  await trycove.getByText('Pair a compatible CKB application',{exact:true}).click({timeout:60000});
  const pairing = await trycove.getByLabel('Khie pairing code').inputValue();
  assert.ok(pairing.length > 30);
  await pocket.getByRole('button',{name:'Connect wallet',exact:true}).click();
  await pocket.getByRole('button',{name:/Khie/}).click();
  if(process.env.PHASE1_INTERRUPTION_USE_EDGE==='1'){
    await pocket.getByRole('button',{name:'Advanced settings',exact:true}).click();
    const relay = pocket.getByRole('textbox',{name:'Relay multiaddr'});
    const address=await relay.inputValue();
    assert.match(address,/^\/dns4\/trycove-khie-vercel-lab\.vercel\.app\/tcp\/443\/wss\/p2p\//);
    await relay.fill(address.replace('trycove-khie-vercel-lab.vercel.app','trycove-khie-edge-lab.vercel.app'));
    await pocket.getByRole('button',{name:'Connect relay',exact:true}).click();
  }
  await pocket.getByText('Tap to copy pairing code',{exact:true}).waitFor({timeout:60000});
  log('connector-reservation-ready');
  const khieField = pocket.getByRole('textbox',{name:'Wallet pairing code',exact:true});
  await khieField.first().fill(pairing);
  await pocket.getByRole('button',{name:'Connect',exact:true}).click();
  log('pairing-submitted');
  await pocket.getByRole('button',{name:'Pay',exact:true}).or(pocket.getByLabel('Payment amount (CKB)')).first().waitFor({timeout:120000});
  log('paired',{elapsedMs:Date.now()-begin});
  const amount=pocket.getByLabel('Payment amount (CKB)');
  if(!await amount.isVisible())await pocket.getByRole('button',{ name:'Pay',exact:true }).first().click();
  if(await amount.isEditable())await amount.fill('61');
  else assert.equal(await amount.inputValue(),'61');
  const sign=pocket.getByRole('button',{ name:'Sign and send payment',exact:true });
  for(let attempt=1;attempt<=6;attempt++){
    const review=pocket.getByRole('button',{name:/^(Review payment|Resume preparation)$/});
    await review.click();
    try{await sign.waitFor({timeout:14000});break;}catch(error){
      const freshness=pocket.getByText(/Protected fund index changed|Protected fund block is no longer canonical|Protected fund index is unavailable or stale/).first();
      if(attempt===6||!await freshness.isVisible())throw error;
      log('same-preparation-retry',{attempt});
    }
  }
  let seenUncertainAtReload = false;
  let reloadRequested=false;
  await pocket.route('https://testnet.ckb.dev/**', async route => {
    let req;
    try { req = route.request().postDataJSON(); } catch { return route.continue(); }
    if(req?.method==='send_transaction'){
      broadcastCount++;
      if(broadcastCount!==1) return route.abort('blockedbyclient');
      try{
        await writeFile(attemptFile, JSON.stringify({pocket:expectedPocket}), {flag:'wx',mode:0o600});
        const upstream = await route.fetch({timeout:30000,maxRetries:0});
        const wire = await upstream.json();
        assert.ok(upstream.ok());
        assert.match(wire.result, /^0x[0-9a-f]{64}$/);
        hash = wire.result;
        await writeFile(hashFile,JSON.stringify({hash,broadcastCount}),{mode:0o600});
        await route.abort('failed');
        log('broadcast-accepted-reply-dropped',{hash});
        landed.resolve();
      }catch(error){landed.reject(error);await route.abort('failed').catch(()=>{});}
      return;
    }
    if(hash && req?.method==='get_transaction' && req.params?.[0]===hash){
      const upstream = await route.fetch({timeout:30000,maxRetries:0});
      const response = await upstream.json();
      await route.fulfill({response:upstream});
      if(reloadRequested&&response.result?.tx_status?.status==='committed')reconciled();
      return;
    }
    return route.continue();
  });
  await sign.click();
  await Promise.race([rpcAccepted,delay(100000,undefined,{ref:false}).then(()=>{throw new Error('No broadcast reached Pudge')})]);
  const states = () => pocket.evaluate(pocketId => {
    const keys=Object.keys(localStorage).filter(key=>key.startsWith('quotacell.browser.v1:')&&key.endsWith(':'+pocketId));
    return keys.flatMap(key=>JSON.parse(localStorage.getItem(key) || '[]')).map(({ state,hash })=>({state,hash}));
  },expectedPocket);
  assert.equal(signaturePrompts,1);
  const stored=await states();
  seenUncertainAtReload=stored.some(entry=>entry.hash===hash && entry.state==='uncertain');
  assert.equal(seenUncertainAtReload,true,JSON.stringify(stored));
  log('uncertain-record-persisted-before-reload',{hash});
  reloadRequested=true;
  await pocket.reload();
  await Promise.race([observedCommitted,delay(170000,undefined,{ref:false}).then(()=>{throw new Error('Browser did not observe committed Pudge status after reload')})]);
  for(let i=0;i<30;i++){
    if ((await states()).some(entry=>entry.hash===hash&&entry.state==='committed')) break;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  assert.ok((await states()).some(entry=>entry.hash===hash&&entry.state==='committed'));
  assert.equal(broadcastCount,1);
  assert.equal(signaturePrompts,1);
  log('reconciled-after-reload',{hash,broadcastCount,signaturePrompts});
  await trycove.getByRole('button',{name:'Verify Pocket payment',exact:true}).click();
  await trycove.getByText(new RegExp('Verified 61 CKB on Pudge.*'+hash)).waitFor();
  log('verified-by-trycove',{hash});
  await trycove.getByRole('button',{name:'It worked',exact:true}).click();
  await trycove.getByRole('button',{name:'Check my answers',exact:true}).click();
  await trycove.getByRole('button',{name:'Finish trial',exact:true}).click();
  await trycove.getByRole('heading',{name:'You went all the way down.'}).waitFor();
  log('finished');
} catch (error) {
  log('failed',{message:diagnostic(error),hash,broadcastCount,signaturePrompts});
  for(const [label,page] of [['room',trycove],['receiver',pocket]]){
    if(!page)continue;
    const snapshot=(await page.locator('body').ariaSnapshot().catch(()=>''));
    const safe=snapshot.split('\n').filter(line=>/wallet provider|failed|again|timeout|timed out|connecting|paired|checking|load|sign in|error|alert|connect wallet|pocket|network/i.test(line)&&!/textbox|paste|[0-9a-f]{40}/i.test(line)).slice(0,45);
    log('browser-state',{label,safe});
  }
  process.exitCode=1;
} finally {
  if(await access(localFile('session-url.txt')).then(()=>true,()=>false))await context.storageState({path:fileURLToPath(statePath)});
  await context.close();
  await browser.close();
}
