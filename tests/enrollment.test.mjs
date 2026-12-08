import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {parseMasterlist,checkWorkbookZip} from '../src/server/masterlist.mjs';
import {enrollmentRequest,requestAdditionalClass} from '../src/server/enrollment.mjs';
import {utils,write} from 'xlsx';
import {Readable} from 'node:stream';

const csv=s=>({name:'Official.csv',data:Buffer.from(s).toString('base64')});
test('flexible email-first CSV/XLSX detection, optional fields, duplicate quarantine and section selection',async()=>{
  const p=await parseMasterlist(csv('APC official roster\nSection,Full name,Institutional Email,Student No\nIT242,Ana Santos, ANA@STUDENT.APC.EDU.PH ,123\nIT242,Ana Santos,ana@student.apc.edu.ph,123\nIT243,Bea Cruz,bea@student.apc.edu.ph,124\nIT242,Invalid,ana@gmail.com,125\n'));
  assert.equal(p.headerRow,1);assert.equal(p.emailColumn,2);assert.equal(p.needsSelection,true);assert.equal(p.counts.duplicates,2);assert.equal(p.counts.invalid,1);
  const selected=await parseMasterlist(csv('Section,Email\nIT242, a@student.apc.edu.ph \nIT243,b@student.apc.edu.ph'),{sectionValue:'IT242'});
  assert.deepEqual(selected.records,[{email:'a@student.apc.edu.ph',name:'',student_number:''}]);assert.equal(selected.counts.excluded,1);
  const bare=await parseMasterlist(csv('a@student.apc.edu.ph\nb@student.apc.edu.ph'));
  assert.equal(bare.headerRow,-1);assert.equal(bare.records.length,2);
  const ambiguous=await parseMasterlist(csv('School account,Other mail\na@student.apc.edu.ph,b@student.apc.edu.ph'));
  assert.equal(ambiguous.needsSelection,true);assert.equal(ambiguous.emailColumn,null);
  const manual=await parseMasterlist(csv('Account,Other\na@student.apc.edu.ph,b@student.apc.edu.ph'),{headerRow:0,emailColumn:1});
  assert.equal(manual.records[0].email,'b@student.apc.edu.ph');
  const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([['Cover sheet']]),'Instructions');utils.book_append_sheet(book,utils.aoa_to_sheet([['Term roster'],['Student number','Email Address','Student Name'],['123','JOSÉ@student.apc.edu.ph','José Santos']]),'IT242');
  const file={name:'APC.xlsx',data:write(book,{type:'buffer',bookType:'xlsx',compression:true}).toString('base64')};
  const x=await parseMasterlist(file,{sheet:'IT242'});assert.equal(x.sheet,'IT242');assert.equal(x.headerRow,1);assert.equal(x.records[0].name,'José Santos');
  const forged=Buffer.from(file.data,'base64'),central=forged.indexOf(Buffer.from([0x50,0x4b,0x01,0x02])),local=forged.readUInt32LE(central+42);
  forged.writeUInt32LE(1,central+24);forged.writeUInt32LE(1,local+22);
  assert.throws(()=>checkWorkbookZip(forged),/workbook/);
  const quoted=await parseMasterlist(csv('Name;School email\n"Dela Cruz, Juan";juan@student.apc.edu.ph'));
  assert.equal(quoted.records[0].name,'Dela Cruz, Juan');
  const split=await parseMasterlist(csv('Last Name,School Email,First Name,Middle Name\nSantos,juana@student.apc.edu.ph,Juana,Maria'));
  assert.equal(split.name,-2);assert.equal(split.records[0].name,'Juana Maria Santos');
  const malicious=await parseMasterlist(csv('Email\nfoo@student.apc.edu.ph.evil\na@@student.apc.edu.ph\na@apc.edu.ph'));
  assert.equal(malicious.records.length,0);assert.equal(malicious.counts.invalid,3);
  assert.throws(()=>checkWorkbookZip(Buffer.from('PK broken file')),/damaged/);
  await assert.rejects(parseMasterlist({name:'a.xlsm',data:'AA=='}),/CSV or XLSX/);
  await assert.rejects(parseMasterlist({name:'a.csv',data:Buffer.alloc(2_000_001,65).toString('base64')}),/2 MB/);
});

test('enrollment API authorizes before parsing and reparses confirmation instead of trusting browser records',async()=>{
  const calls=[],user={id:randomUUID(),role:'teacher'};
  const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='enrollment_preview_counts'?{revision:0,existing:0}:{ok:true}};}};
  const run=async(path,body,overrides={})=>{
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.method='POST';let result;
    const res={writeHead(){},end(data){result=JSON.parse(data);}};
    await enrollmentRequest({req,res,url:new URL(path,'http://local.test'),admin,requireUser:async(req,role)=>{assert.equal(role,'teacher');return user;},requireOwnedSection:async()=>({id:1}),...overrides});return result;
  };
  await assert.rejects(run('/api/teacher/sections/1/masterlist/preview',{}, {requireOwnedSection:async()=>{throw Object.assign(new Error('Owner required'),{status:403});}}),{status:403});assert.equal(calls.length,0);
  const file=csv('Official email\nGOOD@STUDENT.APC.EDU.PH'),parsed=await parseMasterlist(file);
  await run('/api/teacher/sections/1/masterlist/confirm',{file,options:{},revision:0,digest:parsed.digest,requestKey:randomUUID(),records:[{email:'injected@student.apc.edu.ph'}]});
  assert.deepEqual(calls[0].args.p_rows,[{email:'good@student.apc.edu.ph',name:'',student_number:''}]);
  await assert.rejects(run('/api/teacher/sections/1/enrollment/decisions',{ids:[1,1],decision:'approved',revision:0,requestKey:randomUUID()}),{status:400});
  await assert.rejects(run('/api/teacher/sections/1/enrollment/decisions',{ids:[1],decision:'approved',revision:0,requestKey:randomUUID()},{
    admin:{
      from:table=>({select:()=>({eq(){return this;},is(){return this;},in(){return table==='pending_student_requests'?{data:[{student_id:user.id}]}:this;},neq(){return {data:[{sections:{active:true}}]};}})}),
      rpc:()=>assert.fail('Conflicting approval must not call the write RPC'),
    },
  }),{status:409});
  await assert.rejects(run('/api/teacher/sections/1/masterlist/confirm',{file,revision:0,digest:'forged',requestKey:randomUUID()}),{status:400});
  let joinArgs;
  const memberships=(data)=>({select:()=>({is(){return this;},eq(){return Object.assign(this,{data});}})});
  const joins={from:()=>memberships([]),rpc:async(name,args)=>{joinArgs={name,args};return {data:{status:'pending'}};}};
  const joined=await requestAdditionalClass(joins,{id:user.id},'rz-abc123-def456');
  assert.equal(joined.status,'pending');assert.equal(joinArgs.name,'enrollment_join');assert.equal(joinArgs.args.p_student,user.id);assert.equal(joinArgs.args.p_code_hash.length,64);
  const enrolled={...joins,from:()=>memberships([{sections:{active:true}}])};
  await assert.rejects(requestAdditionalClass(enrolled,{id:user.id},'RZ-ABC123-DEF456'),{status:409});
  const prior=process.env.ENROLLMENT_WRITES_ENABLED;process.env.ENROLLMENT_WRITES_ENABLED='false';
  try{await assert.rejects(requestAdditionalClass(admin,{id:user.id},'RZ-ABC123-DEF456'),{status:503});}
  finally{if(prior===undefined)delete process.env.ENROLLMENT_WRITES_ENABLED;else process.env.ENROLLMENT_WRITES_ENABLED=prior;}
});

test('enrollment migration preserves records and enforces owner-only atomic decisions in disposable PostgreSQL',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
 create schema auth;create schema storage;create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id));create table auth.identities(user_id uuid references auth.users(id),provider text,identity_data jsonb);
 create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select(auth.jwt()->>'sub')::uuid$$;
 create table storage.objects(bucket_id text);alter table storage.objects enable row level security;grant usage on schema auth to authenticated;`);
 for(const file of ['schema.sql','student-microsoft-auth-migration.sql'])await db.exec(readFileSync(new URL('../supabase/'+file,import.meta.url),'utf8'));
 const owner=randomUUID(),other=randomUUID(),tenant=randomUUID(),students=Array.from({length:505},()=>randomUUID());
 await db.query("insert into auth.users values($1,'owner@apc.edu.ph',now()),($2,'other@apc.edu.ph',now())",[owner,other]);
 await db.query("insert into profiles(id,name,role) values($1,'Owner Faculty','teacher'),($2,'Other Faculty','teacher')",[owner,other]);
 await db.query("insert into sections(id,teacher_id,name) values(1,$1,'IT242'),(2,$2,'IT243'),(3,$1,'IT245')",[owner,other]);
 await db.query("insert into auth.users select id,email,now() from jsonb_to_recordset($1) x(id uuid,email text)",[JSON.stringify(students.map((id,i)=>({id,email:`s${i}@student.apc.edu.ph`})))]);
 await db.query("insert into profiles(id,name,role,active,student_number) select id,'Student '||n,'student',false,'ID'||n from unnest($1::uuid[]) with ordinality x(id,n)",[students]);
 await db.query("insert into auth.identities select u.id,'azure',jsonb_build_object('iss',$1::text,'email',u.email,'email_verified',true,'custom_claims',jsonb_build_object('tid',$2::text,'oid',u.id::text,'xms_edov','1')) from auth.users u where u.id=any($3::uuid[])",[`https://login.microsoftonline.com/${tenant}/v2.0`,tenant,students]);
 await db.query('insert into student_microsoft_identities select id,$1,id from auth.users where id=any($2::uuid[])',[tenant,students]);
 await db.query("insert into pending_student_requests(section_id,student_id,name,email,student_number) select 1,p.id,p.name,u.email,p.student_number from profiles p join auth.users u on u.id=p.id where role='student'");
 await db.query('insert into section_students values(3,$1,now())',[students[0]]);
 await db.query("insert into quests(quest_slot,title,description,requirement,section_id,created_by) values(1,'Preserved quest','Historical activity','Written work',3,$1)",[owner]);
 await db.query("insert into submissions(student_id,quest_id,evidence_type,evidence,status) values($1,1,'text','Preserved evidence','verified')",[students[0]]);
 const migration=readFileSync(new URL('../supabase/intelligent-enrollment-migration.sql',import.meta.url),'utf8');
 await db.exec(migration);await db.exec(migration);
 const value=async(sql,args)=>(await db.query(sql,args)).rows[0].result;
 const workspace=(actor=owner,section=1,offset=0)=>value("select enrollment_workspace($1,$2,'requests',$3,100,'') result",[actor,section,offset]);
 const importing=(rows,rev,key=randomUUID(),actor=owner)=>value('select enrollment_import($1,1,$2,$3,$4,$5) result',[actor,JSON.stringify(rows),rev,key,'a'.repeat(64)]);
 const decide=(ids,decision='approved',rev=1,key=randomUUID(),reason='',actor=owner)=>value('select enrollment_decide($1,1,$2,$3,$4,$5,$6) result',[actor,ids,decision,rev,key,reason]);
 const requests=(await db.query('select * from pending_student_requests order by id')).rows;
 const rows=students.map((id,i)=>({email:`s${i}@student.apc.edu.ph`,name:'',student_number:''}));
 await t.test('additive migration reruns preserve memberships, verified work and all accounts',async()=>{
   assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,507);
   assert.equal((await db.query('select count(*)::int n from section_students')).rows[0].n,1);
   assert.equal((await db.query("select evidence from submissions where status='verified'")).rows[0].evidence,'Preserved evidence');
   assert.equal((await workspace()).counts.pending,505);assert.equal((await workspace()).rows[0].eligibility,'missing_masterlist');
 });
 await t.test('RLS denies browser catalog/request writes and RPC execution',async()=>{
   await db.exec('set role authenticated');
   try{await assert.rejects(workspace(),/permission denied/);await assert.rejects(db.query("insert into section_masterlists(section_id) values(2)"),/permission denied/);}
   finally{await db.exec('reset role');}
   await assert.rejects(workspace(other),/class owner/);await assert.rejects(importing(rows,0,randomUUID(),other),/class owner/);
 });
 await t.test('exact verified identity matching ignores editable request email and flags missing/conflicting identity',async()=>{
   await importing(rows,0);
   const named=requests[20].student_id,name=(await db.query('select name from profiles where id=$1',[named])).rows[0].name,namedEmail=await value('select enrollment_verified_email($1) result',[named]);
   await db.query("update section_masterlist_entries set name='Different Person' where section_id=1 and email=$1",[namedEmail]);
   assert.equal(await value('select enrollment_match(1,$1) result',[named]),'identity_discrepancy');
   await db.query('update section_masterlist_entries set name=$2 where section_id=1 and email=$1',[namedEmail,name.split(' ').reverse().join(' ')]);
   assert.equal(await value('select enrollment_match(1,$1) result',[named]),'eligible');
   await db.query("update section_masterlist_entries set name='' where section_id=1 and email=$1",[namedEmail]);
   await db.query("update pending_student_requests set email='spoofed@evil.test' where id=$1",[requests[0].id]);
   assert.equal(await value('select enrollment_match(1,$1) result',[requests[0].student_id]),'eligible');
   await db.query("update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','false') where user_id=$1",[requests[0].student_id]);
   assert.equal(await value('select enrollment_match(1,$1) result',[requests[0].student_id]),'identity_unverified');
   await assert.rejects(decide([requests[0].id],'approved',1,randomUUID(),'Verified manually'),/not eligible/);
   await db.query("update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','true') where user_id=$1",[requests[0].student_id]);
   const shadow=randomUUID(),address=await value('select enrollment_verified_email($1) result',[requests[0].student_id]);
   await db.query('insert into auth.users values($1,$2,now())',[shadow,address.toUpperCase()]);
   assert.equal(await value('select enrollment_match(1,$1) result',[requests[0].student_id]),'account_conflict');
   await db.query('delete from auth.users where id=$1',[shadow]); // Disposable database only.
   const changed=rows.map(r=>({...r}));const email=await value('select enrollment_verified_email($1) result',[requests[1].student_id]);changed.find(r=>r.email===email).student_number='DIFFERENT';await importing(changed,1);
   assert.equal(await value('select enrollment_match(1,$1) result',[requests[1].student_id]),'identity_discrepancy');
   await assert.rejects(decide([requests[0].id,requests[1].id],'approved',2),/not eligible/);
   assert.equal((await db.query('select count(*)::int n from section_students where section_id=1')).rows[0].n,0);
   await decide([requests[1].id],'approved',2,randomUUID(),'Verified against registrar record');
 });
 await t.test('masterlist revision prevents stale approvals; duplicate keys replay without duplicate membership/audit',async()=>{
   await assert.rejects(decide([requests[0].id],'approved',1),/masterlist changed/);
   const key=randomUUID();await decide([requests[0].id],'approved',2,key);await decide([requests[0].id],'approved',2,key);
   await assert.rejects(decide([requests[2].id],'approved',2,key),/key already used/);
   assert.equal((await db.query("select count(*)::int n from enrollment_audit where student_id=$1 and action='approved'",[requests[0].student_id])).rows[0].n,1);
 });
 await t.test('rejection is scoped and non-destructive; additional classes require explicit approval',async()=>{
   await decide([requests[2].id],'rejected',2);
   assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,507);
   await db.query("insert into section_join_codes(section_id,code,code_hash,created_by,expires_at) values(3,'RZ-ABC123-DEF456',$1,$2,now()+interval '1 year')",['b'.repeat(64),owner]);
   const approved=requests[1].student_id;
   assert.equal((await value('select enrollment_join($1,$2) result',[approved,'b'.repeat(64)])).status,'pending');
   await value('select enrollment_join($1,$2) result',[approved,'b'.repeat(64)]);
   assert.equal((await db.query('select count(*)::int n from section_students where section_id=3 and student_id=$1',[approved])).rows[0].n,0);
   assert.equal((await db.query('select count(*)::int n from pending_student_requests where section_id=3 and student_id=$1',[approved])).rows[0].n,1);
   await assert.rejects(value('select enrollment_join($1,$2) result',[approved,'c'.repeat(64)]),/invalid or revoked/);
 });
 await t.test('large batch is one transaction; repeated concurrent attempts cannot double-enroll, deselection stays pending',async()=>{
   const ids=requests.slice(3,503).map(r=>r.id);const start=performance.now();
   const result=await decide(ids,'approved',2);t.diagnostic(`500 decisions in one RPC: ${(performance.now()-start).toFixed(1)} ms (local PGlite)`);assert.equal(result.count,500);
   assert.equal((await db.query('select count(*)::int n from section_students where section_id=1')).rows[0].n,502);
   const outcomes=await Promise.allSettled([decide([requests[503].id],'approved',2),decide([requests[503].id],'approved',2)]);
   assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(outcomes.filter(r=>r.status==='rejected').length,1);
   assert.equal((await db.query('select status from pending_student_requests where id=$1',[requests[504].id])).rows[0].status,'pending');
   assert.equal((await db.query('select count(*)::int n from submissions')).rows[0].n,1);
 });
 await t.test('existing Microsoft first-registration setup creates an audited pending request and rejection preserves the new account',async()=>{
   const fresh=randomUUID(),session=randomUUID(),email='new.student@student.apc.edu.ph';
   await db.exec('insert into student_microsoft_settings(singleton) values(true)');
   await db.query('insert into auth.users values($1,$2,now())',[fresh,email]);await db.query('insert into auth.sessions values($1,$2)',[session,fresh]);
   await db.query("insert into auth.identities values($1::uuid,'azure',jsonb_build_object('iss',$2::text,'email',$3::text,'email_verified',true,'custom_claims',jsonb_build_object('tid',$4::text,'oid',($1::uuid)::text,'xms_edov','1')))",[fresh,`https://login.microsoftonline.com/${tenant}/v2.0`,email,tenant]);
   assert.equal(await value('select record_student_microsoft_session($1,$2,$3,$1) result',[fresh,session,tenant]),'setup');
   assert.equal((await value("select complete_student_microsoft_setup($1,$2,$3,'New Student','N-1',$4) result",[fresh,session,tenant,'b'.repeat(64)])).status,'pending');
   const id=(await db.query('select id from pending_student_requests where student_id=$1',[fresh])).rows[0].id;
   assert.equal((await value("select enrollment_decide($1,3,$2,'rejected',0,$3,'') result",[owner,[id],randomUUID()])).count,1);
   assert.equal((await db.query('select count(*)::int n from auth.users where id=$1',[fresh])).rows[0].n,1);
   assert.equal((await db.query('select active from profiles where id=$1',[fresh])).rows[0].active,false);
   assert.equal((await db.query('select count(*)::int n from enrollment_audit where student_id=$1',[fresh])).rows[0].n,2);
 });
});
