import {HttpError} from './http.mjs';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {explicitClasses,matchSections,literalEntity} from './assistant-entities.mjs';

function leaderboardError(error){
  if(error.code==='42501')throw new HttpError(403,'This leaderboard is unavailable for your account.');
  if(error.code==='22023')throw new HttpError(400,'Check the leaderboard filters.');
  if(['42883','42P01','PGRST202','PGRST205'].includes(error.code))throw new HttpError(503,'The Hall of Scholars database update is required.');
  throw error;
}

function sectionNumber(value){
  if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<1)throw new HttpError(400,'Choose a valid class.');
  return Number(value);
}

export async function readLeaderboard(admin,user,params,{facultyRankings=false}={}){
  const scopes=user.role==='student'?['section','overall']:user.role==='teacher'?['owned','shared','combined','overall','catalog']:[];
  const scope=params.get('scope')||scopes[0];
  if(!scopes.includes(scope))throw new HttpError(403,'This leaderboard scope is unavailable for your account.');
  const section=params.get('section'),page=Number(params.get('page')||1),search=(params.get('search')||'').trim();
  const scopedFaculty=facultyRankings&&user.role==='teacher'&&scope!=='catalog';
  if(!Number.isSafeInteger(page)||page<1||page>(scopedFaculty?2147483647:10000)||search.length>100)throw new HttpError(400,'Check the leaderboard filters.');
  if(scopedFaculty){
    const rankingScope=scope==='combined'?'overall':scope;
    const {data,error}=await admin.rpc('faculty_scholar_rankings',{
      p_actor:user.id,p_scope:rankingScope,p_section:rankingScope==='overall'||section===null?null:sectionNumber(section),p_page:page,
    });
    if(!error)return data;
    // Preserve the existing section view while the additive migration is rolling out.
    if(rankingScope==='overall'||!['42883','PGRST202'].includes(error.code))leaderboardError(error);
  }
  const {data,error}=await admin.rpc('scholar_leaderboard',{
    p_actor:user.id,p_scope:scope,p_section:section===null?null:sectionNumber(section),p_page:page,p_search:search,
  });
  if(error)leaderboardError(error);
  return data;
}

export async function leaderboardSettings(admin,user,section,body){
  if(user.role!=='teacher')throw new HttpError(403,'Only class owners can change leaderboard settings.');
  if(body!==undefined&&(typeof body?.visible!=='boolean'||typeof body?.optIn!=='boolean'))throw new HttpError(400,'Choose valid leaderboard settings.');
  const {data,error}=await admin.rpc('scholar_leaderboard_settings',{
    p_actor:user.id,p_section:sectionNumber(section),p_visible:body?.visible??null,p_opt_in:body?.optIn??null,
  });
  if(error)leaderboardError(error);
  return data;
}

const scopeQuestion='Would you like the leaderboard for a specific section or for all sections?';
const rankingRequest=/\b(?:leaderboards?|rankings?|hall of scholars|(?:top(?: \d+)?|leading|ranked) (?:students?|scholars?)|who is leading)\b/i;
const allSections=/\b(?:(?:all|every) (?:sections?|classes?|students?)|everyone|overall|across (?:sections|classes)|lahat)\b|^(?:all|all of them)[.! ]*$/i;
const specificSection=/\b(?:(?:a |one |specific |single |this |current |that )?(?:section|class)|seksyon|klase)\b/i;
const currentSection=/\b(?:this|current|open) (?:section|class)\b/i;
const typedSection=text=>text.match(/(?:^|\b(?:for|in|of) )((?:section|class)\s+(?!please\b|rankings?\b|leaderboards?\b)[\p{L}\p{N}_-]+)[.!? ]*$/iu)?.[1];
const nextPage=/^(?:(?:show|give me) )?(?:the )?(?:next(?: page)?|more(?: rankings| students)?)[.!? ]*$/i;
const reply=answer=>({answer,cards:[],context:null});
const rankingUnavailable={
  hidden:'Section rankings are private. The class owner must enable student rankings to display this leaderboard.',
  'not-participating':'This section is not eligible for Overall. Institutional approval, owner opt-in, and visible student rankings are required.',
  'no-cohort':'Overall needs at least two eligible sections in the same recorded term with identical published assignments.',
  'no-section':'No eligible sections are available. An active enrollment, class ownership, or explicit review access is needed.',
};

// Separate, actor-bound context keeps a scope reply out of the model planner.
function rankingContext(value,actor,key,decode=false){
  if(decode){
    if(typeof value!=='string'||value.length>2400||!/^hall\.[\w-]+\.[\w-]+$/.test(value))return null;
    const [,payload,signature]=value.split('.');
    const expected=createHmac('sha256',key).update('hall:'+payload).digest();
    const actual=Buffer.from(signature,'base64url');
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
    try{const data=JSON.parse(Buffer.from(payload,'base64url').toString());return data.actor===actor&&data.until>Date.now()?data:null;}
    catch{return null;}
  }
  const payload=Buffer.from(JSON.stringify({...value,actor,until:Date.now()+20*60_000})).toString('base64url');
  return `hall.${payload}.${createHmac('sha256',key).update('hall:'+payload).digest('base64url')}`;
}

export async function facultyLeaderboardAnswer(admin,teacher,body,{contextKey=process.env.SUPABASE_SECRET_KEY}={}){
  const question=typeof body?.question==='string'?body.question.trim():'';
  if(!question||question.length>500||body.resultPage)return null;
  const hasContext=typeof body.context==='string'&&body.context.startsWith('hall.');
  if(!rankingRequest.test(question)&&!hasContext)return null;
  if(teacher?.role!=='teacher'||teacher.active===false)throw new HttpError(403,'Ask Rizal is available to active faculty only.');
  if(!contextKey)return reply('Leaderboard conversations are unavailable. The server administrator must configure the assistant context signing key.');
  const previous=rankingContext(body.context,teacher.id,contextKey,true);
  const remember=(answer,data,cards=[])=>({answer,cards,context:rankingContext(data,teacher.id,contextKey)});
  const askScope=()=>remember(scopeQuestion,{stage:'scope',question,sectionId:currentSection.test(question)?body.page?.sectionId:null},[
    {kind:'choices',entity:'leaderboard scope',options:[{id:0,label:'A specific section'},{id:1,label:'All sections'}]},
  ]);
  if(!previous&&hasContext&&!rankingRequest.test(question))return reply('That leaderboard conversation expired. Ask for the leaderboard again so you can choose its scope.');
  if(/^(?:cancel|stop|never mind|nevermind)[.! ]*$/i.test(question))return reply('Leaderboard request cancelled.');
  try{
    if(previous?.stage==='results'){
      if(nextPage.test(question)||body.choice===0)return await display(previous.scope,previous.section,previous.nextPage);
    }
    // A new ranking question resolves its own wording, never a stale section.
    const pending=!rankingRequest.test(question)&&previous?.stage!=='results'?previous:null;
    const request=pending||{stage:'scope',question,sectionId:null};
    const all=(allSections.test(question)&&!/\bnot (?:all|every|everyone|overall)\b/i.test(question))||(pending?.stage==='scope'&&body.choice===1);
    const section=specificSection.test(question)||/^(?:specific|a specific one|one)[.! ]*$/i.test(question)||(pending?.stage==='scope'&&body.choice===0);
    const named=explicitClasses(question,[]);
    if(all&&(section||named.length)&&/\bor\b/i.test(question))return askScope();
    if(pending&&/^(?:yes|okay|ok|sure)[.! ]*$/i.test(question))return remember(scopeQuestion,pending);
    // "All students in IT242" is section-scoped; an unqualified "all students"
    // or "everyone" goes straight to the authorized Overall reader.
    if(all&&!named.length&&!section&&!/\b(?:in|from)\b/i.test(question))return await display('overall');
    const catalog=await readLeaderboard(admin,teacher,new URLSearchParams({scope:'catalog'}));
    if(!Array.isArray(catalog?.sections))return reply('The section directory is unavailable. Try again when Hall of Scholars records are available.');
    if(!catalog.sections.length)return reply(rankingUnavailable['no-section']);
    // An explicit new name takes precedence over the name in the original request.
    let names=explicitClasses(question,catalog.sections);
    const exact=matchSections(question.replace(/[.!?]+$/,''),catalog.sections);
    if(!names.length&&exact.length)names=[question.replace(/[.!?]+$/,'')];
    const typed=typedSection(question);
    if(!names.length&&typed)names=[typed];
    if(!names.length&&section&&pending){
      names=explicitClasses(pending.question,catalog.sections);
      const original=typedSection(pending.question);
      if(!names.length&&original)names=[original];
    }
    const pageId=currentSection.test(question)?body.page?.sectionId:section?pending?.sectionId:null;
    let matches=names.length===1?matchSections(names[0],catalog.sections):[];
    if(!names.length&&pageId)matches=catalog.sections.filter(item=>Number(item.id)===Number(pageId));
    if(matches.length>1){
      const faculty=matches.filter(item=>item.teacher_name&&literalEntity(question,item.teacher_name));
      if(faculty.length)matches=faculty;
    }
    if(names.length>1||matches.length>1)return remember('More than one section matches. Which full section name and faculty member do you mean?',{...request,stage:'section'});
    if(matches.length===1){
      const selected=matches[0];
      return await display(selected.owned?'owned':'shared',selected.id);
    }
    if(names.length||pageId)return remember('I could not find that section among your accessible classes. Check its full name; shared sections require explicit review access.',{...request,stage:'section',question:'',sectionId:null});
    if(section||(!all&&pending?.stage==='section'))return remember('Which section would you like? Please give its full section name.',{...request,stage:'section'});
    if(all)return await display('overall');
    // A new unrelated request can still go to the regular assistant.
    return rankingRequest.test(question)?askScope():null;
  }catch(error){
    if(error.status===403)return reply('This leaderboard is unavailable for your account. You need ownership of the section or explicit review access to display it.');
    if(error.status===503)return reply('The Hall of Scholars database update is required. Ask the administrator to apply the leaderboard migrations before displaying rankings.');
    if(error.status===400)return reply('That section or ranking page is unavailable. Ask for the leaderboard again and choose an accessible section or all sections.');
    return reply('Current Hall of Scholars records could not be retrieved. Please try again when the database connection is available.');
  }

  async function display(scope,section,page=1){
    const params=new URLSearchParams({scope,page:String(page)});
    if(section!=null)params.set('section',String(section));
    const board=await readLeaderboard(admin,teacher,params,{facultyRankings:true});
    if(board?.reason)return reply(rankingUnavailable[board.reason]||'This leaderboard is unavailable. Ask the class owner to check its eligibility and visibility settings.');
    if(board?.rankingVersion!==2)return reply('The completion-time leaderboard update is required. Ask the administrator to apply scholar-ranking-completion-migration.sql to display current rankings.');
    if(!Array.isArray(board.rows)||!Number.isSafeInteger(board.total)||board.total<0||!Number.isSafeInteger(board.pageSize)||board.pageSize<1||
      board.rows.some(row=>typeof row.name!=='string'||!Number.isSafeInteger(row.points)||row.points<0||
        (row.rank!==null&&(!Number.isSafeInteger(row.rank)||row.rank<1))))return reply('The leaderboard records are incomplete. The administrator needs to check the Hall of Scholars ranking data.');
    const title=scope==='overall'?'All eligible sections you can access':board.section?.name||'Selected section';
    if(!board.rows.length)return reply(board.total?'There are no more students on this page. Ask for the leaderboard again to refresh it.':`${title}: no eligible students are currently available to rank.`);
    const start=(page-1)*board.pageSize+1,end=start+board.rows.length-1;
    const lines=board.rows.map(row=>`${row.rank===null?'Unranked':`#${row.rank}`} — ${row.name} — ${row.points} ${row.points===1?'point':'points'}`);
    const answer=`Hall of Scholars — ${title}\n\n${lines.join('\n')}\n\nShowing ${start}–${end} of ${board.total}. One point per latest verified published quest; earlier completion of qualifying submissions breaks equal-point ties. Identical completion times share a rank.${board.rows.some(row=>row.rank===null)?' Students without published quests remain unranked.':''}`;
    const more=end<board.total;
    return remember(answer+(more?' Say “next” for more rankings.':''),{stage:'results',scope,section,nextPage:page+1},
      more?[{kind:'choices',entity:'ranking page',options:[{id:0,label:'Next page'}]}]:[]);
  }
}
