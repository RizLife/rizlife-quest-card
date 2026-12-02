import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createAuthorizer} from '../src/server/auth.mjs';
const server=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
const client=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('assistant route rejects student and inactive faculty before body/context/provider processing',async()=>{
  const start=server.indexOf("  if (req.method === 'POST' && path === '/api/assistant')");
  const end=server.indexOf("  if (req.method === 'POST'",start+10);
  for(const [role,active,status] of [['anonymous',true,401],['student',true,403],['teacher',false,403],['teacher',true,200]]){
    let paidCalls=0,reads=0;
    const profile={id:'u',name:'Test',role,active};
    const query={select(){return query},eq(){return query},single:async()=>({data:profile})};
    const requireUser=createAuthorizer({admin:{from:()=>query},createAuthClient:()=>({auth:{getUser:async()=>({data:{user:{id:'u'}}})}})});
    const context=vm.createContext({req:{method:'POST',headers:role==='anonymous'?{}:{authorization:'Bearer token'}},res:{},path:'/api/assistant',requireUser,limitAssistant:()=>{},parseBody:async()=>{reads++;return {question:'Help'}},assertText:value=>value,teacherAssistantContext:async()=>({}),askOpenRouter:async()=>{paidCalls++;return 'Faculty help'},send:(_,status)=>status,openRouterModel:'test'});
    const operation=vm.runInContext(`(async()=>{${server.slice(start,end)}})()`,context);
    if(status!==200){await assert.rejects(operation,error=>error.status===status);assert.equal(reads,0);assert.equal(paidCalls,0)}
    else {assert.equal(await operation,200);assert.equal(paidCalls,1)}
  }
});
test('student widget and manipulated client actions do not render or request AI',async()=>{
  const context=vm.createContext({state:{user:{role:'student'},assistantMessages:[]}});
  vm.runInContext(client.slice(client.indexOf('function assistantWidget('),client.indexOf('function setAssistantControlsDisabled(')),context);
  assert.equal(vm.runInContext('assistantWidget(true)',context),'');
  vm.runInContext('toggleAssistant(true)',context);
  await vm.runInContext("sendAssistantText('test')",context);
  assert.equal(context.state.assistantMessages.length,0);
});
