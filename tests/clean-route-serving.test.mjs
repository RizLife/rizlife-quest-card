import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';
import {readFileSync} from 'node:fs';import {readFile} from 'node:fs/promises';import {fileURLToPath} from 'node:url';import {join,normalize,relative,isAbsolute,extname} from 'node:path';
test('the real Node request handler serves the application at deep routes and retains missing-asset errors',async()=>{
 const source=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
 const context=vm.createContext({URL,join,normalize,relative,isAbsolute,extname,readFile,root:fileURLToPath(new URL('../public',import.meta.url)),mime:{'.html':'text/html'},setSecurityHeaders:()=>{},HttpError:class extends Error{constructor(status,message){super(message);this.status=status;}}});
 vm.runInContext(source.slice(source.indexOf('export async function handleRequest')).replace('export async function','async function'),context);
 for(const path of ['/tasks','/classes/my-classes/1','/classes/shared-classes/teacher/2','/reviews/my-classes/1/student/learner','/accept-invite']){
  const response={writeHead(status){this.status=status;},end(body){this.body=String(body);}};context.req={url:path};context.res=response;
  await vm.runInContext('handleRequest(req,res)',context);assert.equal(response.status,200,path);assert.match(response.body,/<base href="\/">/);
 }
 const response={writeHead(status){this.status=status;},end(){}};context.req={url:'/missing-asset.js'};context.res=response;await vm.runInContext('handleRequest(req,res)',context);assert.equal(response.status,404);
});
