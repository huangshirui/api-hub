import {timing} from './timing.js';
import {baseUrl,idOk,pathOk,matchesPath,targetUrl,validateAuth,seal,open,inject,blockedHeader,b64,vaultStage} from './security.js';
import {normalizeTags,authMode} from './admin-query.js';
import {validQuota} from './quota.js';
export const METHODS=['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'];
export class AdminError extends Error{
 constructor(code,field,status=400,stage){super(code);this.code=code;this.field=field;this.status=status;this.stage=stage;}
}
const bad=(field,code='invalid_field')=>{throw new AdminError(code,field)};
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const own=(o,k)=>Object.hasOwn(o,k);
export function providerInput(d,{requireCreateAuth=true,env={},requestHost=''}={}){
 if(!d||typeof d!=='object'||Array.isArray(d))bad('form','invalid_request');
 if(!idOk(d.id))bad('id','invalid_id');
 if(!text(d.name,200)||!d.name.trim())bad('name','invalid_name');
 let base;try{if(!text(d.base,2048))throw Error();base=baseUrl(d.base,env,requestHost);}catch{bad('base','invalid_base');}
 if(typeof d.enabled!=='boolean')bad('enabled');
 if(!Array.isArray(d.methods)||!d.methods.length||d.methods.some(x=>!METHODS.includes(x)))bad('methods','invalid_methods');
 if(!Array.isArray(d.paths)||!d.paths.length||d.paths.length>30||d.paths.some(x=>!text(x,512)||!pathOk(x)||/[?#]/.test(x)))bad('paths','invalid_paths');
 for(const [k,max] of [['description',2000],['docs',2048],['example',2000]])if(!text(d[k]??'',max))bad(k,'invalid_length');
 if(d.docs){try{const u=new URL(d.docs);if(u.protocol!=='https:'||u.username||u.password)throw Error();}catch{bad('docs','invalid_docs');}}
 const config={methods:[...new Set(d.methods)],paths:[...new Set(d.paths)],description:d.description||'',docs:d.docs||'',example:d.example||''};
 if(d.dailyQuota!==undefined){if(d.dailyQuota!==null&&!validQuota(d.dailyQuota))bad('dailyQuota','invalid_daily_quota');config.dailyQuota=d.dailyQuota;}
 if(d.tags!==undefined){try{config.tags=normalizeTags(d.tags)}catch{bad('tags','invalid_tags')}}
 if(d.mode!==undefined&&!['create','edit'].includes(d.mode))bad('form','invalid_request');
 let auth=null;
 if(d.auth!==undefined&&d.auth!==null){
  try{if(d.auth.type==='basic'&&(!text(d.auth.username,1024)||!d.auth.username.trim()||d.auth.username.includes(':')))bad('authUser','invalid_auth');if(d.auth.type==='basic'&&(!text(d.auth.password,4096)||!d.auth.password.trim()))bad('authValue','invalid_auth');if(d.auth.type==='static'&&Array.isArray(d.auth.fields)){for(const f of d.auth.fields){if(!f||typeof f!=='object')bad('auth','invalid_auth');if(!text(f.name,100)||!/^[A-Za-z0-9_.-]{1,100}$/.test(f.name))bad('authName','invalid_auth');if(!text(f.value,8192)||!f.value.trim()||/[\r\n\0]/.test(f.value))bad('authValue','invalid_auth')}}auth=validateAuth(d.auth);}catch(e){if(e instanceof AdminError)throw e;bad('auth','invalid_auth');}
  config.authMode=authMode(auth);
 }else if(requireCreateAuth&&d.mode==='create')bad('auth','credential_required');
 return {id:d.id,name:d.name,base,enabled:d.enabled,config,mode:d.mode,auth};
}
export async function providerSave(d,env,requestHost=''){
 const {auth,...p}=providerInput(d,{requireCreateAuth:false,env,requestHost});
 let cipher=null;
 if(auth){try{cipher=await seal(env,p.id,auth)}catch(e){const stage=vaultStage(e);console.warn('api_hub_admin_error','vault_encrypt_failed',stage);throw new AdminError('vault_encrypt_failed',undefined,503,stage)}}
 return {...p,cipher};
}
async function savedProvider(store,id){
 if(!idOk(id))bad('id','invalid_id');
 const row=await store('provider_test_get',{id});
 if(row.error)throw new AdminError(row.error,undefined,row.error==='not_found'?404:503);
 return row;
}
async function savedAuth(env,row){
 try{return validateAuth(await open(env,row.id,row.cipher))}catch(e){const stage=vaultStage(e);console.warn('api_hub_admin_error','vault_decrypt_failed',stage);throw new AdminError('vault_decrypt_failed',undefined,503,stage)}
}
function requestPairs(v,field){
 if(v===undefined)return [];
 if(!Array.isArray(v)||v.length>50||v.some(x=>!Array.isArray(x)||x.length!==2||!text(x[0],200)||!x[0]||!text(x[1],4096)))bad(field,'invalid_pairs');
 return v;
}
function redactor(auth){
 const values=auth.type==='basic'?[auth.username,auth.password,auth.username+':'+auth.password,b64(new TextEncoder().encode(auth.username+':'+auth.password))]:auth.type==='static'?auth.fields.flatMap(f=>[f.value,(f.prefix||'')+f.value]):[];
 const patterns=new Set();
 for(const v of values.filter(Boolean)){patterns.add(v);try{const encoded=encodeURIComponent(v);patterns.add(encoded);patterns.add(encoded.replace(/%[A-F0-9]{2}/g,x=>x.toLowerCase()));patterns.add(new URLSearchParams([['x',v]]).toString().slice(2));patterns.add(JSON.stringify(v).slice(1,-1));}catch{}}
 const sorted=[...patterns].sort((a,b)=>b.length-a.length);
 return s=>{let t=String(s);for(const v of sorted)t=t.split(v).join('[REDACTED]');return t};
}
const MAX_RESPONSE=65536;
async function boundedText(r){
 const type=r.headers.get('content-type')||'';
 if(!r.body)return {body:'',bodyOmitted:false};
 if(!/^(?:text\/[^;]+|application\/(?:json|[^;]+\+json|xml|[^;]+\+xml|x-www-form-urlencoded))(?:\s*;|$)/i.test(type)){await r.body.cancel();return {body:'',bodyOmitted:true,reason:'binary_response'}}
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_RESPONSE){await reader.cancel();return {body:'',bodyOmitted:true,reason:'response_too_large'}}chunks.push(value)}}finally{reader.releaseLock()}
 const b=new Uint8Array(size);let offset=0;for(const x of chunks){b.set(x,offset);offset+=x.length}return {body:new TextDecoder().decode(b),bodyOmitted:false};
}
// Admin diagnostic only, never a machine proxy or app grant, never persists drafts or increments app usage.
export async function testProvider(d,env,store,fetcher=fetch,requestHost=''){
 if(!d||typeof d!=='object'||Array.isArray(d))bad('form','invalid_request');
 const started=Date.now();let p,auth,config=0,credential=0;
 const load=async id=>{const t=Date.now();try{return await savedProvider(store,id)}finally{config+=Math.max(0,Date.now()-t)}};
 const unlock=async row=>{const t=Date.now();try{return await savedAuth(env,row)}finally{credential+=Math.max(0,Date.now()-t)}};
 if(d.source==='saved'){p=await load(d.id);auth=await unlock(p);}
 else if(d.source==='draft'){
  p=providerInput(d.provider,{env,requestHost});
  auth=p.auth;
  if(!auth){if(p.mode!=='edit')bad('auth','credential_required');const old=await load(p.id);if(p.base!==old.base)bad('base','saved_credential_target_changed');auth=await unlock(old);}
 }else bad('form','invalid_request');
 // Revalidate stored destinations too; prevent self-calls and path escape.
 let base;try{base=baseUrl(p.base,env,requestHost)}catch{bad('base','invalid_base')}
 const method=d.method,path=d.path;
 if(!METHODS.includes(method)||!p.config.methods.includes(method))bad('testMethod','test_method_forbidden');
 if(!text(path,2048)||!pathOk(path)||/[?#]/.test(path)||!p.config.paths.some(x=>matchesPath(path,x)))bad('testPath','test_path_forbidden');
 if(!['GET','HEAD','OPTIONS'].includes(method)&&d.confirmWrite!==true)bad('testMethod','test_confirmation_required');
 const params=new URLSearchParams(requestPairs(d.params,'testParams')),headers=new Headers();
 for(const [k,v] of requestPairs(d.headers,'testHeaders')){
  if(!/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]+$/.test(k)||blockedHeader(k)||/[\r\n\0]/.test(v)||headers.has(k))bad('testHeaders','invalid_test_headers');
  try{headers.set(k,v)}catch{bad('testHeaders','invalid_test_headers')}
 }
 const payload=d.body??'';
 if(!text(payload,32768)||(['GET','HEAD'].includes(method)&&payload))bad('testBody','invalid_test_body');
 let target;try{target=targetUrl(base,path,params.toString());inject(auth,headers,target)}catch{bad('testPath','invalid_test_request')}
 const redact=redactor(auth),controller=new AbortController(),start=Date.now(),timer=setTimeout(()=>controller.abort(),15000);let head=null,t;
 const measured=()=>timing(started,start,head??Date.now(),head??Date.now(),{config,credential});
 try{
  const res=await fetcher(target,{method,headers,body:['GET','HEAD'].includes(method)?undefined:payload||undefined,redirect:'manual',signal:controller.signal});
  head=Date.now();t=measured();
  if(res.status>=300&&res.status<400){await res.body?.cancel();throw new AdminError('upstream_redirect_blocked',undefined,502)}
  const body=await boundedText(res),safeHeaders=[];
  for(const [k,v] of res.headers)if(['content-type','content-length','date','cache-control','retry-after','server'].includes(k)||/^x-ratelimit-[a-z-]+$/.test(k))safeHeaders.push([k,redact(v)]);
  const end=Date.now();t.body=Math.max(0,end-head);return {status:res.status,httpOk:res.ok,durationMs:Math.max(0,end-start),timing:t,headers:safeHeaders,...body,body:redact(body.body)};
 }catch(e){const failure=e instanceof AdminError?e:new AdminError(controller.signal.aborted?'upstream_timeout':'upstream_failure',undefined,502);failure.timing=t||measured();throw failure;}
 finally{clearTimeout(timer)}
}
