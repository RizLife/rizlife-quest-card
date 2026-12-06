import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

async function simulate(before,{idle=false,hidden=false}={}){
 let now=0,requests=0;const timers=[],listeners={};
 const state={user:{id:'s1',role:'student'},student:{quests:[],reviewRevision:0},studentClasses:{classes:[]},page:'overview'};
 const document={hidden,querySelector:()=>null,activeElement:{matches:()=>false},addEventListener:(name,fn)=>listeners[name]=fn};
 const window={addEventListener:()=>{},scrollTo:()=>{},scrollY:0};
 class Clock extends Date{static now(){return now;}}
 const ctx=vm.createContext({state,window,document,navigator:{onLine:true},Date:Clock,console,localStorage:{setItem:()=>{}},route:()=>{},
  api:async path=>{requests++;return path==='/me'?{user:state.user}:path==='/student/card'?state.student:path==='/student/classes'?state.studentClasses:{revision:0};},
  setTimeout:()=>0,clearTimeout:()=>{},setInterval:(fn,delay)=>timers.push({fn,delay,next:delay})});
 if(before){
   // Captured unchanged-overview request schedule from a0775b4. Keep the
   // baseline independent of Git history so this regression also runs in CI.
   vm.runInContext(`
    setInterval(async()=>{if(!state.user||document.hidden)return;await Promise.all([api('/me'),api('/student/card'),api('/student/classes')]);},30000);
    setInterval(async()=>{if(!state.user||document.hidden)return;await api('/review-revision');},5000);
   `,ctx);
 }else for(const file of ['live-sync.js','review-sync.js'])vm.runInContext(readFileSync(new URL('../public/'+file,import.meta.url),'utf8'),ctx);
 for(now=1000;now<=600000;now+=1000){
   if(!before&&!idle)vm.runInContext('liveLastInteraction=Date.now()',ctx);
   for(const timer of timers)if(now>=timer.next){timer.next+=timer.delay;await timer.fn();}
   for(let i=0;i<10;i++)await Promise.resolve();
 }
 return requests;
}
test('measured virtual-clock polling budget reduces unchanged requests and pauses hidden workspaces',async t=>{
 const before=await simulate(true),active=await simulate(false),idle=await simulate(false,{idle:true}),hidden=await simulate(false,{hidden:true});
 assert.equal(before,180);assert.equal(active,70);assert.equal(hidden,0);assert.ok(idle<active);
 t.diagnostic(JSON.stringify({scenario:'10 minutes, student overview, unchanged data, mocked API, virtual clock',before,active,idle,hidden}));
});
