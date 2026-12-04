import {HttpError} from './http.mjs';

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

export async function facultyLeaderboardAnswer(admin,teacher,body){
  const question=body?.question;
  if(typeof question!=='string'||question.length>500||!(/\b(leaderboard|hall of scholars|scholar (?:rank|level)|medallions?|xp|achievement titles?)\b/i.test(question)))return null;
  const intro='The Hall of Scholars counts the latest verified attempt once per published quest. Equal scores share a rank and scholar titles follow completion. Overall requires institutional approval, owner opt-in, and identical assignments in the same term.';
  const page=body.page;
  if(!page?.sectionId||!/\b(top|standing|leading|rankings?|how many)\b/i.test(question))return {answer:intro,cards:[],context:null};
  const scope=['owned','shared','combined','overall'].includes(page.rankingScope)?page.rankingScope:page.scope==='shared'?'shared':'owned';
  const board=await readLeaderboard(admin,teacher,new URLSearchParams({scope,section:String(page.sectionId)}));
  if(board.reason)return {answer:`${intro} A ranked comparison is unavailable for the selected scope.`,cards:[],context:null};
  const leaders=board.podium.slice(0,5).map(row=>`#${row.rank} ${row.name} (${row.verified}/${row.assigned} verified)`).join(', ');
  return {answer:leaders?`${board.section.name} · ${board.total} ranked. Leading entries: ${leaders}.`:'No students in this scope have a verified quest yet.',cards:[],context:null};
}
