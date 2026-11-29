// One coherent snapshot; only the control-plane DO publishes this key.
export const configKey=id=>'config:v1:'+id.toString();
export async function readConfig(env){
 const s=await env.CONFIG.get(configKey(env.STORE.idFromName('primary')),{type:'json',cacheTtl:30});
 if(!s||s.version!==1||!Array.isArray(s.apps)||!Array.isArray(s.providers)||!Array.isArray(s.grants))return null;
 return s;
}
function allowed(s,app,p){return p.enabled&&s.grants.some(g=>g.app===app.id&&g.provider===p.id);}
export function resolveConfig(s,op,d){
 if(!s)return {error:'configuration_unavailable'};
 const app=s.apps.find(a=>a.enabled&&a.key_hash===d.hash);
 if(!app)return {error:'unauthorized'};
 if(op==='catalog')return {providers:s.providers.filter(p=>allowed(s,app,p)).map(p=>{const c=p.config;return {id:p.id,name:p.name,description:c.description,docs:c.docs,example:c.example,path:'/proxy/'+p.id+'/',methods:c.methods,paths:c.paths};})};
 const p=s.providers.find(p=>p.id===d.provider&&allowed(s,app,p));
 if(!p)return {error:'forbidden'};
 const c=p.config;
 if(!c.methods.includes(d.method)||!c.paths.some(x=>x==='/'||d.path===x||d.path.startsWith(x.endsWith('/')?x:x+'/')))return {error:'forbidden'};
 return {app:app.id,provider:p.id,base:p.base,cipher:p.cipher};
}
