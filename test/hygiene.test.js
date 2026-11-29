import test from 'node:test';
import assert from 'node:assert/strict';
import {violations} from '../scripts/check-hygiene.mjs';
test('hygiene permits reserved fixtures and rejects instance-specific values',()=>{
 assert.deepEqual(violations(['https://u:p@example.com','admin@example.com','https://hub.example.com'].join('\n')),[]);
 assert.deepEqual(violations("https://"+'private'+'.'+'org'+"\n"+'owner@'+'private'+'.'+'org'+"\n"+'a'.repeat(32)+"\n"+'private'+' project',['private project']),[1,2,3,4]);
 assert.deepEqual(violations('ghp_'+'a'.repeat(36)),[1]);
});
