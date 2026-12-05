import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createAuthorizer} from '../src/server/auth.mjs';
import {HttpError} from '../src/server/http.mjs';
import {facultyLeaderboardAnswer} from '../src/server/leaderboard.mjs';
import {facultyAwardsAnswer} from '../src/server/scholar-rewards.mjs';
const server=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('assistant route rejects student and inactive faculty before body/context/provider processing',async()=>{
  const start=server.indexOf("  if (req.method === 'POST' && path === '/api/assistant')");
  const end=server.indexOf("  if (req.method === 'POST'",start+10);
  for(const [role,active,status] of [['anonymous',true,401],['student',true,403],['teacher',false,403],['teacher',true,200]]){
    let paidCalls=0,reads=0;
    const profile={id:'u',name:'Test',role,active};
    const query={select(){return query},eq(){return query},maybeSingle:async()=>({data:profile})};
    const requireUser=createAuthorizer({admin:{from:()=>query},createAuthClient:()=>({auth:{getUser:async()=>({data:{user:{id:'u'}}})}})});
    const context=vm.createContext({req:{method:'POST',headers:role==='anonymous'?{}:{authorization:'Bearer token'}},res:{},path:'/api/assistant',requireUser,limitAssistant:()=>{},parseBody:async()=>{reads++;return {question:'Help'}},
      HttpError,facultyLeaderboardAnswer,facultyAwardsAnswer,assistantInFlight:new Set(),admin:{},access:{},readTeacherJoinCode:()=>{},config:{},runAssistant:async()=>{paidCalls++;return {answer:'Faculty help'};},send:(_,status)=>status});
    const operation=vm.runInContext(`(async()=>{${server.slice(start,end)}})()`,context);
    if(status!==200){await assert.rejects(operation,error=>error.status===status);assert.equal(reads,0);assert.equal(paidCalls,0)}
    else {assert.equal(await operation,200);assert.equal(paidCalls,1)}
  }
});
test('an in-flight faculty question cannot start a second provider call',async()=>{
  const start=server.indexOf("  if (req.method === 'POST' && path === '/api/assistant')");
  const end=server.indexOf("  if (req.method === 'POST'",start+10);
  let release,started,requests=0;
  const response=new Promise(resolve=>{release=resolve;});
  const ready=new Promise(resolve=>{started=resolve;});
  const assistantInFlight=new Set();
  const context=vm.createContext({req:{method:'POST'},path:'/api/assistant',res:{},HttpError,facultyLeaderboardAnswer,facultyAwardsAnswer,assistantInFlight,admin:{},access:{},config:{},
    readTeacherJoinCode:()=>{},requireUser:async()=>({id:'u'}),limitAssistant:()=>{},parseBody:async()=>({question:'Hello.'}),
    runAssistant:async()=>{requests++;started();return response;},send:(_,status)=>status});
  const request=()=>vm.runInContext(`(async()=>{${server.slice(start,end)}})()`,context);
  const first=request();await ready;
  await assert.rejects(request(),{status:409});
  assert.equal(requests,1);
  release({answer:'Hello.'});
  assert.equal(await first,200);
  assert.equal(assistantInFlight.size,0);
});
test('student widget and manipulated client actions do not render or request AI',async()=>{
  const context=vm.createContext({state:{user:{role:'student'},assistantMessages:[]}});
  vm.runInContext(client.slice(client.indexOf('function assistantWidget('),client.indexOf('function setAssistantControlsDisabled(')),context);
  assert.equal(vm.runInContext('assistantWidget(true)',context),'');
  vm.runInContext('toggleAssistant(true)',context);
  await vm.runInContext("sendAssistantText('test')",context);
  assert.equal(context.state.assistantMessages.length,0);
});
