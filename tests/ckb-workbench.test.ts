import {describe,expect,it} from 'vitest';
import {parseWorkbenchIntent} from '../lib/trials/ckb-workbench';

describe('browser CKB workbench intent',()=>{
  it('keeps both ordinary outputs at the CKB minimum capacity',()=>{
    expect(parseWorkbenchIntent({amount:'61',destination:'receiver'})).toEqual({destination:'receiver',shannons:'6100000000'});
    expect(()=>parseWorkbenchIntent({amount:'60.99999999',destination:'receiver'})).toThrow();
    expect(()=>parseWorkbenchIntent({amount:'61.0001',destination:'other'})).toThrow();
  });
  it('rejects values that would consume the change cell',()=>{
    expect(()=>parseWorkbenchIntent({amount:'62',destination:'receiver'})).toThrow();
    expect(parseWorkbenchIntent({amount:'61.99',destination:'self'}).shannons).toBe('6199000000');
  });
});
