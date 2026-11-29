// Admin-only bounded read queries; never select ciphertext or application key hashes.
import {usageDay,usageZone,shiftDay} from './usage-time.js';
import {quotaSummary} from './quota.js';
export function publicConfig(value){
 const {limit,period,...c}=JSON.parse(value);
 return {...c,tags:Array.isArray(c.tags)?c.tags:[],authMode:c.authMode||'unknown'};
}
export function normalizeTags(value){
 if(!Array.isArray(value)||value.length>20||value.some(t=>typeof t!=='string'))throw Error('invalid tags');
 const tags=value.map(t=>t.normalize('NFC').trim());
 if(tags.some(t=>!t||t.length>48||/[\x00-\x1f\x7f]/.test(t)))throw Error('invalid tag');
 return [...new Set(tags)];
}
export function authMode(a){
 if(a.type!=='static')return a.type;
 if(a.fields.length!==1)return 'custom';
 const f=a.fields[0];
 if(f.in==='header'&&f.name.toLowerCase()==='authorization'&&f.prefix==='Bearer ')return 'bearer';
 return f.prefix?'custom':f.in;
}
const sorts={id:'t.id',name:'t.name COLLATE NOCASE',status:'t.enabled'};
const kinds={providers:{table:'providers',other:'app',own:'provider'},apps:{table:'apps',other:'provider',own:'app'}};
export function parseListQuery(url,kind){
 const p=url.searchParams,number=(k,def,max)=>{const s=p.get(k);if(s===null)return def;if(!/^\d+$/.test(s)||+s<1||+s>max)throw Error('invalid pagination');return +s;};
 const search=(p.get('q')||'').trim(),status=p.get('status')||'all',sort=p.get('sort')||'name',dir=p.get('dir')||'asc',related=p.get('related')||'',grant=p.get('grant')||'all',mode=p.get('auth')||'all',tags=normalizeTags(p.getAll('tag'));
 if(search.length>200||!['all','enabled','disabled'].includes(status)||!Object.hasOwn(sorts,sort)||!['asc','desc'].includes(dir)||!['all','granted','ungranted'].includes(grant)||!['all','none','query','header','bearer','basic','custom','unknown'].includes(mode)||related&&!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(related)||grant!=='all'&&!related||kind==='apps'&&(tags.length||mode!=='all'))throw Error('invalid query');
 return {search,status,sort,dir,related,grant,mode,tags,page:number('page',1,1000000),size:number('size',20,100)};
}
const counts='COALESCE(SUM(attempts),0) AS attempts,COALESCE(SUM(ok),0) AS ok,COALESCE(SUM(failed),0) AS failed,COALESCE(SUM(timed),0) AS timed,COALESCE(SUM(gateway_ms),0) AS gateway_ms,COALESCE(SUM(upstream_ms),0) AS upstream_ms,COALESCE(SUM(total_ms),0) AS total_ms,COALESCE(MAX(gateway_max_ms),0) AS gateway_max_ms,COALESCE(MAX(upstream_max_ms),0) AS upstream_max_ms,COALESCE(MAX(total_max_ms),0) AS total_max_ms';
function usage(store,kind,id){
 const today=usageDay(store.env),since=shiftDay(today,-29),column=kind==='providers'?'provider':'app';
 const where=' WHERE day>=? AND day<=?'+(id?' AND '+column+'=?':'');
 const args=[since,today,...(id?[id]:[])];
 return {today, since, timeZone:usageZone(store.env), totals:store.one('SELECT '+counts+' FROM usage'+where,...args),
 todayTotals:store.one('SELECT '+counts+' FROM usage WHERE day=?'+(id?' AND '+column+'=?':''),today,...(id?[id]:[])),
 daily:store.rows('SELECT day,'+counts+' FROM usage'+where+' GROUP BY day ORDER BY day',...args)};
}
function list(store,kind,d){
 const k=kinds[kind],where=[],params=[];
 const cols=kind==='providers'?'t.id,t.name,t.base,t.config,t.enabled':'t.id,t.name,t.enabled';
 const relation='EXISTS(SELECT 1 FROM grants g WHERE g.'+k.own+'=t.id AND g.'+k.other+'=?)';
 if(d.search){where.push('(instr(lower(t.id),lower(?))>0 OR instr(lower(t.name),lower(?))>0)');params.push(d.search,d.search);}
 if(d.status!=='all'){where.push('t.enabled=?');params.push(d.status==='enabled'?1:0);}
 if(kind==='providers'){
  if(d.tags.length){where.push("EXISTS(SELECT 1 FROM json_each(COALESCE(json_extract(t.config,'$.tags'),'[]')) j WHERE j.value IN ("+d.tags.map(()=>'?').join(',')+"))");params.push(...d.tags);}
  if(d.mode!=='all'){where.push("COALESCE(json_extract(t.config,'$.authMode'),'unknown')=?");params.push(d.mode);}
 }
 if(d.related&&d.grant!=='all'){where.push((d.grant==='ungranted'?'NOT ':'')+relation);params.push(d.related);}
 const clause=where.length?' WHERE '+where.join(' AND '):'',total=store.one('SELECT COUNT(*) AS n FROM '+k.table+' t'+clause,...params).n;
 const page=Math.min(d.page,Math.max(1,Math.ceil(total/d.size)));
 const order=(sorts[d.sort]||sorts.name)+' '+(d.dir==='desc'?'DESC':'ASC')+',t.id ASC';
 const selection=cols+', (SELECT COUNT(*) FROM grants g WHERE g.'+k.own+'=t.id) AS grantCount'+(d.related?', '+relation+' AS granted':'');
 const rows=store.rows('SELECT '+selection+' FROM '+k.table+' t'+clause+' ORDER BY '+order+' LIMIT ? OFFSET ?',...(d.related?[d.related]:[]),...params,d.size,(page-1)*d.size);
 const items=rows.map(r=>kind==='providers'?{...r,config:publicConfig(r.config)}:r);
 const tags=kind==='providers'?store.rows("SELECT DISTINCT j.value AS tag FROM providers t,json_each(COALESCE(json_extract(t.config,'$.tags'),'[]')) j WHERE j.type='text' ORDER BY j.value COLLATE NOCASE,j.value").map(r=>r.tag):[];
 return {items,total,page,size:d.size,tags};
}
export function queryAdmin(store,op,d){
 if(op==='admin_list')return list(store,d.kind,d);
 if(op==='admin_detail'){
  const k=kinds[d.kind],cols=d.kind==='providers'?'id,name,base,config,enabled':'id,name,enabled';
  const item=store.one('SELECT '+cols+' FROM '+k.table+' WHERE id=?',d.id);
  if(!item)return {error:'not_found'};
  return {item:d.kind==='providers'?{...item,config:publicConfig(item.config)}:item,grantCount:store.one('SELECT COUNT(*) AS n FROM grants WHERE '+k.own+'=?',d.id).n,usage:usage(store,d.kind,d.id)};
 }
 if(op==='admin_overview'){
  const count=table=>store.one('SELECT COUNT(*) AS total,COALESCE(SUM(enabled),0) AS enabled FROM '+table);
  return {providers:count('providers'),apps:count('apps'),grants:store.one('SELECT COUNT(*) AS n FROM grants').n,usage:usage(store),quotaAlerts:quotaSummary(store,usageDay(store.env)).filter(x=>x.level)};
 }
 return {error:'unknown_operation'};
}
