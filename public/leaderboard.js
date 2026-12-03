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
function leaveLeaderboard(){hallRequest?.abort();hallRequest=null;hallPage=null;}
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
  const options=student?['section','overall']:['owned','shared','combined','overall'];
  const scope=options.includes(params.get('scope'))?params.get('scope'):options[0];
  const section=params.get('section'),faculty=params.get('faculty'),page=Number(params.get('page'))||1;
  return {student,scope,section,faculty,page,search:(params.get('search')||'').slice(0,100)};
}

function hallScopeLabel(scope){return ({section:'My section',owned:'My classes',shared:'Shared classes',combined:'All my classes',overall:'Overall RizLife'})[scope];}
function hallNavigation(view){
  const {scope,student,section}=view;
  const overall=['combined','overall'].includes(scope);
  const tabs=student?['section','overall']:['owned','shared','overall'];
  const link=(target,label,selected,keepSection=false)=>`<a class="button secondary" href="${escapeHtml(hallLink(target,keepSection?section:null))}" ${selected?'aria-current="page"':''}>${label}</a>`;
  return `<nav class="hall-tabs" aria-label="Leaderboard scope">${tabs.map(target=>link(target,!student&&target==='overall'?'Overall':hallScopeLabel(target),target===scope||(!student&&target==='overall'&&overall),student)).join('')}</nav>
    ${!student&&overall?`<nav class="hall-tabs hall-subtabs" aria-label="Combined rankings">${link('combined','All my classes',scope==='combined')}${link('overall','Overall RizLife',scope==='overall')}</nav>`:''}`;
}

function hallLoading(){return `<div class="hall-list" role="status" aria-label="Loading scholar rankings" aria-busy="true">${Array.from({length:4},()=>'<div class="hall-skeleton"><i class="skeleton"></i><i class="skeleton"></i><i class="skeleton"></i></div>').join('')}</div>`;}

function hallDirectory(view,classes){
  if(view.scope==='shared'&&!view.faculty){
    const faculty=new Map();
    for(const item of classes.filter(item=>!item.owned)){
      const teacher=faculty.get(item.teacher_id)||{id:item.teacher_id,name:item.teacher_name,sections:0};
      teacher.sections++;
      faculty.set(teacher.id,teacher);
    }
    if(!faculty.size)return emptyState('No shared classes','Sections appear here when another faculty member grants you access.',icons.people);
    return `<div class="class-faculty-list">${[...faculty.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(teacher=>`<a class="class-tile class-faculty-tile" href="${escapeHtml(hallLink('shared',null,teacher.id))}"><span class="class-tile-icon">${escapeHtml(initials(teacher.name))}</span><div><h3>${escapeHtml(teacher.name)}</h3><p>${teacher.sections} shared ${teacher.sections===1?'section':'sections'}</p></div>${icons.chevron}</a>`).join('')}</div>`;
  }
  const visible=classes.filter(item=>view.scope==='shared'?item.teacher_id===view.faculty&&!item.owned:view.scope==='overall'?item.overall:item.owned);
  if(!visible.length)return emptyState('No eligible classes',view.scope==='overall'?'Participating sections appear after institutional approval and owner opt-in.':'Choose another class scope.',icons.trophy);
  return `<div class="hall-class-grid">${visible.map(item=>`<a class="class-tile" href="${escapeHtml(hallLink(view.scope,item.id,view.faculty))}"><span class="class-tile-icon">${scholarSymbol('book')}</span><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.term||'Term not recorded')}</p><p>${formatCount(item.eligible)} students · ${formatCount(item.verified)} verified quests</p>
    ${item.completion===null?'<p>No published assignments</p>':`<p>${item.completion}% average completion</p>`}${icons.chevron}</a>`).join('')}</div>`;
}

function hallPersonal(row,section){
  if(!row)return '';
  const p=scholarProgress(row),key=`${state.user.id}:${section.id}`;
  const milestones=p.index*2+Number(p.verified>0);
  const old=hallAchievementMemory.get(key);
  const animate=hallPage?.view.scope==='section'&&old!==undefined&&milestones>old;
  const unlocked=animate?(p.index>Math.floor(old/2)?p.title.label:'First Achievement'):'';
  if(hallPage?.view.scope==='section')hallAchievementMemory.set(key,Math.max(milestones,old??0));
  return `<section class="hall-personal${animate?' hall-unlocked':''}" aria-labelledby="hall-personal-title"><header><div class="hall-medal level-${p.index+1}">${scholarSymbol(p.title.icon)}</div><div><p>Your scholar title · Level ${p.index+1}</p><h2 id="hall-personal-title">${p.title.label}</h2></div></header>
    <dl><div><dt>Standing in this view</dt><dd>${row.rank?`#${row.rank}`:'Unranked'}</dd></div><div><dt>My section verified</dt><dd>${p.verified}/${p.assigned}</dd></div><div><dt>My section completion</dt><dd>${p.assigned?`${p.percent}%`:'No published quests'}</dd></div></dl>
    ${p.assigned?`<div class="hall-next"><b>${p.next?`Next title: ${p.next.label}`:'Highest scholar title reached'}</b><progress aria-label="Verified completion" max="100" value="${p.percent}">${p.percent}%</progress>${p.next?`<p>Verify ${p.remaining} more ${p.remaining===1?'quest':'quests'} to reach this title.</p>`:''}</div>`:''}
    <ol class="hall-levels" aria-label="Scholar title progression">${scholarTitles.map((item,index)=>`<li class="${index<=p.index?'reached':''}" ${index===p.index?'aria-current="step"':''}><span>${index<p.index?icons.check:index+1}</span><small>${item.short}</small></li>`).join('')}</ol>
    ${animate?`<p class="sr-only" role="status">Unlocked ${unlocked}</p>`:''}</section>`;
}

function hallAchievements(row){
  if(!row)return '';
  const progress=scholarProgress(row);
  return `<section class="hall-achievements" aria-labelledby="hall-achievement-title"><h2 id="hall-achievement-title">Achievement medallions</h2><ul>${scholarMilestones.map(([title,note,at,icon])=>{
    const earned=at===null?progress.verified>0:progress.percent>=at;
    return `<li class="${earned?'earned':''}"><span class="hall-medal">${scholarSymbol(icon)}</span><b>${title}</b><small>${earned?'Earned':note}</small></li>`;
  }).join('')}</ul></section>`;
}

function hallPodium(board){
  if(!board.podium.length)return '';
  return `<section class="hall-podium" aria-labelledby="hall-podium-title"><h2 id="hall-podium-title">Distinguished scholars</h2><div class="hall-podium-grid">${board.podium.map(row=>`<article class="hall-place-${row.rank}"><span class="hall-medal" aria-hidden="true">${escapeHtml(initials(row.name))}</span><strong>${escapeHtml(row.name)}</strong><small>${scholarProgress(row).title.label} · ${row.verified} verified</small><span class="hall-place">Rank ${row.rank}</span></article>`).join('')}</div>${board.podiumTotal>board.podium.length?'<p>More scholars share these places. See the rankings below.</p>':''}</section>`;
}

function hallTable(view,board){
  const section=view.section||board.section?.id;
  return `<section class="hall-list" aria-labelledby="hall-table-title"><h2 id="hall-table-title">Scholar rankings</h2>
    <form class="hall-search" onsubmit="searchHall(event)"><label for="hall-search">Find a scholar</label><div><input id="hall-search" type="search" name="search" maxlength="100" value="${escapeHtml(view.search)}" placeholder="${!view.student&&view.scope!=='overall'?'Name or student ID':'Display name'}"><button class="button secondary">Search</button></div></form>
    ${board.rows.length?`<div class="hall-table-wrap" tabindex="0" role="region" aria-label="Scholar ranking table"><table><thead><tr><th scope="col">Rank</th><th scope="col">Scholar</th><th scope="col">Verified</th><th scope="col">Completion</th></tr></thead><tbody>${board.rows.map(row=>{
      const item=hallCatalog?.data?.sections?.find(item=>Number(item.id)===Number(row.section_id))||state.sections?.find(item=>Number(item.id)===Number(row.section_id));
      const review=row.student_id&&item?classFlowUrl({page:'reviews',scope:item.owned?'owned':'shared',faculty:item.owned?null:item.teacher_id,section:item.id,student:row.student_id}):null;
      const name=escapeHtml(row.name);
      return `<tr ${row.self?'class="hall-self"':''}><td>#${row.rank}</td><th scope="row">${review?`<a href="${escapeHtml(review)}">${name}</a>`:name}<small>${scholarProgress(row).title.label}${row.student_number?` · ${escapeHtml(row.student_number)}`:''}</small></th><td>${row.verified}/${row.assigned}</td><td>${scholarProgress(row).percent}%</td></tr>`;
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
    standing:board?.personal?.rank?`Your standing is #${board.personal.rank} in this view. Students with the same verified score share that rank.`:'A standing is available after you verify a quest in a visible leaderboard.',
    scoring:'A quest counts after the latest submission is verified. Your course uses verified quest counts rather than XP.',
    title:p.assigned?`${p.title.label}. ${p.next?`Verify ${p.remaining} more ${p.remaining===1?'quest':'quests'} to reach ${p.next.label}.`:'You have reached the highest title.'}`:'Your title progresses when published quests become available and are verified.',
    overall:'My section shows your class. Overall compares opted-in sections in the same term with identical published assignments and institutional approval.',
  };
  button.closest('details').querySelector('[role="status"]').textContent=answers[button.value]||'';
}

function hallBoard(view,board){
  const explanation='Only the latest verified attempt counts for each published quest. Ties share the same rank. Titles follow your verified completion.';
  const reasons={hidden:['Section rankings are private','Your own scholar progress is available here.'],
    'not-participating':['This class is outside Overall RizLife','Overall is available to approved, participating sections.'],
    'no-cohort':['No comparable ranking is available','Choose a section with a recorded term and published assignments. Overall also requires another approved section with the same assignments.'],
    'no-section':['No eligible classes','Your leaderboard appears when an active class is available.']};
  const unavailable=reasons[board.reason];
  return `${board.section?`<p class="hall-context">${escapeHtml(board.section.name)}${board.section.term?` · ${escapeHtml(board.section.term)}`:''}${board.sections>1?` · ${board.sections} comparable sections`:''}</p>`:''}
    ${view.student?hallPersonal(board.personal,board.section):''}
    ${board.excluded?`<p class="hall-context">${board.excluded} ${board.excluded===1?'class is':'classes are'} outside this comparison. Their term or published assignments differ.</p>`:''}
    ${unavailable?emptyState(...unavailable,icons.trophy):`${hallPodium(board)}${hallTable(view,board)}`}
    ${view.student?`${hallAchievements(board.personal)}<details class="hall-guide"><summary>Ask Rizal about the Hall</summary><div class="hall-tabs"><button type="button" class="button secondary" value="standing" onclick="askScholarGuide(this)">My standing</button><button type="button" class="button secondary" value="scoring" onclick="askScholarGuide(this)">How scoring works</button><button type="button" class="button secondary" value="title" onclick="askScholarGuide(this)">My next title</button><button type="button" class="button secondary" value="overall" onclick="askScholarGuide(this)">About Overall</button></div><p role="status"></p></details>`:''}
    <p class="hall-footnote">${explanation}</p>`;
}

function renderLeaderboard(){
  const view=hallLocation(),key=`${state.user.id}:${appRoute.hash}`;
  if(hallPage?.key!==key){
    hallRequest?.abort();
    hallRequest=null;
    const catalog=!view.student&&!view.section&&hallCatalog?.userId===state.user.id&&Date.now()-hallCatalog.loadedAt<15000?hallCatalog:null;
    hallPage={key,view,data:catalog?.data};
    if(!catalog)void loadHallPage();
  }
  const {data,error}=hallPage;
  const title='The Hall of Scholars',inDirectory=!view.student&&!view.section;
  const root=view.student?`<header class="hall-banner"><span class="hall-brand">${icons.trophy} RizLife</span><h1>${title}</h1><p>See where your verified quests have taken you.</p></header>`:teacherPageHeader('',title,'Compare verified quest progress in your authorized classes.');
  const breadcrumb=view.section?`<nav class="class-crumbs" aria-label="Breadcrumb"><ol><li><a href="${hallLink(view.student?'section':'owned')}">Leaderboard</a></li><li><a href="${escapeHtml(hallLink(view.scope,null,view.faculty))}">${hallScopeLabel(view.scope)}</a></li>${data?.section?`<li aria-current="page">${escapeHtml(data.section.name)}</li>`:''}</ol></nav>`:'';
  const choices=view.student&&state.studentClasses.classes.length>1?`<nav class="hall-tabs hall-subtabs" aria-label="My sections">${state.studentClasses.classes.map(item=>`<a class="button secondary" href="${escapeHtml(hallLink(view.scope,item.id))}" ${(view.section||String(data?.section?.id))===String(item.id)?'aria-current="page"':''}>${escapeHtml(item.name)}</a>`).join('')}</nav>`:'';
  const content=error?`<div class="faculty-query-error" role="alert"><p>${escapeHtml(error)}</p><button type="button" class="button secondary" onclick="loadHallPage()">Try again</button></div>`:!data?hallLoading():inDirectory?hallDirectory(view,data.sections):hallBoard(view,data);
  shell(`<div class="${view.student?'journey-page':'teacher-page class-flow'} hall-shell ${view.student?'hall-student':''}">${root}<div class="hall-content">${breadcrumb}${hallNavigation(view)}${choices}${content}</div></div>`);
}

async function loadHallPage(){
  if(!hallPage||hallRequest)return;
  const entry=hallPage,view=entry.view,controller=new AbortController();
  hallRequest=controller;
  try{
    const params=new URLSearchParams({scope:!view.student&&!view.section?'catalog':view.scope,search:view.search,page:view.page});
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
  if(state.user&&state.page==='leaderboard'&&!document.hidden&&!document.getElementById('modal')&&!document.activeElement?.matches('#hall-search'))void loadHallPage();
}
setInterval(refreshLeaderboard,30000);
window.addEventListener('online',refreshLeaderboard);
document.addEventListener('visibilitychange',refreshLeaderboard);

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
