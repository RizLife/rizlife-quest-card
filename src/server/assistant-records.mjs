import {latestAttempts,rowsByIds} from './data.mjs';
import {isMissingRelation} from './workspace-compat.mjs';

export function readAssistantQuests(admin,sections,publishedOnly=false){
  return rowsByIds(batch=>{
    const query=admin.from('quests').select('id,section_id,quest_slot,title,active').in('section_id',batch).order('id');
    return publishedOnly?query.eq('active',true):query;
  },sections.map(section=>section.id));
}

export async function readAssistantActivity(admin,sections,withNames=false){
  const ids=sections.map(section=>section.id);
  const [members,quests]=await Promise.all([
    rowsByIds(batch=>admin.from('section_students').select('section_id,student_id').in('section_id',batch).order('section_id').order('student_id'),ids),
    readAssistantQuests(admin,sections)
  ]);
  const learnerIds=[...new Set(members.map(row=>row.student_id))];
  const attempts=async table=>rowsByIds(batch=>admin.from(table).select('id,student_id,quest_id,status').in('quest_id',batch).order('id'),quests.map(quest=>quest.id));
  const [students,latest]=await Promise.all([
    rowsByIds(batch=>admin.from('profiles').select(withNames?'id,name':'id').eq('role','student').eq('active',true).in('id',batch).order('id'),learnerIds),
    attempts('faculty_latest_attempts').catch(async error=>{if(!isMissingRelation(error))throw error;return latestAttempts(await attempts('submissions'));})
  ]);

  const nameById=new Map(students.map(row=>[row.id,row.name]));
  const classById=new Map(sections.map(section=>[Number(section.id),{section,learners:new Map(),questCount:0,pending:0,approved:0,publishedApproved:0,completed:0}]));
  const questById=new Map(quests.map(quest=>[Number(quest.id),{...quest,pending:0,approved:0}]));
  for(const {section_id,student_id} of members){
    if(nameById.has(student_id))classById.get(Number(section_id))?.learners.set(student_id,{name:nameById.get(student_id),attempted:0,approved:0});
  }
  for(const quest of quests){if(quest.active)classById.get(Number(quest.section_id)).questCount++;}
  for(const attempt of latest){
    const quest=questById.get(Number(attempt.quest_id)),group=classById.get(Number(quest?.section_id));
    const learner=group?.learners.get(attempt.student_id);
    if(!learner)continue;
    if(attempt.status==='submitted'){group.pending++;quest.pending++;}
    if(attempt.status==='verified'){group.approved++;quest.approved++;}
    if(!quest.active)continue;
    learner.attempted++;
    if(attempt.status==='verified'){learner.approved++;group.publishedApproved++;}
  }
  return [...classById.values()].map(group=>{
    group.completed=group.questCount?[...group.learners.values()].filter(learner=>learner.approved===group.questCount).length:0;
    const possible=group.learners.size*group.questCount;
    group.progress=possible?Math.round(100*group.publishedApproved/possible):null;
    return group;
  }).map(group=>({...group,quests:[...questById.values()].filter(quest=>Number(quest.section_id)===Number(group.section.id))}));
}
