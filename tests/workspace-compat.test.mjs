import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {facultyWorkspace} from '../src/server/workspace.mjs';
import {latestQuestMetadata} from '../src/server/workspace-compat.mjs';
import {facultyReviews,studentReviewWorkspace} from '../src/server/student-reviews.mjs';

// Execute the compatibility reader's PostgREST queries against real PostgreSQL,
// including column validation. No external auth service or production data is used.
function postgresAdmin(db) {
  const quote=value=>'"'+value.replaceAll('"','""')+'"';
  const serialize=value=>JSON.parse(JSON.stringify(value,(_,v)=>typeof v==='bigint'?Number(v):v));
  return {
    from(table) {
      let columns='*',offset=0,limit=null,single=false;
      const filters=[],orders=[];
      const q={
        select(value){columns=value;return q;},eq(key,value){filters.push([key,'=',value]);return q;},neq(key,value){filters.push([key,'<>',value]);return q;},
        in(key,values){filters.push([key,'in',values]);return q;},order(key,options={}){orders.push([key,options.ascending!==false]);return q;},
        range(from,to){offset=from;limit=to-from+1;return q;},limit(value){limit=value;return q;},maybeSingle(){single=true;return q;},
        async execute(){
          const values=[],bind=value=>{values.push(value);return '$'+values.length;};
          const fields=columns==='*'?'t.*':columns.split(/,(?![^()]*\))/).map(column=>column==='event:review_events(*)'?`(select to_jsonb(e) from public.review_events e where e.id=t.event_id) as event`:'t.'+quote(column)).join(',');
          const where=filters.map(([key,operator,value])=>operator==='in'?(value.length?`t.${quote(key)} in (${value.map(bind).join(',')})`:'false'):`t.${quote(key)} ${operator} ${bind(value)}`).join(' and ');
          const sql=`select ${fields} from public.${quote(table)} t${where?' where '+where:''}${orders.length?' order by '+orders.map(([key,asc])=>'t.'+quote(key)+(asc?' asc':' desc')).join(','):''}${limit!==null?' limit '+Number(limit):''}${offset?' offset '+Number(offset):''}`;
          try{const {rows}=await db.query(sql,values);return {data:serialize(single?rows[0]||null:rows),error:null};}catch(error){return {data:null,error};}
        },then(resolve,reject){return q.execute().then(resolve,reject);}
      };return q;
    },
    async rpc(name,parameters){
      const entries=Object.entries(parameters),sql=`select public.${quote(name)}(${entries.map(([key],i)=>quote(key)+' => $'+(i+1)).join(',')}) result`;
      try{return {data:(await db.query(sql,entries.map(([,v])=>v))).rows[0].result,error:null};}catch(error){return {data:null,error};}
    },
    auth:{admin:{
      async getUserById(id){const row=(await db.query('select * from auth.users where id=$1',[id])).rows[0];return {data:{user:row?{...row,app_metadata:row.raw_app_meta_data}:null},error:null};},
      async listUsers({page,perPage}){return {data:{users:(await db.query('select * from auth.users order by id limit $1 offset $2',[perPage,(page-1)*perPage])).rows},error:null};}
    }}
  };
}

test('existing-schema deployment loads real scoped faculty data before the new migration',async t=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
    await db.exec(readFileSync(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
    await db.exec(readFileSync(new URL('../supabase/collaborative-review-migration.sql',import.meta.url),'utf8'));
    await db.exec(`insert into auth.users(id,email,email_confirmed_at) select md5('faculty-'||i)::uuid,'faculty'||i||'@apc.edu.ph',now() from generate_series(1,3)i;
      insert into profiles(id,name,role) select md5('faculty-'||i)::uuid,'Faculty '||i,'teacher' from generate_series(1,3)i;
      insert into auth.users(id,email,email_confirmed_at) select md5('student-'||i)::uuid,'student'||i||'@student.apc.edu.ph',now() from generate_series(1,65)i;
      insert into profiles(id,name,role,student_number) select md5('student-'||i)::uuid,'Student '||i,'student','S-'||i from generate_series(1,65)i;
      insert into sections(teacher_id,name) select md5('faculty-'||i)::uuid,'Class '||i from generate_series(1,3)i;
      insert into section_reviewers(section_id,teacher_id,granted_by) values(2,md5('faculty-1')::uuid,md5('faculty-2')::uuid);
      insert into section_students(section_id,student_id) select case when i<=30 then 1 when i<=60 then 2 else 3 end,md5('student-'||i)::uuid from generate_series(1,65)i;
      insert into quests(section_id,quest_slot,title,description,requirement,created_by) select s.id,n,'Quest '||n,'Read the chapter','A reflection',s.teacher_id from sections s cross join generate_series(1,24)n;
      insert into submissions(student_id,quest_id,evidence_type,evidence) select e.student_id,q.id,'text','PRIVATE EVIDENCE' from section_students e join quests q on q.section_id=e.section_id;
      update submissions s set status=case when q.quest_slot%3=0 then 'verified' when q.quest_slot%3=1 then 'rejected' else 'submitted' end from quests q where q.id=s.quest_id;analyze;`);
    const admin=postgresAdmin(db),actor=(await db.query("select md5('faculty-1')::uuid id")).rows[0].id;
    const workspace=(mode='summary',query='')=>facultyWorkspace(admin,actor,new URLSearchParams(query),mode);
    await t.test('missing RPC restores summary and section selection without new schema columns',async()=>{
      const summary=await workspace();
      assert.equal(summary.serverPaged,true);assert.equal(summary.summary.total,60);assert.equal(summary.summary.possible,1440);assert.equal(summary.summary.pending,480);
      assert.equal(summary.queue.length,5);assert.equal(summary.sections.length,2);assert.equal(summary.summary.percent,33);
      assert.ok(JSON.stringify(summary).length<50000);assert.doesNotMatch(JSON.stringify(summary),/PRIVATE EVIDENCE|evidence/);
      assert.equal((await workspace('sections')).sections.length,2);
    });
    await t.test('reviews and directory retain bounded pagination, search and private-email masking',async()=>{
      const first=await workspace('reviews'),second=await workspace('reviews','page=2');
      assert.equal(first.total,1440);assert.equal(first.items.length,20);assert.ok(second.items.every(row=>!first.items.some(other=>other.id===row.id)));
      assert.equal((await workspace('reviews','search=S-59')).total,24);
      const directory=await workspace('students','sectionId=2');assert.equal(directory.total,30);assert.equal(directory.items.length,25);assert.ok(directory.items.every(row=>row.email===''));
      assert.equal((await workspace('students','sectionId=1&search=student1@student.apc.edu.ph')).total,1);
    });
    await t.test('ownership, explicit grants, active roles and backend failures remain authoritative',async()=>{
      await assert.rejects(workspace('summary','sectionId=3'),error=>error.status===403);
      assert.equal((await workspace('summary','access=owned')).summary.total,30);
      assert.equal((await workspace('summary','access=shared')).summary.total,30);
      const student=(await db.query("select md5('student-1')::uuid id")).rows[0].id;
      await assert.rejects(facultyWorkspace(admin,student,new URLSearchParams()),error=>error.status===403);
      for(const code of ['42501','XX000','PGRST301'])await assert.rejects(facultyWorkspace({rpc:async()=>({error:{code}}),from:()=>assert.fail('Must not fall back on this error')},actor,new URLSearchParams()));
    });
    await t.test('student grouping and metadata work without either workspace migration',async()=>{
      const page=await facultyReviews(admin,actor,new URLSearchParams('access=shared&pageSize=20&status=pending'),'students');
      assert.equal(page.total,30);assert.equal(page.counts.pending,240);assert.equal(page.studentCounts.pending,30);
      assert.equal(page.items.length,20);assert.equal(new Set(page.items.map(s=>s.id)).size,20);
      assert.ok(page.items.every(s=>s.pending===8&&s.verified===8&&s.returned===8));
      const studentId=(await db.query("select md5('student-31')::uuid id")).rows[0].id;
      const details=await studentReviewWorkspace(admin,actor,studentId,new URLSearchParams('access=shared&sectionId=2'));
      assert.equal(details.sections.length,1);assert.equal(details.quests.length,24);
      assert.doesNotMatch(JSON.stringify(details),/PRIVATE EVIDENCE|evidence_type|evidence_url/);
      assert.equal((await facultyReviews(admin,actor,new URLSearchParams('search=student31@student.apc.edu.ph'),'students')).total,1);
      const privateId=(await db.query("select md5('student-65')::uuid id")).rows[0].id;
      await assert.rejects(studentReviewWorkspace(admin,actor,privateId,new URLSearchParams()),error=>error.status===404);
      await assert.rejects(studentReviewWorkspace(admin,studentId,studentId,new URLSearchParams()),error=>error.status===403);
      await assert.rejects(facultyReviews(admin,actor,new URLSearchParams('pageSize=1000'),'students'),error=>error.status===400);
    });
    await t.test('quest metadata works without the new view and never returns evidence',async()=>{
      const ids=(await db.query('select id from quests where section_id=1')).rows.map(row=>row.id),students=(await db.query('select student_id from section_students where section_id=1')).rows.map(row=>row.student_id);
      const rows=await latestQuestMetadata(admin,ids,students);assert.equal(rows.length,720);assert.ok(rows.every(row=>!('evidence' in row)));
    });
    await t.test('assigned faculty selection scopes every workspace query without new SQL arguments',async()=>{
      const faculty2=(await db.query("select md5('faculty-2')::uuid id")).rows[0].id;
      const faculty3=(await db.query("select md5('faculty-3')::uuid id")).rows[0].id;
      await assert.rejects(workspace('summary',`access=shared&facultyId=${faculty3}`),error=>error.status===403);
      await assert.rejects(workspace('summary',`access=owned&facultyId=${faculty2}`),error=>error.status===400);
      await db.query('insert into section_reviewers(section_id,teacher_id,granted_by) values(3,$1,$2)',[actor,faculty3]);
      try {
        assert.equal((await workspace('summary','access=shared')).summary.total,35);
        assert.equal((await workspace('summary',`access=shared&facultyId=${faculty2}`)).summary.total,30);
        assert.equal((await workspace('summary',`access=shared&facultyId=${faculty3}`)).summary.total,5);
        assert.equal((await workspace('reviews',`access=shared&facultyId=${faculty2}`)).total,720);
        assert.equal((await workspace('reviews',`access=shared&facultyId=${faculty3}`)).total,120);
        assert.equal((await workspace('students',`access=shared&facultyId=${faculty3}`)).total,5);
        assert.equal((await workspace('sections',`access=shared&facultyId=${faculty3}`)).sections.length,1);
        await assert.rejects(workspace('summary',`access=shared&facultyId=${faculty2}&sectionId=3`),error=>error.status===400);
      }finally{await db.query('delete from section_reviewers where section_id=3 and teacher_id=$1',[actor]);}
    });
    await t.test('a missing delegation table permits owned classes only and never grants shared access',async()=>{
      await db.exec('alter table section_reviewers rename to saved_section_reviewers');
      try {
        assert.equal((await workspace()).summary.total,30);
        await assert.rejects(workspace('summary','sectionId=2'),error=>error.status===403);
      }finally{await db.exec('alter table saved_section_reviewers rename to section_reviewers');}
    });
    await t.test('section queries never request profile-only fields',async()=>{
      const server=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
      for(const match of server.matchAll(/from\('sections'\)\.select\('([^']+)'\)/g))await db.query(`select ${match[1]} from sections limit 0`);
      assert.doesNotMatch(server,/from\('profiles'\)\.select\('[^']*(professional_title|title_verified_at)/);
      assert.doesNotMatch(server,/select\('submission_id,reviewer_name,owner_name,attempt_number'\)/);
    });
    await t.test('installing the migration automatically enables the optimized RPC',async()=>{
      await db.exec(readFileSync(new URL('../supabase/faculty-workspace-migration.sql',import.meta.url),'utf8'));
      const summary=await workspace();assert.equal(summary.summary.total,60);assert.equal(summary.summary.possible,1440);
      assert.equal((await workspace('reviews')).items.length,20);
    });
    await t.test('campus RPCs installed without reporting views retain authorized workspace and review reads',async()=>{
      // Reproduce production: the campus RPCs exist, but Phase 2 views are absent.
      await db.exec(`drop view public.faculty_enrollment_index;
        drop view public.faculty_review_index;
        drop view public.faculty_latest_attempts;`);
      await db.exec(readFileSync(new URL('../supabase/campus-faculty-review-migration.sql',import.meta.url),'utf8'));
      const {error}=await admin.rpc('faculty_workspace',{p_actor:actor,p_mode:'sections'});
      assert.equal(error?.code,'42P01');
      assert.match(error.message,/faculty_enrollment_index/);
      const {error:reviewsError}=await admin.rpc('faculty_review_workspace',{p_actor:actor});
      assert.equal(reviewsError?.code,'42P01');
      assert.match(reviewsError.message,/faculty_review_index/);

      const sections=(await workspace('sections')).sections;
      assert.equal(sections.length,3);
      assert.equal(sections.find(section=>section.id===3).owned,false);
      assert.equal((await workspace('summary','sectionId=3')).summary.total,5);
      const reviews=await facultyReviews(admin,actor,new URLSearchParams('sectionId=3'),'students');
      assert.equal(reviews.total,5);
      assert.doesNotMatch(JSON.stringify(reviews),/PRIVATE EVIDENCE/);
      const student=(await db.query("select md5('student-1')::uuid id")).rows[0].id;
      await assert.rejects(facultyWorkspace(admin,student,new URLSearchParams()),error=>error.status===403);
      await assert.rejects(facultyReviews(admin,student,new URLSearchParams()),error=>error.status===403);
    });
  }finally{await db.close();}
});
