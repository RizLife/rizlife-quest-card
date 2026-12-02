// The hash identifies the view. All class and roster data still comes from scoped endpoints.
let classFlowRequest;
let classFlowUi = {};
let classFlowSearchTimer;
let nextClassPendingStudent;
let activeClassQuestCard;
let classSettingsListeners;

function resetClassFlow(){
  clearTimeout(classFlowSearchTimer);
  classFlowRequest?.abort();
  classSettingsListeners?.abort();
  classFlowUi={};
  nextClassPendingStudent=null;
  activeClassQuestCard=null;
}

function classFlowUrl({page='class',scope='owned',faculty,section,student,global=false}={}){
  const params=new URLSearchParams({scope});
  if(faculty)params.set('faculty',faculty);
  if(section)params.set('section',section);
  if(student)params.set('student',student);
  if(global&&page==='reviews')params.set('search','all');
  return '#'+page+'?'+params;
}

function classFlowLocation(){
  const params=new URLSearchParams(location.hash.split('?')[1]);
  const page=location.hash.split('?')[0]==='#reviews'?'reviews':'class';
  const scope=params.get('scope')==='shared'?'shared':'owned';
  const sections=state.sections.filter(section=>scope==='owned'?section.owned:!section.owned);
  const facultyId=scope==='shared'?params.get('faculty'):null;
  const sectionId=params.get('section');
  const section=sections.find(item=>String(item.id)===sectionId&&(!facultyId||item.teacher_id===facultyId));
  const faculty=facultyId||(!section?.owned&&section?.teacher_id)||null;
  return {page,scope,faculty,sections,section,sectionId,student:page==='class'?params.get('student'):null,global:page==='reviews'&&params.get('search')==='all'&&!sectionId&&!facultyId};
}

function classFlowSettings(sectionId){
  if(classFlowUi.user!==state.user.id)classFlowUi={user:state.user.id,roster:{}};
  if(!sectionId)return classFlowUi;
  return classFlowUi.roster[sectionId]??={search:'',sort:'pending',filter:'all',submittedOnly:false};
}

function classFlowLink(view,section,student){
  return classFlowUrl({page:view.page,scope:view.scope,faculty:view.faculty,section:section?.id,student});
}

function classTrail(view,studentName){
  const roots=[[view.page==='reviews'?'Reviews':'Classes',classFlowUrl({page:view.page})], [view.scope==='shared'?'Shared classes':'My classes',classFlowUrl({page:view.page,scope:view.scope})]];
  const teacherName=view.facultyName||view.sections.find(section=>section.teacher_id===view.faculty)?.teacher_name;
  if(teacherName)roots.push([teacherName,classFlowLink(view)]);
  else if(view.faculty&&!view.sectionId)roots.push(['Faculty unavailable','']);
  if(view.section)roots.push([view.section.name,classFlowLink(view,view.section)]);
  if(view.student&&view.section)roots.push([studentName||'Student Quest Card',classFlowLink(view,view.section,view.student)]);
  if(view.global)roots.push(['All authorized classes',classFlowUrl({...view,global:true})]);
  if(view.sectionId&&!view.section)roots.push(['Class unavailable','']);
  return roots;
}

function classFlowShell(view,title,body,studentName,{description='',action=''}={}){
  const detail=view.sectionId||view.faculty||view.global, reviews=view.page==='reviews';
  const trail=classTrail(view,studentName);
  const globalLink=classFlowUrl({page:view.page,scope:view.scope,global:true});
  const headerAction=action||(reviews&&!view.global?`<a class="button secondary" href="${escapeHtml(globalLink)}">Search all authorized classes</a>`:
    !reviews&&!detail&&view.scope==='owned'?`<button type="button" class="button primary" onclick="openSectionForm()">${icons.plus}Create class</button>`:'');
  shell(`<div class="teacher-page phase2-page class-flow${reviews?' student-review-page':''}">
    <nav class="class-crumbs" aria-label="Breadcrumb"><ol>${trail.map(([label,href],index)=>{
      if(index===trail.length-1)return `<li aria-current="page">${escapeHtml(label)}</li>`;
      return `<li>${href===trail[index+1][1]?`<span>${escapeHtml(label)}</span>`:`<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`}</li>`;
    }).join('')}</ol></nav>
    ${teacherPageHeader('',title,escapeHtml(description||(!reviews&&!detail?'Manage your classes and students.':'')),headerAction)}
    ${detail?'':`<nav class="class-scope" aria-label="Class access">${[['owned','My classes'],['shared','Shared classes']].map(([scope,label])=>`<a href="${classFlowUrl({page:view.page,scope})}" ${scope===view.scope?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`}
    ${body}</div>`);
}

function classTeacherCards(view,search,faculty){
  const teachers=new Map(faculty.map(person=>[person.id,{...person,classes:0,pending:0}]));
  for(const section of view.sections){
    const teacher=teachers.get(section.teacher_id)||{id:section.teacher_id,name:section.teacher_name,classes:0,pending:0};
    teacher.classes++;
    teacher.pending+=Number(section.pendingReviews)||0;
    teachers.set(teacher.id,teacher);
  }
  const term=search.trim().toLocaleLowerCase();
  const matches=[...teachers.values()].filter(teacher=>teacher.name.toLocaleLowerCase().includes(term))
    .sort((a,b)=>Number(b.classes>0)-Number(a.classes>0)||b.pending-a.pending||a.name.localeCompare(b.name));
  if(!matches.length)return emptyState('No teachers found',term?'Try a different faculty name.':'Other active faculty will appear here.')+
    (term?'<button type="button" class="button secondary" onclick="clearClassFlowSearch()">Clear search</button>':'');
  return `<div class="class-faculty-list">${matches.map(teacher=>`<a class="class-tile class-faculty-tile" href="${escapeHtml(classFlowUrl({page:view.page,scope:'shared',faculty:teacher.id}))}">
    <div class="class-tile-identity">${avatarMarkup(teacher,'default')}<div><h2>${escapeHtml(teacher.name)}</h2><p>${teacher.classes?`${teacher.classes} shared ${teacher.classes===1?'class':'classes'}`:'No shared access'}</p></div></div>
    ${classPendingBadge(teacher.pending)}<span class="class-tile-arrow" aria-hidden="true">${icons.chevron}</span></a>`).join('')}</div>`;
}

function classPendingBadge(count){
  return count>0?`<span class="class-pending-badge">${formatCount(count)} to review</span>`:'';
}

function classProgress(value,max,label){
  return `<span class="class-progress" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuenow="${value}" aria-valuemax="${max}"><i style="width:${Math.min(100,value/max*100)}%"></i></span>`;
}

function classCards(view,search,academicTerm='all'){
  const term=search.trim().toLocaleLowerCase();
  const matches=view.sections.filter(section=>(!view.faculty||section.teacher_id===view.faculty)&&
    (academicTerm==='all'||(section.academic_term||'')===academicTerm)&&
    `${section.name} ${section.academic_term||''}`.toLocaleLowerCase().includes(term));
  if(!matches.length)return emptyState('No classes found',term?'Try another class name or academic term.':'Classes in this workspace will appear here.');
  return `<div class="class-tile-grid faculty-class-directory">${matches.map(section=>{
    const students=`${formatCount(section.studentCount)} ${Number(section.studentCount)===1?'student':'students'}`;
    const details=[section.academic_term?.trim(),view.page==='class'?students:''].filter(Boolean).join(' · ');
    return `<a class="class-tile" href="${escapeHtml(classFlowLink(view,section))}">
    <div class="class-tile-icon" aria-hidden="true">${teachingBookIcon}</div>
    <div><h2>${escapeHtml(section.name)}</h2>${details?`<p>${escapeHtml(details)}</p>`:''}</div>
    ${view.page==='class'?(Number.isFinite(section.verifiedProgress)?`<div class="class-tile-progress"><span>${section.verifiedProgress}% verified</span>${classProgress(section.verifiedProgress,100,'Published quest progress')}</div>`:'<p>No published quest progress yet</p>'):`<p class="class-review-count">Pending reviews <strong>${formatCount(section.pendingReviews)}</strong></p>`}
    ${view.page==='class'?classPendingBadge(section.pendingReviews):''}
    <span class="class-tile-action">${view.page==='reviews'?'Open reviews':'Open class'} <span aria-hidden="true">→</span></span></a>`;
  }).join('')}</div>`;
}

function classPickerSettings(view){
  const settings=classFlowSettings();
  const key=`${view.page}:${view.scope}:${view.faculty||''}`;
  return (settings.pickers??={})[key]??={search:'',term:'all'};
}

function renderClassPicker(view){
  const teachers=view.scope==='shared'&&!view.faculty;
  const sharedSection=view.sections.find(section=>section.teacher_id===view.faculty);
  const directory=(teachers||(view.faculty&&!sharedSection))?sharedFacultyEntry():null;
  const facultyName=sharedSection?.teacher_name||directory?.data?.faculty.find(person=>person.id===view.faculty)?.name;
  if(view.faculty&&!sharedSection){
    const body=classFlowBody(directory,()=>facultyName
      ?emptyState('No classes available','This faculty member has no active classes available in your workspace.')
      :emptyState('Faculty unavailable','Choose an active faculty member.'),'Loading faculty');
    return classFlowShell({...view,facultyName},facultyName||'Faculty directory',body);
  }
  const label=teachers?'Search teacher name':'Search classes';
  const settings=classPickerSettings(view);
  const terms=[...new Set(view.sections.filter(section=>!view.faculty||section.teacher_id===view.faculty).map(section=>section.academic_term||''))].sort();
  if(settings.term!=='all'&&!terms.includes(settings.term))settings.term='all';
  const search=settings.search,reviews=view.page==='reviews';
  classFlowShell(view,facultyName||(reviews?'Submission reviews':'Classes'),`<section class="scholar-panel class-flow-panel"><div class="class-picker-controls"><label class="faculty-control class-search"><span>${label}</span><span class="icon-field">${icons.search}<input id="class-flow-search" type="search" maxlength="100" placeholder="${teachers?'Search teacher name':'Class name or academic term'}" value="${escapeHtml(search)}" oninput="scheduleClassFlowSearch(this,event)"></span></label>
    ${!teachers&&terms.length>1?`<label class="faculty-control"><span>Academic term</span><select onchange="filterClassPickerTerm(this.value)"><option value="all">All terms</option>${terms.map(term=>`<option value="${escapeHtml(term)}" ${term===settings.term?'selected':''}>${escapeHtml(term||'Term not specified')}</option>`).join('')}</select></label>`:''}</div>
    <div id="class-picker-results" aria-live="polite">${teachers?classFlowBody(directory,data=>classTeacherCards(view,search,data.faculty),'Loading faculty'):classCards(view,search,settings.term)}</div></section>`,null,
    {description:facultyName?'Choose an authorized class.':reviews?'Review quest submissions, provide feedback, and track review progress across your classes.':''});
}

function sharedFacultyEntry(){
  return classFlowEntry('faculty-directory',signal=>api('/teacher/faculty',{signal}));
}

function filterClassPickerTerm(term){
  const view=classFlowLocation(),settings=classPickerSettings(view);
  settings.term=term;
  document.getElementById('class-picker-results').innerHTML=classCards(view,settings.search,term);
}

function scheduleClassFlowSearch(input,event){
  const view=classFlowLocation();
  const teachers=view.scope==='shared'&&!view.faculty;
  const roster=input.id==='class-roster-search';
  const settings=roster?classFlowSettings(view.section.id):classPickerSettings(view);
  settings.search=input.value;
  clearTimeout(classFlowSearchTimer);
  if(event?.isComposing)return;
  const hash=location.hash;
  classFlowSearchTimer=setTimeout(()=>{
    if(location.hash!==hash||!input.isConnected)return;
    if(roster)return paintClassRoster();
    const results=document.getElementById('class-picker-results');
    results.innerHTML=teachers
      ?classFlowBody(sharedFacultyEntry(),data=>classTeacherCards(view,input.value,data.faculty),'Loading faculty')
      :classCards(view,input.value,settings.term);
  },150);
}

function clearClassFlowSearch(){
  const input=document.getElementById('class-flow-search');
  input.value='';
  input.focus();
  scheduleClassFlowSearch(input);
}

function classFlowEntry(key,load){
  const cacheKey=`class-flow:${state.user.id}:${key}`;
  const cached=state.facultyPages[cacheKey];
  if(cached){
    cached.hash=location.hash;
    return cached;
  }
  classFlowRequest?.abort();
  for(const id of Object.keys(state.facultyPages))if(id.startsWith('class-flow:'))delete state.facultyPages[id];
  const controller=new AbortController();
  classFlowRequest=controller;
  const entry={loading:true,hash:location.hash};
  state.facultyPages[cacheKey]=entry;
  load(controller.signal).then(data=>{entry.data=data;}).catch(error=>{
    if(!controller.signal.aborted)entry.error=error.message;
  }).finally(()=>{
    entry.loading=false;
    if(!controller.signal.aborted&&state.facultyPages[cacheKey]===entry&&location.hash===entry.hash)route();
  });
  return entry;
}

async function fetchClassRoster(view,signal){
  const params=new URLSearchParams({sectionId:view.section.id,access:view.scope,facultyId:'all',status:'all',sort:'name',page:'1'});
  const read=()=>api(`/teacher/directory?${params}`,{signal});
  const first=await read();
  const rows=new Map(first.items.map(student=>[student.id,student]));
  const pages=Math.ceil(first.total/first.pageSize);
  // The endpoint sorts by name before paging. Collect this class before ranking by pending count.
  for(let page=2;page<=pages;page++){
    params.set('page',page);
    const result=await read();
    for(const student of result.items)rows.set(student.id,student);
  }
  return [...rows.values()];
}

function rosterStudentOrder(a,b){
  const last=name=>{
    const [first]=name.split(',');
    return first!==name?first.trim():name.trim().split(/\s+/).filter(word=>!/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(word)).at(-1)||name;
  };
  return last(a.name).localeCompare(last(b.name),'en',{sensitivity:'base'})||a.name.localeCompare(b.name)||String(a.id).localeCompare(String(b.id));
}

const classListFilters=[
  {value:'all',label:'All students',matches:()=>true},
  {value:'pending',label:'Pending review',matches:student=>student.submitted>0},
  {value:'complete',label:'Completed',matches:student=>student.verified===24},
  {value:'new',label:'Not started',matches:student=>!(student.verified||student.submitted||student.rejected||student.recent_at)}
];

function filteredClassRoster(students,{search,sort,filter}){
  const term=search.trim().toLocaleLowerCase();
  const matches=classListFilters.find(item=>item.value===filter)?.matches||classListFilters[0].matches;
  return students.filter(student=>matches(student)&&(!term||student.name.toLocaleLowerCase().includes(term)||String(student.student_number||'').toLocaleLowerCase().includes(term))).sort((a,b)=>{
    const primary=sort==='pending'?b.submitted-a.submitted:sort==='least'?a.verified-b.verified:sort==='most'?b.verified-a.verified:0;
    return primary||rosterStudentOrder(a,b);
  });
}

function classRosterResults(view,students){
  const shown=filteredClassRoster(students,classFlowSettings(view.section.id));
  if(!students.length)return emptyState('No students enrolled yet',view.section.owned?'Share your class invitation code to get started.':'Students will appear here once they’re enrolled.',icons.people);
  if(!shown.length)return `<div class="class-list-no-results">${emptyState('No matching students','Try a different search or filter.',icons.search)}
    <button type="button" class="button secondary" onclick="resetClassRosterFilters()">Clear filters</button></div>`;
  return `${shown.length<students.length?`<p class="class-roster-count">${formatCount(shown.length)} of ${formatCount(students.length)} students</p>`:''}
    <table class="faculty-table class-roster-table" aria-label="Class List"><thead><tr>${['Student','Student ID','Verified','Pending','Last activity',...(view.section.owned?['Actions']:[])].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${shown.map(student=>`<tr><th scope="row" data-label="Student"><a href="${escapeHtml(classFlowLink(view,view.section,student.id))}">${escapeHtml(student.name)}</a>${student.invitationPending?'<small>Account setup pending</small>':''}</th>
      <td data-label="Student ID">${escapeHtml(student.student_number||'—')}</td><td data-label="Verified"><span>${student.verified}/24</span>${classProgress(student.verified,24,'Verified quests')}</td>
      <td data-label="Pending">${classPendingBadge(student.submitted)}</td><td data-label="Last activity">${student.recent_at?`<time datetime="${escapeHtml(student.recent_at)}">${formatDate(student.recent_at)}</time>`:'—'}</td>
      ${view.section.owned?`<td class="class-roster-row-actions"><button type="button" class="text-button class-remove-student" aria-label="Remove ${escapeHtml(student.name)} from class" data-student="${escapeHtml(student.id)}" data-name="${escapeHtml(student.name)}" onclick="runClassAction('remove',this)">Remove</button></td>`:''}</tr>`).join('')}</tbody></table>`;
}

function classRosterEntry(view){
  return classFlowEntry(`roster:${view.scope}:${view.section.id}`,async signal=>{
    const id=view.section.id;
    const dashboard=view.section.owned?api(`/teacher/dashboard?sectionId=${id}&access=owned&facultyId=all`,{signal}).catch(()=>null):null;
    const [students,management]=await Promise.all([fetchClassRoster(view,signal),dashboard]);
    // The directory returns the same unfiltered enrollment population as the card.
    // Reconcile the previously loaded summary after a successful roster read.
    if(!signal.aborted){
      const section=state.sections.find(item=>String(item.id)===String(id));
      if(section)section.studentCount=students.length;
    }
    return {students,management};
  });
}

function paintClassRoster(){
  const view=classFlowLocation(),entry=classRosterEntry(view);
  if(entry.data)document.getElementById('class-roster-results').innerHTML=classRosterResults(view,entry.data.students);
}

function setClassRosterFilter(button){
  classFlowSettings(classFlowLocation().section.id).filter=button.value;
  button.parentElement.querySelectorAll('button').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  paintClassRoster();
}

function resetClassRosterFilters(){
  const view=classFlowLocation();
  const settings=classFlowSettings(view.section.id);
  settings.search='';
  settings.filter='all';
  renderClassRoster(view);
  document.getElementById('class-roster-search')?.focus();
}

function classRosterManagement(view){
  if(!view.section.owned)return '';
  const groups=[['',[['edit','Edit class information',icons.edit]]],
    ['Enrollment',[['invite','Manage invitation code',icons.ticket],['add','Enroll student',icons.personAdd]]],
    ['Danger zone',[['delete','Delete class',icons.trash]]]];
  return `<details class="faculty-settings class-management-menu" id="class-settings-${view.section.id}" ontoggle="syncClassSettings(this)" onkeydown="classSettingsKeydown(event)"><summary aria-label="Class settings">${icons.settings}<span>Settings</span><span class="class-settings-caret">${icons.chevron}</span></summary><div>
    ${groups.map(([label,actions])=>`<div class="class-management-group">${label?`<strong>${label}</strong>`:''}${actions.map(([action,name,icon])=>`<button type="button" class="text-button ${action==='delete'?'danger-link':''}" onclick="runClassAction('${action}',this)">${icon}${name}</button>`).join('')}</div>`).join('')}
    </div></details>`;
}

function syncClassSettings(menu){
  classSettingsListeners?.abort();
  if(!menu.open)return;
  const controller=new AbortController(),{signal}=controller;
  classSettingsListeners=controller;
  const place=()=>{
    const trigger=menu.querySelector('summary').getBoundingClientRect(),panel=menu.lastElementChild;
    const below=innerHeight-trigger.bottom-12,above=trigger.top-12;
    menu.classList.toggle('opens-up',panel.scrollHeight>below&&above>below);
    menu.style.setProperty('--class-settings-height',`${Math.max(0,menu.classList.contains('opens-up')?above:below)}px`);
  };
  const dismiss=event=>{if(!menu.contains(event.target))menu.open=false;};
  document.addEventListener('pointerdown',dismiss,{signal});
  document.addEventListener('focusin',dismiss,{signal});
  window.addEventListener('resize',place,{signal});
  window.addEventListener('scroll',place,{signal,passive:true});
  place();
}

function classSettingsKeydown(event){
  const menu=event.currentTarget;
  if(!menu.open)return;
  if(event.key==='Escape'){
    event.preventDefault();
    menu.open=false;
    menu.querySelector('summary').focus({preventScroll:true});
  }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    event.preventDefault();
    const actions=[...menu.querySelectorAll('button:enabled')],index=actions.indexOf(document.activeElement);
    if(!actions.length)return;
    const step=event.key==='ArrowDown'?1:-1;
    actions[index<0?(step===1?0:actions.length-1):(index+step+actions.length)%actions.length].focus();
  }
}

function classSummary(view,counts){
  const stats=[
    ['Enrolled',counts?.all??view.section.studentCount,icons.people,'enrolled'],
    ['Pending reviews',view.section.pendingReviews,icons.review,'pending'],
    ['Completed',counts?.complete,icons.checkCircle,'complete'],
    ['Not started',counts?.new,icons.clock,'new']
  ];
  return `<dl class="class-summary" aria-label="Class statistics">${stats.map(([label,value,icon,tone])=>`<div class="class-stat class-stat-${tone}"><dt><span class="class-stat-icon" aria-hidden="true">${icon}</span>${label}</dt><dd>${value==null?'—':formatCount(value)}</dd></div>`).join('')}</dl>`;
}

async function runClassAction(action,button){
  const view=classFlowLocation(),section=view.section;
  if(!section?.owned||button.disabled)return;
  const menu=button.closest('.class-management-menu');
  if(menu){
    menu.open=false;
    menu.querySelector('summary').focus({preventScroll:true});
  }
  const entry=classRosterEntry(view);
  const studentId=button.dataset.student,name=button.dataset.name;
  let management=entry.data?.management;
  if(!management){
    button.disabled=true;
    try{
      management=await api(`/teacher/dashboard?sectionId=${section.id}&access=owned&facultyId=all`);
      if(!button.isConnected)return;
    }catch(error){showToast(error.message,'error');return;}
    finally{button.disabled=false;}
  }
  Object.assign(state,{teacher:management,facultyScope:'owned',academicTerm:'all',assignedFacultyId:'all',sectionId:section.id,tasks:null});
  const actions={add:()=>openStudentForm(section),invite:openJoinCodeManager,edit:()=>openSectionForm(section.id),delete:()=>deleteClass(section.id),remove:()=>removeStudent(studentId,name)};
  actions[action]?.();
}

function renderClassRoster(view){
  const entry=classRosterEntry(view),settings=classFlowSettings(view.section.id);
  const students=entry.data?.students;
  const counts=students?Object.fromEntries(classListFilters.map(({value,matches})=>[value,students.filter(matches).length])):null;
  const enrolled=counts?.all??view.section.studentCount;
  const settingsId=`class-settings-${view.section.id}`;
  const managementOpen=document.getElementById(settingsId)?.open;
  const searchFocused=document.activeElement?.id==='class-roster-search';
  const invitation=view.section.owned?`<section class="class-enrollment" aria-labelledby="class-invitation-title"><div class="class-tile-icon" aria-hidden="true">${icons.ticket}</div><div><h2 id="class-invitation-title">Class invitation code</h2><p>Invite students to join.</p></div><button type="button" class="button primary" onclick="runClassAction('invite',this)">${icons.key}View code</button></section>`:'';
  classFlowShell(view,view.section.name,`${classSummary(view,counts)}${invitation}<section class="scholar-panel class-list-panel class-flow-panel" aria-labelledby="class-list-heading">
    <div class="list-toolbar"><h2 id="class-list-heading">Class List</h2>${enrolled==null?'':`<span>${formatCount(enrolled)} ${enrolled===1?'student':'students'}</span>`}</div>
    <div class="class-roster-chips" role="group" aria-label="Filter Class List">${classListFilters.map(({value,label})=>`<button type="button" value="${value}" aria-pressed="${settings.filter===value}" onclick="setClassRosterFilter(this)">${label}${counts?` <span>${formatCount(counts[value])}</span>`:''}</button>`).join('')}</div>
    <div class="class-roster-filters">
      <label class="faculty-control icon-field"><span class="sr-only">Search students</span>${icons.search}<input id="class-roster-search" type="search" maxlength="200" placeholder="Search name or student ID" value="${escapeHtml(settings.search)}" oninput="scheduleClassFlowSearch(this,event)"></label>
      <label class="faculty-control icon-field"><span class="sr-only">Sort students</span>${icons.sort}<select onchange="classFlowSettings(classFlowLocation().section.id).sort=this.value;paintClassRoster()">${[['pending','Needs review first'],['name','Name A–Z'],['least','Least progress'],['most','Most progress']].map(([value,label])=>`<option value="${value}" ${settings.sort===value?'selected':''}>${label}</option>`).join('')}</select></label>
    </div>
    <div id="class-roster-results" aria-live="polite">${entry.loading?`<div class="class-list-skeleton" role="status" aria-busy="true"><span class="sr-only">Loading Class List</span>${Array.from({length:3},()=>'<span class="skeleton"></span>').join('')}</div>`:classFlowBody(entry,data=>classRosterResults(view,data.students),'Loading Class List')}</div></section>`,null,
    {description:['Life and Works of Rizal',view.section.teacher_name,view.section.academic_term?.trim()].filter(Boolean).join(' · '),action:classRosterManagement(view)});
  if(managementOpen)document.getElementById(settingsId).open=true;
  if(searchFocused)document.getElementById('class-roster-search').focus({preventScroll:true});
}

function classFlowBody(entry,render,label){
  if(entry.loading)return `<div role="status" aria-busy="true">${contentSkeleton(label)}</div>`;
  if(entry.error)return `<div class="faculty-query-error" role="alert"><p>${escapeHtml(entry.error)}</p><button type="button" class="button secondary" onclick="invalidateFacultyPages();route()">Try again</button></div>`;
  return render(entry.data);
}

function renderClassStudent(view){
  const entry=classFlowEntry(`student:${view.section.id}:${view.student}`,signal=>api(`/teacher/students/${encodeURIComponent(view.student)}?sectionId=${view.section.id}`,{signal}));
  const body=classFlowBody(entry,({student,quests})=>{
    activeClassQuestCard={mode:'reviewer',source:'class',permissions:{review:true},classroom:view.section,student,quests};
    return QuestCard(activeClassQuestCard);
  },'Loading Quest Card');
  classFlowShell(view,'Student Quest Card',body,entry.data?.student.name);
  if(entry.data&&nextClassPendingStudent===location.hash){
    nextClassPendingStudent=null;
    queueMicrotask(()=>openFirstClassPending());
  }
}

function renderClassFlow(){
  activeClassQuestCard=null;
  const view=classFlowLocation();
  if(view.sectionId&&!view.section)return classFlowShell(view,'Class unavailable',emptyState('Class unavailable','Choose an available class from the breadcrumb.'));
  if(view.student&&view.section)return renderClassStudent(view);
  if(view.section)return renderClassRoster(view);
  renderClassPicker(view);
}

function openFirstClassPending(after=0){
  const slots=activeClassQuestCard?.quests.filter(quest=>quest.submission?.status==='submitted').sort((a,b)=>a.quest_slot-b.quest_slot)||[];
  const next=slots.find(quest=>quest.quest_slot>after)||slots[0];
  const tile=next&&document.querySelector(`[data-quest-source="class"][data-quest-id="${Number(next.id)}"]`);
  if(!tile)return false;
  closeModal();
  tile.focus({preventScroll:true});
  openQuestCardPanel(tile);
  return true;
}

async function nextClassPending(button,after=0){
  if(openFirstClassPending(after)||button.disabled)return;
  const view=classFlowLocation(),hash=location.hash;
  const restore=beginButtonAction(button,'Finding next…');
  try{
    const roster=await fetchClassRoster(view);
    if(location.hash!==hash||!button.isConnected)return;
    const next=filteredClassRoster(roster,{search:'',sort:'pending',filter:'pending'}).find(student=>student.id!==view.student);
    if(next){
      nextClassPendingStudent=classFlowLink(view,view.section,next.id);
      location.hash=nextClassPendingStudent;
    }else{
      location.hash=classFlowLink(view,view.section);
      showToast('No more submissions to review in this class.');
    }
  }catch(error){if(button.isConnected)showToast(error.message,'error');}
  finally{if(button.isConnected)restore();}
}
