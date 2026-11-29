import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const fixture=/^(?:[a-z0-9-]+\.)*(?:example\.(?:com|net|org)|example|localhost|invalid|test)$/i;
const technical=new Set(['www.w3.org','developers.cloudflare.com','github.com','api.github.com','opensource.org','store.internal','127.0.0.1','x.local']);
const allowedHost=h=>fixture.test(h)||technical.has(h);
export function violations(source,deny=[]){
 const result=[];
 for(const [i,line] of source.split('\n').entries()){
  const hosts=[...line.matchAll(/https?:\/\/(?:[^\s/'"<>]+@)?([a-z0-9.-]+)(?=[/:?#'"\s]|$)/gi)].map(m=>m[1].toLowerCase().replace(/\.$/,''));
  const emails=[...line.matchAll(/[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})\b/gi)].map(m=>m[1].toLowerCase());
  const literalSecret=/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:ghp_|github_pat_|sk_live_|AKIA|ah_)[A-Za-z0-9_-]{20,}/.test(line);
  const resourceId=/\b[a-f0-9]{32}\b/i.test(line);
  if(hosts.some(h=>!allowedHost(h))||emails.some(h=>!fixture.test(h))||literalSecret||resourceId||deny.some(v=>v&&line.toLowerCase().includes(v.toLowerCase())))result.push(i+1);
 }
 return result;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
  const deny=JSON.parse(process.env.API_HUB_HYGIENE_DENYLIST||'[]');
  if(!Array.isArray(deny)||deny.some(v=>typeof v!=='string'||!v.trim()))throw Error();
  const failures=[];
  for(const p of files){
   if(/(^|\/)(?:wrangler\.deploy\.jsonc|\.env(?:\..*)?|\.dev\.vars(?:\..*)?)$/.test(p)&&!p.endsWith('.example')){failures.push(p);continue}
   const bytes=readFileSync(p);if(bytes.includes(0))continue;
   for(const line of violations(bytes.toString('utf8'),deny))failures.push(p+':'+line);
  }
  if(failures.length){console.error('Repository hygiene violations (locations only): '+failures.join(', '));process.exitCode=1}
 }catch{console.error('Repository hygiene scan could not complete');process.exitCode=1}
}
