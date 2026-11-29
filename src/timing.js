// Wall-clock elapsed time as observed by Workers, not CPU profiling.
const ms=n=>Math.max(0,Math.round(n));
export function timing(start,upStart,upEnd,end,extra={}){
 const upstream=ms(upEnd-upStart),total=ms(end-start);
 return {...extra,upstream,gateway:Math.max(0,total-upstream),total:Math.max(total,upstream)};
}
const keys=['auth','kv','config','credential','upstream','gateway','total','body'];
export function serverTiming(t){return keys.filter(k=>Number.isFinite(t?.[k])&&t[k]>=0).map(k=>'hub_'+k+';dur='+ms(t[k])).join(', ')}
export function timingSample(t){
 if(!t||!['gateway','upstream','total'].every(k=>Number.isSafeInteger(t[k])&&t[k]>=0&&t[k]<=86400000)||t.gateway+t.upstream!==t.total)return [0,0,0,0,0,0,0];
 return [1,t.gateway,t.upstream,t.total,t.gateway,t.upstream,t.total];
}
export function slowTiming(env,t){const raw=env.SLOW_REQUEST_MS;if(typeof raw!=='string'||!/^\d{1,8}$/.test(raw))return false;const threshold=Number(raw);return threshold>0&&t.total>=threshold}
