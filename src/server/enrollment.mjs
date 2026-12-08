import {createHash,randomUUID} from 'node:crypto';
import {HttpError,parseJsonBody,sendJson} from './http.mjs';
import {parseMasterlist} from './masterlist.mjs';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isCurrentClass(section, now=Date.now()) {
  const end=section?.academic_terms?.ends_at;
  return Boolean(section?.active && !section.archived_at && (!end || Date.parse(end)+7*86_400_000>now));
}

export async function readStudentClassSections(admin,ids) {
  const active=columns=>admin.from('sections').select(columns).in('id',ids).eq('active',true).order('name');
  const result=await active('id,name,teacher_id,active,academic_term,archived_at,academic_terms(ends_at)');
  if(['42703','42P01','PGRST200'].includes(result.error?.code))return active('id,name,teacher_id,active');
  return result;
}

function currentMemberships(admin) {
  return admin.from('section_students').select('sections!inner(active,archived_at,academic_terms(ends_at))')
    .eq('sections.active',true).is('sections.archived_at',null);
}

async function decideEnrollment(admin,args) {
  if(args.p_decision==='approved'&&process.env.ENROLLMENT_WRITES_ENABLED!=='false'){
    const {data:requests,error}=await admin.from('pending_student_requests').select('student_id')
      .eq('section_id',args.p_section).eq('status','pending').in('id',args.p_ids);
    if(error)throw error;
    const students=[...new Set(requests.map(request=>request.student_id))];
    for(let i=0;i<students.length;i+=75){
      const {data,error}=await currentMemberships(admin).in('student_id',students.slice(i,i+75)).neq('section_id',args.p_section);
      if(error)throw error;
      if(data.some(row=>isCurrentClass(row.sections)))throw new HttpError(409,'A selected student already has a current class.');
    }
  }
  return enrollmentRpc(admin,'enrollment_decide',args);
}
export async function enrollmentRpc(admin,name,args){
  if(process.env.ENROLLMENT_WRITES_ENABLED==='false'&&['enrollment_import','enrollment_decide','enrollment_join','enrollment_remove'].includes(name))
    throw new HttpError(503,'Enrollment changes are temporarily paused. Existing classes remain available.');
  const {data,error}=await admin.rpc(name,args);
  if(error){
    if(['PGRST202','42883','42P01'].includes(error.code))throw new HttpError(503,'Intelligent enrollment requires the pending database migration.');
    const status={42501:403,22023:400,40001:409,23505:409,'40P01':409}[error.code];
    if(status)throw new HttpError(status,error.code==='40P01'?'Another enrollment update is in progress. Please retry.':error.message);
    throw error;
  }
  return data;
}
export async function enrollmentRequest({req,res,url,admin,requireUser,requireOwnedSection}){
  const match=url.pathname.match(/^\/api\/teacher\/sections\/(\d+)\/(enrollment|masterlist)(?:\/(preview|confirm|decisions))?$/);
  if(!match)return false;
  const teacher=await requireUser(req,'teacher'),section=await requireOwnedSection(teacher.id,match[1]);
  const base={p_actor:teacher.id,p_section:section.id},kind=match[2],action=match[3];
  if(req.method==='GET'&&!action){
    const page=Number(url.searchParams.get('page')||1),size=Number(url.searchParams.get('size')||50);
    if(!Number.isSafeInteger(page)||page<1||page>100000||!Number.isInteger(size)||size<1||size>100)throw new HttpError(400,'Invalid page.');
    const result=await enrollmentRpc(admin,'enrollment_workspace',{...base,p_kind:kind==='masterlist'?'masterlist':'requests',p_offset:(page-1)*size,p_limit:size,p_search:url.searchParams.get('search')||''});
    sendJson(res,200,{...result,page,size});return true;
  }
  if(req.method==='POST'&&kind==='masterlist'&&['preview','confirm'].includes(action)){
    const body=await parseJsonBody(req,2_850_000),parsed=await parseMasterlist(body.file,body.options);
    if(action==='preview'){
      // Count existing/new records in one bounded indexed lookup. The import itself
      // is reparsed on confirmation so client-supplied eligibility is never trusted.
      const {existing,revision}=await enrollmentRpc(admin,'enrollment_preview_counts',{...base,p_emails:parsed.records.map(r=>r.email)});
      const {records,...preview}=parsed;
      const page=Math.max(1,Math.min(50,Number(body.page)||1));
      sendJson(res,200,{...preview,rows:preview.rows.slice((page-1)*100,page*100),page,previewTotal:preview.rows.length,revision,existing,newRecords:records.length-existing});return true;
    }
    if(parsed.needsSelection||!parsed.records.length)throw new HttpError(400,'Select the worksheet, email column and section, then preview valid records.');
    if(!uuid.test(body.requestKey||'')||!Number.isSafeInteger(body.revision)||body.digest!==parsed.digest)throw new HttpError(400,'Preview this import again before confirming.');
    const result=await enrollmentRpc(admin,'enrollment_import',{...base,p_rows:parsed.records,p_revision:body.revision,p_key:body.requestKey,p_digest:parsed.digest});
    sendJson(res,200,result);return true;
  }
  if(req.method==='POST'&&kind==='enrollment'&&action==='decisions'){
    const body=await parseJsonBody(req,50_000);
    if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>500||body.ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(body.ids).size!==body.ids.length||
      !['approved','rejected'].includes(body.decision)||!Number.isSafeInteger(body.revision)||!uuid.test(body.requestKey||'')||typeof(body.reason??'')!=='string')throw new HttpError(400,'Invalid enrollment decision.');
    const result=await decideEnrollment(admin,{...base,p_ids:body.ids,p_decision:body.decision,p_revision:body.revision,p_key:body.requestKey,p_reason:body.reason||''});
    sendJson(res,200,result);return true;
  }
  throw new HttpError(405,'Unsupported enrollment action.');
}
export async function requestAdditionalClass(admin,user,code){
  const normalized=String(code||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^RZ[A-F0-9]{12}$/.test(normalized))throw new HttpError(400,'Enter a valid class invitation code.');
  const args={p_student:user.id,p_code_hash:createHash('sha256').update(normalized).digest('hex')};
  if(process.env.ENROLLMENT_WRITES_ENABLED==='false')return enrollmentRpc(admin,'enrollment_join',args);
  const {data,error}=await currentMemberships(admin).eq('student_id',user.id);
  if(error)throw error;
  if(data.some(row=>isCurrentClass(row.sections)))throw new HttpError(409,'You already have a current class. Contact your teacher if you need to transfer.');
  return enrollmentRpc(admin,'enrollment_join',args);
}
export async function legacyEnrollmentDecision(admin,user,section,id,body){
  if(body.requestKey!==undefined&&!uuid.test(body.requestKey)||body.revision!==undefined&&(!Number.isSafeInteger(body.revision)||body.revision<0)||typeof(body.reason??'')!=='string'||(body.reason||'').length>500)throw new HttpError(400,'Invalid enrollment decision.');
  const page=await enrollmentRpc(admin,'enrollment_workspace',{p_actor:user.id,p_section:section.id,p_kind:'requests',p_offset:0,p_limit:1,p_search:''});
  return decideEnrollment(admin,{p_actor:user.id,p_section:section.id,p_ids:[id],p_decision:body.decision,p_revision:body.revision??page.revision,p_key:body.requestKey||randomUUID(),p_reason:body.reason||''});
}
