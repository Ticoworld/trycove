const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createInterface} = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');

const runtime = JSON.parse(readFileSync('/tmp/status.json', 'utf8'));
const [payer, payee] = runtime.nodes;
const amount = 100_000_000n;
const report = value => console.log(JSON.stringify(value));

async function rpc(node, method, args = []) {
  const headers = {'content-type': 'application/json'};
  if (node.rpcTokenFile) headers.authorization = 'Bearer ' + readFileSync(node.rpcTokenFile, 'utf8').trim();
  const response = await fetch(node.rpcUrl, {method: 'POST', headers, redirect: 'error',
    signal: AbortSignal.timeout(6000), body: JSON.stringify({id: 1, jsonrpc: '2.0', method, params: args})});
  const payload = await response.json();
  if (!response.ok || payload.error) throw new Error(`${method}: ${payload.error?.message ?? response.status}`);
  return payload.result;
}

async function wait(check, label, ms = 45_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(400);
  }
  throw new Error('Timed out waiting for ' + label);
}

async function readChannels() {
  const a = (await rpc(payer, 'list_channels', [{}])).channels;
  const b = (await rpc(payee, 'list_channels', [{}])).channels;
  const first = a.find(channel => channel.state?.state_name === 'ChannelReady');
  const second = b.find(channel => channel.channel_id === first?.channel_id && channel.state?.state_name === 'ChannelReady');
  return first && second ? [first, second] : null;
}

async function awaitPaymentAction() {
  const input = createInterface({input: process.stdin});
  try {
    const command = await input[Symbol.asyncIterator]().next();
    assert.equal(command.value, 'pay', 'The browser must authorize the fixture payment.');
  } finally {input.close();}
}

async function main() {
  assert.equal(payer.chainHash, payee.chainHash);
  assert.notEqual(payer.pubkey, payee.pubkey);
  assert.equal(await rpc(runtime.ckb, 'get_block_hash', ['0x0']), payer.chainHash);
  assert.deepEqual(await rpc(runtime.ckb, 'get_peers'), []);
  await rpc(payer, 'connect_peer', [{pubkey: payee.pubkey, address: payee.p2pAddr, save: false}]);
  await wait(async () => (await rpc(payer, 'list_peers', [{}])).peers?.length, 'peer connect');
  // Allow route announcements inside this disposable Docker namespace.
  await rpc(payer, 'open_channel', [{pubkey: payee.pubkey, funding_amount: '0x174876e800', public: true}]);
  const [first, second] = await wait(readChannels, 'both channel views');
  const packed = first.channel_outpoint ?? first.funding_tx_outpoint;
  assert.match(packed, /^0x[0-9a-f]{72}$/i);
  const index = Buffer.from(packed.slice(66), 'hex').readUInt32LE();
  const outpoint = {tx_hash: packed.slice(0, 66), index: '0x' + index.toString(16)};
  const funding = await rpc(runtime.ckb, 'get_transaction', [outpoint.tx_hash]);
  assert.equal(funding.tx_status.status, 'committed');
  assert.equal((await rpc(runtime.ckb, 'get_live_cell', [outpoint, false])).status, 'live');
  assert(BigInt(first.local_balance) >= amount);
  report({stage: 'ready', chainHash: payer.chainHash, channelId: first.channel_id,
    fundingHash: outpoint.tx_hash, fundingHeight: funding.tx_status.block_number,
    amountShannons: amount.toString(), outboundShannons: BigInt(first.local_balance).toString()});
  await awaitPaymentAction();
  const invoice = await rpc(payee, 'new_invoice', [{amount: '0x5f5e100', currency: 'Fibd', expiry: '0x96',
    description: 'Trycove isolated payment'}]);
  let lastRouteError;
  await wait(async () => {
    try {return await rpc(payer, 'send_payment', [{invoice: invoice.invoice_address, dry_run: true}]);}
    catch (error) {lastRouteError = error.message; return null;}
  }, 'drawable payment route').catch(error => {throw new Error(error.message + ': ' + lastRouteError);});
  const sent = await rpc(payer, 'send_payment', [{invoice: invoice.invoice_address}]);
  const settled = await wait(async () => {
    const payment = await rpc(payer, 'get_payment', [{payment_hash: sent.payment_hash}]);
    const received = await rpc(payee, 'get_invoice', [{payment_hash: sent.payment_hash}]);
    assert.notEqual(payment.status, 'Failed');
    return payment.status === 'Success' && received.status === 'Paid';
  }, 'sender Success and receiver Paid');
  assert(settled);
  const delta = await wait(async () => {
    const after = await readChannels();
    if (!after) return null;
    const sentDelta = BigInt(first.local_balance) - BigInt(after[0].local_balance);
    const receivedDelta = BigInt(after[1].local_balance) - BigInt(second.local_balance);
    return sentDelta === amount && receivedDelta === amount ? {sentDelta, receivedDelta} : null;
  }, 'matching directional balance changes');
  report({stage: 'settled', schema: 'trycove-fiber-payment/1', genesis: payer.chainHash, channelId: first.channel_id,
    fundingHash: outpoint.tx_hash, fundingHeight: funding.tx_status.block_number, paymentHash: sent.payment_hash,
    amountShannons: amount.toString(), senderDecrease: delta.sentDelta.toString(),
    receiverIncrease: delta.receivedDelta.toString(), payer: 'Success', payee: 'Paid'});
}

main().catch(error => {console.error(error.message); process.exitCode = 1;});
