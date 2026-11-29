import {timing,serverTiming,slowTiming} from './timing.js';
import {readConfig,resolveConfig} from './config.js';
import {usageDay,shiftDay} from './usage-time.js';
import {checkQuota} from './quota.js';
import {APIHubStore} from './store.js';
import {adminIdentity,baseUrl,bearer,cleanHeaders,digest,idOk,inject,open,pathOk,randomKey,seal,targetUrl,validateAuth,vaultSelfTest} from './security.js';
import {CONSOLE} from './console.js';
import {parseListQuery} from './admin-query.js';
import {AdminError,providerSave,testProvider} from './admin-provider.js';
export {APIHubStore};
const json=(v,status=200,t)=>Response.json(v,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff',...(t?{'server-timing':serverTiming(t)}:{})}});
const err=(error,status)=>json({error},status);
const codes={configuration_unavailable:503,unauthorized:401,forbidden:403,not_found:404,already_exists:409,credential_required:400};
async function store(env,op,d={}){const res=await env.STORE.get(env.STORE.idFromName('primary')).fetch('https://store.internal/',{method:'POST',body:JSON.stringify({op,...d})});if(!res.ok)throw Error('store unavailable');return res.json();}
const val=(s,n=200)=>typeof s==='string'&&s.length<=n;
const fail=()=>{throw Error('invalid input');};
const methods=['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'];
async function body(req){if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))throw Error('JSON required');const reader=req.body?.getReader();if(!reader)throw Error('body required');let size=0;const parts=[];for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();throw Error('body too large');}parts.push(value);}const bytes=new Uint8Array(size);let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.length;}return JSON.parse(new TextDecoder().decode(bytes));}
async function admin(req,env,ctx,url){if(!await adminIdentity(ctx,env))return err('admin_forbidden',403);if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/admin/'))return new Response(CONSOLE,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-frame-options':'DENY','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}});if(req.method==='GET'&&url.pathname==='/api/admin/vault/self-test')return json(await vaultSelfTest(env));if(req.method==='GET'&&url.pathname==='/api/admin/state'){return json(await store(env,'list',{since:shiftDay(usageDay(env),-30)}));}if(req.method==='GET'){let op,p={};try{const match=/^\/api\/admin\/(providers|apps)(?:\/([a-z0-9][a-z0-9_-]{0,63}))?$/.exec(url.pathname);if(url.pathname==='/api/admin/overview')op='admin_overview';else if(match){p.kind=match[1];if(match[2]){op='admin_detail';p.id=match[2];}else{op='admin_list';Object.assign(p,parseListQuery(url,p.kind));}}else return err('not_found',404);}catch{return err('invalid_query',400);}const r=await store(env,op,p);return r.error?err(r.error,codes[r.error]||400):json(r);}if(req.method!=='POST')return err('not_found',404);if(req.headers.get('origin')!==url.origin)return err('invalid_origin',403);let d,op,p,issued;try{d=await body(req);switch(url.pathname){case '/api/admin/apps/create':if(!idOk(d.id)||!val(d.name)||!d.name)fail();issued=randomKey();op='app_create';p={id:d.id,name:d.name,hash:await digest(issued)};break;case '/api/admin/apps/update':if(!idOk(d.id)||!val(d.name)||!d.name||typeof d.enabled!=='boolean')fail();op='app_update';p={id:d.id,name:d.name,enabled:d.enabled};break;case '/api/admin/apps/rotate':if(!idOk(d.id))fail();issued=randomKey();op='app_rotate';p={id:d.id,hash:await digest(issued)};break;case '/api/admin/providers/save':op='provider_save';p=await providerSave(d,env,url.hostname);break;case '/api/admin/providers/test':{const r=await testProvider(d,env,(op,data)=>store(env,op,data),fetch,url.hostname);return json(r,200,r.timing);}case '/api/admin/grants/save':if(!idOk(d.app)||!idOk(d.provider)||typeof d.allow!=='boolean')fail();op='grant';p={app:d.app,provider:d.provider,allow:d.allow};break;default:return err('not_found',404);}}catch(e){if(e instanceof AdminError)return json({error:e.code,...(e.field?{field:e.field}:{}),...(e.stage?{stage:e.stage}:{}),...(e.timing?{timing:e.timing}:{})},e.status,e.timing);return err('invalid_input',400);}const res=await store(env,op,p);return res.error?err(res.error,codes[res.error]||400):json({...res,...(issued?{key:issued}:{})});}
async function proxy(req,env,ctx,url){
 const start=Date.now(),key=bearer(req);if(!key)return err('unauthorized',401);
 const hash=await digest(key),hashEnd=Date.now();
 if(url.pathname==='/api/providers'&&req.method==='GET'){const r=resolveConfig(await readConfig(env),'catalog',{hash});return r.error?err(r.error,codes[r.error]||500):json(r);}
 const m=/^\/proxy\/([a-z0-9][a-z0-9_-]{0,63})(\/.*)?$/.exec(url.pathname);if(!m)return err('not_found',404);
 const path=m[2]||'/';if(!pathOk(path)||!methods.includes(req.method))return err('invalid_path_or_method',400);
 const kvStart=Date.now(),snapshot=await readConfig(env),kvEnd=Date.now();
 const ticket=resolveConfig(snapshot,'authorize',{hash,provider:m[1],path,method:req.method}),authEnd=Date.now();
 if(ticket.error)return err(ticket.error,codes[ticket.error]||500);
 let ok=false,attempted=false,day,upStart,upEnd,credential=0,t,status=502;
 const measure=()=>timing(start,upStart,upEnd,Date.now(),{auth:Math.max(0,hashEnd-start+authEnd-kvEnd),kv:Math.max(0,kvEnd-kvStart),credential});
 try{
  const target=targetUrl(baseUrl(ticket.base,env,url.hostname),path,url.search),headers=cleanHeaders(req.headers),credStart=Date.now();
  const auth=await open(env,ticket.provider,ticket.cipher);inject(auth,headers,target);credential=Math.max(0,Date.now()-credStart);
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);let upstream;
  try{day=usageDay(env);attempted=true;upStart=Date.now();upstream=await fetch(target,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:req.body,redirect:'manual',signal:abort.signal});}
  finally{upEnd=Date.now();clearTimeout(timer);}
  if(upstream.status>=300&&upstream.status<400){t=measure();await upstream.body?.cancel();return json({error:'upstream_redirect_blocked'},502,t);}
  ok=upstream.ok;status=upstream.status;
  const h=cleanHeaders(upstream.headers);for(const k of ['location','refresh','clear-site-data','www-authenticate','content-security-policy-report-only','report-to','nel','service-worker-allowed','access-control-allow-origin','access-control-allow-credentials','access-control-allow-headers','access-control-allow-methods'])h.delete(k);
  h.set('cache-control','no-store');h.set('x-content-type-options','nosniff');h.set('content-security-policy',"default-src 'none'; sandbox");
  t=measure();h.set('server-timing',serverTiming(t));return new Response(upstream.body,{status:upstream.status,headers:h});
 }catch{status=502;ok=false;if(attempted){t=measure();return json({error:'upstream_failure'},502,t);}return err('upstream_failure',502);}
 finally{if(attempted){ctx.waitUntil(store(env,'record_usage',{app:ticket.app,provider:ticket.provider,day,ok,timing:t}).catch(()=>{}));if(t&&slowTiming(env,t))console.log('api_hub_slow_request',{app:ticket.app,provider:ticket.provider,status,ok,...t});}}
}
export default {async scheduled(controller,env,ctx){ctx.waitUntil(checkQuota(env,(op,d)=>store(env,op,d)).catch(()=>console.warn('api_hub_quota_check_failed')));},async fetch(req,env,ctx){try{const url=new URL(req.url);if(url.pathname==='/healthz'&&req.method==='GET')return json({service:'api-hub',version:'0.2.6'});if(url.pathname==='/'||url.pathname.startsWith('/admin/')||url.pathname.startsWith('/api/admin/'))return await admin(req,env,ctx,url);if(url.pathname.startsWith('/proxy/')||url.pathname==='/api/providers')return await proxy(req,env,ctx,url);return err('not_found',404);}catch{return err('internal_error',500);}}};
