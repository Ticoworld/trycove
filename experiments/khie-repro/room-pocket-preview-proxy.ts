import {createServer,request,type IncomingHttpHeaders} from 'node:http';
import {isIP} from 'node:net';

const pack=process.env.TRYCOVE_MANAGED_QUOTA_CELL_PACK;
const host=process.env.TRYCOVE_ROOM_PREVIEW_HOST;
if(!pack||!host||!/^[-a-z0-9]+$/.test(pack)||!/^[-.a-z0-9]+$/.test(host))throw new Error('Set the isolated room and expected preview hostname.');
const prefix='/trials/rooms/'+pack;
const session=/^\/sessions\/[A-Za-z0-9_-]{16,40}(?:\/wallet\/(?:address|sign))?$/;
const port=Number(process.env.TRYCOVE_ROOM_PREVIEW_PORT??3194);
const upstream=Number(process.env.TRYCOVE_ROOM_PREVIEW_UPSTREAM??3193);

createServer((incoming,outgoing)=>{
 const url=new URL(incoming.url??'/','https://'+host);
 const path=url.pathname;
 const method=incoming.method??'';
 const approvedPath=path===prefix||path.startsWith(prefix)&&session.test(path.slice(prefix.length));
 const asset=method==='GET'&&path.startsWith('/_next/static/');
 if(incoming.headers.host!==host||url.host!==host||(!approvedPath&&!asset)||
   !['GET','HEAD','POST'].includes(method)||(method==='POST'&&incoming.headers.origin!=='https://'+host)){
  outgoing.writeHead(404).end();
  return;
 }
 const address=incoming.headers['cf-connecting-ip'];
 const headers:IncomingHttpHeaders={...incoming.headers,host,'x-forwarded-host':host,'x-forwarded-proto':'https'};
 delete headers['x-nf-client-connection-ip'];
 if(typeof address==='string'&&isIP(address))Object.assign(headers,{'x-nf-client-connection-ip':address});
 const proxied=request({hostname:'127.0.0.1',port:upstream,path:url.pathname+url.search,method,headers},response=>{
  outgoing.writeHead(response.statusCode??502,response.headers);
  response.pipe(outgoing);
 });
 proxied.on('error',()=>{if(!outgoing.headersSent)outgoing.writeHead(502).end('Preview is starting.');});
 proxied.setTimeout(90_000,()=>proxied.destroy());
 incoming.pipe(proxied);
}).listen(port,'127.0.0.1',()=>console.log('Room-only preview proxy listening on '+port));
