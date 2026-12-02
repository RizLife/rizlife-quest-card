// The hash identifies the view. All class and roster data still comes from scoped endpoints.
const classFlowRequests=new Map();
let classFlowUi = {};
let classFlowSearchTimer;
let nextClassPendingStudent;
let activeClassQuestCard;
let classSettingsListeners;
const classCourseName='Life and Works of Rizal';

function resetClassFlow(){
  clearTimeout(classFlowSearchTimer);
  cancelClassFlowRequests();
  classSettingsListeners?.abort();
  classFlowUi={};
  nextClassPendingStudent=null;
  activeClassQuestCard=null;
}

function cancelClassFlowRequests(){
  for(const controller of classFlowRequests.values())controller.abort();
  classFlowRequests.clear();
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
  const [requested,query]=appRoute.hash.slice(1).split('?');
  const params=new URLSearchParams(query);
  const page=['overview','class','reviews','tasks'].includes(requested)?requested:state.page==='overview'?'overview':'class';
  const scope=params.get('scope')==='shared'?'shared':'owned';
  const sections=state.sections.filter(section=>scope==='owned'?section.owned:!section.owned);
  const facultyId=scope==='shared'?params.get('faculty'):null;
  const sectionId=page==='overview'?null:params.get('section');
  const section=sections.find(item=>String(item.id)===sectionId&&(!facultyId||item.teacher_id===facultyId));
  const faculty=facultyId||(!section?.owned&&section?.teacher_id)||null;
  return {page,scope,faculty,sections,section,sectionId,student:params.get('student'),explicitScope:params.has('scope'),global:page==='reviews'&&params.get('search')==='all'&&!sectionId&&!facultyId};
}

function classFlowSettings(sectionId){
  if(classFlowUi.user!==state.user.id)classFlowUi={user:state.user.id,roster:{}};
  if(!sectionId)return classFlowUi;
  return classFlowUi.roster[sectionId]??={search:'',sort:'name',filter:'all',submittedOnly:false};
}

function classFlowLink(view,section,student){
  return classFlowUrl({page:section&&view.page==='overview'?'class':view.page,scope:view.scope,faculty:view.faculty,section:section?.id,student});
}

function classScopeLinks(view){
  return `<nav class="class-scope${view.page==='reviews'?'':' class-browser-tabs'}" aria-label="Class access">${[
    ['owned','My classes',teachingBookIcon],['shared','Shared classes',icons.people]
  ].map(([scope,label,icon])=>`<a href="${classFlowUrl({page:view.page,scope})}" ${scope===view.scope?'aria-current="page"':''}>${view.page==='reviews'?'':icon}${label}</a>`).join('')}</nav>`;
}

function classTrail(view,studentName){
  const roots=[[view.page==='reviews'?'Reviews':view.page==='tasks'?'Tasks':'Classes','#'+view.page]];
  if(view.explicitScope||view.sectionId||view.faculty)roots.push([view.scope==='shared'?'Shared classes':'My classes',classFlowUrl({page:view.page,scope:view.scope})]);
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
    ${detail?'':classScopeLinks(view)}
    ${body}</div>`);
}

function classTeacherCards(view,search,faculty,limit=Infinity){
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
  const heading=view.page==='overview'?'h3':'h2';
  return `<div class="class-faculty-list">${matches.slice(0,limit).map(teacher=>`<a class="class-tile class-faculty-tile" href="${escapeHtml(classFlowUrl({page:view.page,scope:'shared',faculty:teacher.id}))}">
    <div class="class-tile-identity">${avatarMarkup(teacher,'default')}<div><${heading}>${escapeHtml(teacher.name)}</${heading}><p>${formatCount(teacher.classes)} shared ${teacher.classes===1?'class':'classes'}</p></div></div>
    ${['class','tasks'].includes(view.page)?'':classPendingBadge(teacher.pending)}<span class="class-tile-arrow" aria-hidden="true">${icons.chevron}</span></a>`).join('')}</div>${moreClassPickerResults(matches.length,limit,'faculty members')}`;
}

function classPendingBadge(count){
  return count>0?`<span class="class-pending-badge">${formatCount(count)} to review</span>`:'';
}

function classProgress(value,max,label){
  return `<span class="class-progress" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuenow="${value}" aria-valuemax="${max}"><i style="width:${Math.min(100,value/max*100)}%"></i></span>`;
}

function classCards(view,search,academicTerm='all',limit=Infinity){
  const term=search.trim().toLocaleLowerCase();
  const matches=view.sections.filter(section=>(!view.faculty||section.teacher_id===view.faculty)&&
    (academicTerm==='all'||(section.academic_term||'')===academicTerm)&&
    `${section.name} ${section.academic_term||''}`.toLocaleLowerCase().includes(term));
  if(!matches.length)return emptyState(term?'No classes found':'No classes yet',term?'Try another class name or academic term.':view.scope==='owned'?'Your assigned classes will appear here.':'Classes in this workspace will appear here.');
  const reviews=view.page==='reviews',heading=view.page==='overview'?'h3':'h2';
  return `<div class="${reviews?'class-tile-grid':'class-faculty-list'} faculty-class-directory">${matches.slice(0,limit).map(section=>{
    const students=Number.isFinite(section.studentCount)?`${formatCount(section.studentCount)} ${section.studentCount===1?'student':'students'}`:'';
    const details=[section.academic_term?.trim(),students].filter(Boolean).join(' · ');
    if(!reviews)return `<a class="class-tile class-section-row" href="${escapeHtml(classFlowLink(view,section))}">
      <div class="class-tile-identity"><span class="class-tile-icon" aria-hidden="true">${teachingBookIcon}</span><div><${heading}>${escapeHtml(section.name)}</${heading}><p>${classCourseName}</p>${details?`<p>${escapeHtml(details)}</p>`:''}</div></div>
      ${view.page!=='class'&&Number.isFinite(section.verifiedProgress)?`<div class="class-tile-progress"><span>${section.verifiedProgress}% verified</span>${classProgress(section.verifiedProgress,100,'Published quest progress')}</div>`:''}
      ${view.page==='class'?'':classPendingBadge(section.pendingReviews)}<span class="class-tile-arrow" aria-hidden="true">${icons.chevron}</span></a>`;
    return `<a class="class-tile" href="${escapeHtml(classFlowLink(view,section))}">
    <div class="class-tile-icon" aria-hidden="true">${teachingBookIcon}</div>
    <div><h2>${escapeHtml(section.name)}</h2>${section.academic_term?.trim()?`<p>${escapeHtml(section.academic_term.trim())}</p>`:''}</div>
    <p class="class-review-count">Pending reviews <strong>${formatCount(section.pendingReviews)}</strong></p>
    <span class="class-tile-action">Open reviews <span aria-hidden="true">→</span></span></a>`;
  }).join('')}</div>${moreClassPickerResults(matches.length,limit,'classes')}`;
}

function moreClassPickerResults(total,limit,label){
  return total>limit?`<div class="class-picker-more"><span>${formatCount(limit)} of ${formatCount(total)} ${label}</span><button type="button" class="button secondary" onclick="showMoreClasses()">Show more</button></div>`:'';
}

function classPickerSettings(view){
  const settings=classFlowSettings();
  const key=`${view.page}:${view.scope}:${view.faculty||''}`;
  return (settings.pickers??={})[key]??={search:'',term:'all',limit:12};
}

function classPickerContext(view){
  const teachers=view.scope==='shared'&&!view.faculty;
  const sharedSection=view.sections.find(section=>section.teacher_id===view.faculty);
  const directory=(teachers||(view.faculty&&!sharedSection))?sharedFacultyEntry():null;
  const facultyName=sharedSection?.teacher_name||directory?.data?.faculty.find(person=>person.id===view.faculty)?.name;
  return {...view,teachers,directory,facultyName};
}

function classPickerResults(view,settings){
  if(view.teachers)return classFlowBody(view.directory,data=>classTeacherCards(view,settings.search,data.faculty,settings.limit),'Loading faculty');
  if(view.faculty&&!view.sections.some(section=>section.teacher_id===view.faculty))return classFlowBody(view.directory,()=>view.facultyName
    ?emptyState('No classes available','This faculty member has no active classes available in your workspace.')
    :emptyState('Faculty unavailable','Choose an active faculty member.'),'Loading faculty');
  return classCards(view,settings.search,settings.term,settings.limit);
}

function classPickerBody(view,{overview=false}={}){
  const {teachers}=view;
  const label=teachers?'Search teacher name':'Search classes';
  const settings=classPickerSettings(view);
  const scopedSections=view.sections.filter(section=>!view.faculty||section.teacher_id===view.faculty);
  const terms=[...new Set(scopedSections.map(section=>section.academic_term||''))].sort();
  if(settings.term!=='all'&&!terms.includes(settings.term))settings.term='all';
  const search=settings.search;
  const showSearch=teachers||scopedSections.length>1||search;
  return `${showSearch?`<div class="class-picker-controls"><label class="faculty-control class-search"><span${overview?' class="sr-only"':''}>${label}</span><span class="icon-field">${icons.search}<input id="class-flow-search" type="search" maxlength="100" placeholder="${teachers?'Search teacher name':'Class name or academic term'}" value="${escapeHtml(search)}" oninput="scheduleClassFlowSearch(this,event)"></span></label>
    ${!teachers&&!overview&&terms.length>1?`<label class="faculty-control"><span>Academic term</span><select onchange="filterClassPickerTerm(this.value)"><option value="all">All terms</option>${terms.map(term=>`<option value="${escapeHtml(term)}" ${term===settings.term?'selected':''}>${escapeHtml(term||'Term not specified')}</option>`).join('')}</select></label>`:''}</div>`:''}
    <div id="class-picker-results" aria-live="polite">${classPickerResults(view,settings)}</div>`;
}

function renderClassPicker(routeView){
  const view=classPickerContext(routeView),reviews=view.page==='reviews';
  const title=view.facultyName||(view.faculty?'Faculty directory':reviews?'Submission reviews':view.page==='tasks'?'Course tasks':'Classes');
  classFlowShell(view,title,`<section class="scholar-panel class-flow-panel">${classPickerBody(view)}</section>`,null,
    {description:reviews&&!view.faculty?'Review quest submissions, provide feedback, and track review progress across your classes.':''});
}

function sharedFacultyEntry(){
  return classFlowEntry('faculty-directory',signal=>api('/teacher/faculty',{signal}));
}

function filterClassPickerTerm(term){
  const view=classPickerContext(classFlowLocation()),settings=classPickerSettings(view);
  settings.term=term;
  settings.limit=12;
  paintClassPicker(view,settings);
}

function paintClassPicker(view,settings){if(view.page==='tasks'){renderTaskWorkspace();return;}
  document.getElementById('class-picker-results').innerHTML=classPickerResults(view,settings);
}

function showMoreClasses(){
  const view=classPickerContext(classFlowLocation()),settings=classPickerSettings(view);
  const firstNew=settings.limit;
  settings.limit+=12;
  paintClassPicker(view,settings);
  document.querySelectorAll('#class-picker-results .class-tile')[firstNew]?.focus();
}

function scheduleClassFlowSearch(input,event){
  const view=classFlowLocation();
  const roster=input.id==='class-roster-search';
  const settings=roster?classFlowSettings(view.section.id):classPickerSettings(view);
  settings.search=input.value;
  if(!roster)settings.limit=12;
  clearTimeout(classFlowSearchTimer);
  if(event?.isComposing)return;
  const hash=appRoute.hash;
  classFlowSearchTimer=setTimeout(()=>{
    if(appRoute.hash!==hash||!input.isConnected)return;
    if(roster)return paintClassRoster();
    paintClassPicker(classPickerContext(view),settings);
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
  const channel=key.split(':')[0];
  const prefix=`class-flow:${state.user.id}:${channel}`;
  const cached=state.facultyPages[cacheKey];
  if(cached){
    cached.hash=appRoute.hash;
    return cached;
  }
  classFlowRequests.get(channel)?.abort();
  for(const id of Object.keys(state.facultyPages))if(id===prefix||id.startsWith(prefix+':'))delete state.facultyPages[id];
  const controller=new AbortController();
  classFlowRequests.set(channel,controller);
  const entry={loading:true,hash:appRoute.hash};
  state.facultyPages[cacheKey]=entry;
  load(controller.signal).then(data=>{entry.data=data;}).catch(error=>{
    if(!controller.signal.aborted)entry.error=error.message;
  }).finally(()=>{
    if(classFlowRequests.get(channel)===controller)classFlowRequests.delete(channel);
    entry.loading=false;
    if(!controller.signal.aborted&&state.facultyPages[cacheKey]===entry&&appRoute.hash===entry.hash)route();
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

function filteredClassRoster(students,{search='',sort='name',filter='all'}){
 const term=search.trim().toLocaleLowerCase();
 return students.filter(s=>(filter!=='pending'||s.submitted>0)&&(!term||(s.name+' '+(s.student_number||'')).toLocaleLowerCase().includes(term))).sort((a,b)=>sort==='id'?String(a.student_number||'').localeCompare(String(b.student_number||''),undefined,{numeric:true})||rosterStudentOrder(a,b):sort==='recent'?new Date(b.recent_at||0)-new Date(a.recent_at||0)||rosterStudentOrder(a,b):sort==='pending'?b.submitted-a.submitted||rosterStudentOrder(a,b):rosterStudentOrder(a,b));
}
function classStudentReviewUrl(view,id){return classFlowUrl({page:'reviews',scope:view.scope,faculty:view.faculty,section:view.section.id,student:id});}
function classRosterResults(view,students){
 const shown=filteredClassRoster(students,classFlowSettings(view.section.id));
 if(!students.length)return emptyState('No students enrolled yet',view.section.owned?'Share your class invitation code to get started.':'Students will appear here once enrolled.',icons.people);
 if(!shown.length)return emptyState('No matching students','Try another name or student ID.',icons.search);
 return '<table class="faculty-table class-roster-table" aria-label="Class List"><thead><tr><th>Student name</th><th>Student ID</th><th>Last activity</th><th>Actions</th></tr></thead><tbody>'+shown.map(student=>{
 const href=escapeHtml(classStudentReviewUrl(view,student.id));
 return '<tr><th scope="row" data-label="Student"><a href="'+href+'">'+escapeHtml(student.name)+'</a></th><td data-label="Student ID">'+escapeHtml(student.student_number||'ID not recorded')+'</td><td data-label="Last activity">'+(student.recent_at?formatDate(student.recent_at):'No activity recorded')+'</td><td class="class-roster-row-actions"><a class="table-link" href="'+href+'">View reviews</a>'+(view.section.owned?'<details class="student-actions"><summary aria-label="More options for '+escapeHtml(student.name)+'">&hellip;</summary><button type="button" class="text-button danger-link" data-student="'+escapeHtml(student.id)+'" data-name="'+escapeHtml(student.name)+'" onclick="runClassAction(&quot;remove&quot;,this)">Remove student</button></details>':'')+'</td></tr>';
 }).join('')+'</tbody></table>';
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
    ['Enrollment',[['invite','Manage invitation code',icons.ticket],['add','Enroll student',icons.personAdd],['import','Import roster',icons.people]]],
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
  if(action==='invite')return openJoinCodeManager(section.id);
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
  const actions={import:openStudentImport,add:()=>openStudentForm(section),invite:openJoinCodeManager,edit:()=>openSectionForm(section.id),delete:()=>deleteClass(section.id),remove:()=>removeStudent(studentId,name)};
  actions[action]?.();
}

function classInvitationContents(entry){
  const status=entry.data;
  const label=entry.loading?'Loading code':entry.error?'Retry code status':status?.active?'View code':status?.revoked?'Generate new code':'Create code';
  const description=entry.loading?'Checking invitation code status.':entry.error?'Invitation code status could not be loaded.':status?.active?'Active · Ready to invite students':status?.revoked?'Previous code revoked. Generate a new code to invite students.':'Create a code to invite students.';
  return `<div class="class-tile-icon" aria-hidden="true">${icons.ticket}</div><div><h2 id="class-invitation-title">Class invitation code</h2><p ${entry.error?'role="alert"':''}>${description}</p></div><button type="button" class="button primary" ${entry.loading?'disabled aria-busy="true"':''} onclick="${entry.error?'retryClassInvitationStatus()':"runClassAction('invite',this)"}">${entry.loading?'':status?.active?icons.key:icons.plus}${label}</button>`;
}

function updateClassInvitationStatus(sectionId,status){
  if(!state.sections.some(section=>section.owned&&String(section.id)===String(sectionId)))return;
  const entry={loading:false,data:{active:Boolean(status.active),revoked:Boolean(status.revoked)},hash:appRoute.hash};
  state.facultyPages[`class-flow:${state.user.id}:invitation:${sectionId}`]=entry;
  const panel=document.querySelector('.class-enrollment[data-section-id]');
  if(panel?.dataset.sectionId===String(sectionId))panel.innerHTML=classInvitationContents(entry);
}

function retryClassInvitationStatus(){
  const view=classFlowLocation();
  if(!view.section?.owned)return;
  delete state.facultyPages[`class-flow:${state.user.id}:invitation:${view.section.id}`];
  renderClassRoster(view);
}

function renderClassRoster(view){
  const entry=classRosterEntry(view),settings=classFlowSettings(view.section.id);
  const students=entry.data?.students;
  const counts=students?Object.fromEntries(classListFilters.map(({value,matches})=>[value,students.filter(matches).length])):null;
  const enrolled=counts?.all??view.section.studentCount;
  const settingsId=`class-settings-${view.section.id}`;
  const managementOpen=document.getElementById(settingsId)?.open;
  const searchFocused=document.activeElement?.id==='class-roster-search';
  const invitation=view.section.owned?`<section class="class-enrollment" data-section-id="${view.section.id}" aria-labelledby="class-invitation-title">${classInvitationContents(classFlowEntry(`invitation:${view.section.id}`,signal=>api(`/teacher/sections/${view.section.id}/join-code`,{signal}).then(({active,revoked})=>({active,revoked}))))}</section>`:'';
  classFlowShell(view,view.section.name,`${invitation}<section class="scholar-panel class-list-panel class-flow-panel" aria-labelledby="class-list-heading">
    <div class="list-toolbar"><h2 id="class-list-heading">Class List</h2>${enrolled==null?'':`<span>${formatCount(enrolled)} ${enrolled===1?'student':'students'}</span>`}</div>
    <div class="class-roster-filters" ${students?.length===0?'hidden':''}>
      <label class="faculty-control icon-field"><span class="sr-only">Search students</span>${icons.search}<input id="class-roster-search" type="search" maxlength="200" placeholder="Search name or student ID" value="${escapeHtml(settings.search)}" oninput="scheduleClassFlowSearch(this,event)"></label>
      <label class="faculty-control icon-field"><span class="sr-only">Sort students</span>${icons.sort}<select onchange="classFlowSettings(classFlowLocation().section.id).sort=this.value;paintClassRoster()">${[['name','Name A-Z'],['id','Student ID'],['recent','Last activity']].map(([value,label])=>`<option value="${value}" ${settings.sort===value?'selected':''}>${label}</option>`).join('')}</select></label>
    </div>
    <div id="class-roster-results" aria-live="polite">${entry.loading?`<div class="class-list-skeleton" role="status" aria-busy="true"><span class="sr-only">Loading Class List</span>${Array.from({length:3},()=>'<span class="skeleton"></span>').join('')}</div>`:classFlowBody(entry,data=>classRosterResults(view,data.students),'Loading Class List')}</div></section>`,null,
    {description:[classCourseName,view.section.teacher_name,view.section.academic_term?.trim()].filter(Boolean).join(' · '),action:classRosterManagement(view)});
  if(managementOpen)document.getElementById(settingsId).open=true;
  if(searchFocused)document.getElementById('class-roster-search').focus({preventScroll:true});
}

function classFlowBody(entry,render,label){
  if(entry.loading)return label==='Loading faculty'?`<div class="class-picker-loading" role="status" aria-label="Loading faculty" aria-busy="true">${'<span class="skeleton"></span>'.repeat(3)}</div>`:`<div role="status" aria-busy="true">${contentSkeleton(label)}</div>`;
  if(entry.error)return `<div class="faculty-query-error" role="alert"><p>${escapeHtml(entry.error)}</p><button type="button" class="button secondary" onclick="invalidateFacultyPages();route()">Try again</button></div>`;
  return render(entry.data);
}

function renderClassStudent(view){
  const entry=classFlowEntry(`student:${view.section.id}:${view.student}`,signal=>api(`/teacher/students/${encodeURIComponent(view.student)}?sectionId=${view.section.id}`,{signal}));
  const body=classFlowBody(entry,({student,quests})=>{
    activeClassQuestCard={mode:'reviewer',source:'class',permissions:{review:true},classroom:view.section,student,quests};
    return QuestCard(activeClassQuestCard);
  },'Loading Quest Card');
  classFlowShell(view,'Student reviews',`<a class="button secondary" href="${escapeHtml(classFlowUrl({scope:view.scope,faculty:view.faculty,section:view.section.id}))}">Back to Class</a>${body}`,entry.data?.student.name);
  if(entry.data&&nextClassPendingStudent===appRoute.hash){
    nextClassPendingStudent=null;
    queueMicrotask(()=>openFirstClassPending());
  }
}

function renderClassFlow(){
  activeClassQuestCard=null;
  const view=classFlowLocation();
  if(view.sectionId&&!view.section)return classFlowShell(view,'Class unavailable',emptyState('Class unavailable','Choose an available class from the breadcrumb.'));
  if(view.student&&view.section){location.replace(classStudentReviewUrl(view,view.student));return;}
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
  const view=classFlowLocation(),hash=appRoute.hash;
  const restore=beginButtonAction(button,'Finding next…');
  try{
    const roster=await fetchClassRoster(view);
    if(appRoute.hash!==hash||!button.isConnected)return;
    const next=filteredClassRoster(roster,{search:'',sort:'pending',filter:'pending'}).find(student=>student.id!==view.student);
    if(next){
      nextClassPendingStudent=classFlowLink(view,view.section,next.id);
      appRoute.hash=nextClassPendingStudent;
    }else{
      appRoute.hash=classFlowLink(view,view.section);
      showToast('No more submissions to review in this class.');
    }
  }catch(error){if(button.isConnected)showToast(error.message,'error');}
  finally{if(button.isConnected)restore();}
}
