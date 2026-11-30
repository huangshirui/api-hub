import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {usageDay,shiftDay,usageZone} from '../src/usage-time.js';
import {validQuota,quotaLevel,checkQuota,mailSettings,mailError} from '../src/quota.js';
import {quotaEmail} from '../src/quota-email.js';
import {APIHubStore} from '../src/store.js';
import {providerInput} from '../src/admin-provider.js';
import worker from '../src/index.js';
const env={USAGE_TIME_ZONE:'Asia/Shanghai'};
const dbStore=()=>{
 const db=new DatabaseSync(':memory:');
 const ctx={storage:{sql:{exec:(q,...args)=>{if(!args.length&&q.includes(';')){db.exec(q);return {toArray:()=>[]}}const stmt=db.prepare(q);return {toArray:()=>stmt.all(...args)}}},transactionSync:fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}}};
 return new APIHubStore(ctx,env);
};
test('calendar day in UTC, Shanghai and DST zones; calendar subtraction',()=>{
 const at=Date.parse('2026-11-28T16:00:00Z');
 assert.equal(usageDay({},at),'2026-11-28');assert.equal(usageDay(env,at),'2026-11-29');
 assert.equal(usageDay({USAGE_TIME_ZONE:'America/Los_Angeles'},Date.parse('2026-03-08T07:59:00Z')),'2026-03-07');
 assert.equal(usageDay({USAGE_TIME_ZONE:'America/Los_Angeles'},Date.parse('2026-03-08T08:00:00Z')),'2026-03-08');
 assert.equal(shiftDay('2026-03-08',-1),'2026-03-07');assert.equal(usageZone({USAGE_TIME_ZONE:'bad/zone'}),'UTC');
});
test('optional quota validation and legacy separation',()=>{
 const draft={id:'demo',name:'map',base:'https://example.com',enabled:true,methods:['GET'],paths:['/'],mode:'create',auth:{type:'none'}};
 assert.equal(providerInput({...draft,dailyQuota:100}).config.dailyQuota,100);
 assert.equal(providerInput({...draft,dailyQuota:null}).config.dailyQuota,null);
 assert.equal(providerInput(draft).config.dailyQuota,undefined);
 for(const n of [0,-1,1.5,'10',1000000001])assert.throws(()=>providerInput({...draft,dailyQuota:n}),e=>e.field==='dailyQuota');
 assert.equal(quotaLevel(79,100),null);assert.equal(quotaLevel(80,100),'near');assert.equal(quotaLevel(100,100),'reached');assert.equal(validQuota(1),true);
});
test('real SQLite aggregation, old quota ignored, cross-app dedup, next day and clear',()=>{
 const s=dbStore(),save=(id,config,enabled=true)=>s.run('provider_save',{id,name:id,base:'https://example.com',config:{methods:['GET'],paths:['/'],...config},cipher:'synthetic',enabled});
 save('a',{dailyQuota:5});save('b',{limit:1,period:'day'});save('c',{dailyQuota:1},false);
 const record=(provider,day,app)=>s.run('record_usage',{provider,day,app,ok:false});
 for(let i=0;i<4;i++)record('a','2026-11-29','app'+i);record('b','2026-11-29','a');record('c','2026-11-29','a');
 const claim=day=>s.run('quota_claim',{day}).items;
 assert.equal(claim('2026-11-29')[0].level,'near');record('a','2026-11-29','x');assert.deepEqual(claim('2026-11-29'),[]);
 s.run('quota_finish',{day:'2026-11-29',ids:['a'],status:'sent'});
 assert.equal(s.one('SELECT status FROM quota_notifications WHERE provider=?','a').status,'sent');
 for(let i=0;i<5;i++)record('a','2026-11-30','app');assert.equal(claim('2026-11-30')[0].level,'reached');
 save('a',{dailyQuota:null});assert.deepEqual(claim('2026-12-01'),[]);
 assert.equal(s.snapshot().providers.find(x=>x.id==='a').config.dailyQuota,undefined);
});
test('scheduled check sends only once after claim, combines items, missing config does not claim, failure recorded',async()=>{
 const calls=[],sent=[],store=async(op,d)=>{calls.push([op,d]);return op==='quota_claim'?{items:[{id:'a',name:'A',dailyQuota:100,attempts:80,level:'near'},{id:'b',name:'B',dailyQuota:10,attempts:12,level:'reached'}]}:{ok:true}};
 const cfg={...env,PUBLIC_BASE_URL:'https://hub.example.com',ADMIN_EMAILS:'A@example.com, b@example.com,a@example.com',EMAIL_FROM:'hub@example.com',EMAIL:{send:async x=>{sent.push(x);return {messageId:'mock'}}}};
 assert.equal(mailSettings(cfg).to.length,2);assert.equal((await checkQuota({},store)).status,'not_configured');assert.equal(calls.length,0);
 assert.equal((await checkQuota(cfg,store,Date.parse('2026-11-28T16:00:00Z'))).status,'sent');assert.equal(sent.length,1);assert.deepEqual(sent[0].from,{email:'hub@example.com',name:'API Hub'});assert.match(sent[0].html,/查看 API 详情/);assert.match(sent[0].html,/接近额度/);assert.match(sent[0].html,/已超过额度/);assert.match(sent[0].text,/https:\/\/hub\.example\.com\/\?provider=a/);assert.match(sent[0].text,/A \(a\).*80/);assert.match(sent[0].text,/B \(b\).*12/);assert.equal(calls[0][1].day,'2026-11-29');assert.equal(calls[1][1].status,'sent');
 assert.equal((await checkQuota({...cfg,EMAIL:{send:async()=>{throw Error('mock failure')}}},store)).status,'uncertain');assert.equal(calls.at(-1)[1].status,'uncertain');
 let p;await worker.scheduled({}, {},{waitUntil:x=>p=x});await p;
});

test('mail sender and public URL must be explicitly configured, never guessed',async()=>{let calls=0;const store=async()=>{calls++;throw Error('unexpected claim')};const env={ADMIN_EMAILS:'admin@example.com',PUBLIC_BASE_URL:'https://hub.example.com',EMAIL:{send:async()=>{throw Error('unexpected email')}}};for(const patch of [{},{EMAIL_FROM:''},{EMAIL_FROM:'invalid'},{EMAIL_FROM:'hub@example.com',PUBLIC_BASE_URL:undefined},{EMAIL_FROM:'hub@example.com',PUBLIC_BASE_URL:'http://hub.example.com'}])assert.equal((await checkQuota({...env,...patch},store)).status,'not_configured');assert.equal(calls,0);assert.equal(mailSettings({...env,EMAIL_FROM:'alerts@example.org'}).from,'alerts@example.org');});

test('bounded retries only for explicit rejection; legacy failure is not blindly replayed',()=>{const s=dbStore(),day='2026-11-29';s.run('provider_save',{id:'x',name:'X',base:'https://example.com',config:{dailyQuota:1},cipher:'synthetic',enabled:true});s.run('record_usage',{day,provider:'x',app:'a',ok:true});for(let i=1;i<=3;i++){assert.equal(s.run('quota_claim',{day}).items[0].attempt,i);assert.equal(s.run('quota_claim',{day}).items.length,0);s.run('quota_finish',{day,ids:['x'],status:'failed',retry:true});}assert.equal(s.run('quota_claim',{day}).items.length,0);assert.equal(mailError({code:'E_RATE_LIMIT_EXCEEDED'}).retry,true);assert.equal(mailError({code:'E_RECIPIENT_PLAN_RESTRICTED'}).retry,false);assert.equal(mailError(Error('private detail')).uncertain,true);});

test('explicit same-day legacy recovery is one-shot and never retries new terminal rejection',()=>{const s=dbStore(),day='2026-11-29';s.run('provider_save',{id:'demo',name:'Demo',base:'https://example.com',config:{dailyQuota:1},cipher:'synthetic',enabled:true});s.run('record_usage',{day,app:'a',provider:'demo',ok:true});s.rows("INSERT INTO quota_notifications VALUES(?,?,'failed')",day,'demo');assert.deepEqual(s.run('quota_claim',{day}).items,[]);assert.equal(s.run('quota_claim',{day,recoverLegacy:true}).items[0].attempt,3);s.run('quota_finish',{day,ids:['demo'],status:'failed',retry:true});assert.equal(s.one('SELECT status FROM quota_notifications').status,'rejected');assert.deepEqual(s.run('quota_claim',{day,recoverLegacy:true}).items,[]);});

test('HTML quota email escapes all dynamic content, uses encoded links, supports both thresholds and plain text',()=>{
 const mail=quotaEmail({day:'2026-11-30',zone:'UTC',origin:'https://hub.example.com',items:[
 {id:'a&"<',name:'<script>alert(1)</script> & "A"',attempts:80,dailyQuota:100,level:'near'},
 {id:'b',name:'B',attempts:100,dailyQuota:100,level:'reached'},
 {id:'c',name:'C',attempts:300,dailyQuota:100,level:'reached'}]});
 assert.equal(mail.subject,'[API Hub] API 调用额度告警');
 assert.match(mail.html,/&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;A&quot;/);
 assert.doesNotMatch(mail.html,/<script>|<img|<svg/i);
 assert.match(mail.html,/href="https:\/\/hub\.example\.com\/\?provider=a%26%22%3C"/);
 assert.match(mail.html,/width="80%"/);assert.match(mail.html,/width="100%"/);assert.doesNotMatch(mail.html,/width="300%"/);
 for(const value of ['接近额度','已达到额度','已超过额度','300.0%','剩余额度：0 次','剩余额度：20 次','不会限制调用']){assert.ok(mail.html.includes(value));assert.ok(mail.text.includes(value))}
 assert.equal((mail.html.match(/查看 API 详情/g)||[]).length,3);
});
