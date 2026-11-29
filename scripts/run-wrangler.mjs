import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const commands={'dry-run':['deploy','--dry-run','--outdir','dist'],deploy:['deploy'],preview:['preview']};
const action=process.argv[2];
if(!Object.hasOwn(commands,action)){console.error('Invalid deployment action');process.exit(1)}
// Wrangler prints resource IDs and hostnames even during dry-run. Keep its raw
// output out of shared build logs; use private local diagnostics when needed.
const r=spawnSync(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),...commands[action],'--config','wrangler.deploy.jsonc'],{stdio:['ignore','ignore','ignore'],env:process.env});
if(r.error||r.status!==0){console.error('Wrangler '+action+' failed; inspect configuration in a private local environment.');process.exitCode=1}
else console.log('Wrangler '+action+' succeeded');
