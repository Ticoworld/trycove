import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, writeFile} from 'node:fs/promises';
import {isAbsolute, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {z} from 'zod';

const image = 'nervos/fiber@sha256:a808a66e9b3d0f8b31fc848e6a96b7e225add71213b266f01e1a5780abdfbbab';
const hash = z.string().regex(/^0x[0-9a-f]{64}$/);
const ready = z.object({stage: z.literal('ready'), chainHash: hash, channelId: hash, fundingHash: hash,
  fundingHeight: z.string(), amountShannons: z.literal('100000000'), outboundShannons: z.string().regex(/^\d+$/)});
const settled = z.object({stage: z.literal('settled'), schema: z.literal('trycove-fiber-payment/1'),
  genesis: hash, channelId: hash, fundingHash: hash, fundingHeight: z.string(), paymentHash: hash,
  amountShannons: z.literal('100000000'), senderDecrease: z.literal('100000000'),
  receiverIncrease: z.literal('100000000'), payer: z.literal('Success'), payee: z.literal('Paid')});

export function fiberHostConfig() {
  const tools = process.env.TRYCOVE_FIBER_TOOLS ?? '';
  const offckb = process.env.TRYCOVE_FIBER_OFFCKB_ROOT ?? '';
  const ckb = process.env.TRYCOVE_FIBER_CKB_PATH ?? '';
  if (!isAbsolute(tools) || !isAbsolute(offckb) || [tools, offckb].some(path => path.includes(',')) ||
    !/^(?:[\w.-]+\/)*ckb$/.test(ckb) || ckb.split('/').includes('..')) return null;
  return {tools, offckb, ckb};
}

export async function runFiber(onReady: (proof: z.infer<typeof ready>) => Promise<void>) {
  const config = fiberHostConfig();
  if (!config) throw new Error('The isolated Fiber environment is not configured.');
  const name = 'trycove-fiber-' + randomUUID();
  const child = spawn('docker', ['run', '--rm', '--pull', 'never', '-i', '--network', 'none', '--name', name,
    '--mount', `type=bind,source=${config.tools},target=/tools,readonly`,
    '--mount', `type=bind,source=${config.offckb},target=/off,readonly`,
    '--mount', `type=bind,source=${resolve('scripts/fiber-scenario')},target=/recipe,readonly`,
    '--entrypoint', '/bin/sh', image, '/recipe/run.sh', config.ckb], {windowsHide: true});
  const exited = new Promise<number | null>(resolve => {
    child.once('error', error => {console.error(error.message); resolve(null);});
    child.once('close', resolve);
  });
  let stderr = '';
  child.stderr.on('data', chunk => {stderr = (stderr + chunk).slice(-4000);});
  child.stdin.on('error', error => {console.error('Fiber input closed:', error.message);});
  let result: z.infer<typeof settled> | undefined;
  let prepared: z.infer<typeof ready> | undefined;
  try {
    for await (const line of createInterface({input: child.stdout})) {
      const event: unknown = JSON.parse(line);
      const start = ready.safeParse(event);
      if (start.success && !prepared) {
        prepared = start.data;
        await Promise.race([
          onReady(start.data),
          exited.then(() => {throw new Error('The Fiber workspace closed before payment authorization.');}),
        ]);
        child.stdin.end('pay\n');
        continue;
      }
      result = settled.parse(event);
    }
    if (await exited !== 0 || !result || !prepared) throw new Error(stderr || 'The Fiber workspace did not settle the payment.');
    if (result.channelId !== prepared.channelId || result.genesis !== prepared.chainHash ||
      result.fundingHash !== prepared.fundingHash) throw new Error('The payment proof does not match the prepared workspace.');
    const comparison = JSON.stringify(result, null, 2) + '\n';
    const path = resolve('.data/fiber-scenarios');
    await mkdir(path, {recursive: true});
    await writeFile(resolve(path, name + '.json'), comparison, {flag: 'wx', mode: 0o600});
    return {result, comparison, sha256: createHash('sha256').update(comparison).digest('hex')};
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise<void>(resolve => {
        const cleanup = spawn('docker', ['rm', '-f', name], {windowsHide: true, stdio: 'ignore'});
        cleanup.once('close', () => resolve());
        cleanup.once('error', () => resolve());
      });
    }
  }
}
