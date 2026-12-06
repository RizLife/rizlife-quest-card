import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import vm from 'node:vm';
import {validateEvidence} from '../src/server/evidence-policy.mjs';
import {HttpError} from '../src/server/http.mjs';
import {validateEvidenceImage,storeEvidenceImage,reusableEvidence,sameEvidenceAttempt,createEvidenceSigner} from '../src/server/evidence-storage.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const image={type:'image/png',data:png.toString('base64')};
function storageFixture(){
 const objects=new Map(),attempts=[];let uploads=0,signs=0;
 const admin={from:()=>{
   const filters={};return {select(){return this;},eq(k,v){filters[k]=v;return this;},like(k,v){filters.suffix=v.split('%')[1];return this;},order(){return this;},limit(){return this;},async maybeSingle(){return {data:attempts.find(r=>Object.entries(filters).every(([k,v])=>k==='suffix'?r.evidence.endsWith(v):r[k]===v))||null};}};
 },storage:{from:()=>({
   async upload(path,bytes,options){assert.equal(options.upsert,false);uploads++;if(objects.has(path))return {error:{statusCode:'409',message:'Already exists'}};objects.set(path,bytes);return {error:null};},
   async info(path){return objects.has(path)?{data:{}}:{error:{statusCode:'404'}};},
   async createSignedUrls(paths){signs++;return {data:paths.map(p=>({signedUrl:'https://private.test/'+p+'?token='+signs}))};}
 })}};
 return {admin,objects,attempts,get uploads(){return uploads;},get signs(){return signs;}};
}
test('image validation applies ordinary bounds and explicit detailed-document exception',()=>{
 assert.equal(validateEvidenceImage(image).buffer.length,png.length);
 const large={...image,data:Buffer.concat([png,Buffer.alloc(350*1024)]).toString('base64')};
 assert.throws(()=>validateEvidenceImage({...large,detail:'standard'}),/300 KB/);assert.ok(validateEvidenceImage({...large,detail:'document'}));assert.ok(validateEvidenceImage(large));
 assert.throws(()=>validateEvidenceImage({...image,type:'image/jpeg'}),/does not match/);
 assert.throws(()=>validateEvidenceImage({...image,data:'not valid base64'}),/could not be read/);
 assert.throws(()=>validateEvidenceImage({...large,data:Buffer.alloc(700*1024).toString('base64'),detail:'document'}));
});
test('concurrent identical uploads converge and failed attempts may safely reuse a retained object',async()=>{
 const f=storageFixture(),results=await Promise.all([storeEvidenceImage(f.admin,'student-a',1,image),storeEvidenceImage(f.admin,'student-a',1,image)]);
 assert.equal(f.objects.size,1);assert.equal(results[0].path,results[1].path);assert.equal(results[1].reused,true);
 assert.ok(await storeEvidenceImage(f.admin,'student-a',1,image));assert.equal(f.objects.size,1);
 await storeEvidenceImage(f.admin,'student-b',1,image);await storeEvidenceImage(f.admin,'student-a',2,image);assert.equal(f.objects.size,3);
});
test('all-attempt byte matching reuses authorized legacy paths and rejects cross-student/quest reuse',async()=>{
 const f=storageFixture(),digest=validateEvidenceImage(image).digest,path=`student-a/1/older-${digest}.png`;
 f.attempts.push({id:8,student_id:'student-a',quest_id:1,evidence_type:'image',evidence:path});f.objects.set(path,png);
 assert.equal((await storeEvidenceImage(f.admin,'student-a',1,image)).path,path);assert.equal(f.uploads,0);
 assert.equal(await reusableEvidence(f.admin,'student-a',1,8),path);
 await assert.rejects(reusableEvidence(f.admin,'student-b',1,8),{status:403});await assert.rejects(reusableEvidence(f.admin,'student-a',2,8),{status:403});
 f.objects.delete(path);await assert.rejects(reusableEvidence(f.admin,'student-a',1,8),{status:409});
 const repaired=await storeEvidenceImage(f.admin,'student-a',1,image);assert.notEqual(repaired.path,path);
 assert.equal(sameEvidenceAttempt({evidence_type:'image',evidence:path,proof_link:'https://proof.test'},'image',path,'https://proof.test'),true);
 assert.equal(sameEvidenceAttempt({evidence_type:'image',evidence:path,proof_link:'https://proof.test'},'image',path,'https://different.test'),false);
});
test('authorized signed URL batches cache briefly, expire and never drop large-batch evidence',async()=>{
 const f=storageFixture();let now=0;const sign=createEvidenceSigner(f.admin,{now:()=>now}),rows=[{evidence_type:'image',evidence:'student/1/image.png'}];
 const first=await sign(rows);assert.deepEqual(await sign(rows),first);assert.equal(f.signs,1);
 now=300001;await sign(rows);assert.equal(f.signs,2);
 const large=await sign(Array.from({length:600},(_,i)=>({evidence_type:'image',evidence:`student/${i}/image.png`})));assert.equal(large.filter(r=>r.evidence_url).length,600);
});
test('pending evidence migration validates direct inserts without changing historical rows',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create schema storage;
 create table storage.objects(bucket_id text,name text);create table quests(id bigint primary key,evidence_policy jsonb);
 create table submissions(id bigint generated always as identity,student_id uuid,quest_id bigint,evidence_type text,evidence text,proof_link text);
 insert into quests values(1,'{"types":["image","link"],"mode":"both"}'),(2,null);
 insert into submissions(student_id,quest_id,evidence_type,evidence) values('11111111-1111-4111-8111-111111111111',2,'image','old/path.png');`);
 const migration=readFileSync(new URL('../supabase/evidence-storage-safety-migration.sql',import.meta.url),'utf8');await db.exec(migration);await db.exec(migration);
 const actor='11111111-1111-4111-8111-111111111111',path=actor+'/1/sha256-abc.png';
 await db.query("insert into storage.objects values('submission-evidence',$1)",[path]);
 const insert=(type,evidence,link=null,quest=1)=>db.query('insert into submissions(student_id,quest_id,evidence_type,evidence,proof_link) values($1,$2,$3,$4,$5)',[actor,quest,type,evidence,link]);
 await assert.rejects(insert('image',path),/configured evidence/);await insert('image',path,'https://approved.test');
 await assert.rejects(insert('image','different-student/1/sha256-abc.png','https://approved.test'),/authorized uploaded image/);
 await assert.rejects(insert('image',actor+'/1/missing.png','https://approved.test'),/authorized uploaded image/);
 await assert.rejects(insert('link','javascript:alert(1)'),/HTTP or HTTPS/);
 await assert.rejects(insert('text','Unsupported configured text'),/configured evidence/);
 await insert('text','Legacy written response',null,2);
 assert.equal((await db.query("select count(*)::int n from submissions where evidence='old/path.png'")).rows[0].n,1);
});
test('real submission handler converges competing requests, replays safely and never deletes shared evidence',async()=>{
 const source=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8'),start=source.indexOf('  const submitMatch ='),end=source.indexOf("  if (req.method === 'GET' && path === '/api/teacher/sections')",start);
 let current=null,inserts=0,deleted=0;const objects=new Map(),quest={id:1,section_id:1,active:true,evidence_policy:{types:['image','link'],mode:'both'}};
 const admin={from(table){const filters={};let writing;return {select(){return this;},eq(k,v){filters[k]=v;return this;},like(){return this;},order(){return this;},limit(){return this;},insert(row){writing=row;return this;},async maybeSingle(){return {data:table==='quests'?quest:table==='section_students'?{student_id:'student-a'}:current&&Object.entries(filters).every(([k,v])=>current[k]===v)?current:null};},async single(){if(current&&current.status!=='rejected')return {error:{code:'23505'}};inserts++;current={...writing,id:inserts,status:'submitted'};return {data:current};}};},storage:{from:()=>({async upload(path,buffer){if(objects.has(path))return {error:{statusCode:'409'}};objects.set(path,buffer);return {};},async info(path){return objects.has(path)?{}:{error:{statusCode:'404'}};},async remove(){deleted++;}})}};
 const ctx=vm.createContext({admin,HttpError,validateEvidence,validateEvidenceImage,storeEvidenceImage,reusableEvidence,sameEvidenceAttempt,lifecycleRpc:async()=>true,parseBody:async req=>req.body,requireUser:async()=>({id:'student-a'}),assertText:v=>v,httpUrl:v=>v,addEvidenceUrls:async r=>r,send:(res,status,data)=>{Object.assign(res,{status,data});}});
 vm.runInContext('async function run(req,res,path){'+source.slice(start,end)+'}',ctx);
 const body={type:'image',image,proofLink:'https://proof.test'},a={},b={};await Promise.all([ctx.run({method:'POST',body},a,'/api/quests/1/submit'),ctx.run({method:'POST',body},b,'/api/quests/1/submit')]);
 assert.equal(inserts,1);assert.equal(objects.size,1);assert.equal(deleted,0);assert.equal(a.data.submission.evidence,b.data.submission.evidence);
 const replay={};await ctx.run({method:'POST',body},replay,'/api/quests/1/submit');assert.equal(replay.data.replayed,true);assert.equal(inserts,1);
 await assert.rejects(ctx.run({method:'POST',body:{...body,proofLink:'https://different.test'}},{},'/api/quests/1/submit'),{status:409});assert.equal(deleted,0);
});
test('evidence guard composes with existing enrollment/RLS/attempt/review triggers and retains resubmission history',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
 create table auth.users(id uuid primary key);create table storage.objects(bucket_id text,name text);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;`);
 for(const f of ['schema.sql','collaborative-review-migration.sql','task-publishing-migration.sql','evidence-storage-safety-migration.sql'])await db.exec(readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8'));
 const teacher='11111111-1111-4111-8111-111111111111',student='22222222-2222-4222-8222-222222222222',path=student+'/1/sha256-proof.png';
 await db.query('insert into auth.users values($1),($2)',[teacher,student]);await db.query("insert into profiles(id,name,role) values($1,'Faculty','teacher'),($2,'Student','student')",[teacher,student]);
 await db.query("insert into sections(teacher_id,name) values($1,'IT242')",[teacher]);await db.query('insert into section_students values(1,$1,now())',[student]);
 await db.query("insert into quests(quest_slot,title,description,requirement,section_id,created_by,evidence_policy) values(1,'Evidence task','Instructions','Both evidence types',1,$1,'{\"types\":[\"image\",\"link\"],\"mode\":\"both\"}')",[teacher]);
 await db.query("insert into storage.objects values('submission-evidence',$1)",[path]);
 const asStudent=async callback=>{await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${student}',false)`);try{return await callback();}finally{await db.exec('reset role');}};
 const submit=()=>db.query("insert into submissions(student_id,quest_id,evidence_type,evidence,proof_link) values($1,1,'image',$2,'https://proof.test') returning id",[student,path]);
 const first=(await asStudent(submit)).rows[0].id;
 await asStudent(()=>assert.rejects(submit(),/pending or completed/));
 await db.query("select review_submission($1,$2,1,'rejected','Correct the link')",[teacher,first]);
 const second=(await asStudent(submit)).rows[0].id;assert.notEqual(first,second);
 assert.equal((await db.query('select count(*)::int n from submissions where evidence=$1',[path])).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from review_events')).rows[0].n,1);
 await asStudent(()=>assert.rejects(db.query("update submissions set status='verified' where id=$1",[second]),/permission denied/));
});
