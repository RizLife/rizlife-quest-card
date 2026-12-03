import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const extract=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to,app.indexOf(from)));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};

test('first paint contains branding before deferred application scripts, without asset dependencies',()=>{
  const loader=html.slice(html.indexOf('<main id="initial-loader"'),html.indexOf('<div id="toast"'));
  assert.match(loader,/role="status" aria-busy="true"/);
  assert.match(loader,/Riz<span>Life/);
  assert.match(loader,/boot-book/);
  assert.doesNotMatch(loader,/<img|<link|<script/);
  assert.ok(html.indexOf('id="initial-loader"')<html.indexOf('src="app.js"'));
  const scripts=[...html.matchAll(/<script([^>]*)src="([^"]+)"/g)];
  const scriptNames=scripts.map(([, ,name])=>name);
  assert.equal(scriptNames.at(-1),'app.js');
  assert.ok(scriptNames.includes('class-flow.js')&&scriptNames.includes('quest-card.js'));
  assert.ok(scripts.every(([,attributes])=>attributes.includes('defer')));
  assert.match(html,/media="print" onload="this.media='all'"/);
  assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);
  assert.match(html,/<noscript>/);
  assert.doesNotMatch(html,/setTimeout|setInterval|animationend/);
});

test('failed application script exposes a reload action and stops the loader',()=>{
  let handler;const attributes={};
  const loader={innerHTML:'',removeAttribute:name=>{attributes[name]=null},setAttribute:(name,value)=>{attributes[name]=value}};
  const context=vm.createContext({window:{addEventListener:(name,callback)=>{handler=callback}},document:{getElementById:()=>loader},HTMLScriptElement:class{}});
  runClient(html.match(/<script id="boot-recovery">([\s\S]*?)<\/script>/)[1],context);
  handler({error:new Error('Startup failed')});
  assert.match(loader.innerHTML,/Reload RizLife/);
  assert.doesNotMatch(loader.innerHTML,/boot-page|boot-indicator/);
  assert.equal(attributes['aria-busy'],null);
  assert.equal(attributes.role,'alert');
});

test('startup holds initial branding until session discovery, then hands off without a delay',async()=>{
  const session=deferred();let handedOff=false;
  const context=vm.createContext({URLSearchParams,location:{search:'',hash:'',pathname:'/'},state:{user:null},api:()=>session.promise,loadData:async()=>{handedOff=true},loginPage:()=>assert.fail('Unexpected login'),errorScreen:()=>assert.fail('Unexpected error')});
  runClient(extract('async function loadAuthOptions()','\nstart();'),context);
  const pending=runClient('start()',context);
  assert.equal(handedOff,false);
  session.resolve({user:{id:'a',role:'student'}});
  await pending;
  assert.equal(handedOff,true);
});

test('startup distinguishes expired sessions from temporary network failures',async()=>{
  for(const status of [401,503,undefined]){
    let login=0,recovery=0;
    const error=Object.assign(new Error('Please retry'),{status});
    const context=vm.createContext({URLSearchParams,location:{search:'',hash:'',pathname:'/'},state:{},api:async()=>{throw error},loginPage:()=>login++,errorScreen:()=>recovery++});
    runClient(extract('async function loadAuthOptions()','\nstart();'),context);
    await runClient('start()',context);
    assert.equal(login,status===401?1:0);
    assert.equal(recovery,status===401?0:1);
  }
});

test('student workspace skeleton stays visible until both parallel requests finish',async()=>{
  const card=deferred(),classes=deferred(),requests=[];
  const element={innerHTML:'brand',querySelector:()=>null};
  let renders=0;
  const context=vm.createContext({state:{user:{role:'student'}},app:element,api:path=>{requests.push(path);return path==='/student/card'?card.promise:classes.promise},loadingScreen:()=>'<skeleton>',route:()=>renders++,errorScreen:()=>assert.fail(),showToast:()=>{}});
  runClient(extract('async function loadData(){','function route(){'),context);
  const pending=runClient('loadData()',context);
  assert.deepEqual(requests,['/student/card','/student/classes']);
  assert.equal(element.innerHTML,'<skeleton>');
  card.resolve({quests:[]});await Promise.resolve();
  assert.equal(renders,0);
  classes.resolve({classes:[]});await pending;
  assert.equal(renders,1);
});

test('route changes while startup is pending never render incomplete role data',()=>{
  let renders=0;
  const context=vm.createContext({state:{user:{role:'teacher'},teacher:null},renderTeacher:()=>renders++});
  runClient(extract('function route(){',"window.addEventListener('hashchange'"),context);
  runClient('route()',context);
  assert.equal(renders,0);
});

test('unavailable browser storage does not break preference initialization',()=>{
  const context=vm.createContext({localStorage:{getItem:()=>{throw new Error('Storage blocked')}}});
  runClient(extract('function readPreference(', 'const savedSection='),context);
  assert.equal(runClient("readPreference('rizlife-section')",context),null);
});

test('simultaneous expired requests share one refresh and retry their own endpoints',async()=>{
  const refresh=deferred();let refreshes=0,renewed=false;
  const context=vm.createContext({AbortSignal,state:{user:{id:'a'}},window:{},signOut:()=>assert.fail('Unexpected sign-out'),fetch:async(path)=>{
    if(path==='/api/refresh'){refreshes++;await refresh.promise;renewed=true;return {ok:true,status:200,json:async()=>({ok:true})}}
    return {ok:renewed,status:renewed?200:401,json:async()=>renewed?{path}:{error:'Expired'}};
  }});
  runClient(extract('let sessionRefresh=', 'let modalFocusOrigin='),context);
  const pending=runClient("Promise.all([api('/student/card'),api('/student/classes')])",context);
  // Let both initial responses reach the single shared refresh promise.
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(refreshes,1);
  refresh.resolve();
  const result=await pending;
  assert.equal(result[0].path,'/api/student/card');
  assert.equal(result[1].path,'/api/student/classes');
});

test('timed-out requests return recoverable guidance instead of hanging indefinitely',async()=>{
  const context=vm.createContext({AbortSignal,fetch:async()=>{throw Object.assign(new Error(),{name:'TimeoutError'})}});
  runClient(extract('let sessionRefresh=', 'let modalFocusOrigin='),context);
  await assert.rejects(runClient("api('/me')",context),/took too long.*try again/);
});

test('background sync callbacks tolerate slowly downloading deferred application scripts',async()=>{
  const context=vm.createContext({window:{addEventListener:()=>{}},document:{addEventListener:()=>{}},setInterval:()=>{}});
  for(const file of ['live-sync.js','review-sync.js'])runClient(readFileSync(new URL(`../public/${file}`,import.meta.url),'utf8'),context);
  await runClient('refreshLiveData()',context);
  await runClient('refreshReviewRevision()',context);
  runClient("onLiveMessage({kind:'change'});flushLiveRender()",context);
});

test('startup timeout does not impose a deadline on long imports or uploads',async()=>{
  const signals=[];
  const context=vm.createContext({AbortSignal,state:{user:null},fetch:async(path,options)=>{signals.push(options.signal);return {ok:true,status:200,json:async()=>({})}}});
  runClient(extract('let sessionRefresh=', 'let modalFocusOrigin='),context);
  await runClient("api('/me')",context);
  await runClient("api('/teacher/students/import',{method:'POST'})",context);
  assert.ok(signals[0] instanceof AbortSignal);
  assert.equal(signals[1],undefined);
});

function runClient(code,context,...options){context.appRoute=context.location||context.appRoute||{hash:''};return vm.runInContext(code,context,...options);}
