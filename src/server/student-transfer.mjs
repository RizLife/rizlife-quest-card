import {HttpError,parseJsonBody,sendJson} from './http.mjs';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function transferRpc(admin,name,args){
  const {data,error}=await admin.rpc(name,args);
  if(!error)return data;
  if(['PGRST202','PGRST205','42883','42P01','42703'].includes(error.code))
    throw new HttpError(503,'Edit section requires the student section transfer database update. Ask your administrator to apply it.');
  if(error.code==='42501')throw new HttpError(403,error.message);
  if(error.code==='22023')throw new HttpError(400,error.message);
  if(error.code==='23505')throw new HttpError(409,'This student is already enrolled or has another current class. Refresh the list.');
  if(error.code==='40001')throw new HttpError(409,error.message);
  if(['40P01','55P03'].includes(error.code))throw new HttpError(409,'Enrollment is being updated. Please try saving again.');
  throw new HttpError(503,'The section change could not be confirmed. Retry with the same selection or refresh the student list.');
}

export async function studentTransferRequest({req,res,url,admin,requireUser}){
  const match=url.pathname.match(/^\/api\/teacher\/sections\/(\d+)\/students\/([^/]+)\/transfer$/);
  if(!match)return false;
  const teacher=await requireUser(req,'teacher');
  const section=Number(match[1]),student=match[2];
  if(!Number.isSafeInteger(section)||section<1||!uuid.test(student))throw new HttpError(400,'Choose a valid student and section.');
  const args={p_actor:teacher.id,p_source:section,p_student:student};
  if(req.method==='GET'){
    sendJson(res,200,await transferRpc(admin,'student_section_transfer_options',args),{'cache-control':'private, no-store'});
    return true;
  }
  if(req.method!=='POST')throw new HttpError(405,'Unsupported section transfer action.');
  if(process.env.ENROLLMENT_WRITES_ENABLED==='false')throw new HttpError(503,'Enrollment changes are temporarily paused.');
  const body=await parseJsonBody(req,2048);
  if(!Number.isSafeInteger(body?.sectionId)||body.sectionId<1||body.sectionId===section||!uuid.test(body.requestKey||'')||
    typeof(body.reason??'')!=='string'||(body.reason||'').length>500)throw new HttpError(400,'Choose a different section and a valid transfer request.');
  if(body.cardVersion!==undefined&&!/^[a-f0-9]{32}$/.test(body.cardVersion))throw new HttpError(400,'Reload the destination section before saving.');
  const result=await transferRpc(admin,'student_section_transfer',{...args,p_target:body.sectionId,p_key:body.requestKey,p_reason:body.reason||'',p_expected_card:body.cardVersion||null});
  sendJson(res,200,result,{'cache-control':'private, no-store'});
  return true;
}
