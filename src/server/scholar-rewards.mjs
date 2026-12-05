import {HttpError,parseJsonBody,sendJson} from './http.mjs';
import {randomBytes} from 'node:crypto';
import {publicCertificateVerificationEnabled,signPublicVerificationToken} from './public-certificate-verification.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validSection=value=>Number.isSafeInteger(Number(value))&&Number(value)>0;
const limits=new Map();
const missingSchema=new Set(['42883','42P01','PGRST202','PGRST205']);
const frameArtwork=['bronze','silver','gold','emerald','royal','conqueror'];
const badgeIcons=['book','compass','edit','monument','trophy'];

export async function studentRewardStatus(admin,student){
  const {data,error}=await admin.rpc('scholar_student_refresh',{p_actor:student.id});
  if(error&&!missingSchema.has(error.code))throw error;
  return error?null:data;
}

function catalogChanges(body){
  const {action}=body||{};
  const text=(key,max)=>typeof body[key]==='string'&&body[key].trim().length>0&&body[key].trim().length<=max;
  const integer=(key,min,max)=>Number.isInteger(body[key])&&body[key]>=min&&body[key]<=max;
  const boolean=key=>typeof body[key]==='boolean';
  if(action==='template'){
    if(text('heading',70)&&text('award_title',80)&&text('course_title',120)&&text('achievement',160)&&
      ['ivory','parchment','white'].includes(body.palette))return body;
  }else if(action==='template-status'){
    if(integer('id',1,2147483647)&&boolean('available'))return body;
  }else if(['frame','badge'].includes(action)&&text('name',80)&&text('description',200)&&integer('position',0,999)&&boolean('visible')&&boolean('available')){
    if(action==='frame'&&frameArtwork.includes(body.id)&&frameArtwork.includes(body.artwork))return body;
    if(action==='badge'&&['first','explorer','reformist','scholar','laureate'].includes(body.id)&&badgeIcons.includes(body.icon)&&
      integer('minimum_verified',1,24)&&integer('minimum_percent',0,100))return body;
  }
  throw new HttpError(400,'Check the reward settings and supported values.');
}

export async function studentAwardsAnswer(admin,student,question){
  if(typeof question!=='string'||!question.trim()||question.length>500)throw new HttpError(400,'Enter a question up to 500 characters.');
  if(!/\b(frame|frames|reward|rewards|badge|badges|quest|quests|progress|eligible|eligibility|certificate|certificates|issuance|download|qr|verified)\b/i.test(question))
    return 'I can help with your verified quests, reward frames, and RizLife certificates. Try asking what you have equipped or whether you qualify for a certificate.';
  const data=await rewardRpc(admin,'scholar_student_rewards',{p_actor:student.id,p_action:'inspect',p_frame:null});
  const progress=data.progress.slice(0,8).map(row=>`${row.section}: ${row.verified} of ${row.assigned} published quests verified.`).join(' ');
  const equipped=data.frames.find(item=>item.id===data.equipped)?.name;
  const next=data.frames.filter(item=>item.available!==false&&!item.unlocked).sort((a,b)=>a.milestone-b.milestone)[0];
  if(/\b(certificate|certificates|eligible|eligibility|qr|issuance|download)\b/i.test(question)){
    const issued=data.certificates.filter(item=>!item.revoked);
    const awaiting=data.progress.filter(item=>item.verified===24&&item.finalized&&
      !issued.some(cert=>cert.sectionId===item.sectionId&&cert.term===item.term));
    const messages=[];
    if(issued.length)messages.push(`Your issued certificates are available in Scholar rewards → My certificates. ${issued.slice(0,4).map(item=>item.section).join(', ')}.`);
    if(awaiting.length)messages.push(`${awaiting.map(item=>item.section).join(', ')}: eligible and awaiting faculty issuance.`);
    if(data.certificates.some(item=>item.revoked))messages.push('My certificates shows any revoked records.');
    if(!messages.length)messages.push('A certificate requires all 24 finalized required quests to be verified and the class owner to issue it.');
    if(/\bqr\b/i.test(question))messages.push('The QR on your PDF opens its verification link. Public verification applies only to certificates with approved public disclosure. Faculty verification is available otherwise.');
    return [...messages,progress].filter(Boolean).join(' ');
  }
  const requirements=data.frames.map(item=>`${item.name}: ${item.milestone} verified quests${item.available===false?' (paused)':''}`).join('; ');
  return [progress||'There are no eligible classes on your account.',equipped?`You have ${equipped} equipped.`:'You do not have a frame equipped.',
    next?`Your next available frame is ${next.name} at ${next.milestone} verified quests in one eligible class.`:'',
    /\b(requirements?|how|unlock|milestones?)\b/i.test(question)&&requirements?`Frame milestones: ${requirements}.`:''].filter(Boolean).join(' ');
}

export async function rewardRpc(admin,name,args){
  const {data,error}=await admin.rpc(name,args);
  if(!error)return data;
  if(missingSchema.has(error.code))throw new HttpError(503,'The Scholar Rewards database update is required.');
  if(error.code==='42501')throw new HttpError(403,error.message);
  if(error.code==='23505')throw new HttpError(409,'An active certificate already exists or this certificate was already revoked. Refresh the workspace.');
  if(['22023','22P02','23502','23514'].includes(error.code))throw new HttpError(400,error.code==='22023'?error.message:'Check the award details.');
  throw error;
}

export async function attachRankedFrames(admin,user,board){
  const rows=[...(board?.rows||[]),...(board?.podium||[]),board?.personal].filter(Boolean);
  const ids=[...new Set(rows.map(row=>row.self?user.id:row.student_id).filter(id=>uuid.test(id)))].slice(0,128);
  if(!ids.length)return board;
  const {data,error}=await admin.rpc('scholar_frame_map',{p_actor:user.id,p_ids:ids});
  if(error)return board;
  for(const row of rows){
    const frame=data?.frames?.[row.self?user.id:row.student_id];
    row.frameId=frame?.id||null;
    row.frameArtwork=frame?.artwork||null;
  }
  if(Array.isArray(data?.badges))board.badges=data.badges;
  return board;
}

export async function facultyAwardsAnswer(admin,teacher,body){
  const question=body?.question;
  if(typeof question!=='string'||question.length>500||
    !/\b(certificate(?:s| of completion)?|frames?|rizlife conqueror|milestones?|equipped)\b/i.test(question))return null;
  let answer='Students earn frames from verified quests in a single eligible class. They equip unlocked frames in Scholar rewards. In Leaderboard → Certificates, finalize the 24 required quests for a class with an academic term, then select eligible students and confirm issuance. Only the class owner can issue or revoke.';
  if(validSection(body.page?.sectionId)&&typeof body.page?.studentId==='string'&&uuid.test(body.page.studentId)&&
    /\b(this student|equipped|progress|status)\b/i.test(question)){
    const result=await rewardRpc(admin,'scholar_certificate_workspace',{p_actor:teacher.id,p_action:'student-progress',
      p_input:{section:body.page.sectionId,student:body.page.studentId}});
    answer=result?`${result.name} in ${result.section}: ${result.verified}/${result.assigned} quests verified; ${result.frame||'no equipped frame'}; certificate ${result.issued?'issued':result.eligible?'awaiting faculty issuance':'not yet eligible'}.`:
      'That student is unavailable in the selected class.';
  }else if(/\b(public|publish|qr|verification link)\b/i.test(question)){
    answer=publicCertificateVerificationEnabled()?
      'In Certificates → Issuance history, the class owner can approve the display name for public verification. Download the PDF again to get its public QR. You can withdraw public access from the same record; the faculty verification link remains available.':
      'Public certificate verification is disabled. Faculty can verify an issuance from Certificates → Issuance history.';
  }else if(/\bhow many|\bcount\b/i.test(question)&&/\b(eligible|awaiting|qualified)\b/i.test(question)){
    const section=body.page?.sectionId;
    if(!validSection(section))answer='Open a specific class in Certificates, then ask how many students are awaiting issuance.';
    else{
      const counts=await rewardRpc(admin,'scholar_certificate_workspace',{p_actor:teacher.id,p_action:'counts',p_input:{section}});
      answer=counts.finalized?`${counts.section}: ${counts.eligible} awaiting issuance.`:`${counts.section} must have its 24 required quests finalized before students can qualify.`;
    }
  }else if(/\b(frame|milestone|unlock)\b/i.test(question)){
    const frames=await rewardRpc(admin,'scholar_certificate_workspace',{p_actor:teacher.id,p_action:'rules',p_input:{}});
    answer+=' Current thresholds: '+frames.map(frame=>frame.name+' — '+(frame.milestone?frame.milestone+' verified quests':'approved enrollment')).join('; ')+'.';
  }
  return {answer,cards:[],context:null};
}

export async function scholarRewardsRequest({req,res,url,path,admin,requireUser,config}){
  if(path==='/api/student/rewards/help'&&req.method==='POST'){
    const user=await requireUser(req,'student');
    const body=await parseJsonBody(req,2048);
    return sendJson(res,200,{answer:await studentAwardsAnswer(admin,user,body?.question)});
  }
  if(path==='/api/teacher/rewards-catalog'&&['GET','POST'].includes(req.method)){
    const user=await requireUser(req,'teacher');
    const body=req.method==='POST'?catalogChanges(await parseJsonBody(req,4096)):{action:'read'};
    return sendJson(res,200,await rewardRpc(admin,'scholar_catalog_manage',{p_actor:user.id,p_action:body.action,p_data:body}));
  }
  if(path==='/api/student/rewards'&&['GET','PATCH'].includes(req.method)){
    const user=await requireUser(req,'student');
    const body=req.method==='PATCH'?await parseJsonBody(req,2048):{action:'read'};
    if(!['read','equip','claim'].includes(body.action)||body.frame!=null&&!/^[a-z][a-z0-9-]{0,31}$/.test(body.frame))
      throw new HttpError(400,'Choose a valid reward.');
    return sendJson(res,200,await rewardRpc(admin,'scholar_student_rewards',{p_actor:user.id,p_action:body.action,p_frame:body.frame??null}));
  }
  const faculty=path==='/api/teacher/certificates';
  const document=path.match(/^\/api\/certificates\/([0-9a-f-]{36})(\/verify)?$/i);
  if(!faculty&&!document)return;
  const verify=Boolean(document?.[2]);
  if(faculty||verify?!['GET','POST'].includes(req.method):req.method!=='GET')throw new HttpError(405,'Method unavailable.');
  const user=await requireUser(req,faculty||verify?'teacher':undefined);
  const run=(action,input)=>rewardRpc(admin,'scholar_certificate_workspace',{p_actor:user.id,p_action:action,p_input:input});
  let action,input;
  if(document){
    if(!uuid.test(document[1]))throw new HttpError(404,'Certificate unavailable.');
    action=verify?'verify':'document';
    input={id:document[1]};
    if(verify&&req.method==='POST'){
      const {recipient}=await parseJsonBody(req,2048);
      if(typeof recipient!=='string'||!recipient.trim()||recipient.length>300)throw new HttpError(400,'Enter the name printed on the certificate.');
      input.recipient=recipient.normalize('NFC');
    }
  }else if(req.method==='GET'){
    action=url.searchParams.has('student')?'preview':'list';
    input={section:url.searchParams.get('section'),page:Number(url.searchParams.get('page')||1),search:url.searchParams.get('search')||''};
    input.panel=url.searchParams.get('access')==='shared'&&!input.section?'directory':url.searchParams.get('view')==='history'?'history':'recipients';
    if(input.section!==null&&!validSection(input.section)||!Number.isInteger(input.page)||input.page<1||input.page>1000||input.search.length>100)
      throw new HttpError(400,'Check the class and search filters.');
    if(action==='preview'){
      input.student=url.searchParams.get('student');
      if(!validSection(input.section)||!uuid.test(input.student))throw new HttpError(400,'Choose a student in your class.');
      input.template=url.searchParams.get('template');
      if(input.template!==null&&!/^[1-9]\d{0,8}$/.test(input.template))throw new HttpError(400,'Choose a valid template version.');
    }
  }else{
    input=await parseJsonBody(req,16000);
    action=input.action;
    const sectionAction=['finalize','settings','attestation'].includes(action);
    if(sectionAction&&(!validSection(input.section)||action!=='finalize'&&typeof input.enabled!=='boolean')||
      action==='issue'&&(!Array.isArray(input.recipients)||input.recipients.length<1||input.recipients.length>50||
        input.recipients.some(item=>!item||!validSection(item.section)||!uuid.test(item.student)))||
      action==='revoke'&&(!uuid.test(input.id)||typeof input.reason!=='string'||input.reason.trim().length<3||input.reason.length>280)||
      ['publish','withdraw'].includes(action)&&!uuid.test(input.id)||
      !sectionAction&&!['issue','revoke','publish','withdraw'].includes(action))throw new HttpError(400,'Check the certificate details.');
    if(action==='publish'){
      if(!publicCertificateVerificationEnabled())throw new HttpError(403,'Public verification has not been enabled.');
      if(typeof input.displayName!=='string'||input.displayName.length>200||
        !/^[\p{L}\p{M}][\p{L}\p{M} .’'\-]*$/u.test(input.displayName.trim()))
        throw new HttpError(400,'Enter the institution-approved display name using letters and name punctuation only.');
      input={id:input.id,displayName:input.displayName.trim().normalize('NFC'),publicToken:randomBytes(32).toString('hex')};
    }
    if(action==='issue'){
      const origin=new URL(process.env.FACULTY_PORTAL_URL||config.appUrl);
      if(origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['localhost','127.0.0.1'].includes(origin.hostname)))
        throw new HttpError(503,'Configure a secure Faculty Portal verification URL.');
      input.verificationOrigin=origin.origin;
    }
  }
  if(['preview','document','verify'].includes(action)){
    const now=Date.now();
    for(const [id,entry] of limits)if(entry.until<=now)limits.delete(id);
    const count=limits.get(user.id)||{until:now+60000,requests:0};
    if(++count.requests>30)throw new HttpError(429,'Please wait before opening another certificate.');
    limits.set(user.id,count);
  }
  const data=await run(action,input);
  if(data===null)throw new HttpError(404,'Certificate unavailable.');
  if(action!=='preview'&&action!=='document')return sendJson(res,200,action==='list'?{...data,publicVerificationEnabled:publicCertificateVerificationEnabled()}:data);
  const {certificatePdf}=await import('./certificate-pdf.mjs');
  const verification=data.id?new URL(data.public_token&&publicCertificateVerificationEnabled()?'/verify-certificate#'+signPublicVerificationToken(data.public_token):
    '/leaderboard/verify?certificate='+data.id,data.verification_origin).href:null;
  const pdf=await certificatePdf(data,verification);
  const disposition=url.searchParams.get('download')==='1'&&data.id?'attachment':'inline';
  res.writeHead(200,{'content-type':'application/pdf','content-disposition':disposition+'; filename="rizlife-certificate.pdf"',
    'cache-control':'private, no-store','x-content-type-options':'nosniff'});
  return res.end(pdf);
}
