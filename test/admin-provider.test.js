import test from 'node:test';
import assert from 'node:assert/strict';
import {providerInput,providerSave,testProvider} from '../src/admin-provider.js';
import {b64,open} from '../src/security.js';
import worker from '../src/index.js';
const env={VAULT_MASTER_KEY:b64(new Uint8Array(32).fill(7)),ACCESS_AUD:'aud',ADMIN_EMAILS:'admin@example.com'};
const draft={id:'demo',name:'示例服务',mode:'create',base:'https://api.example.com',enabled:true,methods:['GET','POST'],paths:['/v3/','/v5/'],tags:['地图'],docs:'https://docs.example.com/api/webservice/summary',auth:{type:'static',fields:[{in:'query',name:'key',value:'fake-secret-123456'}]}};
const req={source:'draft',provider:draft,method:'GET',path:'/v3/weather/weatherInfo',params:[['city','310112'],['key','override']],headers:[],body:''};
const never=()=>{throw Error('unexpected store or network')};
const code=(c,field)=>e=>e.code===c&&(!field||e.field===field);
test('provider input reports fields and vault failure independently',async()=>{
 assert.equal(providerInput(draft).config.authMode,'query');
 for(const [patch,err,field] of [[{id:'DEMO'},'invalid_id','id'],[{base:'http://example.com'},'invalid_base','base'],[{methods:['TRACE']},'invalid_methods','methods'],[{paths:['/v3/../admin']},'invalid_paths','paths'],[{paths:['/v3/?x=1']},'invalid_paths','paths'],[{docs:'http://example.com'},'invalid_docs','docs'],[{auth:undefined},'credential_required','auth'],[{auth:{type:'static',fields:[{in:'query',name:'key',value:''}]}},'invalid_auth','authValue']])assert.throws(()=>providerInput({...draft,...patch}),code(err,field));
 await assert.rejects(providerSave(draft,{VAULT_MASTER_KEY:'bad'}),code('vault_encrypt_failed'));
 const p=await providerSave(draft,env);assert.ok(!p.cipher.includes('fake-secret'));assert.equal((await open(env,p.id,p.cipher)).fields[0].value,'fake-secret-123456');
});
test('draft test injects provider credential without writes, redacts echoes and reports HTTP/business separately',async()=>{
 let calls=0;const r=await testProvider(req,env,never,async(u,i)=>{calls++;assert.equal(u.origin,'https://api.example.com');assert.equal(u.searchParams.get('key'),'fake-secret-123456');assert.equal(u.searchParams.get('city'),'310112');assert.equal(i.redirect,'manual');return Response.json({status:'0',info:'bad key fake-secret-123456'},{headers:{'x-ratelimit-remaining':'2','set-cookie':'secret=1'}})});
 assert.equal(calls,1);assert.equal(r.status,200);assert.equal(r.timing.total,r.timing.gateway+r.timing.upstream);assert.ok(r.timing.body>=0);assert.equal(r.httpOk,true);assert.match(r.body,/"status":"0"/);assert.match(r.body,/\[REDACTED\]/);assert.ok(!JSON.stringify(r).includes('fake-secret'));assert.ok(!JSON.stringify(r).includes('set-cookie'));
});
test('saved test reads internal ciphertext, blocks changed destination and bad auth',async()=>{
 const p=await providerSave(draft,env);let reads=0;const store=async(op,d)=>{assert.equal(op,'provider_test_get');assert.equal(d.id,'demo');reads++;return p;};
 const saved={...req,source:'saved',id:'demo',provider:undefined};const r=await testProvider(saved,env,store,async(u)=>Response.json({key:u.searchParams.get('key')}));assert.equal(reads,1);assert.ok(!r.body.includes('fake-secret'));
 await assert.rejects(testProvider({...req,provider:{...draft,mode:'edit',auth:undefined,base:'https://different.example.com'}},env,store,never),code('saved_credential_target_changed'));
 await assert.rejects(testProvider(saved,{...env,VAULT_MASTER_KEY:'bad'},store,never),code('vault_decrypt_failed'));
});
test('test rejects forbidden methods/paths, unconfirmed writes, auth header and redirects; bounded response',async()=>{
 for(const [patch,err] of [[{method:'DELETE'},'test_method_forbidden'],[{path:'/v4/no'},'test_path_forbidden'],[{path:'/v3/a?x=1'},'test_path_forbidden'],[{method:'POST'},'test_confirmation_required'],[{headers:[['Authorization','evil']]},'invalid_test_headers'],[{body:'x'},'invalid_test_body']])await assert.rejects(testProvider({...req,...patch},env,never,never),code(err));
 const post=await testProvider({...req,method:'POST',confirmWrite:true,body:'{}',headers:[['Content-Type','application/json']]},env,never,async(u,i)=>{assert.equal(i.body,'{}');return new Response('ok',{headers:{'content-type':'text/plain'}})});assert.equal(post.body,'ok');
 await assert.rejects(testProvider(req,env,never,async()=>new Response(null,{status:302,headers:{location:'https://example.com'}})),code('upstream_redirect_blocked'));
 const big=await testProvider(req,env,never,async()=>new Response('x'.repeat(65537),{headers:{'content-type':'text/plain'}}));assert.equal(big.bodyOmitted,true);assert.equal(big.body,'');
 const binary=await testProvider(req,env,never,async()=>new Response('fake-secret-123456',{headers:{'content-type':'application/octet-stream'}}));assert.equal(binary.bodyOmitted,true);
});
test('admin routes require native Access and same origin; validation error never reflects submitted values',async()=>{
 const origin='https://hub.example.com',ctx={access:{aud:'aud',getIdentity:async()=>({email:'admin@example.com'})}};
 const call=(path,body,context=ctx,requestOrigin=origin)=>worker.fetch(new Request(origin+'/api/admin/'+path,{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify(body)}),env,context);
 assert.equal((await call('providers/test',req,{})).status,403);
 assert.equal((await call('providers/test',req,ctx,'https://evil.example.com')).status,403);
 const invalid=await call('providers/save',{...draft,base:'invalid-secret-input'});assert.equal(invalid.status,400);assert.deepEqual(await invalid.json(),{error:'invalid_base',field:'base'});
 const denied=await call('providers/test',{...req,path:'/admin'});assert.equal(denied.status,400);assert.deepEqual(await denied.json(),{error:'test_path_forbidden',field:'testPath'});
});
