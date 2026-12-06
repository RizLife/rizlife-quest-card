import {HttpError} from './http.mjs';
import {workspaceParameters} from './workspace.mjs';
import {compatibleFacultyWorkspace,isMissingWorkspaceDependency} from './workspace-compat.mjs';
import {facultyAccess} from './faculty.mjs';
import {rowsByIds,latestAttempts} from './data.mjs';

export async function facultyReviews(admin,actor,params,view='submissions') {
  const p=workspaceParameters(actor,params,'reviews'),size=Number(params.get('pageSize')||20);
  if(![20,50,100].includes(size))throw new HttpError(400,'Choose a page size of 20, 50 or 100.');
  const {p_mode,...filters}=p;
  const {data,error}=await admin.rpc('faculty_review_workspace',{...filters,p_view:view,p_page_size:size});
  if(error?.code==='42501')throw new HttpError(403,'You do not have access to this review workspace.');
  if(['22023','22007','22008'].includes(error?.code))throw new HttpError(400,'Check your review filters.');
  if(!error)return data;
  if(!isMissingWorkspaceDependency(error))throw error;
  return compatibleFacultyWorkspace(admin,{...p,p_mode:view==='students'?'review-students':'reviews',p_page_size:size});
}

export async function studentReviewWorkspace(admin,actor,studentId,params) {
  if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(studentId))throw new HttpError(400,'Choose a valid student.');
  const p=workspaceParameters(actor,params);
  const {data:teacher,error:teacherError}=await admin.from('profiles').select('*').eq('id',actor).maybeSingle();
  if(teacherError)throw teacherError;
  if(teacher?.role!=='teacher'||!teacher.active)throw new HttpError(403,'Active faculty access is required.');
  const accessible=await facultyAccess(admin).sections(actor);
  if(p.p_section&&!accessible.some(s=>Number(s.id)===p.p_section))throw new HttpError(403,'Review access is unavailable.');
  if(p.p_faculty_id&&!accessible.some(s=>!s.owned&&s.teacher_id===p.p_faculty_id))throw new HttpError(403,'Review access is unavailable.');
  const scope=accessible.filter(s=>(!p.p_section||Number(s.id)===p.p_section)&&(!p.p_faculty_id||s.teacher_id===p.p_faculty_id)&&(p.p_term===null||(s.academic_term||'')===p.p_term)&&(p.p_access==='all'||(p.p_access==='owned'?s.owned:!s.owned)));
  const enrollments=await rowsByIds(ids=>admin.from('section_students').select('section_id,student_id').in('section_id',ids).eq('student_id',studentId).order('section_id'),scope.map(s=>s.id));
  const sections=scope.filter(s=>enrollments.some(e=>Number(e.section_id)===Number(s.id)));
  if(!sections.length)throw new HttpError(404,'Student is not available in this review workspace.');
  const {data:profile,error}=await admin.from('profiles').select('*').eq('id',studentId).eq('role','student').maybeSingle();
  if(error)throw error;
  if(!profile || (!profile.active && !profile.retired_at))throw new HttpError(404,'Student is not available.');
  const {id,name,student_number}=profile;
  const student={id,name,student_number};
  // Draft metadata is optional on older schemas; '*' avoids requiring that column.
  const quests=await rowsByIds(ids=>admin.from('quests').select('*').in('section_id',ids).order('section_id').order('quest_slot'),sections.map(s=>s.id));
  const attempts=await rowsByIds(ids=>admin.from('submissions').select('id,quest_id,student_id,status,submitted_at,reviewed_at,reviewed_by').in('quest_id',ids).eq('student_id',studentId).order('id',{ascending:false}),quests.map(q=>q.id));
  const latest=new Map(latestAttempts(attempts).map(s=>[Number(s.quest_id),s]));
  return {student,sections,quests:quests.map(q=>({...q,submission:latest.get(Number(q.id))||null}))};
}
