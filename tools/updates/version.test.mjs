import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mobileCode} from './version.mjs';
test('mobile version codes increase across patches, minor and major releases',()=>{
  const codes=['15.2.0','15.2.1','15.2.99','15.3.0','15.99.99','16.0.0','17.0.0'].map(mobileCode);
  assert.equal(codes[0],150200);
  assert.ok(codes.slice(1).every((code,i)=>code>codes[i]));
  for(const v of ['15.2.100','15.100.0','15.02.0','15.0.0a','999999.0.0'])assert.throws(()=>mobileCode(v));
});
