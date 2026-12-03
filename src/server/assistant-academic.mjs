import { createHash } from 'node:crypto';
import { HttpError } from './http.mjs';
import { latestAttempts, rowsByIds } from './data.mjs';
import { literalEntity, matchNamedRecords, normalizeEntity } from './assistant-entities.mjs';
import { matchStudentNames } from './assistant-students.mjs';
import { isMissingRelation } from './workspace-compat.mjs';

export const statuses = {
  missing: 'Not submitted', submitted: 'Submitted', pending: 'Pending review',
  completed: 'Verified', returned: 'Returned for revision', incomplete: 'Not yet verified',
};
const outputs = ['list', 'count', 'percentage', 'compare'];
const activitySchema = {type:'string', maxLength:100, description:'Activity verbatim, or an empty string if the teacher referred to an unspecified task.'};
export const academicSchema = {
  type:'object', additionalProperties:false, properties:{
    output:{type:'string', enum:outputs},
    filters:{type:'array', minItems:1, maxItems:3, items:{
      type:'object', additionalProperties:false, required:['activity','status'],
      properties:{activity:activitySchema, status:{type:'string', enum:Object.keys(statuses)}},
    }},
    minimumMissing:{type:'integer', minimum:1, maximum:24},
    dateFrom:{type:'string', description:'Earliest latest-attempt submission date, YYYY-MM-DD, in Asia/Manila. Only explicitly written dates.'},
    dateThrough:{type:'string', description:'Last included latest-attempt submission date, YYYY-MM-DD, in Asia/Manila. Only explicitly written dates.'},
    changeClass:{type:'boolean',description:'Ask for a different class when the user wants to switch classes but does not name one.'},
    reuse:{type:'boolean', description:'Reuse the previous student query only for a genuine follow-up such as “Who are they?”'},
  },
};

export function validAcademic(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { output, filters, minimumMissing, reuse,dateFrom,dateThrough,changeClass } = value;
  return Object.keys(value).every(key=>Object.hasOwn(academicSchema.properties,key)) &&
    (output===undefined || outputs.includes(output)) &&
    (reuse===undefined || typeof reuse==='boolean') &&
    (changeClass===undefined || typeof changeClass==='boolean') &&
    [dateFrom,dateThrough].every(date=>date===undefined||validDate(date)) &&
    (!dateFrom||!dateThrough||dateFrom<=dateThrough) &&
    (minimumMissing===undefined || Number.isInteger(minimumMissing)&&minimumMissing>=1&&minimumMissing<=24) &&
    (filters===undefined || Array.isArray(filters)&&filters.length>=1&&filters.length<=3&&filters.every(filter=>
      filter && Object.keys(filter).length===2 && typeof filter.activity==='string' &&
      (filter.activity===''||filter.activity.trim()) && filter.activity.length<=100 && Object.hasOwn(statuses,filter.status))) &&
    Boolean(filters || minimumMissing || reuse);
}

function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
}

export const activityNumber = value => normalizeEntity(value).match(/^(?:task|quest|activity|assignment|gawain)\s*#?\s*(\d{1,2})$/u)?.[1];
export function bareActivity(question) {
  const value = question.trim().replace(/[.!?]+$/u,'').replace(/^(?:what about|how about|and for|paano naman ang|paano naman sa)\s+/iu,'');
  return activityNumber(value) ? value : null;
}
export function resolveAcademicActivity(name, quests) {
  const slot = activityNumber(name);
  return slot ? quests.filter(quest=>Number(quest.quest_slot)===Number(slot)) : matchNamedRecords(name,quests,quest=>quest.title);
}
export function filtersAreExplicit(query, question) {
  const words=['','one|isa','two|dalawa','three|tatlo','four|apat','five|lima','six|anim',
    'seven|pito','eight|walo','nine|siyam','ten|sampu'];
  return (query.filters||[]).every(filter=>filter.activity===''||literalEntity(question,filter.activity)) &&
    [query.dateFrom,query.dateThrough].every(date=>!date||literalEntity(question,date)) &&
    (!query.minimumMissing || new RegExp(`\\b(?:${query.minimumMissing}|${words[query.minimumMissing]||'(?!)'})\\b`,'iu').test(question));
}

const pendingStatus = {submitted:'pending',verified:'completed',rejected:'returned'};
const matchesStatus = (actual, requested) => requested==='submitted' ? actual!=='missing'
  : requested==='incomplete' ? actual!=='completed' : actual===requested;
const scoped = (query, signal) => query.abortSignal ? query.abortSignal(signal) : query;
const label = (actual, limit) => limit ? `${actual} missing` : statuses[actual];

// Count from enrollment so students without attempts remain eligible. Only page
// IDs and status labels leave this function; names are fetched separately.
export async function readAcademicQuery(admin, section, quests, query, {after='', limit=5, signal=AbortSignal.timeout(8_000)}={}) {
  const members = await rowsByIds(batch=>scoped(admin.from('section_students').select('student_id')
    .in('section_id',batch).order('student_id'),signal),[section.id]);
  const active = await rowsByIds(batch=>scoped(admin.from('profiles').select(query.studentName?'id,name':'id').eq('role','student')
    .eq('active',true).in('id',batch).order('id'),signal),[...new Set(members.map(row=>row.student_id))]);
  const matched=query.studentName?matchStudentNames(query.studentName,active):null;
  const eligible=query.studentId?active.filter(row=>row.id===query.studentId):matched?matched.matches:active;
  if((query.studentName||query.studentId)&&(eligible.length!==1||matched?.suggestions))return {studentIssue:eligible.length?'ambiguous':'missing'};
  const ids = [...new Set(eligible.map(row=>row.id))].sort();
  const questIds = quests.map(quest=>quest.id);
  const dateFiltered=Boolean(query.dateFrom||query.dateThrough);
  const from=query.dateFrom?Date.parse(query.dateFrom+'T00:00:00+08:00'):-Infinity;
  const until=query.dateThrough?Date.parse(query.dateThrough+'T00:00:00+08:00')+86_400_000:Infinity;
  const attempts = table => rowsByIds(batch=>scoped(admin.from(table).select(dateFiltered?'id,student_id,quest_id,status,submitted_at':'id,student_id,quest_id,status')
    .in('quest_id',questIds).in('student_id',batch).order('id'),signal),ids);
  const latest = await attempts('faculty_latest_attempts').catch(async error=>{
    if (!isMissingRelation(error)) throw error;
    return latestAttempts(await attempts('submissions'));
  });
  const byPair = new Map();
  const dated = new Set();
  for (const row of latest) {
    if (!Object.hasOwn(pendingStatus,row.status)) throw new HttpError(502,'A submission has an unsupported status.');
    const key=`${row.student_id}:${row.quest_id}`;
    byPair.set(key,pendingStatus[row.status]);
    if(dateFiltered){
      const submitted=Date.parse(row.submitted_at);
      if(!Number.isFinite(submitted))throw new HttpError(502,'A submission is missing a valid date.');
      if(submitted>=from&&submitted<until)dated.add(key);
    }
  }
  const statusFor = (id, questId)=>byPair.get(`${id}:${questId}`)||'missing';
  const breakdown = quests.map(quest=>{
    const counts = {missing:0,pending:0,completed:0,returned:0};
    for (const id of ids) if(!dateFiltered||dated.has(`${id}:${quest.id}`)) counts[statusFor(id,quest.id)]++;
    return {id:Number(quest.id),slot:quest.quest_slot,title:quest.title,...counts,submitted:counts.pending+counts.completed+counts.returned};
  });
  const isMatch = (actual, condition) => matchesStatus(actual,condition.status);
  let total=0, remaining=0;
  const visible=[];
  const membership=createHash('sha256').update(JSON.stringify([ids.length,breakdown]));
  for (const id of ids) {
    const actual = query.filters.map(filter=>statusFor(id,filter.questId));
    if (!query.filters.every((condition,index)=>isMatch(actual[index],condition)&&(!dateFiltered||dated.has(`${id}:${condition.questId}`)))) continue;
    const missing = query.minimumMissing ? quests.reduce((n,quest)=>n+Number(statusFor(id,quest.id)==='missing'),0) : 0;
    if (query.minimumMissing && missing<query.minimumMissing) continue;
    total++;
    membership.update(JSON.stringify([id,actual,missing]));
    if (id<=after) continue;
    remaining++;
    if (visible.length<limit) visible.push({id,status:query.minimumMissing?label(missing,true):actual.map(status=>label(status,false)).join(' · ')});
  }
  const people = await rowsByIds(batch=>scoped(admin.from('profiles').select('id,name').eq('role','student')
    .eq('active',true).in('id',batch).order('id'),signal),visible.map(row=>row.id));
  const names = new Map(people.map(row=>[row.id,row.name]));
  return {
    enrolled:ids.length, total, breakdown, membership:membership.digest('base64url'),
    rows:visible.filter(row=>names.has(row.id)).map(row=>({name:names.get(row.id),status:row.status})),
    after:remaining>visible.length&&visible.length ? visible.at(-1).id : null,
  };
}
