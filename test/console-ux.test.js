import test from 'node:test';
import assert from 'node:assert/strict';
import {CONSOLE} from '../src/console.js';
test('shared UI baseline: single header, Lucide, controls and compact copy',()=>{
 assert.equal((CONSOLE.match(/<h1\b/g)||[]).length,1);
 assert.match(CONSOLE,/<h1 id="section-title">/);
 assert.match(CONSOLE,/id="page-actions"/);
 assert.doesNotMatch(CONSOLE,/class="page-head"|function header\(title,desc|[⌂◎▣☰↻＋‹›×]/);
 assert.match(CONSOLE,/Lucide 0\.468\.0/);
 assert.match(CONSOLE,/\.side-end\{[^}]*text-align:center/);
 assert.match(CONSOLE,/\.select-shell>\.icon\{[^}]*right:12px/);
 assert.match(CONSOLE,/--control:36px/);
 assert.match(CONSOLE,/--control:44px/);
 assert.match(CONSOLE,/V0\.2\.6/);
 assert.doesNotMatch(CONSOLE,/管理外部 API 服务、凭证与访问授权。|管理调用 API Hub 的应用及其访问权限。/);
 assert.doesNotThrow(()=>new Function(CONSOLE.split('<script>')[1].split('</script>')[0]));
});

test('conditional required fields, structured errors and both test entry points',()=>{
 assert.match(CONSOLE,/required-mark/);
 assert.match(CONSOLE,/aria-describedby/);
 assert.match(CONSOLE,/function validateForm/);
 assert.match(CONSOLE,/vault_encrypt_failed/);
 assert.match(CONSOLE,/source:'draft',provider:payload/);
 assert.match(CONSOLE,/source:'saved',id:d.id/);
 assert.match(CONSOLE,/providers\/test/);
 assert.match(CONSOLE,/confirmWrite:write/);
});

test('shared list columns, name alignment and matching skeletons',()=>{
 assert.match(CONSOLE,/\.name-button\{[^}]*justify-content:flex-start;align-self:flex-start/);
 assert.match(CONSOLE,/\.name-cell\{[^}]*align-items:flex-start/);
 assert.match(CONSOLE,/listColumns=\{providers:\[\['名称 \/ ID','22%'\],\['上游地址','25%'\],\['认证方式','15%'\],\['标签','19%'\]/);
 assert.doesNotMatch(CONSOLE,/认证方式 \/ 标签/);
 assert.match(CONSOLE,/function listTable\(k,tbody\)/);
 assert.match(CONSOLE,/listColumns\[k\]\.map/);
 assert.equal((CONSOLE.match(/listTable\(k,tbody\)/g)||[]).length,3);
 assert.equal((CONSOLE.match(/replaceChildren\(listSkeleton\(k\)\)/g)||[]).length,2);
 assert.match(CONSOLE,/record-meta/);
});

test('API navigation and page title use concise consistent label',()=>{
 assert.match(CONSOLE,/data-nav="providers"[^>]*>.*?<\/svg><\/span>API<\/button>/s);
 assert.match(CONSOLE,/providers:'API'/);
 assert.doesNotMatch(CONSOLE,/providers:'API接入'|<\/span>API接入<\/button>/);
 assert.match(CONSOLE,/API接入中心/);
});

test('quota UI is optional and displays current reference in detail and home',()=>{
 assert.match(CONSOLE,/每日额度（可选）/);
 assert.match(CONSOLE,/dailyQuota:f\.dailyQuota\.value===''[?]null/);
 assert.match(CONSOLE,/function quotaBox/);
 assert.match(CONSOLE,/function quotaAlerts/);
 assert.match(CONSOLE,/quota-line/);
 assert.match(CONSOLE,/u\.timeZone/);
});

test('unset quota renders no null placeholder and chart legend retains failure color',()=>{
 assert.match(CONSOLE,/function quotaBox\(u,quota\)\{if\(!quota\)return document\.createDocumentFragment\(\)/);
 assert.match(CONSOLE,/quotaAlerts\(d\).*?document\.createDocumentFragment\(\)/s);
 assert.match(CONSOLE,/\.legend span:nth-child\(2\):before/);
});

test('detail tabs share a stable top edge; ID and status live in basic information',()=>{
 const render=CONSOLE.slice(CONSOLE.indexOf('function renderDrawer()'),CONSOLE.indexOf('async function rotate'));
 assert.match(render,/if\(d\.mode==='grant'\)db\.append\(el\('div',\{class:'detail-header'\}/);
 assert.doesNotMatch(render,/d\.tab!=='info'/);
 assert.match(CONSOLE,/function detailInfo\(d\).*fieldValue\(p\?'API ID':'应用 ID',el\('code',\{\},i\.id\)\),fieldValue\('状态',status\(i\.enabled\)\)/);
 assert.match(CONSOLE,/\.drawer-body\{[^}]*scrollbar-gutter:stable/);
});

test('all fourteen-day usage charts display newest date first, including zero days',()=>{
 const source=CONSOLE.slice(CONSOLE.indexOf('function usageChart('),CONSOLE.indexOf('\n',CONSOLE.indexOf('function usageChart(')));
 const el=(tag,props,...children)=>({tag,props,children});
 const chart=new Function('el','fmt',source+';return usageChart')(el,String);
 const result=chart({today:'2026-11-29',daily:[{day:'2026-11-28',attempts:3,ok:2,failed:1}]});
 const rows=result.children[1].children;
 assert.equal(rows.length,14);
 assert.deepEqual(rows.map(row=>row.children[0].children[0]),Array.from({length:14},(_,i)=>'11-'+(29-i)));
 assert.equal(rows[0].children[2].children[0],'0');
 assert.equal(rows[1].children[2].children[0],'3');
 assert.match(CONSOLE,/usageChart\(u\)/);
 assert.match(CONSOLE,/usageChart\(u,14,p\?i\.config\.dailyQuota:null\)/);
});

test('performance stats and tester share timing data',()=>{assert.match(CONSOLE,/function timingPanel/);assert.match(CONSOLE,/timingPanel\(u\)/);assert.match(CONSOLE,/testTiming\(r\.timing,r\.serverTiming\)/);assert.match(CONSOLE,/r\.headers\.get\('server-timing'\)/)});
