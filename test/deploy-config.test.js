import test from 'node:test';
import assert from 'node:assert/strict';
import {deploymentConfig} from '../scripts/deploy-config.mjs';
const template={name:'api-hub',durable_objects:{bindings:[]},keep_vars:true};
const input={domain:'hub.example.com',productionKvId:'a'.repeat(32),previewKvId:'b'.repeat(32),workerAlias:'hub.example.net'};
test('deployment preserves separate storage and configured hosts',()=>{const c=deploymentConfig(template,input);assert.equal(c.kv_namespaces[0].id,input.productionKvId);assert.equal(c.previews.kv_namespaces[0].id,input.previewKvId);assert.equal(c.vars.PUBLIC_BASE_URL,'https://hub.example.com');assert.equal(c.previews.vars.PUBLIC_BASE_URL,'https://preview.hub.example.com');assert.equal(c.keep_vars,true);assert.ok(c.vars.HUB_HOSTS.includes('*-hub.example.net'));});
test('invalid or shared deployment resources fail closed',()=>{for(const patch of [{domain:'https://hub.example.com'},{previewKvId:'A'.repeat(32)},{productionKvId:'bad'},{workerAlias:'bad'}])assert.throws(()=>deploymentConfig(template,{...input,...patch}));assert.throws(()=>deploymentConfig(template,null));});
