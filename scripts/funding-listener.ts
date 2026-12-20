import {Client} from 'pg';
import {setTimeout as delay} from 'node:timers/promises';
import {payoutWakeChannel, type PayoutStep} from '../lib/trials/payout-journal';

/**
 * PostgreSQL notifications are hints. Scans before and after reconnect recover
 * missed notifications, and the existing reservation/journal rows hold state.
 */
export async function listenForPayouts(options: {
  connectionString: string; onStep: () => Promise<PayoutStep>; onResult?: (result: PayoutStep) => void;
  onError: (error: unknown) => void; intervalMs: number; signal: AbortSignal;
}) {
  const {connectionString, onStep, onResult, onError, intervalMs, signal} = options;
  while (!signal.aborted) {
    const client = new Client({connectionString, connectionTimeoutMillis: 5000, keepAlive: true});
    let disconnected = false;
    let pending = true;
    let wake: (() => void) | undefined;
    const notify = () => {pending = true; wake?.();};
    const disconnect = () => {disconnected = true; notify();};
    client.on('error', disconnect);
    client.on('end', disconnect);
    client.on('notification', notify);
    signal.addEventListener('abort', disconnect, {once: true});
    try {
      await client.connect();
      await client.query(`LISTEN ${payoutWakeChannel}`);
      while (!disconnected && !signal.aborted) {
        if (!pending) await new Promise<void>(resolve => {
          let timer: ReturnType<typeof setTimeout>;
          wake = () => {clearTimeout(timer); wake = undefined; resolve();};
          timer = setTimeout(wake, intervalMs);
        });
        if (disconnected || signal.aborted) break;
        pending = false;
        try {
          for (let count = 0; count < 4 && !signal.aborted; count++) {
            const result = await onStep();
            onResult?.(result);
            if (result.state !== 'prepared' && result.state !== 'reconciled') break;
          }
        } catch (error) {onError(error);}
      }
    } catch (error) {if (!signal.aborted) onError(error);}
    finally {
      signal.removeEventListener('abort', disconnect);
      await client.end().catch(() => {});
    }
    if (!signal.aborted) await delay(1000, undefined, {signal}).catch(() => {});
  }
}
