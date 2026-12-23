import {ckbWorkbenchAccess} from '../access';

type Context = {params: Promise<{packId:string;sessionId:string}>};
const noCache={'Cache-Control':'no-store'};
const fail=(status:number,error:string)=>Response.json({error},{status,headers:noCache});

async function forward(request: Request, context: Context, method: 'GET'|'POST') {
  const {packId,sessionId}=await context.params;
  const access=await ckbWorkbenchAccess(packId,sessionId);
  const host=request.headers.get('host')??'';
  if (!access || (access.previewOrigin ? new URL(access.previewOrigin).host!==host : !/^127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(host))) {
    return fail(404,'The private workbench is unavailable.');
  }
  const query=new URL(request.url).searchParams;
  const action=query.get('action')??'state';
  if (method==='GET' ? !['state','receipt','history'].includes(action) : !['prepare','draft','execute','reset'].includes(action)) {
    return fail(400,'Unknown workbench action.');
  }
  if (method==='POST'&&(access.completed||request.headers.get('origin')!==(access.previewOrigin??'http://'+host))) {
    return fail(403,'Open the active Trial Room on this Trycove origin.');
  }
  const hash=query.get('hash')??'';
  if (action==='execute'&&!/^0x[0-9a-f]{64}$/.test(hash)) return fail(400,'Review a transaction first.');
  const amount=query.get('amount')??'';
  const destination=query.get('destination')??'';
  if (action==='draft'&&(amount.length>12||destination.length>8)) return fail(400,'Invalid transaction options.');
  const endpoint=new URL('/workbench/'+action,access.workerOrigin);
  if (action==='execute') endpoint.searchParams.set('hash',hash);
  try {
    const response=await fetch(endpoint,{method,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10_000),
      body:action==='draft'?JSON.stringify({amount,destination}):undefined,
      headers:{authorization:'Bearer '+access.secret,'x-scenario-owner':access.owner}});
    return new Response(response.body,{status:response.status,headers:{...noCache,'Content-Type':'application/json',
      ...((action==='receipt'||action==='history')&&response.ok?{'Content-Disposition':
        action==='history'?'attachment; filename="trycove-ckb-history.json"':'attachment; filename="trycove-ckb-scenario.json"'}:{})}});
  } catch {return fail(503,'The CKB workbench worker is unavailable.');}
}

export function GET(request: Request, context: Context) {return forward(request,context,'GET');}
export function POST(request: Request, context: Context) {return forward(request,context,'POST');}
