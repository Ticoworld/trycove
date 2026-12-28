/** Runs on Netlify's own schedule, so wallet recovery and admissions do not depend on anyone's computer. */
export default async function maintainTrialPools() {
  const origin=process.env.URL;
  const secret=process.env.TRYCOVE_MAINTENANCE_SECRET;
  if(!origin||!secret)throw new Error('Trial maintenance is not configured.');
  const call=(body:object)=>fetch(new URL('/api/operations/maintain',origin),{method:'POST',signal:AbortSignal.timeout(27_000),
    headers:{'content-type':'application/json',authorization:`Bearer ${secret}`},body:JSON.stringify(body)});
  const listed=await call({});
  if(!listed.ok)throw new Error(`Trial maintenance was refused (${listed.status}).`);
  const {rooms}=await listed.json() as {rooms:string[]};
  const results=await Promise.allSettled(rooms.map(async room=>{
    const response=await call({room});
    console.log(room,response.status,await response.text());
    if(!response.ok)throw new Error(room);
  }));
  if(results.some(result=>result.status==='rejected'))throw new Error('At least one trial pool needs attention.');
}

export const config={schedule:'5,35 * * * *'};
