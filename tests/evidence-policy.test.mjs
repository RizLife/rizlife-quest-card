import test from 'node:test';import assert from 'node:assert/strict';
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
