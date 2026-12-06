// Local Build Output API validation only. Never invokes `vercel deploy`.
import {existsSync,readdirSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,openSync,closeSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
const root=resolve('.'),output=resolve(process.env.RIZLIFE_LOCAL_BUILD_DIR||'.openai/enrollment'),cache=resolve('.openai/npm-cache');
const npx=join(cache,'_npx');
const entry=readdirSync(npx).map(d=>join(npx,d,'node_modules/vercel')).find(p=>existsSync(join(p,'package.json'))&&JSON.parse(readFileSync(join(p,'package.json'))).version==='48.4.0');
if(!entry)throw new Error('Install the local Vercel 48.4.0 build tool into .openai/npm-cache first.');
const files=[...new Set([...execFileSync('git',['ls-files'],{encoding:'utf8'}).trim().split(/\r?\n/),...execFileSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).trim().split(/\r?\n/)])];
const results=[];
for(const role of ['faculty','student']){
 const dest=join(output,role+'-build');mkdirSync(dest,{recursive:true});
 for(const file of files){if(!file||file.startsWith('.git')||file.startsWith('.openai/')||!existsSync(file))continue;const target=join(dest,file);mkdirSync(dirname(target),{recursive:true});copyFileSync(file,target);}
 mkdirSync(join(dest,'.vercel'),{recursive:true});
 const project=process.env[`RIZLIFE_${role.toUpperCase()}_PROJECT_FILE`];
 if(project)copyFileSync(resolve(project),join(dest,'.vercel/project.json'));
 if(!existsSync(join(dest,'.vercel/project.json')))throw new Error(`Supply RIZLIFE_${role.toUpperCase()}_PROJECT_FILE with an existing local Vercel project.json link.`);
 writeFileSync(join(dest,'.vercel/.env.production.local'),`RIZLIFE_PORTAL=${role}\nAPP_URL=https://${role==='faculty'?'rizlife-faculty':'rizlife-quest-card'}.vercel.app\n`);
 const log=openSync(join(dest,'build.log'),'w'),started=performance.now();
 const result=spawnSync(process.execPath,[join(entry,'dist/index.js'),'build','--prod'],{cwd:dest,env:{...process.env,npm_config_cache:cache},stdio:['ignore',log,log]});closeSync(log);
 const record={role,status:result.status,milliseconds:Math.round(performance.now()-started),outputConfig:existsSync(join(dest,'.vercel/output/config.json'))};results.push(record);console.log(JSON.stringify(record));
 if(result.status!==0){console.error(readFileSync(join(dest,'build.log'),'utf8').slice(-3000));process.exitCode=1;}
}
writeFileSync(join(output,'build-results.json'),JSON.stringify(results,null,2));
