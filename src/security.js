const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
export const randomKey = () => 'ah_'+b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export const digest = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
// Stable diagnostic stages only. Never propagate raw runtime exceptions or key material.
class VaultError extends Error {
 constructor(stage){super(stage);this.stage=stage;}
}
const vaultStages=new Set(['secret_binding','base64_decode','key_length','key_import','nonce','serialize','encrypt','encode','decode_cipher','decrypt','deserialize','roundtrip','runtime_random','unknown']);
export const vaultStage=e=>e instanceof VaultError&&vaultStages.has(e.stage)?e.stage:'unknown';
async function step(stage,fn,report){try{const value=await fn();report?.(stage);return value}catch{throw new VaultError(stage)}}
async function master(env,report){
 const secret=await step('secret_binding',()=>{const s=env.VAULT_MASTER_KEY;if(typeof s!=='string'||!s.trim())throw Error();return s},report);
 const raw=await step('base64_decode',()=>unb64(secret),report);
 await step('key_length',()=>{if(raw.length!==32)throw Error()},report);
 return step('key_import',()=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']),report);
}
export async function seal(env,id,value,report){
 const key=await master(env,report);
 const nonce=await step('nonce',()=>crypto.getRandomValues(new Uint8Array(12)),report);
 const bytes=await step('serialize',()=>enc.encode(JSON.stringify(value)),report);
 const data=await step('encrypt',()=>crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:enc.encode('api-hub:v1:'+id)},key,bytes),report);
 return step('encode',()=>JSON.stringify({v:1,nonce:b64(nonce),data:b64(data)}),report);
}
export async function open(env,id,value,report){
 const c=await step('decode_cipher',()=>{const v=JSON.parse(value);if(v.v!==1)throw Error();return {nonce:unb64(v.nonce),data:unb64(v.data)}},report);
 const key=await master(env,report);
 const data=await step('decrypt',()=>crypto.subtle.decrypt({name:'AES-GCM',iv:c.nonce,additionalData:enc.encode('api-hub:v1:'+id)},key,c.data),report);
 return step('deserialize',()=>JSON.parse(dec.decode(data)),report);
}
// Fixed synthetic data, fresh nonce, no business reads/writes or upstream requests.
export async function vaultSelfTest(env){
 const probe={type:'static',fields:[{in:'query',name:'key',value:'vault-self-test-synthetic'}]};
 async function run(getEnv){
  const passed=[];const report=s=>{if(!passed.includes(s))passed.push(s)};
  try{const e=await getEnv(report);const cipher=await seal(e,'vault-self-test',probe,report);const result=await open(e,'vault-self-test',cipher,report);await step('roundtrip',()=>{if(JSON.stringify(result)!==JSON.stringify(probe))throw Error()},report);return {ok:true,passed};}
  catch(e){return {ok:false,passed,failed:vaultStage(e)}}
 }
 const runtime=await run(async report=>({VAULT_MASTER_KEY:await step('runtime_random',()=>b64(crypto.getRandomValues(new Uint8Array(32))),report)}));
 const configured=await run(async()=>env);
 return {ok:runtime.ok&&configured.ok,runtime,configured};
}
export const idOk=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(s);
export const bearer=r=>/^Bearer (ah_[A-Za-z0-9_-]{43})$/.exec(r.headers.get('Authorization')||'')?.[1];
export function baseUrl(s,env={},requestHost=''){const u=new URL(s);const h=u.hostname.toLowerCase().replace(/\.$/,'');if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search||u.port||!h.includes('.')||/^[\d.]+$/.test(h)||h.includes(':')||/\.(local|internal|localhost|test|invalid|onion|home|lan)$/.test(h)||hubHost(h,env,requestHost))throw Error('public HTTPS hostname required');return u.href.replace(/\/$/,'');}
export function pathOk(s){return typeof s==='string'&&s.startsWith('/')&&!/[\\\x00-\x20]/.test(s)&&!/%(?:2e|2f|5c|25|00|0a|0d)/i.test(s)&&!s.split('/').some(p=>p==='.'||p==='..')&&!s.startsWith('//');}
export function matchesPath(path,prefix){return prefix==='/'||path===prefix||path.startsWith(prefix.endsWith('/')?prefix:prefix+'/');}
export function targetUrl(base,path,search){if(!pathOk(path))throw Error('invalid path');const u=new URL(base.replace(/\/$/,'')+path);const b=new URL(base);if(u.origin!==b.origin||!(u.pathname===b.pathname||u.pathname.startsWith(b.pathname.replace(/\/$/,'')+'/')))throw Error('invalid destination');u.search=search;return u;}
const hop=new Set(['host','connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade','content-length','authorization','cookie','set-cookie','forwarded','origin','referer','accept-encoding','x-real-ip','true-client-ip']);
export function blockedHeader(n){n=n.toLowerCase();return hop.has(n)||n.startsWith('cf-')||n.startsWith('x-forwarded-')||n.startsWith('sec-')||n.startsWith('proxy-')||n.startsWith('x-hub-');}
export function cleanHeaders(src){const h=new Headers();const nominated=new Set((src.get('connection')||'').toLowerCase().split(',').map(x=>x.trim()));for(const [k,v] of src)if(!blockedHeader(k)&&!nominated.has(k))h.set(k,v);return h;}
export function validateAuth(a){if(!a||!['none','static','basic'].includes(a.type))throw Error('invalid auth type');if(a.type==='none')return {type:'none'};if(a.type==='basic'){if(typeof a.username!=='string'||a.username.includes(':')||typeof a.password!=='string'||!a.password||a.username.length>1024||a.password.length>4096)throw Error('invalid basic credential');return a;}if(!Array.isArray(a.fields)||!a.fields.length||a.fields.length>12)throw Error('invalid auth fields');const seen=new Set();for(const f of a.fields){if(!['header','query'].includes(f.in)||typeof f.name!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(f.name)||typeof f.value!=='string'||!f.value||f.value.length>8192||/[\r\n\0]/.test(f.value)||typeof(f.prefix??'')!=='string'||/[\r\n\0]/.test(f.prefix??'')||(f.in==='header'&&blockedHeader(f.name)&&f.name.toLowerCase()!=='authorization'))throw Error('invalid injection field');const k=f.in+':'+f.name.toLowerCase();if(seen.has(k))throw Error('duplicate injection');seen.add(k);}return a;}
export function inject(auth,headers,url){if(auth.type==='basic')headers.set('Authorization','Basic '+b64(enc.encode(auth.username+':'+auth.password)));if(auth.type==='static')for(const f of auth.fields){const value=(f.prefix||'')+f.value;if(f.in==='header')headers.set(f.name,value);else{for(const k of [...url.searchParams.keys()])if(k.toLowerCase()===f.name.toLowerCase())url.searchParams.delete(k);url.searchParams.set(f.name,value);}}}
// Cloudflare provides this context only for directly Access-authenticated invocations.
// Never fall back to client-supplied identity headers or a decoded JWT.
function accessDenied(reason){console.warn('api_hub_access_denied',reason);return null;}
export async function adminIdentity(ctx,env){
 const aud=env.ACCESS_AUD,allowed=(env.ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(typeof aud!=='string'||!aud||!allowed.length)return accessDenied('access_config_missing');
 try{
  const access=ctx?.access;
  if(!access)return accessDenied('access_context_missing');
  if(access.aud!==aud)return accessDenied('access_audience_mismatch');
  const identity=await access.getIdentity();
  if(typeof identity?.email!=='string'||!allowed.includes(identity.email.toLowerCase()))return accessDenied('access_email_forbidden');
  return identity.email;
 }catch{return accessDenied('access_identity_unavailable');}
}

export function hubHost(host,env={},requestHost=''){const normalize=s=>s.toLowerCase().replace(/\.$/,'');const h=normalize(host);const patterns=[requestHost,...String(env.HUB_HOSTS||'').split(',')];if(env.PUBLIC_BASE_URL){try{patterns.push(new URL(env.PUBLIC_BASE_URL).hostname)}catch{throw Error('invalid hub configuration')}}return patterns.some(raw=>{const p=normalize(raw.trim());return p&&(p.startsWith('*')?h.endsWith(p.slice(1)):h===p)});}
