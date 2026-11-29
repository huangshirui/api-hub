import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
export function deploymentConfig(template,input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid deployment configuration');
 const host=v=>typeof v==='string'&&v.length<=253&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(v)?v.toLowerCase():null;
 const domain=host(input.domain),alias=input.workerAlias===undefined?null:host(input.workerAlias);
 const validId=v=>typeof v==='string'&&/^[a-f0-9]{32}$/i.test(v);
 if(!domain||(input.workerAlias!==undefined&&!alias)||!validId(input.productionKvId)||!validId(input.previewKvId)||input.productionKvId.toLowerCase()===input.previewKvId.toLowerCase())throw Error('Invalid deployment configuration');
 const name=input.workerName??template.name;if(typeof name!=='string'||! /^[a-z0-9][a-z0-9_-]{0,62}$/.test(name))throw Error('Invalid Worker name');
 const sharedHosts=[domain,'*.'+domain,...(alias?[alias,'*-'+alias]:[])].join(',');
 const vars={...(template.vars||{}),PUBLIC_BASE_URL:'https://'+domain,HUB_HOSTS:sharedHosts};
 const config={...template,name,vars,routes:[{pattern:domain,custom_domain:true,previews_enabled:true}],kv_namespaces:[{binding:'CONFIG',id:input.productionKvId}],previews:{durable_objects:template.durable_objects,kv_namespaces:[{binding:'CONFIG',id:input.previewKvId}],vars:{...vars,PUBLIC_BASE_URL:'https://'+'preview.'+domain}}};
 return config;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const config=deploymentConfig(JSON.parse(readFileSync('wrangler.jsonc','utf8')),JSON.parse(process.env.API_HUB_DEPLOY_CONFIG||'null'));writeFileSync('wrangler.deploy.jsonc',JSON.stringify(config,null,2)+'\n',{mode:0o600});}
 catch{console.error('Missing or invalid private API_HUB_DEPLOY_CONFIG');process.exitCode=1}
}
