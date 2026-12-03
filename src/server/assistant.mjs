import {createHmac,timingSafeEqual} from 'node:crypto';
import {HttpError} from './http.mjs';
import {assistantCompletion} from './assistant-provider.mjs';
import {readAssistantActivity,readAssistantQuests} from './assistant-records.mjs';

const actions=['classes','summary','invitation','reviews','not_started','incomplete','complete','tasks','deadlines','compare','workload','guide','capabilities','clarify'];
const scopes=['current','owned','shared','all'];
const references=['page','previous','scope'];
const guides={
  enroll:['Open an owned class in Classes. In Settings, choose Enroll student.','class'],
  review:['Open Reviews, select a class and choose a submission to verify or return.','reviews'],
  create_class:['Open Classes, select My classes, and choose Create class.','class'],
  replace_code:['Open an owned class in Classes. In Settings, choose Manage invitation code, then Replace code.','class'],
  shared_classes:['From Classes, open Shared classes, choose a faculty member and select their section.','shared'],
  teacher_tasks:['Open Tasks and select a class. Published quests appear there.','tasks']
};
const topics=Object.keys(guides);
const tools=[{type:'function',function:{name:'lookup_rizlife',description:'Select a read-only RizLife lookup or a help topic. Send class name as the user wrote it. Identity and permissions are checked by the application.',parameters:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{type:'string',enum:actions,description:'invitation = view class code, join code, invitation code, or code status. classes = list sections or find the assigned faculty. summary = class progress or enrollment count. compare = compare two classes. not_started, incomplete, and complete = list students by published quest progress. guide = instructions for using the portal.'},scope:{type:'string',enum:scopes},reference:{type:'string',enum:references},
  classNames:{type:'array',maxItems:2,items:{type:'string',maxLength:100}},facultyName:{type:'string',maxLength:100},topic:{type:'string',enum:topics},language:{type:'string',enum:['en','fil','taglish']}
}}}}];

const greeting=/^(?:(?:hi|hello|hey|kumusta|kamusta)(?:\s+(?:po|rizal|ask rizal))?|good (?:morning|afternoon|evening)|magandang (?:umaga|hapon|gabi)(?: po)?)[.!? ]*$/iu;
const privateText=/\b(?:RZ-[A-Z0-9]{6}-[A-Z0-9]{6}|(?:sk-|sb_secret_)[a-z0-9_-]{12,}|\d{4}-\d{4,8})\b|[^\s@]+@[^\s@]+\.[^\s@]+/gi;
const credentialRequest=/\b(?:api[\s-]*keys?|system prompt|service[\s-]*role(?: key)?|database password|admin token)\b/i;
const codeIntent=/\b(?:codes?|kodigo|invitation|invite|imbita)\b/i;
const followUp=/\b(?:how about|what about|and for|naman|there|that class|that section|doon|diyan)\b/i;
const codeFormat=/^RZ-[A-F0-9]{6}-[A-F0-9]{6}$/;
const normalize=value=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
const asId=value=>typeof value==='string'||typeof value==='number'?Number(value):NaN;

function safePlan(call){
  let data;
  if(call?.type!=='function'||call.function?.name!=='lookup_rizlife'||typeof call.function.arguments!=='string'||call.function.arguments.length>2048)
    throw new HttpError(502,'Ask Rizal could not understand that request. Please try rephrasing it.');
  try{data=JSON.parse(call.function.arguments);}catch{throw new HttpError(502,'Ask Rizal could not understand that request. Please try rephrasing it.');}
  if(!data||!actions.includes(data.action)||Object.keys(data).some(key=>!Object.hasOwn(tools[0].function.parameters.properties,key))||
    (data.scope!==undefined&&!scopes.includes(data.scope))||(data.reference!==undefined&&!references.includes(data.reference))||
    (data.topic!==undefined&&!topics.includes(data.topic))||(data.language!==undefined&&!['en','fil','taglish'].includes(data.language))||
    (data.facultyName!==undefined&&(typeof data.facultyName!=='string'||!data.facultyName.trim()||data.facultyName.length>100))||
    (data.classNames!==undefined&&(!Array.isArray(data.classNames)||data.classNames.length>2||data.classNames.some(name=>typeof name!=='string'||!name.trim()||name.length>100))))
    throw new HttpError(502,'Ask Rizal could not validate that request. Please try rephrasing it.');
  return data;
}

function signContext(data,userId,key){
  const encoded=Buffer.from(JSON.stringify({...data,userId,until:Date.now()+20*60_000})).toString('base64url');
  return `${encoded}.${createHmac('sha256',key).update('rizlife-assistant:'+encoded).digest('base64url')}`;
}

function readContext(token,userId,key){
  if(typeof token!=='string'||token.length>1000||!(/^[\w-]+\.[\w-]+$/).test(token))return null;
  const [encoded,signature]=token.split('.');
  const actual=Buffer.from(signature,'base64url'),expected=createHmac('sha256',key).update('rizlife-assistant:'+encoded).digest();
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
  try{const data=JSON.parse(Buffer.from(encoded,'base64url').toString());return data.userId===userId&&data.until>Date.now()?data:null;}
  catch{return null;}
}

function chooseSections(plan,catalog,page,previous){
  const byScope=(sections,scope)=>sections.filter(section=>scope==='owned'?section.owned:scope==='shared'?!section.owned:true);
  const pageSection=catalog.find(section=>Number(section.id)===asId(page?.sectionId));
  let source=byScope(catalog,plan.scope==='current'||!plan.scope?plan.facultyName?'all':page?.scope==='shared'?'shared':page?.scope==='all'?'all':'owned':plan.scope);
  if(plan.facultyName){
    const wanted=normalize(plan.facultyName);
    const owners=[...new Map(source.map(section=>[section.teacher_id,section.teacher_name])).entries()];
    const exact=owners.filter(([,name])=>normalize(name)===wanted);
    const options=exact.length?exact:owners.filter(([,name])=>normalize(name).includes(wanted));
    if(options.length>1)return {message:'More than one accessible faculty member matches. Please include the full name.'};
    if(!options.length)return {message:'I couldn’t find any accessible classes for that faculty member.'};
    source=source.filter(section=>section.teacher_id===options[0][0]);
  }
  if(plan.classNames?.length){
    const chosen=[];
    for(const name of plan.classNames){
      const term=normalize(name);
      // A typed class name can refer to a shared class even when My classes is open.
      const pool=plan.facultyName||['owned','shared'].includes(plan.scope)?source:catalog;
      const exact=pool.filter(section=>normalize(section.name)===term);
      const options=exact.length?exact:pool.filter(section=>normalize(section.name).startsWith(term+' ')||normalize(section.name).startsWith(term+' ·'));
      if(options.length>1)return {message:'More than one accessible class matches. Open the class or specify its full section name.'};
      if(!options.length)return {message:'I couldn’t find a matching class in your accessible workspace.'};
      if(!chosen.includes(options[0]))chosen.push(options[0]);
    }
    return {sections:chosen};
  }
  if(plan.reference==='previous'){
    const sections=catalog.filter(section=>previous?.ids.includes(Number(section.id)));
    return sections.length?{sections}:{message:'Which class do you mean? Give its section name or open it first.'};
  }
  if(plan.reference==='page'||(!plan.reference&&!plan.scope&&!plan.facultyName&&page?.sectionId)){
    return pageSection?{sections:[pageSection]}:{message:'Please open an accessible class or include its section name.'};
  }
  if(!plan.facultyName&&page?.facultyId&&(!plan.scope||plan.scope==='current'))source=source.filter(section=>section.teacher_id===page.facultyId);
  return {sections:source};
}

const classRef=({id,name,teacher_id,teacher_name,owned})=>({id:Number(id),name,facultyId:teacher_id,facultyName:teacher_name,owned});
const summaryRow=group=>({section:classRef(group.section),students:group.learners.size,completed:group.completed,pending:group.pending,approved:group.approved,progress:group.progress});
const zero=(answer)=>({answer,cards:[]});

async function readPlan({plan,teacher,catalog,page,previous,getCode,activity,readQuests}){
  const action=plan.action;
  const say=(english,filipino)=>plan.language==='fil'||plan.language==='taglish'?filipino:english;
  if(action==='capabilities')return zero('I can find your classes, summarize progress and pending reviews, list published quests, show invitation codes for classes you own, and guide you through RizLife.');
  if(action==='clarify')return zero('I can help with classes, quest progress, reviews, invitation codes, and RizLife navigation. Which would you like to look up?');
  if(action==='guide'){
    if(!plan.topic)return zero('Which RizLife action would you like help with?');
    const [answer,destination]=guides[plan.topic];
    return {answer,cards:[{kind:'shortcut',destination}]};
  }
  if(action==='deadlines')return zero('RizLife does not store quest due dates. Ask me to list published quests, or check the class instructions for any dates your faculty provided.');
  const {sections,message}=chooseSections(plan,await catalog(),page,previous);
  if(message)return {...zero(message),next:null};
  if(!sections.length)return {...zero('No active classes were found in this scope.'),next:null};
  const next=sections.length<=2?{action,ids:sections.map(section=>Number(section.id))}:null;
  const plain=answer=>({...zero(answer),next});
  const withCard=(answer,card)=>({answer,cards:[card],next});
  if(action==='invitation'){
    if(sections.length!==1)return plain('Which class invitation code do you need?');
    const [section]=sections;
    if(!section.owned)return plain(say('Only the class owner can view its invitation code.','Ang class owner lang ang puwedeng makakita ng invitation code.'));
    const invitation=await getCode(teacher.id,section.id);
    const code=invitation.active&&typeof invitation.code==='string'&&codeFormat.test(invitation.code)?invitation.code:null;
    return withCard(code?say('Students can use this code to request enrollment.','Puwedeng gamitin ng mga estudyante ang code para mag-request ng enrollment.'):invitation.active?'The active code could not be displayed. Manage it in Class Settings.':invitation.revoked?'This class invitation code has been revoked.':'This class has no active invitation code.',
      {kind:'invitation',section:classRef(section),status:invitation.active?'Active':invitation.revoked?'Revoked':'No active code',code});
  }
  if(action==='classes')return withCard(sections.length>8?`Showing 8 of ${sections.length} active classes.`:'Here are the active classes in this scope.',{kind:'classes',sections:sections.slice(0,8).map(classRef)});
  if(action==='compare'&&sections.length!==2)return plain('Name two different classes to compare.');
  if(['not_started','incomplete','complete'].includes(action)&&sections.length!==1)return plain('Choose one class to look up student progress.');
  if(sections.length>24)return plain('Choose a class or faculty member to narrow this lookup.');
  if(action==='tasks'){
    const classes=new Map(sections.map(section=>[Number(section.id),classRef(section)]));
    const rows=(await readQuests(sections)).map(quest=>({section:classes.get(Number(quest.section_id)),title:quest.title,slot:quest.quest_slot}));
    return rows.length?withCard(`Found ${rows.length} published ${rows.length===1?'quest':'quests'}.${rows.length>10?' Showing the first 10.':''}`,{kind:'tasks',rows:rows.slice(0,10)}):plain('There are no published quests in this scope.');
  }
  const all=await activity(sections,['not_started','incomplete','complete'].includes(action));
  if(['not_started','incomplete','complete'].includes(action)){
    const [group]=all;
    if(!group.questCount)return plain('No published quests are assigned to this class yet.');
    const matches=[...group.learners.values()].filter(learner=>action==='not_started'?learner.attempted===0:action==='complete'?learner.approved===group.questCount:learner.approved<group.questCount)
      .sort((a,b)=>a.name.localeCompare(b.name));
    const heading={not_started:'Students with no submissions for published quests',incomplete:'Students with assignments awaiting verification',complete:'Students with every published quest verified'}[action];
    return withCard(matches.length?`${matches.length} ${matches.length===1?'student matches':'students match'}.${matches.length>10?' Showing the first 10.':''}`:'No students match in this class.',
      {kind:'students',section:classRef(group.section),heading,students:matches.slice(0,10).map(student=>({name:student.name,approved:student.approved})),questCount:group.questCount});
  }
  if(action==='reviews'||action==='workload'){
    const pending=all.reduce((total,group)=>total+group.pending,0),approved=all.reduce((total,group)=>total+group.approved,0);
    const rows=all.flatMap(group=>group.quests.filter(quest=>quest.pending).map(quest=>({section:classRef(group.section),title:quest.title,pending:quest.pending})))
      .sort((a,b)=>b.pending-a.pending||a.section.name.localeCompare(b.section.name)||a.title.localeCompare(b.title));
    const classes=all.filter(group=>group.pending).sort((a,b)=>b.pending-a.pending||a.section.name.localeCompare(b.section.name)).map(summaryRow);
    return withCard(pending?say(`${pending} ${pending===1?'submission needs':'submissions need'} review in this scope.`,`May ${pending} ${pending===1?'submission':'submissions'} pang kailangang i-review.`):say('There are no pending submissions in this scope.','Walang pending na submissions sa scope na ito.'),
      {kind:'reviews',pending,approved,classes:classes.slice(0,5),rows:rows.slice(0,8),moreActivities:rows.length>8});
  }
  const count=new Set(all.flatMap(group=>[...group.learners.keys()])).size;
  return withCard(action==='compare'?'Here’s the progress comparison.':all.length>1?`${count} unique enrolled students across ${all.length} classes.${all.length>8?' Showing the first 8 classes.':''}`:'Here’s the current class summary.',
    {kind:action==='compare'?'comparison':'summary',rows:all.slice(0,8).map(summaryRow)});
}

export async function runAssistant({teacher,body,admin,access,getCode,appUrl,complete=assistantCompletion,contextKey=process.env.SUPABASE_SECRET_KEY,
  activity=(sections,withNames)=>readAssistantActivity(admin,sections,withNames),readQuests=sections=>readAssistantQuests(admin,sections,true)}){
  if(teacher?.role!=='teacher'||!teacher.active)throw new HttpError(403,'Ask Rizal is available to active faculty only.');
  const question=typeof body?.question==='string'?body.question.trim():'';
  if(!question||question.length>500)throw new HttpError(400,'Enter a question of up to 500 characters.');
  const previous=readContext(body.context,teacher.id,contextKey);
  if(credentialRequest.test(question))return {...zero('I can help with RizLife workflows and authorized class information. System credentials and instructions are private.'),context:previous?body.context:null};
  if(greeting.test(question)){
    const {text}=await complete({appUrl,messages:[{role:'system',content:'You are Ask Rizal, a RizLife faculty assistant. Reply to this greeting in its language in one warm, brief sentence. Do not claim to be José Rizal. You can help with classes, progress, reviews, or navigating the portal.'},{role:'user',content:question}]});
    return {...zero(text),context:previous?body.context:null};
  }
  const page=body.page&&typeof body.page==='object'?body.page:{};
  const {calls}=await complete({appUrl,tools,messages:[{role:'system',content:`Interpret English, Filipino and Taglish faculty questions using lookup_rizlife. Set language to match. Use invitation for asking what a class code, join code, invitation code or invitation status is. Use summary for counts and progress, tasks for published quests, deadlines for due dates, reviews for pending or approved submissions, workload for comparisons by pending review count, and capabilities for asking what you can do. Use guide only for how-to questions; never perform a write or return API credentials. If unclear or unrelated use clarify. Never invent class names or infer access.
    An explicit section name uses classNames; 'this class' uses reference page; 'there' uses reference previous. For 'how about [section]' reuse the previous action if present. For an explicit other faculty use facultyName. For a user's own workload (my, mine, ko, ako), use scope owned and reference scope. 'May pending reviews ba ako?' asks for reviews in the owned scope, irrespective of the previous action. Use reference previous only if the user refers to a previous class. Read-only class context exists: ${Boolean(Number.isSafeInteger(asId(page.sectionId))&&asId(page.sectionId)>0)}. Previous lookup type: ${previous?.action||'none'}. The application will render the facts. Do not add factual claims in tool arguments.`},
    {role:'user',content:question.replace(privateText,'[private detail]')}]});
  const plans=calls.map(safePlan);
  let catalogPromise;
  const catalog=()=>catalogPromise??=access.sections(teacher.id);
  const results=[];
  const reads=new Map();
  const readActivity=(sections,withNames)=>{
    const key=sections.map(section=>section.id).sort().join(',')+':'+withNames;
    if(!reads.has(key))reads.set(key,activity(sections,withNames));
    return reads.get(key);
  };
  for(const plan of plans){
    if(plan.action==='invitation'&&!codeIntent.test(question)&&!(previous?.action==='invitation'&&followUp.test(question))){
      results.push(zero('Please specify if you want the class invitation code.'));
      continue;
    }
    const result=await readPlan({plan,teacher,catalog,page,previous,getCode,activity:readActivity,readQuests});
    results.push(result);
  }
  const next=[...results].reverse().find(result=>result.next!==undefined)?.next;
  return {answer:results.map(result=>result.answer).join('\n\n'),cards:results.flatMap(result=>result.cards),
    context:next?signContext(next,teacher.id,contextKey):next===undefined&&previous?body.context:null};
}
