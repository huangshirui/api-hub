// A single reporting calendar; no extra per-request database operations.
const formatters=new Map();
let warned=false;
export function usageZone(env={}){
 const requested=typeof env.USAGE_TIME_ZONE==='string'?env.USAGE_TIME_ZONE.trim():'';
 if(!requested||requested==='UTC')return 'UTC';
 if(formatters.has(requested))return requested;
 try{
  if(!/^[A-Za-z][A-Za-z0-9_+.-]*(?:\/[A-Za-z0-9_+.-]+)*$/.test(requested))throw Error();
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:requested,calendar:'iso8601',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'});
  if(formatters.size>=32)formatters.clear();
  formatters.set(requested,fmt);return requested;
 }catch{if(!warned){console.warn('api_hub_usage_timezone_invalid');warned=true}return 'UTC'}
}
export function usageDay(env={},at=Date.now()){
 const z=usageZone(env),d=new Date(at);
 if(z==='UTC')return d.toISOString().slice(0,10);
 const p=Object.fromEntries(formatters.get(z).formatToParts(d).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
// Subtract calendar days, not elapsed 24-hour periods across DST.
export function shiftDay(day,n){return new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)}
