import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assistantCompletion,assistantModel} from '../src/server/assistant-provider.mjs';

const reply=(message,finish_reason='stop')=>Response.json({choices:[{message,finish_reason}],usage:{prompt_tokens:19,completion_tokens:24}});
const config={key:'synthetic-key',appUrl:'https://example.test',messages:[{role:'user',content:'Hello.'}],report:()=>{}};

test('the same model makes a non-streaming request and parses only visible reply parts',async()=>{
  const output=await assistantCompletion({...config,fetcher:async(url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(new URL(url).hostname,'openrouter.ai');
    assert.equal(body.model,assistantModel);
    assert.equal(body.stream,false);
    assert.equal(body.reasoning.enabled,false);
    assert.ok(body.max_tokens>180);
    return reply({reasoning:'private chain',content:[{type:'text',text:'Hello faculty.'}]});
  }});
  assert.deepEqual(output,{text:'Hello faculty.',calls:[]});
  const client=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
  assert.doesNotMatch(client,/OPENROUTER_API_KEY|openrouter\.ai/);
});

test('length-limited reasoning-only responses get one bounded retry on the same model',async()=>{
  const budgets=[];
  const output=await assistantCompletion({...config,fetcher:async(_,options)=>{
    budgets.push(JSON.parse(options.body).max_tokens);
    return budgets.length===1?reply({reasoning:'budget exhausted',content:null},'length'):reply({content:'Hello.'});
  }});
  assert.equal(output.text,'Hello.');
  assert.deepEqual(budgets,[500,900]);
});

test('tool-call-only results work and malformed, empty, rate-limited and timeout cases stay distinct',async()=>{
  const calls=[{type:'function',function:{name:'lookup_rizlife',arguments:'{"action":"summary"}'}}];
  assert.deepEqual(await assistantCompletion({...config,tools:[{}],fetcher:async()=>reply({content:null,tool_calls:calls},'tool_calls')}),{text:'',calls});
  for(const response of [reply({content:null}),reply({content:12}),new Response('invalid JSON'),Response.json({error:{code:500,message:'secret synthetic code'}})]){
    const diagnostics=[];
    await assert.rejects(assistantCompletion({...config,report:(...args)=>diagnostics.push(args),fetcher:async()=>response}),{status:502});
    assert.doesNotMatch(JSON.stringify(diagnostics),/secret|synthetic-key/);
  }
  await assert.rejects(assistantCompletion({...config,fetcher:async()=>Response.json({}, {status:429})}),{status:429});
  await assert.rejects(assistantCompletion({...config,fetcher:async()=>Response.json({}, {status:402})}),{status:503});
  await assert.rejects(assistantCompletion({...config,fetcher:async()=>{throw new DOMException('Timing', 'TimeoutError');}}),{status:504});
});

test('the provider may reply conversationally when tools are available',async()=>{
  const result=await assistantCompletion({...config,tools:[{}],fetcher:async(_,options)=>{
    assert.equal(JSON.parse(options.body).tool_choice,'auto');
    return reply({content:'Glad to hear it!'});
  }});
  assert.deepEqual(result,{text:'Glad to hear it!',calls:[]});
});
