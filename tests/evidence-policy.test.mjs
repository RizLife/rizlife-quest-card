import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {evidencePolicy,validateEvidence} from '../src/server/evidence-policy.mjs';
test('configured evidence validates individual, either and both proof types',()=>{
 for(const type of ['image','link']){const p=evidencePolicy({types:[type],mode:'either'});assert.doesNotThrow(()=>validateEvidence(p,type==='image'?{type,image:{}}:{type,evidence:'https://example.org'}));assert.throws(()=>validateEvidence(p,{type:'text',evidence:'Bypass'}));}
 const p=evidencePolicy({types:['link','image'],mode:'both'});
 assert.throws(()=>validateEvidence(p,{type:'link',evidence:'https://example.org'}));
 assert.throws(()=>validateEvidence(p,{type:'image',image:{},proofLink:'javascript:alert(1)'}));
 assert.doesNotThrow(()=>validateEvidence(p,{type:'image',image:{},proofLink:'https://example.org'}));
 assert.throws(()=>evidencePolicy({types:[],mode:'either'}));
 assert.throws(()=>evidencePolicy({types:['image'],mode:'both'}));
 assert.doesNotThrow(()=>validateEvidence(null,{type:'text',evidence:'Legacy response'}));
});
test('quest create and update persist the validated browser evidence policy',()=>{
 const server=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
 assert.equal(server.match(/evidence_policy:evidencePolicy\(body\.evidencePolicy\)/g)?.length,2);
 assert.match(server,/if\(!record\.evidence_policy\)throw new HttpError\(400,'Configure evidence requirements before publishing to classes\.'\)/);
});
