import {expect,it} from 'vitest';
import {probeTarget,publicProbeAddress} from '../lib/trials/application-probe';

it('accepts only HTTPS hostnames and public IPv4 DNS answers',()=>{
  expect(probeTarget('https://example.org/path?ignored=1').pathname).toBe('/path');
  for(const url of ['http://example.org','https://example.org:8443','https://user@example.org',
    'https://2130706433','https://[::1]','https://localhost']) {
    expect(()=>probeTarget(url)).toThrow();
  }
  expect(publicProbeAddress(['1.1.1.1','8.8.8.8'])).toBe('1.1.1.1');
  for(const address of ['127.0.0.1','169.254.169.254','10.0.0.1','192.168.1.1','100.100.100.200','::1','255.255.255.255']) {
    expect(()=>publicProbeAddress(['1.1.1.1',address])).toThrow();
  }
});
