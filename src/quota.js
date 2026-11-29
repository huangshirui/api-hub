import {usageDay,usageZone} from './usage-time.js';
export const MAX_DAILY_QUOTA=1000000000;
export const validQuota=n=>Number.isSafeInteger(n)&&n>0&&n<=MAX_DAILY_QUOTA;
export const quotaLevel=(used,quota)=>validQuota(quota)&&used>=quota?'reached':validQuota(quota)&&used*5>=quota*4?'near':null;
// Use the existing day-leading primary key. Only configured active providers participate.
// No query or counter change on the data plane.
export function quotaSummary(store,day){
 return store.rows(`SELECT p.id,p.name,CAST(json_extract(p.config,'$.dailyQuota') AS INTEGER) AS dailyQuota,COALESCE(u.attempts,0) AS attempts
 FROM providers p LEFT JOIN (SELECT provider,SUM(attempts) AS attempts FROM usage WHERE day=? GROUP BY provider) u ON u.provider=p.id
 WHERE p.enabled=1 AND json_type(p.config,'$.dailyQuota')='integer' AND json_extract(p.config,'$.dailyQuota') BETWEEN 1 AND ? ORDER BY p.id`,day,MAX_DAILY_QUOTA).map(x=>({...x,level:quotaLevel(x.attempts,x.dailyQuota)}));
}
// Reserve before external I/O. Never blindly retry an ambiguous send.
export function claimQuota(store,day,recoverLegacy=false){
 const candidates=quotaSummary(store,day).filter(x=>x.level);
 const claimed=[];
 for(const x of candidates){
  const row=store.one("INSERT INTO quota_notifications(day,provider,status) VALUES(?,?,'claimed') ON CONFLICT(day,provider) DO UPDATE SET status=CASE status WHEN 'retry1' THEN 'claimed2' WHEN 'retry2' THEN 'claimed3' WHEN 'failed' THEN 'claimed3' ELSE status END WHERE status IN ('retry1','retry2') OR (status='failed' AND ?=1) RETURNING provider,status",day,x.id,recoverLegacy?1:0);
  if(row)claimed.push({...x,attempt:row.status==='claimed3'?3:row.status==='claimed2'?2:1});
 }
 return claimed;
}
const emailOk=s=>typeof s==='string'&&s.length<=254&&/^[^\s@,<>\r\n]+@[^\s@,<>\r\n]+\.[^\s@,<>\r\n]+$/.test(s);
export function mailSettings(env){
 const from=typeof env.EMAIL_FROM==='string'?env.EMAIL_FROM.trim():'';
 const to=[...new Set((typeof env.ADMIN_EMAILS==='string'?env.ADMIN_EMAILS:'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean))];
 return emailOk(from)&&to.length&&to.length<=50&&to.every(emailOk)&&typeof env.EMAIL?.send==='function'?{from,to}:null;
}
const retryCodes=new Set(['E_RATE_LIMIT_EXCEEDED','E_EMAIL_SENDING_NOT_READY']);
const knownCodes=new Set([...retryCodes,'E_VALIDATION_ERROR','E_FIELD_MISSING','E_TOO_MANY_RECIPIENTS','E_SENDER_NOT_VERIFIED','E_SENDER_DOMAIN_NOT_AVAILABLE','E_SENDER_DOMAIN_NOT_CONFIGURED','E_RECIPIENT_NOT_ALLOWED','E_RECIPIENT_PLAN_RESTRICTED','E_RECIPIENT_SUPPRESSED','E_ACCOUNT_SUSPENDED','E_CONTENT_TOO_LARGE','E_DELIVERY_FAILED','E_DAILY_LIMIT_EXCEEDED','E_INTERNAL_SERVER_ERROR']);
export function mailError(e){const code=knownCodes.has(e?.code)?e.code:e instanceof TypeError?'invalid_arguments':'unknown_error';return {code,retry:retryCodes.has(code),uncertain:['unknown_error','E_INTERNAL_SERVER_ERROR','E_DELIVERY_FAILED'].includes(code)}}
export async function checkQuota(env,store,now=Date.now()){
 const mail=mailSettings(env);
 if(!mail){console.warn('api_hub_quota_email_config_missing');return {status:'not_configured'}}
 let origin;try{const u=new URL(env.PUBLIC_BASE_URL);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();origin=u.origin}catch{console.warn('api_hub_quota_url_config_missing');return {status:'not_configured'}}
 const day=usageDay(env,now),zone=usageZone(env);
 const {items}=await store('quota_claim',{day,recoverLegacy:env.QUOTA_RECOVERY_DAY===day});
 if(!Array.isArray(items))throw Error('quota claim failed');
 if(!items.length)return {status:'idle'};
 let status='uncertain',retry=false;
 try{
  const lines=items.map(x=>x.name+' ('+x.id+')：'+x.attempts+' / '+x.dailyQuota+' 次，'+(x.attempts/x.dailyQuota*100).toFixed(1)+'%，'+(x.level==='reached'?'已达到额度':'接近额度')+'\n'+origin+'/?provider='+encodeURIComponent(x.id));
  const result=await env.EMAIL.send({from:mail.from,to:mail.to,subject:'[API Hub] 每日额度提醒',text:['统计日：'+day+' · '+zone,...lines,'仅统计 API Hub 应用实际发起的上游请求，包含失败；参考额度不会限制调用。'].join('\n')});
  status=typeof result?.messageId==='string'&&result.messageId?'sent':'uncertain';
 }catch(e){const f=mailError(e);retry=f.retry;status=f.uncertain?'uncertain':'failed';console.warn('api_hub_quota_email_failed',f.code)}
 await store('quota_finish',{day,ids:items.map(x=>x.id),status,retry});
 return {status,count:items.length};
}
