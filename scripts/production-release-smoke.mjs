import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const temporary = process.env.RUNNER_TEMP;
const require = createRequire(join(temporary, 'trycove-browser', 'package.json'));
const {chromium} = require('playwright-core');
const origin = 'https://trycove.netlify.app';
const relayOrigin = 'https://trycove-khie-vercel-lab.vercel.app';
const relay = '/dns4/trycove-khie-vercel-lab.vercel.app/tcp/443/wss/p2p/12D3KooWG692SfJmEeZK9yCHUusEVoXERpAfvsie3DhDJCzC625R';
const stage = (name, facts) => console.log(JSON.stringify({name, ...facts}));
let failures = 0;
async function check(name, test) {
  try {stage(name, {result:'PASS', ...await test()});}
  catch (error) {failures++;stage(name, {result:'FAIL', error:error.name});}
}

const browser = await chromium.launch({args:['--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
try {
  const publicBrowser = await browser.newContext();
  const otherBrowser = await browser.newContext();
  await check('public-and-admission', async () => {
    for (const path of ['/', '/projects', '/trials', '/trials/rooms/quotacell-pudge-feedback']) {
      assert.equal((await publicBrowser.request.get(origin+path)).status(), 200);
    }
    const page = await publicBrowser.newPage();
    await page.goto(origin+'/trials/rooms/quotacell-pudge-feedback');
    await page.getByText(/Funded access is by invitation/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Start',exact:true}).count(),0);
    assert.equal((await publicBrowser.request.get(origin+'/api/scenario-preview')).status(),404);
    await page.goto(origin+'/trials/rooms/crowns-free-practice');
    await page.getByRole('button',{name:'Start',exact:true}).click();
    await page.waitForURL('**/sessions/*');
    const session = (await publicBrowser.cookies(page.url())).find(cookie=>cookie.name==='trycove_trial_access');
    assert(session?.httpOnly && session.secure && session.sameSite==='Strict');
    const denied = await otherBrowser.request.get(page.url(), {maxRedirects:0});
    assert(denied.status()===404 || /NEXT_HTTP_ERROR_FALLBACK;404/.test(await denied.text()));
    return {structuredStart:true, otherBrowserDenied:true, fundedGuestDenied:true};
  });
  await check('auth-origin-and-cors', async () => {
    const session = await publicBrowser.request.get(origin+'/api/auth/get-session', {maxRedirects:0});
    assert.equal(session.status(), 200);
    assert.equal(await session.json(), null);
    const netlifyResponse = await publicBrowser.request.fetch(origin+'/api/auth/get-session', {
      method:'OPTIONS', maxRedirects:0, headers:{origin:relayOrigin,'access-control-request-method':'GET'},
    });
    const relayResponse = await publicBrowser.request.fetch(relayOrigin+'/', {
      method:'OPTIONS', maxRedirects:0, headers:{origin,'access-control-request-method':'GET'},
    });
    for (const response of [netlifyResponse,relayResponse]) {
      assert.equal(response.headers()['access-control-allow-credentials'],undefined);
      assert.equal(response.headers()['access-control-allow-origin'],undefined);
    }
    return {authPreflight:netlifyResponse.status(), relayPreflight:relayResponse.status(), credentialSharing:false};
  });
  await check('real-origin-relay', async () => {
    const source = await publicBrowser.newPage();
    await source.goto(origin+'/trials');
    assert.equal(new URL(source.url()).origin, origin);
    const websocket = source.waitForEvent('websocket', {predicate: socket=>new URL(socket.url()).host===new URL(relayOrigin).host});
    await source.addScriptTag({path:join(temporary,'production-relay.js')});
    await websocket;
    const marker = source.locator('#trycove-relay-probe[data-pairing]:not([data-pairing=""])');
    await marker.waitFor({state:'attached',timeout:65000});
    stage('relay-reservation',{origin});
    const code = await marker.getAttribute('data-pairing');
    const external = await browser.newContext();
    const ccc = await external.newPage();
    await ccc.goto('https://app.ckbccc.com/');
    await ccc.getByText('Transfer',{exact:true}).first().click();
    await ccc.getByRole('button',{name:/connect wallet/i}).first().click();
    await ccc.getByRole('button',{name:/Khie/i}).last().click();
    await ccc.getByRole('button',{name:/^Advanced settings$/i}).click();
    await ccc.getByRole('textbox',{name:'Relay multiaddr'}).fill(relay);
    await ccc.getByRole('button',{name:/^(Connect relay|Reconnect)$/i}).click();
    await ccc.getByText('Tap to copy pairing code',{exact:true}).waitFor({timeout:65000});
    await ccc.getByRole('textbox',{name:'Wallet pairing code',exact:true}).fill(code);
    await ccc.getByRole('button',{name:'Connect',exact:true}).click();
    await source.locator('#trycove-relay-probe[data-paired="yes"]').waitFor({state:'attached',timeout:65000});
    await external.close();
    return {officialCccPaired:true};
  });
} finally {
  await browser.close();
}
if (failures) process.exitCode = 1;
