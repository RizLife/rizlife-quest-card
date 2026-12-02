import {HttpError} from './http.mjs';
import {compatibleFacultyWorkspace,isMissingWorkspaceDependency} from './workspace-compat.mjs';

export function workspaceParameters(teacherId,params,mode='summary') {
  const section=params.get('sectionId'), owner=params.get('owner'),faculty=params.get('facultyId');
  const page=Number(params.get('page')||1);
  if (section && section!=='all' && (!/^\d+$/.test(section)||Number(section)<1||!Number.isSafeInteger(Number(section)))) throw new HttpError(400,'Choose a valid section.');
  if(owner && owner!=='all' && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(owner)) throw new HttpError(400,'Choose a valid faculty member.');
  if(faculty&&faculty!=='all'&&!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(faculty))throw new HttpError(400,'Choose a valid assigned faculty member.');
  for(const key of ['from','through']) if(params.get(key) && (!/^\d{4}-\d{2}-\d{2}$/.test(params.get(key)) || Number.isNaN(Date.parse(params.get(key))))) throw new HttpError(400,'Choose valid dates.');
  if(!Number.isSafeInteger(page)||page<1||page>100000) throw new HttpError(400,'Choose a valid page.');
  const access=params.get('access')||'all', term=params.get('term');
  if(!['all','owned','shared'].includes(access)||(term&&term.length>100)||(params.get('search')||'').length>200) throw new HttpError(400,'Invalid workspace filters.');
  if(faculty&&faculty!=='all'&&access!=='shared')throw new HttpError(400,'Assigned faculty selection is available in Shared sections.');
  return {p_faculty_id:!faculty||faculty==='all'?null:faculty.toLowerCase(),p_actor:teacherId,p_mode:mode,p_section:!section||section==='all'?null:Number(section),p_access:access,p_term:!term||term==='all'?null:term==='__unassigned'?'':term,
    p_page:page,p_search:(params.get('search')||'').trim(),p_status:params.get('status')||'all',p_owner:!owner||owner==='all'?null:owner,
    p_from:params.get('from')||null,p_through:params.get('through')||null,p_sort:params.get('sort')||(mode==='students'?'name':'oldest')};
}
export async function facultyWorkspace(admin,teacherId,params,mode='summary') {
  const {p_faculty_id,...parameters}=workspaceParameters(teacherId,params,mode);
  // Existing RPC versions do not aggregate by owner. Reuse the proven scoped
  // reader rather than introduce a required migration or send an unknown argument.
  if(p_faculty_id)return compatibleFacultyWorkspace(admin,{...parameters,p_faculty_id});
  const {data,error}=await admin.rpc('faculty_workspace',parameters);
  if(error?.code==='42501') throw new HttpError(403,'You do not have access to this faculty workspace.');
  if(['22023','22007','22008'].includes(error?.code)) throw new HttpError(400,'Check your workspace filters and date range.');
  if(isMissingWorkspaceDependency(error)) return compatibleFacultyWorkspace(admin,parameters);
  if(error) throw error;
  return data;
}
