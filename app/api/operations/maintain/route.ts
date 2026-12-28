import {createHash,timingSafeEqual} from 'node:crypto';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {maintainPool} from '../../../../lib/trials/pool-maintenance';
import {recoverableWalletPools} from '../../../../lib/trials/recoverable-wallet-profile';

export const maxDuration=60;
const hash=(value:string)=>createHash('sha256').update(value).digest();
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});

/** For the hosted schedule only. Without a room it lists the rooms to maintain, so each gets its own time limit. */
export async function POST(request:Request) {
  const secret=process.env.TRYCOVE_MAINTENANCE_SECRET??'';
  const given=request.headers.get('authorization')?.replace(/^Bearer /,'')??'';
  if(secret.length<32||!timingSafeEqual(hash(given),hash(secret)))return reply({error:'Not found.'},404);
  const body=z.object({room:z.string().max(100).optional()}).safeParse(await request.json().catch(()=>({})));
  if(!body.success)return reply({error:'Invalid maintenance request.'},400);
  if(!body.data.room)return reply({rooms:recoverableWalletPools().map(pool=>pool.packId)});
  const report=await maintainPool(body.data.room);
  if(!report)return reply({error:'Not found.'},404);
  const failed=report.payout==='failed'||report.campaigns.includes('failed')||report.recovery.includes('failed')||report.admissionsOpen===false;
  console.log('Trial pool maintenance',JSON.stringify(report));
  return reply(report,failed?502:200);
}
