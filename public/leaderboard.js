const scholarTitles=[
  {label:'The Apprentice',short:'Apprentice',at:0,icon:'book'},
  {label:'The Young Scholar',short:'Scholar',at:20,icon:'checkCircle'},
  {label:'The Explorer',short:'Explorer',at:40,icon:'compass'},
  {label:'The Reformist',short:'Reformist',at:60,icon:'edit'},
  {label:'The Nationalist',short:'Nationalist',at:80,icon:'monument'},
  {label:'The RizLife Laureate',short:'Laureate',at:100,icon:'trophy'},
];
const scholarMilestones=[
  ['First Achievement','Verify your first quest.',null,'book'],
  ["Explorer’s Seal",'Verify 40% of your eligible quests.',40,'compass'],
  ["Reformist’s Medal",'Verify 60% of your eligible quests.',60,'edit'],
  ["Scholar’s Laurel",'Verify 80% of your eligible quests.',80,'monument'],
  ["Laureate’s Crown",'Verify every eligible quest.',100,'trophy'],
];
const scholarIcons={
  book:'<path d="M12 6v14M3 4c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2z"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="m15 9-2 4-4 2 2-4z"/>',
  monument:'<path d="m3 9 9-5 9 5H3Zm0 12h18M6 10v8m6-8v8m6-8v8"/>',
  chart:'<path d="M5 19V9m7 10V5m7 14v-7"/>',
  medal:'<circle cx="12" cy="15" r="6"/><path d="m8 10-4-7h5l3 6m4 1 4-7h-5l-3 6m0 4v4"/>',
  certificate:'<path d="M7 3h10l3 3v15H4V3h3Zm10 0v4h3M8 11h8m-8 4h5"/>',
};
function scholarSymbol(name){return scholarIcons[name]?`<svg viewBox="0 0 24 24" aria-hidden="true">${scholarIcons[name]}</svg>`:icons[name]||icons.trophy;}
function scholarProgress(row){
  const assigned=row?.assigned||0,verified=row?.verified||0;
  const percent=assigned?Math.floor(verified*100/assigned):0;
  const index=scholarTitles.findLastIndex(t=>t.at<=percent),next=scholarTitles[index+1];
  return {assigned,verified,percent,index,title:scholarTitles[index],next,remaining:next?Math.ceil(next.at*assigned/100)-verified:0};
}

let hallRequest=null,hallPage=null,hallCatalog=null;
const hallAchievementMemory=new Map();
function leaveLeaderboard(){hallRequest?.abort();hallRequest=null;hallPage=null;globalThis.leaveCertificateWorkspace?.();globalThis.leaveRewardsManagement?.();}
function resetLeaderboard(){
  leaveLeaderboard();hallCatalog=null;hallAchievementMemory.clear();
}

function hallLink(scope,section=null,faculty=null,search='',page=1){
  const params=new URLSearchParams({scope});
  if(section)params.set('section',section);
  if(faculty)params.set('faculty',faculty);
  if(search)params.set('search',search);
  if(page>1)params.set('page',page);
  return '#leaderboard?'+params;
}

function hallLocation(){
  const params=new URLSearchParams(appRoute.hash.split('?')[1]),student=state.user.role==='student';
  const options=student?['section','overall']:['owned','shared','overall'];
  const requested=params.get('scope');
  const scope=!student&&requested==='combined'?'overall':options.includes(requested)?requested:options[0];
  const overall=!student&&scope==='overall';
  const section=overall?null:params.get('section'),faculty=scope==='shared'?params.get('faculty'):null,page=Number(params.get('page'))||1;
  return {student,scope,section,faculty,page,search:student?(params.get('search')||'').slice(0,100):''};
}

function hallScopeLabel(scope){return ({section:'My section',owned:'My classes',shared:'Shared classes',combined:'All my classes',overall:'Overall RizLife'})[scope];}
function hallNavigation(view){
  const {scope,student,section}=view;
  if(!student)return portalScopeTabs('Leaderboard scope',scope,[
    ['owned','My classes','book'],['shared','Shared classes','people'],['overall','Overall','trophy']
  ].map(([key,label,icon])=>[key,label,scholarSymbol(icon),hallLink(key)]));
  return `<nav class="hall-tabs" aria-label="Leaderboard scope">${['section','overall'].map(target=>`<a class="button secondary" href="${escapeHtml(hallLink(target,section))}" ${target===scope?'aria-current="page"':''}>${hallScopeLabel(target)}</a>`).join('')}</nav>`;
}

function hallPrimaryNavigation(active,student=false){
  const context=new URLSearchParams(location.search);
  for(const key of ['workspace','view','certificate','catalog','page','search'])context.delete(key);
  const destination=view=>{
    const params=new URLSearchParams(context);
    if(view!=='rankings')params.set('workspace',view);
    return '#leaderboard'+(params.size?'?'+params:'');
  };
  const views=[['rankings','Rankings',icons.trophy],
    ['certificates',student?'My Certificates':'Certificates',scholarSymbol('certificate')],
    [student?'frames':'rewards',student?'Profile Frames':'Rewards',scholarSymbol('medal')]];
  return `<nav class="hall-workspace-nav" aria-label="Hall of Scholars views">${views.map(([id,label,icon])=>
    `<a href="${escapeHtml(destination(id))}"${id===active?' aria-current="page"':''}><span aria-hidden="true">${icon}</span>${label}</a>`
  ).join('')}</nav>`;
}

function hallWorkspaceHeader(student){
  return `<header class="teacher-page-header hall-page-header"><div><h1>The Hall of Scholars</h1>
    <p>${student?'Celebrate your achievements and continue your journey.':'Recognize student achievement and manage academic awards.'}</p></div>
    ${student?'':`<div class="teacher-header-action teacher-header-tools">${notificationBell()}</div>`}</header>`;
}

function hallStudentWorkspace(active,content){
  shell(`<div class="journey-page hall-student hall-shell">${hallWorkspaceHeader(true)}
    ${hallPrimaryNavigation(active,true)}<div class="hall-content">${content}</div></div>`);
}

function hallFacultyWorkspace(active,content){
  shell(`<div class="teacher-page class-flow hall-faculty hall-shell scholar-award-page">${hallWorkspaceHeader(false)}
    ${hallPrimaryNavigation(active)}<div class="hall-content">${content}</div></div>`);
}

function hallLoading(label='Loading scholar rankings'){return `<div class="hall-list" role="status" aria-label="${escapeHtml(label)}" aria-busy="true">${Array.from({length:4},()=>'<div class="hall-skeleton"><i class="skeleton"></i><i class="skeleton"></i><i class="skeleton"></i></div>').join('')}</div>`;}

function hallDirectory(view,classes){
  if(view.scope==='shared'&&!view.faculty){
    const faculty=new Map();
    for(const item of classes.filter(item=>!item.owned)){
      const teacher=faculty.get(item.teacher_id)||{id:item.teacher_id,name:item.teacher_name,sections:0};
      teacher.sections++;
      faculty.set(teacher.id,teacher);
    }
    if(!faculty.size)return emptyState('No shared classes','Sections appear here when another faculty member grants you access.',icons.people);
    return `<div class="class-faculty-list">${[...faculty.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(teacher=>hallDirectoryRow(hallLink('shared',null,teacher.id),teacher.name,escapeHtml(initials(teacher.name)),`${teacher.sections} shared ${teacher.sections===1?'section':'sections'}`)).join('')}</div>`;
  }
  const visible=classes.filter(item=>view.scope==='shared'?item.teacher_id===view.faculty&&!item.owned:item.owned);
  if(!visible.length)return emptyState('No eligible classes',view.scope==='shared'?'This teacher has no sections shared with you.':'Your assigned sections will appear here.',icons.trophy);
  return `<div class="class-faculty-list">${visible.map(item=>hallDirectoryRow(hallLink(view.scope,item.id,view.faculty),item.name,scholarSymbol('book'),`${formatCount(item.eligible)} ${item.eligible===1?'student':'students'} · ${formatCount(item.verified)} verified ${item.verified===1?'quest':'quests'}`,item.completion===null?'No published quests':`${item.completion}% average`)).join('')}</div>`;
}

function hallDirectoryRow(url,name,icon,detail,completion=''){
  return portalClassRow({href:url,name,icon,detail,aside:escapeHtml(completion)});
}

function hallPersonal(row,section){
  if(!row)return '';
  const p=scholarProgress(row),key=`${state.user.id}:${section.id}`;
  const milestones=p.index*2+Number(p.verified>0);
  const old=hallAchievementMemory.get(key);
  const animate=hallPage?.view.scope==='section'&&old!==undefined&&milestones>old;
  const unlocked=animate?(p.index>Math.floor(old/2)?p.title.label:'First Achievement'):'';
  if(hallPage?.view.scope==='section')hallAchievementMemory.set(key,Math.max(milestones,old??0));
  const coursePercent=Math.floor(p.verified*100/24);
  return `<section class="hall-personal${animate?' hall-unlocked':''}" aria-labelledby="hall-personal-title"><header><div class="hall-medal">${scholarSymbol(p.title.icon)}</div><div><p>Level ${p.index+1} · ${escapeHtml(section?.name||'My section')}</p><h2 id="hall-personal-title">${p.title.label}</h2></div></header>
    <dl><div><dt>Standing in this view</dt><dd>${row.rank?`#${row.rank}`:'Unranked'}</dd></div><div><dt>Course quests verified</dt><dd>${p.verified}/24</dd></div><div><dt>Course completion</dt><dd>${coursePercent}%</dd></div></dl>
    <div class="hall-next"><progress aria-label="Course completion" max="24" value="${p.verified}">${coursePercent}%</progress>
      <p>${p.assigned?`${p.assigned} of 24 quests published · ${p.percent}% of published quests verified.`:'No quests have been published for your section yet.'}</p>
      ${p.assigned?`<p>${p.next?`Verify ${p.remaining} more ${p.remaining===1?'quest':'quests'} to reach ${p.next.label}.`:'Highest scholar title reached for the published quest set.'}</p>`:''}</div>
    <ol class="hall-levels" aria-label="Scholar title progression">${scholarTitles.map((item,index)=>`<li class="${index<=p.index?'reached':''}" ${index===p.index?'aria-current="step"':''}><span class="hall-medal">${scholarSymbol(item.icon)}</span><b>${item.short}</b><small>${item.at}% of published quests</small></li>`).join('')}</ol>
    ${animate?`<p class="sr-only" role="status">Unlocked ${unlocked}</p>`:''}</section>`;
}

function hallAchievements(row,badges){
  if(!row)return '';
  const progress=scholarProgress(row);
  const list=badges||scholarMilestones.map(([name,description,at,icon])=>({name,description,icon,earned:at===null?progress.verified>0:progress.percent>=at}));
  return `<section class="hall-achievements" aria-labelledby="hall-achievement-title"><h2 id="hall-achievement-title">Achievement medallions</h2><ul>${list.map(({name,description,icon,earned})=>
    `<li class="${earned?'earned':''}"><span class="hall-medal">${scholarSymbol(icon)}</span><b>${escapeHtml(name)}</b><small>${earned?'Earned':escapeHtml(description)}</small></li>`
  ).join('')}</ul></section>`;
}

function hallPodium(board){
  if(!board.podium.length)return '';
  return `<section class="hall-podium" aria-labelledby="hall-podium-title"><h2 id="hall-podium-title">Distinguished scholars</h2><div class="hall-podium-grid">${board.podium.map(row=>`<article class="hall-place-${row.rank}">${avatarMarkup(row)}<strong>${escapeHtml(row.name)}</strong><small>${scholarProgress(row).title.label} · ${row.verified} verified</small><span class="hall-place">Rank ${row.rank}</span></article>`).join('')}</div>${board.podiumTotal>board.podium.length?'<p>More scholars share these places. See the rankings below.</p>':''}</section>`;
}

function facultyHallBoard(view,board){
  const overall=view.scope==='overall',summary=board.summary;
  const podium=board.podium.length===3&&new Set(board.podium.map(row=>row.rank)).size===3&&board.podium.every(row=>row.verified>0);
  const percent=value=>value===null?'—':`${value}%`;
  const metric=(icon,label,value)=>`<div><dt>${scholarSymbol(icon)}<span>${label}</span></dt><dd>${value}</dd></div>`;
  return `${summary?`<dl class="hall-summary" aria-label="Ranking summary">${metric('people','Students',formatCount(board.total))}${metric('checkCircle','Verified quests',formatCount(summary.verified))}${metric('chart','Average completion',percent(summary.completion))}</dl>`:''}
    ${podium?`<section class="hall-podium hall-faculty-podium" aria-labelledby="hall-podium-title"><h2 id="hall-podium-title">Top scholars</h2><div class="hall-podium-grid">${board.podium.map(row=>`<article class="hall-place-${row.rank}">${avatarMarkup(row)}<strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.section_name||board.section?.name||'')}</small><span class="hall-place"><b>Rank ${row.rank}</b><small>${row.verified}/${row.assigned} quests</small></span></article>`).join('')}</div></section>`:''}
    <section class="hall-list" aria-labelledby="hall-table-title"><h2 id="hall-table-title">${overall?'Overall rankings':'Scholar rankings'}</h2><p class="hall-context">${formatCount(board.total)} eligible ${board.total===1?'student':'students'}</p>
    ${board.rows.length?`<table role="table" class="hall-faculty-table"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Rank</th><th scope="col" role="columnheader">Student</th><th scope="col" role="columnheader">Verified quests</th><th scope="col" role="columnheader">Completion</th></tr></thead><tbody role="rowgroup">${board.rows.map(row=>{
      const item=hallCatalog?.data?.sections?.find(item=>Number(item.id)===Number(row.section_id))||state.sections?.find(item=>Number(item.id)===Number(row.section_id));
      const review=row.student_id&&item?classFlowUrl({page:'reviews',scope:item.owned?'owned':'shared',faculty:item.owned?null:item.teacher_id,section:item.id,student:row.student_id}):null;
      const name=escapeHtml(row.name),completion=row.completion===undefined?(row.assigned?scholarProgress(row).percent:null):row.completion;
      return `<tr role="row"><td role="cell" class="hall-rank">${row.rank?`#${row.rank}`:'<span aria-label="Unranked">—</span>'}</td><th scope="row" role="rowheader" class="hall-scholar">${avatarMarkup(row)}<span>${review?`<a href="${escapeHtml(review)}">${name}</a>`:name}<small>${escapeHtml(row.section_name||board.section?.name||'')}</small></span></th><td role="cell" class="hall-verified">${row.verified}/${row.assigned}<small>Verified quests</small></td><td role="cell" class="hall-completion">${completion===null?'No published quests':`<span>${percent(completion)}</span><progress aria-label="Verified completion" max="100" value="${completion}">${percent(completion)}</progress>`}</td></tr>`;
    }).join('')}</tbody></table>`:emptyState(board.total?'No students on this page':'No eligible students',board.total?'Go back to see earlier rankings.':'Rankings appear when active students are enrolled.',icons.trophy)}
    ${hallPagination(view,board)}</section>
    <p class="hall-footnote">${overall?'Overall ranks each student once, using their highest points across authorized classes. ':''}Each published quest with a verified latest submission earns one point. Earlier completion of qualifying submissions breaks equal-point ties; identical completion times share a rank. Students without published quests are unranked.</p>`;
}

function hallPagination(view,board){
  const totalPages=Math.max(1,Math.ceil(board.total/board.pageSize));
  if(totalPages===1&&board.page<=1)return '';
  const link=page=>escapeHtml(hallLink(view.scope,view.section||board.section?.id,view.faculty,view.search,page));
  return `<nav class="hall-pagination" aria-label="Rankings pages">${board.page>1?`<a class="button secondary" href="${link(Math.min(board.page-1,totalPages))}">Previous</a>`:''}<span>Page ${board.page} of ${totalPages}</span>${board.page<totalPages?`<a class="button secondary" href="${link(board.page+1)}">Next</a>`:''}</nav>`;
}

function hallTable(view,board){
  const section=view.section||board.section?.id;
  return `<section class="hall-list" aria-labelledby="hall-table-title"><h2 id="hall-table-title">Scholar rankings</h2>
    <form class="hall-search" onsubmit="searchHall(event)"><div>${portalSearch({id:'hall-search',name:'search',label:'Find a scholar',placeholder:'Search by display name',value:view.search,maxlength:100})}<button class="button secondary">Search</button></div></form>
    ${board.rows.length?`<div class="hall-table-wrap" tabindex="0" role="region" aria-label="Scholar ranking table"><table><thead><tr><th scope="col">Rank</th><th scope="col">Scholar</th><th scope="col">Verified</th><th scope="col">Completion</th></tr></thead><tbody>${board.rows.map(row=>{
      const item=hallCatalog?.data?.sections?.find(item=>Number(item.id)===Number(row.section_id))||state.sections?.find(item=>Number(item.id)===Number(row.section_id));
      const review=row.student_id&&item?classFlowUrl({page:'reviews',scope:item.owned?'owned':'shared',faculty:item.owned?null:item.teacher_id,section:item.id,student:row.student_id}):null;
      const name=escapeHtml(row.name);
      return `<tr ${row.self?'class="hall-self"':''}><td>#${row.rank}</td><th scope="row">${row.frameId?avatarMarkup(row):''}${review?`<a href="${escapeHtml(review)}">${name}</a>`:name}<small>${scholarProgress(row).title.label}${row.student_number?` · ${escapeHtml(row.student_number)}`:''}</small></th><td>${row.verified}/${row.assigned}</td><td>${scholarProgress(row).percent}%</td></tr>`;
    }).join('')}</tbody></table></div>`:emptyState(view.search?'No matching scholars':'No ranked scholars yet',view.search?'Try another display name.':'Rankings begin when the first quest is verified.',icons.trophy)}
    ${board.total>board.pageSize||board.page>1?`<nav class="hall-pagination" aria-label="Rankings pages">${board.page>1?`<a class="button secondary" href="${escapeHtml(hallLink(view.scope,section,view.faculty,view.search,board.page-1))}">Previous</a>`:''}<span>Page ${board.page}</span>${board.page*board.pageSize<board.total?`<a class="button secondary" href="${escapeHtml(hallLink(view.scope,section,view.faculty,view.search,board.page+1))}">Next</a>`:''}</nav>`:''}</section>`;
}

function searchHall(event){
  event.preventDefault();
  const view=hallLocation(),search=new FormData(event.currentTarget).get('search').trim();
  appRoute.hash=hallLink(view.scope,view.section||hallPage?.data?.section?.id,view.faculty,search);
}

function askScholarGuide(button){
  const board=hallPage?.data,p=scholarProgress(board?.personal);
  const answers={
    standing:board?.personal?.rank?`Your standing is #${board.personal.rank} in this view. Equal points are ordered by the recorded completion time of qualifying submissions; identical times share a rank.`:'A standing is available after you verify a quest in a visible leaderboard.',
    scoring:'Each published quest earns one point when its latest submission is verified. Equal points are ordered by the recorded completion time of those qualifying submissions.',
    title:p.assigned?`${p.title.label}. ${p.next?`Verify ${p.remaining} more ${p.remaining===1?'quest':'quests'} to reach ${p.next.label}.`:'You have reached the highest title.'}`:'Your title progresses when published quests become available and are verified.',
    overall:'My section shows your class. Overall compares opted-in sections in the same term with identical published assignments and institutional approval.',
  };
  button.closest('details').querySelector('[role="status"]').textContent=answers[button.value]||'';
}

function hallBoard(view,board){
  const explanation='Each published quest with a verified latest attempt earns one point. Earlier completion of qualifying submissions breaks equal-point ties; identical completion times share a rank. Titles follow your verified completion.';
  const reasons={hidden:['Section rankings are private','Your own scholar progress is available here.'],
    'not-participating':['This class is outside Overall RizLife','Overall is available to approved, participating sections.'],
    'no-cohort':['No comparable ranking is available','Choose a section with a recorded term and published assignments. Overall also requires another approved section with the same assignments.'],
    'no-section':['No eligible classes','Your leaderboard appears when an active class is available.']};
  const unavailable=reasons[board.reason];
  return `${board.section?`<p class="hall-context">${escapeHtml(board.section.name)}${board.section.term?` · ${escapeHtml(board.section.term)}`:''}${board.sections>1?` · ${board.sections} comparable sections`:''}</p>`:''}
    ${view.student?hallPersonal(board.personal,board.section):''}
    ${board.excluded?`<p class="hall-context">${board.excluded} ${board.excluded===1?'class is':'classes are'} outside this comparison. Their term or published assignments differ.</p>`:''}
    ${unavailable?emptyState(...unavailable,icons.trophy):`${hallPodium(board)}${hallTable(view,board)}`}
    ${view.student?`${hallAchievements(board.personal,board.badges)}<details class="hall-guide"><summary>Leaderboard help</summary><div class="hall-tabs"><button type="button" class="button secondary" value="standing" onclick="askScholarGuide(this)">My standing</button><button type="button" class="button secondary" value="scoring" onclick="askScholarGuide(this)">How scoring works</button><button type="button" class="button secondary" value="title" onclick="askScholarGuide(this)">My next title</button><button type="button" class="button secondary" value="overall" onclick="askScholarGuide(this)">About Overall</button></div><p role="status"></p></details>`:''}
    <p class="hall-footnote">${explanation}</p>`;
}

function renderLeaderboard(){
  const workspace=new URLSearchParams(location.search);
  if(state.user.role==='student'&&['frames','certificates'].includes(workspace.get('workspace'))){
    hallRequest?.abort();hallRequest=null;hallPage=null;
    return renderStudentAwardWorkspace(workspace.get('workspace'));
  }
  if(state.user.role==='teacher'){
    const view=workspace.get('workspace');
    const templates=view==='certificates'&&workspace.get('view')==='templates';
    if(view==='rewards'||templates){
      globalThis.leaveCertificateWorkspace?.();
      return renderRewardsManagement();
    }
    globalThis.leaveRewardsManagement?.();
    if(view==='certificates'||workspace.has('certificate'))return renderCertificateWorkspace(workspace);
  }
  globalThis.leaveCertificateWorkspace?.();
  const view=hallLocation(),key=`${state.user.id}:${appRoute.hash}`;
  const inDirectory=!view.student&&!view.section&&view.scope!=='overall';
  if(hallPage?.key!==key){
    hallRequest?.abort();
    hallRequest=null;
    const catalog=inDirectory&&hallCatalog?.userId===state.user.id&&Date.now()-hallCatalog.loadedAt<15000?hallCatalog:null;
    hallPage={key,view,data:catalog?.data};
    if(!catalog)void loadHallPage();
  }
  const {data,error}=hallPage;
  const teacherName=view.scope==='shared'&&view.faculty?(data?.section?.teacher_name||(Array.isArray(data?.sections)?data.sections:hallCatalog?.data.sections)?.find(item=>item.teacher_id===view.faculty)?.teacher_name):null;
  const breadcrumb=view.section||teacherName?`<nav class="class-crumbs" aria-label="Breadcrumb"><ol>${view.student?`<li><a href="${hallLink('section')}">Leaderboard</a></li>`:''}<li><a href="${escapeHtml(hallLink(view.scope))}">${hallScopeLabel(view.scope)}</a></li>${teacherName?`<li>${view.section?`<a href="${escapeHtml(hallLink('shared',null,view.faculty))}">${escapeHtml(teacherName)}</a>`:escapeHtml(teacherName)}</li>`:''}${data?.section?`<li aria-current="page">${escapeHtml(data.section.name)}</li>`:''}</ol></nav>`:'';
  const choices=view.student&&state.studentClasses.classes.length>1?`<nav class="hall-tabs hall-subtabs" aria-label="My sections">${state.studentClasses.classes.map(item=>`<a class="button secondary" href="${escapeHtml(hallLink(view.scope,item.id))}" ${(view.section||String(data?.section?.id))===String(item.id)?'aria-current="page"':''}>${escapeHtml(item.name)}</a>`).join('')}</nav>`:'';
  const content=error?`<div class="faculty-query-error" role="alert"><p>${escapeHtml(error)}</p><button type="button" class="button secondary" onclick="loadHallPage()">Try again</button></div>`:!data?hallLoading():inDirectory?hallDirectory(view,data.sections):view.student?hallBoard(view,data):facultyHallBoard(view,data);
  const tabs=hallNavigation(view);
  if(!view.student)return hallFacultyWorkspace('rankings',tabs+breadcrumb+content);
  hallStudentWorkspace('rankings',breadcrumb+tabs+choices+content);
}

async function loadHallPage(){
  if(!hallPage||hallRequest)return;
  const entry=hallPage,view=entry.view,controller=new AbortController();
  hallRequest=controller;
  try{
    const params=new URLSearchParams({scope:!view.student&&!view.section&&view.scope!=='overall'?'catalog':view.scope,search:view.search,page:view.page});
    if(view.section)params.set('section',view.section);
    const data=await api(`/leaderboard?${params}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
    if(hallPage!==entry||state.page!=='leaderboard'||controller.signal.aborted)return;
    if(Array.isArray(data.sections))hallCatalog={data,userId:state.user.id,loadedAt:Date.now()};
    if(entry.error||JSON.stringify(data)!==JSON.stringify(entry.data)){
      entry.data=data;entry.error=null;renderLeaderboard();
    }
  }catch(error){
    if(hallPage===entry&&state.page==='leaderboard'&&!controller.signal.aborted){entry.error=error.message;renderLeaderboard();}
  }finally{if(hallRequest===controller)hallRequest=null;}
}

function refreshLeaderboard(){
  const params=new URLSearchParams(location.search);
  if(state.user&&state.page==='leaderboard'&&!params.has('workspace')&&!params.has('certificate')&&
    !document.hidden&&!document.getElementById('modal')&&!document.activeElement?.matches('#hall-search'))void loadHallPage();
}
// Background refresh is coordinated by review-sync.js.

function openLeaderboardSettings(section){
  const layer=openModal(`${dialogHeader('Class Settings','Leaderboard')}<p role="status">Loading leaderboard settings…</p>`);
  const dialog=layer.querySelector('.dialog');
  const path=`/teacher/sections/${Number(section.id)}/leaderboard-settings`;
  api(path).then(settings=>{
    if(!layer.isConnected)return;
    dialog.innerHTML=`${dialogHeader('Class Settings',`${section.name} leaderboard`)}<form>
      <label class="hall-setting"><input type="checkbox" name="visible" ${settings.visible?'checked':''}> Show section rankings to enrolled students</label>
      <label class="hall-setting"><input type="checkbox" name="overall" ${settings.optIn?'checked':''} ${settings.approved?'':'disabled'}> Participate in Overall RizLife</label>
      <p>${settings.approved?'Overall still requires a matching published assignment set in the same term.':'Institutional approval is required for Overall participation.'}</p>
      <p class="form-error" role="alert"></p><div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button class="button primary">Save settings</button></div></form>`;
    const form=dialog.querySelector('form'),visible=form.elements.visible,overall=form.elements.overall;
    const sync=()=>{overall.disabled=!settings.approved||!visible.checked;if(overall.disabled)overall.checked=false;};
    visible.onchange=sync;sync();
    form.onsubmit=async event=>{
      event.preventDefault();const button=event.submitter;
      if(button.disabled)return;
      button.disabled=true;
      try{await api(path,{method:'PATCH',body:JSON.stringify({visible:visible.checked,optIn:overall.checked})});resetLeaderboard();closeModal();showToast('Leaderboard settings saved.');}
      catch(error){form.querySelector('[role="alert"]').textContent=error.message;button.disabled=false;}
    };
    dialog.querySelector('button').focus();
  }).catch(error=>{if(layer.isConnected)dialog.innerHTML=`${dialogHeader('Class Settings','Leaderboard')}<p role="alert">${escapeHtml(error.message)}</p>`;});
}
