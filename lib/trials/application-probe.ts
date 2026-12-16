import {Resolver} from 'node:dns/promises';
import {request} from 'node:https';
import {BlockList,isIP} from 'node:net';

const blocked = new BlockList();
for (const [address,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3],
] as const) blocked.addSubnet(address,bits);

export function probeTarget(value:string) {
  const url = new URL(value);
  if (url.protocol!=='https:' || url.port || url.username || url.password || isIP(url.hostname) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(url.hostname)) {
    throw new Error('Availability requires a public HTTPS hostname.');
  }
  return url;
}

export function publicProbeAddress(addresses:string[]) {
  if (!addresses.length || addresses.some(address=>isIP(address)!==4 || blocked.check(address))) {
    throw new Error('Availability requires public IPv4 DNS records.');
  }
  return addresses[0];
}

const recent = new Map<string,{expires:number;result:Promise<number>}>();

export function checkApplicationAvailability(value:string) {
  const url=probeTarget(value);
  const key=url.origin+url.pathname;
  const now=Date.now();
  const cached=recent.get(key);
  if(cached && cached.expires>now) return cached.result;
  for(const [target,entry] of recent) if(entry.expires<=now) recent.delete(target);
  if(recent.size>=64) return Promise.reject(new Error('Availability checks are busy.'));
  const result=probe(url);
  recent.set(key,{expires:now+60_000,result});
  return result;
}

async function probe(url:URL) {
  const resolver=new Resolver({timeout:1500,tries:1});
  const address=publicProbeAddress(await resolver.resolve4(url.hostname));
  // Connecting to the validated address removes the second DNS lookup. TLS still authenticates the hostname.
  return new Promise<number>((resolve,reject)=>{
    const req=request({
      hostname:address,servername:url.hostname,port:443,method:'HEAD',agent:false,
      path:url.pathname,headers:{Host:url.host},maxHeaderSize:8192,
      signal:AbortSignal.timeout(3500),
    },response=>{
      response.destroy();
      if (response.statusCode) resolve(response.statusCode);
      else reject(new Error('No HTTP status returned.'));
    });
    req.once('error',reject);
    req.end();
  });
}
