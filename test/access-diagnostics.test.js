import test from 'node:test';
import assert from 'node:assert/strict';
import {adminIdentity} from '../src/security.js';
import worker from '../src/index.js';
test('Native Access diagnostics keep denials generic, do not fetch JWKS, and never trust caller headers',async()=>{
 const E={ACCESS_AUD:'aud-expected',ADMIN_EMAILS:' admin@example.com '};
 const good={access:{aud:E.ACCESS_AUD,getIdentity:async()=>({email:'ADMIN@example.com'})},waitUntil(){}};
 const req=(path='/',init={})=>new Request('https://hub.example.com'+path,init);
 const originalWarn=console.warn,originalFetch=globalThis.fetch,logs=[];
 console.warn=(...args)=>logs.push(args);
 let fetches=0;globalThis.fetch=async()=>{fetches++;throw Error('unexpected network call');};
 const deny=async(ctx,reason,env=E)=>{const n=logs.length;assert.equal(await adminIdentity(ctx,env),null);assert.deepEqual(logs.slice(n),[['api_hub_access_denied',reason]]);};
 try{
  await deny(good,'access_config_missing',{});
  await deny({},'access_context_missing');
  await deny({access:{aud:'wrong',getIdentity:async()=>{throw Error('must not call identity');}}},'access_audience_mismatch');
  await deny({access:{aud:E.ACCESS_AUD,getIdentity:async()=>({email:'other@example.com'})}},'access_email_forbidden');
  await deny({access:{aud:E.ACCESS_AUD,getIdentity:async()=>null}},'access_email_forbidden');
  await deny({access:{aud:E.ACCESS_AUD,getIdentity:async()=>{throw Error('private upstream detail');}}},'access_identity_unavailable');
  assert.equal(await adminIdentity(good,E),'ADMIN@example.com');
  const denied=await worker.fetch(req('/',{headers:{'cf-access-authenticated-user-email':'admin@example.com','cf-access-jwt-assertion':'fake-token'}}),E,{waitUntil(){}});
  assert.equal(denied.status,403);assert.deepEqual(await denied.json(),{error:'admin_forbidden'});
  const allowed=await worker.fetch(req(),E,good);assert.equal(allowed.status,200);assert.match(await allowed.text(),/API Hub/);
  const csrf=await worker.fetch(req('/api/admin/apps/create',{method:'POST',headers:{origin:'https://evil.example.com'}}),E,good);
  assert.equal(csrf.status,403);assert.deepEqual(await csrf.json(),{error:'invalid_origin'});
  assert.equal((await worker.fetch(req('/proxy/p/'),E,good)).status,401);
  assert.equal(fetches,0);
  assert.ok(!JSON.stringify(logs).includes('example.com'));assert.ok(!JSON.stringify(logs).includes('fake-token'));assert.ok(!JSON.stringify(logs).includes('private upstream detail'));
 }finally{console.warn=originalWarn;globalThis.fetch=originalFetch;}
});
