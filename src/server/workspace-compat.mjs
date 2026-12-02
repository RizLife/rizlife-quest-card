// Rolling-deployment compatibility: real scoped data, no schema changes or write bypasses.
import {HttpError} from './http.mjs';
import {rowsByIds,latestAttempts} from './data.mjs';
import {facultyAccess} from './faculty.mjs';
import {facultyDisplayName} from './faculty-name.mjs';
import {reviewResults} from './review-groups.mjs';

export const isMissingRelation=error=>['42P01','PGRST205'].includes(error?.code);
// PostgreSQL can install an RPC before its reporting views exist.
export const isMissingWorkspaceDependency=error=>isMissingRelation(error)||['PGRST202','42883'].includes(error?.code);
export async function optionalMetadata(query) {
  const result=await query;
  if(result.error&&!isMissingRelation(result.error))throw result.error;
  return result.error?[]:result.data||[];
}
export async function optionalMetadataByIds(queryFactory,ids) {
  try{return await rowsByIds(queryFactory,ids);}catch(error){if(isMissingRelation(error))return [];throw error;}
}
export async function latestQuestMetadata(admin,questIds,studentIds) {
  const columns='id,quest_id,student_id,status';
  try {
    return await rowsByIds(ids=>admin.from('faculty_latest_attempts').select(columns).in('quest_id',ids).in('student_id',studentIds).order('id',{ascending:false}),questIds);
  } catch(error) {
    if(!isMissingRelation(error))throw error;
    const rows=await rowsByIds(ids=>admin.from('submissions').select(columns).in('quest_id',ids).in('student_id',studentIds).order('id',{ascending:false}),questIds);
    return latestAttempts(rows);
  }
}
function filterParameters(p,mode) {
  if(p.p_from&&p.p_through&&p.p_from>p.p_through)throw new HttpError(400,'Check your workspace filters and date range.');
  const review=['reviews','review-students'].includes(mode);
  const statuses=review?['all','pending','returned','verified']:['all','revision','review','complete'];
  const sorts=review?['oldest','newest']:['name','progress','recent'];
  if(['reviews','review-students','students'].includes(mode)&&(!statuses.includes(p.p_status)||!sorts.includes(p.p_sort)))throw new HttpError(400,'Check your workspace filters.');
}
async function studentAccounts(admin,ids) {
  const wanted=new Set(ids),accounts=new Map();
  for(let page=1;wanted.size;page++) {
    const {data,error}=await admin.auth.admin.listUsers({page,perPage:1000});
    if(error)throw error;
    for(const user of data.users)if(wanted.has(user.id)){accounts.set(user.id,user);wanted.delete(user.id);}
    if(data.users.length<1000)break;
  }
  return accounts;
}
export async function compatibleFacultyWorkspace(admin,p) {
  filterParameters(p,p.p_mode);
  const {data:actor,error:actorError}=await admin.from('profiles').select('*').eq('id',p.p_actor).maybeSingle();
  if(actorError)throw actorError;
  if(actor?.role!=='teacher'||!actor.active)throw new HttpError(403,'Active faculty access is required.');
  const accessible=await facultyAccess(admin).sections(p.p_actor);
  if(p.p_faculty_id&&!accessible.some(s=>!s.owned&&s.teacher_id===p.p_faculty_id))throw new HttpError(403,'You do not have review access to this faculty workspace.');
  if(p.p_section&&!accessible.some(s=>Number(s.id)===p.p_section))throw new HttpError(403,'You do not have review access to this class.');
  if(p.p_section&&p.p_faculty_id&&!accessible.some(s=>Number(s.id)===p.p_section&&s.teacher_id===p.p_faculty_id))throw new HttpError(400,'Choose a section belonging to the selected faculty member.');
  const sections=accessible.filter(s=>(!p.p_section||Number(s.id)===p.p_section)
    &&(!p.p_faculty_id||s.teacher_id===p.p_faculty_id)
    &&(p.p_term===null||(s.academic_term||'')===p.p_term)
    &&(p.p_access==='all'||(p.p_access==='owned'?s.owned:!s.owned)));
  const sectionIds=sections.map(s=>s.id),sectionMap=new Map(sections.map(s=>[Number(s.id),s]));
  const [enrollments,quests]=sectionIds.length?await Promise.all([
    rowsByIds(ids=>admin.from('section_students').select('section_id,student_id,enrolled_at').in('section_id',ids).order('section_id').order('student_id'),sectionIds),
    rowsByIds(ids=>admin.from('quests').select('id,title,section_id,quest_slot,active').in('section_id',ids).order('id'),sectionIds)
  ]):[[],[]];
  const studentIds=[...new Set(enrollments.map(row=>row.student_id))],questMap=new Map(quests.map(q=>[Number(q.id),q]));
  const [profiles,attempts]=await Promise.all([
    rowsByIds(ids=>admin.from('profiles').select('*').in('id',ids).eq('role','student').eq('active',true).order('id'),studentIds),
    rowsByIds(ids=>admin.from('submissions').select('id,student_id,quest_id,status,submitted_at,reviewed_at,reviewed_by').in('quest_id',ids).order('id',{ascending:false}),quests.map(q=>q.id))
  ]);
  const profileMap=new Map(profiles.map(profile=>[profile.id,profile]));
  const membership=new Set(enrollments.filter(e=>profileMap.has(e.student_id)).map(e=>`${e.student_id}:${e.section_id}`));
  const eligible=attempts.filter(row=>membership.has(`${row.student_id}:${questMap.get(Number(row.quest_id))?.section_id}`));
  const counts=new Map();for(const row of eligible){const key=`${row.student_id}:${row.quest_id}`;counts.set(key,(counts.get(key)||0)+1);}
  const latest=latestAttempts(eligible);
  const reviewerIds=[...new Set(latest.map(row=>row.reviewed_by).filter(Boolean))];
  const reviewers=['summary','reviews'].includes(p.p_mode)?await rowsByIds(ids=>admin.from('profiles').select('*').in('id',ids).order('id'),reviewerIds):[];
  const reviewerMap=new Map(reviewers.map(profile=>[profile.id,facultyDisplayName(profile)]));
  const reviews=latest.map(row=>{
    const q=questMap.get(Number(row.quest_id)),section=sectionMap.get(Number(q.section_id)),student=profileMap.get(row.student_id);
    return {...row,student_name:student.name,student_number:student.student_number||'',title:q.title,quest_slot:q.quest_slot,
      quest_active:q.active,section_id:section.id,section_name:section.name,academic_term:section.academic_term||'',
      teacher_id:section.teacher_id,teacher_name:section.teacher_name,reviewer_name:reviewerMap.get(row.reviewed_by)||null,
      cross_section:Boolean(row.reviewed_by&&row.reviewed_by!==section.teacher_id),attempt_number:counts.get(`${row.student_id}:${row.quest_id}`)};
  });
  const workByEnrollment=new Map();
  for(const row of reviews)if(row.quest_active){const key=`${row.student_id}:${row.section_id}`;if(!workByEnrollment.has(key))workByEnrollment.set(key,[]);workByEnrollment.get(key).push(row);}
  const activeQuestCounts=new Map();for(const q of quests)if(q.active)activeQuestCounts.set(Number(q.section_id),(activeQuestCounts.get(Number(q.section_id))||0)+1);
  const students=enrollments.filter(e=>profileMap.has(e.student_id)).map(e=>{
    const profile=profileMap.get(e.student_id),rows=workByEnrollment.get(`${e.student_id}:${e.section_id}`)||[];
    return {id:profile.id,name:profile.name,student_number:profile.student_number||'',section_id:e.section_id,
      section_name:sectionMap.get(Number(e.section_id)).name,owned:sectionMap.get(Number(e.section_id)).owned,
      taskCount:activeQuestCounts.get(Number(e.section_id))||0,verified:rows.filter(r=>r.status==='verified').length,
      submitted:rows.filter(r=>r.status==='submitted').length,rejected:rows.filter(r=>r.status==='rejected').length,
      recent_at:rows.reduce((date,r)=>!date||r.submitted_at>date?r.submitted_at:date,null)};
  });
  const sectionStats=sections.map(s=>{
    const rows=students.filter(student=>Number(student.section_id)===Number(s.id)),possible=rows.reduce((n,r)=>n+r.taskCount,0),verified=rows.reduce((n,r)=>n+r.verified,0);
    return {...s,studentCount:rows.length,taskCount:activeQuestCounts.get(Number(s.id))||0,
      pendingReviews:reviews.filter(r=>Number(r.section_id)===Number(s.id)&&r.status==='submitted').length,
      verifiedProgress:possible?Math.round(100*verified/possible):null};
  });
  const snapshots=async rows=>{
    if(!rows.length)return rows;
    const events=await optionalMetadata(admin.from('review_events').select('*').in('submission_id',rows.map(row=>row.id)));
    const map=new Map(events.map(e=>[Number(e.submission_id),e]));
    return rows.map(row=>({...row,reviewer_name:map.get(Number(row.id))?.reviewer_name||row.reviewer_name}));
  };
  if(p.p_mode==='sections')return {sections:sectionStats};
  if(['reviews','review-students'].includes(p.p_mode)) {
    const term=p.p_search.toLocaleLowerCase(),status={pending:'submitted',returned:'rejected',verified:'verified'};
    // Email is a search key for authorized students; never returned for shared rosters.
    const emails=term.includes('@')?await studentAccounts(admin,studentIds):new Map();
    const filtered=reviews.filter(r=>(!p.p_owner||r.teacher_id===p.p_owner)
      &&(!p.p_from||new Date(r.submitted_at)>=new Date(`${p.p_from}T00:00:00+08:00`))
      &&(!p.p_through||new Date(r.submitted_at)<=new Date(`${p.p_through}T23:59:59.999+08:00`))
      &&[r.student_name,r.student_number,r.section_name,r.title,r.teacher_name,emails.get(r.student_id)?.email,`quest ${r.quest_slot}`,String(r.quest_slot).padStart(2,'0')].join(' ').toLocaleLowerCase().includes(term));
    const result=reviewResults(filtered,p);
    if(p.p_mode==='reviews')result.items=await snapshots(result.items);
    return result;
  }
  if(p.p_mode==='students') {
    const accounts=await studentAccounts(admin,students.filter(s=>s.owned).map(s=>s.id)),term=p.p_search.toLocaleLowerCase();
    const rows=students.map(s=>({...s,email:s.owned?accounts.get(s.id)?.email||'':'',invitationPending:s.owned&&Boolean(accounts.get(s.id)&&!accounts.get(s.id).email_confirmed_at)}))
      .filter(s=>[s.name,s.student_number,s.section_name,s.email].join(' ').toLocaleLowerCase().includes(term))
      .filter(s=>p.p_status==='all'||(p.p_status==='revision'?s.rejected>0:p.p_status==='review'?s.submitted>0:s.taskCount>0&&s.taskCount===s.verified));
    rows.sort((a,b)=>(p.p_sort==='progress'?(b.verified/Math.max(1,b.taskCount)-a.verified/Math.max(1,a.taskCount)):p.p_sort==='recent'?(new Date(b.recent_at||0)-new Date(a.recent_at||0)):0)||a.name.localeCompare(b.name)||String(a.id).localeCompare(String(b.id))||Number(a.section_id)-Number(b.section_id));
    return {items:rows.slice((p.p_page-1)*25,p.p_page*25),page:p.p_page,pageSize:25,total:rows.length};
  }
  const byStudent=new Map();for(const s of students){const total=byStudent.get(s.id)||{assigned:0,verified:0};total.assigned+=s.taskCount;total.verified+=s.verified;byStudent.set(s.id,total);}
  const possible=students.reduce((n,s)=>n+s.taskCount,0),verified=students.reduce((n,s)=>n+s.verified,0);
  const queue=reviews.filter(r=>r.status==='submitted').sort((a,b)=>new Date(a.submitted_at)-new Date(b.submitted_at)||Number(a.id)-Number(b.id));
  const recent=reviews.filter(r=>r.reviewed_at).sort((a,b)=>new Date(b.reviewed_at)-new Date(a.reviewed_at)||Number(b.id)-Number(a.id)).slice(0,8);
  const notifications=reviews.filter(r=>sectionMap.get(Number(r.section_id)).owned).sort((a,b)=>new Date(b.submitted_at)-new Date(a.submitted_at)||Number(b.id)-Number(a.id)).slice(0,50);
  const display=await snapshots([...new Map([...queue.slice(0,5),...recent,...notifications].map(r=>[r.id,r])).values()]);
  const displayMap=new Map(display.map(r=>[r.id,r]));
  const ownedIds=sections.filter(s=>s.owned).map(s=>s.id);
  const [pendingRequests,reviewNotifications,revisionResult,authResult]=await Promise.all([
    ownedIds.length?admin.from('pending_student_requests').select('id,section_id,student_id,name,email,student_number,created_at').in('section_id',ownedIds).eq('status','pending').order('created_at').order('id').range(0,99).then(({data,error})=>{if(error)throw error;return data;}):[],
    optionalMetadata(admin.from('faculty_notifications').select('id,read_at,created_at,event:review_events(*)').eq('recipient_id',p.p_actor).order('id',{ascending:false}).limit(50)),
    accessible.length?optionalMetadata(admin.from('review_events').select('id').in('section_id',accessible.map(s=>s.id)).order('id',{ascending:false}).limit(1)):[],
    admin.auth.admin.getUserById(p.p_actor)
  ]);
  if(authResult.error)throw authResult.error;
  return {serverPaged:true,summary:{total:byStudent.size,completed:[...byStudent.values()].filter(s=>s.assigned>0&&s.assigned===s.verified).length,
    verified,possible,percent:possible?Math.round(100*verified/possible):null,pending:queue.length,
    approved:reviews.filter(r=>r.status==='verified').length,returned:reviews.filter(r=>r.status==='rejected').length,activeSections:sections.length},
    section:p.p_section?{id:p.p_section,name:accessible.find(s=>Number(s.id)===p.p_section).name}:{id:'all',name:({owned:'My sections',shared:'Other authorized sections'})[p.p_access]||'All authorized sections'},
    sections:sectionStats,students:[],queue:queue.slice(0,5).map(r=>displayMap.get(r.id)),reviews:display.slice(0,13),recent:recent.map(r=>displayMap.get(r.id)),
    notifications:notifications.map(r=>displayMap.get(r.id)),notificationReadIds:authResult.data.user?.app_metadata?.rizlife_notification_reads||[],
    reviewNotifications:reviewNotifications.filter(n=>n.event&&sectionMap.has(Number(n.event.section_id))),pendingRequests,
    reviewRevision:revisionResult[0]?.id||0,taskCount:quests.filter(q=>q.active).length,
    activity:[...reviews].sort((a,b)=>new Date(b.reviewed_at||b.submitted_at)-new Date(a.reviewed_at||a.submitted_at)).slice(0,8).map(r=>({...r,kind:r.status,occurred_at:r.reviewed_at||r.submitted_at}))};
}
