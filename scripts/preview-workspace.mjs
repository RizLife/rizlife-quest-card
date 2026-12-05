import {validateEvidence} from '../src/server/evidence-policy.mjs';
// Isolated UI fixture server. Never connects to Supabase or reads .env.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {reviewResults} from '../src/server/review-groups.mjs';
const sections=Array.from({length:20},(_,i)=>({id:i+1,name:`AB${231+i} · Rizal`,teacher_id:`faculty-${Math.floor(i/2)+1}`,teacher_name:i<2?'Dr. Maria Santos':i<4?'Antonio Reyes':`Faculty ${Math.floor(i/2)+1}`,owned:i<2,academic_term:i<10?'AY2026–2027 · Semester 1':'AY2025–2026 · Semester 2',studentCount:30,taskCount:24}));
const tasks=sections.flatMap(s=>Array.from({length:24},(_,i)=>({id:(s.id-1)*24+i+1,quest_slot:i+1,title:['Rizal’s childhood in Calamba','Read the Noli: a reflection','The reform movement','Citizenship in practice'][i%4],description:'Read the assigned chapter and connect its historical context with a contemporary example. Explain your reasoning using evidence from the text.',requirement:'A 300-word reflection with two supporting references.',section_id:s.id,active:true,created_at:'2026-11-25T08:00:00Z',updated_at:'2026-11-25T08:00:00Z',completed_count:10,student_count:30})));
const students=sections.flatMap(s=>Array.from({length:30},(_,i)=>({id:`student-${s.id}-${i+1}`,name:`${['Ana Santos','Miguel Reyes','Bea Cruz','Paolo Garcia','Sofia Lim'][i%5]} ${i+1}`,email:`student.${s.id}.${i+1}@student.apc.edu.ph`,section_id:s.id,section_name:s.name,owned:s.owned,taskCount:24,verified:8,submitted:8,rejected:8,student_number:`2026-${s.id}-${i+1}`})));
const reviews=students.flatMap(student=>tasks.filter(q=>q.section_id===student.section_id).map((q,i)=>({id:(student.section_id-1)*720+(Number(student.id.split('-').at(-1))-1)*24+i+1,student_id:student.id,student_name:student.name,student_number:student.student_number,quest_id:q.id,quest_slot:q.quest_slot,title:q.title,section_id:q.section_id,section_name:student.section_name,teacher_id:sections[q.section_id-1].teacher_id,teacher_name:sections[q.section_id-1].teacher_name,status:['verified','submitted','rejected'][i%3],submitted_at:'2026-12-01T01:00:00Z',reviewed_at:i%3===1?null:'2026-12-01T02:00:00Z',reviewer_name:i%3===1?'':'Antonio Reyes',reviewed_by:i%3===1?null:'faculty-2',cross_section:i%3!==1&&sections[q.section_id-1].teacher_id!=='faculty-2',attempt_number:1,evidence_type:'text',evidence:'Rizal’s emphasis on education challenges us to connect critical reading with responsible citizenship. The assigned chapter shows how individual experiences shaped his understanding of reform.',feedback:i%3===2?'Include a specific passage and explain its historical context.':null})));
function sectionProgress(section){
  const learners=students.filter(student=>student.section_id===section.id);
  return {...section,verifiedProgress:Math.round(100*learners.reduce((total,student)=>total+student.verified,0)/(learners.length*24)),
    pendingReviews:learners.reduce((total,student)=>total+student.submitted,0)};
}
function fixtureCard(learner){
  return tasks.filter(quest=>quest.section_id===learner.section_id).map(quest=>({
    ...quest,submission:reviews.find(row=>row.student_id===learner.id&&row.quest_id===quest.id)||null
  }));
}
function scopedSections(params){return sections.filter(s=>(!params.get('sectionId')||params.get('sectionId')==='all'||String(s.id)===params.get('sectionId'))&&(!params.get('access')||params.get('access')==='all'||(params.get('access')==='owned'?s.owned:!s.owned))&&(!params.get('term')||params.get('term')==='all'||s.academic_term===params.get('term'))&&(!params.get('facultyId')||params.get('facultyId')==='all'||s.teacher_id===params.get('facultyId')))}
function dashboard(scope,params=new URLSearchParams()){
  if(scope)params.set('sectionId',scope);
  const selected=scopedSections(params),ids=new Set(selected.map(s=>s.id)),rows=reviews.filter(r=>ids.has(r.section_id));
  const enrolled=students.filter(s=>ids.has(s.section_id)),pending=rows.filter(r=>r.status==='submitted'),decisions=rows.filter(r=>r.status!=='submitted');
  const queue=pending.slice(0,5),recent=decisions.slice(0,8);
  return {serverPaged:true,summary:{total:new Set(enrolled.map(s=>s.id)).size,completed:0,returned:rows.filter(r=>r.status==='rejected').length,verified:enrolled.reduce((sum,s)=>sum+s.verified,0),possible:enrolled.length*24,percent:enrolled.length?33:null,pending:pending.length,approved:rows.filter(r=>r.status==='verified').length,activeSections:selected.length},students:[],reviews:[...queue,...recent],queue,notifications:rows.slice(0,8),notificationReadIds:[],reviewNotifications:[],pendingRequests:[],recent,activity:rows.slice(0,8).map(r=>({...r,kind:r.status,occurred_at:r.reviewed_at||r.submitted_at})),section:scope==='all'||!scope?{id:'all',name:params.get('access')==='owned'?'My sections':params.get('access')==='shared'?'Other authorized sections':'All authorized sections'}:selected[0],sections:selected.map(s=>({...s,verifiedProgress:33,pendingReviews:240})),taskCount:selected.length*24};
}
function pageData(params,directory=false,grouped=false){
  const ids=new Set(scopedSections(params).map(s=>s.id)),search=(params.get('search')||'').toLowerCase(),status=params.get('status')||'all';
  let rows=(directory?students:reviews).filter(r=>ids.has(r.section_id));
  rows=rows.filter(r=>[r.name,r.student_name,r.student_number,r.email,r.section_name,r.title,r.teacher_name,'quest '+r.quest_slot,String(r.quest_slot||'').padStart(2,'0')].join(' ').toLowerCase().includes(search));
  if(!directory){rows=rows.filter(r=>(!params.get('owner')||params.get('owner')==='all'||r.teacher_id===params.get('owner'))&&(!params.get('from')||new Date(r.submitted_at)>=new Date(params.get('from')+'T00:00:00+08:00'))&&(!params.get('through')||new Date(r.submitted_at)<=new Date(params.get('through')+'T23:59:59.999+08:00')));}
  if(!directory)return reviewResults(rows.map(({evidence,feedback,...row})=>({...row,academic_term:sections[row.section_id-1].academic_term})),{p_mode:grouped?'review-students':'reviews',p_status:status,p_sort:params.get('sort')||'oldest',p_page:Number(params.get('page')||1),p_page_size:Number(params.get('pageSize')||20)});
  const counts={all:rows.length,pending:rows.filter(r=>r.status==='submitted').length,returned:rows.filter(r=>r.status==='rejected').length,verified:rows.filter(r=>r.status==='verified').length};
  rows=rows.filter(r=>status==='all'||(directory?(status==='review'?r.submitted>0:status==='revision'?r.rejected>0:r.taskCount>0&&r.taskCount===r.verified):r.status===({pending:'submitted',returned:'rejected',verified:'verified'})[status]));
  rows.sort((a,b)=>directory?a.name.localeCompare(b.name):(params.get('sort')==='newest'?-1:1)*(a.id-b.id));
  const size=directory?25:20,page=Number(params.get('page')||1);
  return {items:rows.slice((page-1)*size,page*size).map(({evidence,feedback,...row})=>({...row,recent_at:'2026-12-01T01:00:00Z'})),total:rows.length,page,pageSize:size,counts};
}
const root=resolve(process.env.RIZLIFE_FIXTURE_PUBLIC_DIR||'public');
const fixturePort=Number(process.env.RIZLIFE_FIXTURE_PORT||8876);
createServer(async(req,res)=>{try{
const url=new URL(req.url,'http://localhost');
const cookie=req.headers.cookie||'';
const student=(url.searchParams.get('portal')||cookie.match(/(?:^|; )fixture_portal=(\w+)/)?.[1])==='student';
const learnerId=url.searchParams.get('learner')||cookie.match(/(?:^|; )fixture_learner=(student-[\d-]+)/)?.[1];
const activeLearner=students.find(s=>s.id===learnerId)||students[0];
if(url.searchParams.has('portal'))res.setHeader('set-cookie',[`fixture_portal=${student?'student':'teacher'}; Path=/; SameSite=Lax`,`fixture_learner=${activeLearner.id}; Path=/; SameSite=Lax`]);
let data;
if(student&&url.pathname.startsWith('/api/teacher/')){
  res.writeHead(403,{'content-type':'application/json'});
  res.end(JSON.stringify({error:'Faculty role required.'}));return;
}
if(/^\/api\/quests\/\d+\/submit$/.test(url.pathname)&&req.method==='POST'){
 const id=Number(url.pathname.split('/')[3]),q=tasks.find(q=>q.id===id&&q.active&&q.section_id===activeLearner.section_id);if(!student||!q){res.writeHead(403,{'content-type':'application/json'});res.end(JSON.stringify({error:'Active enrollment required'}));return;}
 let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);validateEvidence(q.evidence_policy,body);
 const row={id:Math.max(...reviews.map(r=>r.id))+1,quest_id:q.id,quest_slot:q.quest_slot,title:q.title,student_id:activeLearner.id,student_name:activeLearner.name,student_number:activeLearner.student_number,section_id:q.section_id,section_name:sections[q.section_id-1].name,teacher_id:sections[q.section_id-1].teacher_id,teacher_name:sections[q.section_id-1].teacher_name,evidence_type:body.type,evidence:body.evidence||'fixture/private/image.png',proof_link:body.proofLink,evidence_url:body.image?.data,status:'submitted',submitted_at:new Date().toISOString()};reviews.push(row);data={submission:row};}
else if(url.pathname==='/api/me')data={user:{id:student?activeLearner.id:'faculty-1',name:student?activeLearner.name:'Dr. Maria Santos',role:student?'student':'teacher',email:student?activeLearner.email:'maria@apc.edu.ph'}};
else if(url.pathname==='/api/qa/reset'&&req.method==='POST'){for(const row of reviews){const status=['verified','submitted','rejected'][(row.quest_slot-1)%3];Object.assign(row,{status,reviewed_by:status==='submitted'?null:'faculty-2',reviewer_name:status==='submitted'?'':'Antonio Reyes',reviewed_at:status==='submitted'?null:'2026-12-01T02:00:00Z',feedback:status==='rejected'?'Include a specific passage and explain its historical context.':null,cross_section:status!=='submitted'&&row.teacher_id!=='faculty-2'});}students.forEach(s=>Object.assign(s,{verified:8,submitted:8,rejected:8}));data={ok:true};}
else if(url.pathname==='/api/qa/task-capacity'&&req.method==='POST'){const removed=tasks.filter(q=>q.section_id<=2&&q.quest_slot===24).map(q=>q.id);for(let i=tasks.length-1;i>=0;i--)if(removed.includes(tasks[i].id))tasks.splice(i,1);for(let i=reviews.length-1;i>=0;i--)if(removed.includes(reviews[i].quest_id))reviews.splice(i,1);data={ok:true};}
else if(url.pathname==='/api/teacher/quests'&&req.method==='POST'){
 let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw),ids=body.sectionIds||[body.sectionId];
 if(ids.some(id=>!sections.find(s=>s.id===id&&s.owned))){res.writeHead(403,{'content-type':'application/json'});res.end(JSON.stringify({error:'Owner access required'}));return;}
 if(ids.some(id=>tasks.some(q=>q.section_id===id&&q.quest_slot===body.questSlot))){res.writeHead(409,{'content-type':'application/json'});res.end(JSON.stringify({error:'Slot already assigned'}));return;}
 const created=ids.map(id=>({id:Math.max(...tasks.map(q=>q.id))+id,section_id:id,quest_slot:body.questSlot,title:body.title,description:body.description,requirement:body.requirement,evidence_policy:body.evidencePolicy,active:!body.draft,draft:body.draft}));tasks.push(...created);data={quest:created[0],quests:created};}
else if(url.pathname==='/api/teacher/sections')data={sections:sections.map(sectionProgress)};
else if(url.pathname==='/api/teacher/faculty'){
  const faculty=new Map(sections.filter(section=>!section.owned).map(section=>[section.teacher_id,{id:section.teacher_id,name:section.teacher_name}]));
  data={faculty:[...faculty.values(),{id:'faculty-without-grants',name:'Jordan Cruz'}]};
}
else if(url.pathname==='/api/teacher/dashboard')data=dashboard(url.searchParams.get('sectionId'),url.searchParams);
else if(url.pathname==='/api/teacher/reviews')data=pageData(url.searchParams);
else if(url.pathname==='/api/teacher/review-students')data=pageData(url.searchParams,false,true);
else if(url.pathname.startsWith('/api/teacher/review-students/')){const id=url.pathname.split('/').at(-1),learner=students.find(s=>s.id===id),classes=scopedSections(url.searchParams).filter(s=>s.id===learner?.section_id);if(!classes.length){res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({error:'Student unavailable in this scope'}));return}data={student:learner,sections:classes,quests:tasks.filter(q=>classes.some(s=>s.id===q.section_id)).map(q=>{const row=reviews.find(r=>r.student_id===id&&r.quest_id===q.id);const {evidence,feedback,...metadata}=row||{};return {...q,submission:row?metadata:null}})}}
else if(url.pathname==='/api/teacher/directory')data=pageData(url.searchParams,true);
else if(url.pathname.startsWith('/api/teacher/students/')){
  const learner=students.find(row=>row.id===url.pathname.split('/').at(-1)&&String(row.section_id)===url.searchParams.get('sectionId'));
  if(!learner){res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({error:'Student unavailable in this class.'}));return;}
  data={student:learner,quests:fixtureCard(learner)};
}
else if(url.pathname==='/api/teacher/task-classes')data={classes:sections.map(s=>({id:s.id,occupiedSlots:tasks.filter(q=>q.section_id===s.id).map(q=>q.quest_slot),assigned:tasks.filter(q=>q.section_id===s.id).length,published:tasks.filter(q=>q.section_id===s.id&&q.active).length,drafts:tasks.filter(q=>q.section_id===s.id&&q.draft).length}))};
else if(url.pathname==='/api/teacher/quests')data={quests:tasks.filter(q=>String(q.section_id)===url.searchParams.get('sectionId'))};
else if(url.pathname==='/api/student/card')data={quests:fixtureCard(activeLearner)};
else if(url.pathname==='/api/profile'&&student)data={profile:{studentNumber:activeLearner.student_number}};
else if(url.pathname==='/api/student/classes'){
  const section=sections[activeLearner.section_id-1];
  data={classes:[{...section,teacherName:section.teacher_name,questCount:24,classmateCount:30,myProgress:{verified:activeLearner.verified,total:24,percent:Math.round(activeLearner.verified/24*100)},classmates:students.filter(s=>s.section_id===section.id).map(s=>({...s,isCurrentUser:s.id===activeLearner.id}))}]};
}
else if(/\/api\/teacher\/sections\/\d+\/reviewers/.test(url.pathname))data={faculty:[{id:'faculty-2',name:'Faculty 2'},{id:'faculty-3',name:'Faculty 3'}],grants:[{teacher_id:'faculty-2'}]};
else if(/\/api\/teacher\/submissions\/\d+/.test(url.pathname)&&req.method==='GET'){const row=reviews.find(r=>r.id===Number(url.pathname.split('/').at(-1)));data={submission:{...row,quest:tasks.find(q=>q.id===row.quest_id)}}}
else if(/\/api\/teacher\/submissions\/\d+/.test(url.pathname)&&req.method==='PATCH'){let body='';for await(const chunk of req)body+=chunk;const input=JSON.parse(body),row=reviews.find(r=>r.id===Number(url.pathname.split('/').at(-1)));if(row.status!=='submitted'){res.writeHead(409,{'content-type':'application/json'});res.end(JSON.stringify({error:'Already reviewed'}));return}Object.assign(row,{status:input.status,feedback:input.feedback,reviewer_name:'Dr. Maria Santos',reviewed_by:'faculty-1',cross_section:row.teacher_id!=='faculty-1',reviewed_at:new Date().toISOString()});const learner=students.find(s=>s.id===row.student_id),work=reviews.filter(r=>r.student_id===row.student_id);Object.assign(learner,{verified:work.filter(r=>r.status==='verified').length,submitted:work.filter(r=>r.status==='submitted').length,rejected:work.filter(r=>r.status==='rejected').length});data={ok:true}}
else if(url.pathname.startsWith('/api/')){res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({error:'This isolated fixture endpoint is not implemented.'}));return}
if(data){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(data));return}
const file=resolve(root,(/^\/(?:overview|tasks|reviews|classes|quests|submissions|leaderboard)(?:\/|$)/.test(url.pathname)||url.pathname==='/')?'index.html':url.pathname.slice(1));if(!file.startsWith(root+sep)){res.writeHead(403);res.end();return}const content=await readFile(file);res.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'}[extname(file)]||'application/octet-stream'});res.end(content)}catch(e){res.writeHead(500);res.end('Fixture preview failed')}}).listen(fixturePort,'127.0.0.1',()=>console.log(`Isolated RizLife preview: http://127.0.0.1:${fixturePort}`));
