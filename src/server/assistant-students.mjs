import { HttpError } from './http.mjs';
import { latestAttempts, rowsByIds } from './data.mjs';
import { readAssistantQuests } from './assistant-records.mjs';
import { normalizeEntity } from './assistant-entities.mjs';
import { workspaceParameters } from './workspace.mjs';
import { isMissingWorkspaceDependency } from './workspace-compat.mjs';

const schoolEmail=/^[^\s@]+@student\.apc\.edu\.ph$/i;
const parts=value=>normalizeEntity(value).normalize('NFKD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu)||[];
const byId=(a,b)=>String(a.id).localeCompare(String(b.id));
const timed=(query,signal)=>query.abortSignal?query.abortSignal(signal):query;

export function studentIdentifier(question){
  const emails=[...new Set([...question.matchAll(/[\w.!#$%&'*+/=?^_`{|}~-]+@[\w.-]+\.[a-z]{2,}(?![\w-])/gi)].map(match=>match[0].toLowerCase()))];
  const labeled=[...question.matchAll(/\b(?:student\s*(?:id|number|#)|id ng estudyante)\s*(?:([:=#])\s*|(?:is|numbered)\s+)?(?:["“']([^"”']{1,100})["”']|([\p{L}\p{N}_-]{2,100}))/giu)]
    .filter(match=>match[1]||match[2]||/\d/u.test(match[3]||'')).map(match=>match[2]||match[3]);
  const traditional=[...question.matchAll(/(?<![\p{L}\p{N}-])\d{4}-\d{4,8}(?![\p{L}\p{N}-])/gu)].map(match=>match[0]);
  const bareNumber=question.match(/^\s*(\d{4,16})\s*$/u)?.[1];
  const values=[...new Set([...emails,...labeled,...traditional,...(bareNumber?[bareNumber]:[])].map(value=>normalizeEntity(value)))];
  if(values.length>1)return {ambiguous:true,values};
  if(!values.length)return null;
  const [value]=values;
  return {value,values,kind:value.includes('@')?'email':'number'};
}

// Require either an exact name, ordered name tokens, or one edit in one token
// alongside an exact name token. Spelling suggestions always require a click.
function oneEdit(left,right){
  if(left===right)return false;
  if(Math.abs(left.length-right.length)>1)return false;
  if(left.length>right.length)return oneEdit(right,left);
  let first=0;
  while(first<left.length&&left[first]===right[first])first++;
  if(left.length!==right.length)return left.slice(first)===right.slice(first+1);
  if(left.slice(first+1)===right.slice(first+1))return true;
  return left[first]===right[first+1]&&left[first+1]===right[first]&&left.slice(first+2)===right.slice(first+2);
}

function orderedParts(input,official,accept){
  let from=0;
  for(const token of input){
    const index=official.findIndex((part,i)=>i>=from&&accept(token,part));
    if(index<0)return false;
    from=index+1;
  }
  return true;
}

export function matchStudentNames(name,records){
  const input=parts(name);
  if(!input.length)return {matches:[],suggestions:false};
  const candidates=records.map(record=>({record,tokens:parts(record.name)}));
  const partial=candidates.filter(({tokens})=>orderedParts(input,tokens,(a,b)=>a===b));
  const prefix=candidates.filter(({tokens})=>orderedParts(input,tokens,(a,b)=>a===b||a.length>=3&&b.startsWith(a)));
  const matches=partial.length?partial:prefix;
  if(matches.length)return {matches:matches.map(({record})=>record),suggestions:false};
  if(input.length<2)return {matches:[],suggestions:false};
  const similar=candidates.filter(({tokens})=>input.some((token,i)=>token.length>=4&&
    orderedParts(input.map((value,index)=>({value,index})),tokens,({value,index},part)=>index===i?oneEdit(value,part):value===part)));
  return {matches:similar.map(({record})=>record),suggestions:true};
}

async function idsForSchoolEmail(admin,teacherId,email,sections){
  if(!schoolEmail.test(email)||!sections.some(section=>section.owned&&section.teacher_id===teacherId))return [];
  // Reuse the faculty directory RPC. Its data policy hides email for shared
  // classes, so email search cannot discover a shared student's address.
  const allowed=new Set(sections.filter(section=>section.owned&&section.teacher_id===teacherId).map(section=>Number(section.id)));
  const matches=new Set();
  for(let page=1;page<=20;page++){
    const params=new URLSearchParams({access:'owned',search:email,page:String(page)});
    const {p_faculty_id,...filters}=workspaceParameters(teacherId,params,'students');
    const {data,error}=await admin.rpc('faculty_workspace',filters);
    if(error&&isMissingWorkspaceDependency(error))throw new HttpError(503,'School email search requires the faculty directory update. Search by name or student ID.');
    if(error)throw error;
    for(const row of data?.items||[]){
      if(allowed.has(Number(row.section_id))&&row.owned===true&&row.invitationPending===false&&row.email?.toLowerCase()===email)
        matches.add(row.id);
    }
    if(page*(data?.pageSize||25)>=(data?.total||0))return [...matches];
  }
  throw new HttpError(502,'Could not complete the school email search.');
}

export async function findAssistantStudents(admin,teacherId,sections,lookup,{signal=AbortSignal.timeout(8_000)}={}){
  const ids=lookup.id?[lookup.id]:lookup.kind==='email'?await idsForSchoolEmail(admin,teacherId,lookup.value,sections):null;
  if(ids?.length===0||!sections.length)return {matches:[],suggestions:false};
  const memberships=await rowsByIds(batch=>{
    let query=admin.from('section_students').select('section_id,student_id').in('section_id',batch);
    if(ids)query=query.in('student_id',ids);
    return timed(query.order('section_id').order('student_id'),signal);
  },sections.map(section=>section.id));
  const byStudent=new Map();
  const bySection=new Map(sections.map(section=>[Number(section.id),section]));
  for(const row of memberships){
    const section=bySection.get(Number(row.section_id));
    if(!section||(ids&&!ids.includes(row.student_id)))continue;
    const list=byStudent.get(row.student_id)||[];
    list.push(section);
    byStudent.set(row.student_id,list);
  }
  const profiles=await rowsByIds(batch=>timed(admin.from('profiles').select('id,name,student_number').eq('role','student').eq('active',true)
    .in('id',batch).order('id'),signal),[...byStudent.keys()]);
  const records=profiles.filter(row=>byStudent.has(row.id)).map(row=>({...row,sections:byStudent.get(row.id)}));
  const result=ids?{matches:records,suggestions:false}:lookup.kind==='number'?{
    matches:records.filter(row=>row.student_number&&normalizeEntity(row.student_number)===lookup.value),suggestions:false,
  }:matchStudentNames(lookup.value,records);
  result.matches.sort((a,b)=>a.name.localeCompare(b.name)||byId(a,b));
  return result;
}

export async function readAssistantStudentProgress(admin,teacherId,student,{withEmail=false,withActivities=true,signal=AbortSignal.timeout(8_000)}={}){
  const own=student.sections.some(section=>section.owned&&section.teacher_id===teacherId);
  const [quests,emailResult]=await Promise.all([
    withActivities?readAssistantQuests(admin,student.sections,true,{signal}):[],
    own&&withEmail?admin.auth.admin.getUserById(student.id):null,
  ]);
  if(emailResult?.error)throw emailResult.error;
  const account=emailResult?.data?.user;
  const email=account?.id===student.id&&account.email_confirmed_at&&schoolEmail.test(account.email)?account.email:null;
  const attempts=await rowsByIds(batch=>timed(admin.from('submissions').select('id,student_id,quest_id,status')
    .eq('student_id',student.id).in('quest_id',batch).order('id'),signal),quests.map(quest=>quest.id));
  const latest=new Map(latestAttempts(attempts).map(row=>[Number(row.quest_id),row.status]));
  const map={submitted:'pending',verified:'completed',rejected:'returned'};
  const activities=quests.map(quest=>{
    const status=latest.get(Number(quest.id));
    if(status&&!Object.hasOwn(map,status))throw new HttpError(502,'A submission has an unsupported status.');
    return {...quest,status:status?map[status]:'missing'};
  }).sort((a,b)=>Number(a.section_id)-Number(b.section_id)||a.quest_slot-b.quest_slot);
  return {email,activities};
}
