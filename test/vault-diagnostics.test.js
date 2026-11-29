import test from 'node:test';
import assert from 'node:assert/strict';
import {b64,seal,open,vaultSelfTest,vaultStage} from '../src/security.js';
import worker from '../src/index.js';
const good={VAULT_MASTER_KEY:b64(new Uint8Array(32).fill(23)),ACCESS_AUD:'aud',ADMIN_EMAILS:'admin@example.com'};
test('vault self-test isolates config from runtime without returning key material',async()=>{
 const r=await vaultSelfTest(good);assert.equal(r.ok,true);assert.equal(r.runtime.ok,true);assert.equal(r.configured.ok,true);assert.ok(r.configured.passed.includes('roundtrip'));assert.ok(!JSON.stringify(r).includes(good.VAULT_MASTER_KEY));assert.ok(!JSON.stringify(r).includes('vault-self-test-synthetic'));
 for(const [key,stage] of [[undefined,'secret_binding'],['!not-base64!','base64_decode'],[b64(new Uint8Array(16)),'key_length']]){
 const env={VAULT_MASTER_KEY:key};const r=await vaultSelfTest(env);assert.equal(r.runtime.ok,true);assert.equal(r.configured.failed,stage);assert.equal(r.ok,false);await assert.rejects(seal(env,'demo',{type:'none'}),e=>vaultStage(e)===stage);}
});
test('vault wire format remains compatible with existing AES-GCM v1',async()=>{
 const id='old',nonce=new Uint8Array(12).fill(1),enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(23),'AES-GCM',false,['encrypt']);
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:enc.encode('api-hub:v1:'+id)},key,enc.encode('{"type":"none"}'));
 assert.deepEqual(await open(good,id,JSON.stringify({v:1,nonce:b64(nonce),data:b64(data)})),{type:'none'});
});
test('self-test is admin only and returns no secret, ciphertext or business data',async()=>{
 const req=()=>new Request('https://hub.example.com/api/admin/vault/self-test');
 const ctx={access:{aud:'aud',getIdentity:async()=>({email:'admin@example.com'})}};
 assert.equal((await worker.fetch(req(),good,{})).status,403);
 const r=await worker.fetch(req(),good,ctx);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');const j=await r.json();assert.equal(j.ok,true);assert.deepEqual(Object.keys(j).sort(),['configured','ok','runtime']);
 const bad=await worker.fetch(req(),{...good,VAULT_MASTER_KEY:'!'},ctx);assert.equal((await bad.json()).configured.failed,'base64_decode');
});
