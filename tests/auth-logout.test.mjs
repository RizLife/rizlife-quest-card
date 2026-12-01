import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('successful logout closes modal before login and emits one success notification',async()=>{
  const events=[],state={user:{id:'private'},teacher:{students:[]},student:{quests:[]}};
  const context=vm.createContext({state,api:async()=>{},window:{},closeModal:()=>events.push('close'),closeProfileMenu:()=>{},history:{replaceState:()=>{}},location:{pathname:'/'},loginPage:()=>events.push('login'),showToast:message=>events.push(message)});
  vm.runInContext(source.slice(source.indexOf('async function signOut('),source.indexOf('function confirmLogout(')),context);
  await vm.runInContext('signOut(true)',context);
  assert.deepEqual(events,['close','login','Logged out successfully']);
  assert.equal(state.user,null);assert.equal(state.teacher,null);
});
test('failed logout preserves the account and does not announce success',async()=>{
  const state={user:{id:'private'}};
  const context=vm.createContext({state,api:async()=>{throw Error('Connection lost')},window:{},loginPage:()=>assert.fail(),showToast:()=>assert.fail()});
  vm.runInContext(source.slice(source.indexOf('async function signOut('),source.indexOf('function confirmLogout(')),context);
  await assert.rejects(vm.runInContext('signOut(true)',context),/Connection lost/);
  assert.equal(state.user.id,'private');
});
