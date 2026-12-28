import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {db} from '../db';
import {managedQuotaCellWallets} from '../schema';
import type {QuotaCellWalletGrant} from './quotacell-wallet-grant';

export function usesManagedPocket(packId:string,applicationId?:string) {
  return applicationId === 'quotacell-playground' && process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK === packId;
}

export function managedPocketClaimsPerConnection() {
  const configured=Number(process.env.TRYCOVE_MANAGED_QUOTA_CELL_PER_CONNECTION ?? '1');
  return Number.isInteger(configured)&&configured>=1&&configured<=5 ? configured : 1;
}

export const pocketTerminalCkb=134;
// Policy, protected deposit, delegate fee cell, and margin for transaction fees.
export const pocketWorkingCkb=797;

export function managedPocketLimit(name:string,fallback:number) {
  const value=Number(process.env[name] || fallback);
  return Number.isSafeInteger(value)&&value>=0 ? value : 0;
}

function vaultKey() {
  const value = process.env.TRYCOVE_MANAGED_WALLET_KEY;
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) throw new Error('Managed trial wallet key is unavailable.');
  return Buffer.from(value,'hex');
}

export function sealManagedWallet(resourceId:string,privateKey:string) {
  if (!/^0x[0-9a-f]{64}$/i.test(privateKey)) throw new Error('Invalid managed trial identity.');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',vaultKey(),nonce);
  cipher.setAAD(Buffer.from(resourceId));
  const encrypted = Buffer.concat([cipher.update(privateKey,'utf8'),cipher.final()]);
  return [nonce,cipher.getAuthTag(),encrypted].map(value=>value.toString('base64url')).join('.');
}

export function openManagedWallet(resourceId:string,sealed:string) {
  const [nonce,tag,encrypted] = sealed.split('.').map(value=>Buffer.from(value,'base64url'));
  const cipher = createDecipheriv('aes-256-gcm',vaultKey(),nonce);
  cipher.setAAD(Buffer.from(resourceId));
  cipher.setAuthTag(tag);
  const key = Buffer.concat([cipher.update(encrypted),cipher.final()]).toString('utf8');
  if (!/^0x[0-9a-f]{64}$/i.test(key)) throw new Error('Invalid managed trial identity.');
  return key as `0x${string}`;
}

export async function readManagedWallet(resourceId:string,database:Pick<typeof db,'select'>=db) {
  const [wallet] = await database.select().from(managedQuotaCellWallets).where(eq(managedQuotaCellWallets.resourceId,resourceId));
  return wallet;
}

export async function managedWalletReady(resourceId:string,database:Pick<typeof db,'select'>) {
  try {
    const wallet=await readManagedWallet(resourceId,database);
    return Boolean(wallet?.pocket&&wallet.recipient&&!wallet.recoveredAt&&openManagedWallet(resourceId,wallet.sealedKey));
  } catch {return false;}
}

export async function trialSigningIdentity(resourceId:string):Promise<{privateKey:`0x${string}`;grant?:QuotaCellWalletGrant}|null> {
  const wallet = await readManagedWallet(resourceId);
  if (wallet) {
    if (!wallet.pocket || !wallet.recipient || wallet.recoveredAt) return null;
    return {privateKey:openManagedWallet(resourceId,wallet.sealedKey),grant:{pocket:wallet.pocket,recipient:wallet.recipient}};
  }
  const value = configuredTemporaryWalletKeys().get(resourceId);
  return value ? {privateKey:value} : null;
}

export function configuredTemporaryWalletKeys():Map<string, `0x${string}`> {
  try {
    const keys = JSON.parse(process.env.TRYCOVE_TEMPORARY_WALLET_KEYS ?? '{}');
    return new Map(Object.entries(keys).filter((entry): entry is [string, `0x${string}`] =>
      typeof entry[1] === 'string' && /^0x[0-9a-f]{64}$/i.test(entry[1])));
  } catch {return new Map();}
}
