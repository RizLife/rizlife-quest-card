// The hash identifies the view. All class and roster data still comes from scoped endpoints.
let classFlowRequest;
let classFlowUi = {};
let classFlowSearchTimer;
let nextClassPendingStudent;
let activeClassQuestCard;

function resetClassFlow(){
  clearTimeout(classFlowSearchTimer);
  classFlowRequest?.abort();
  classFlowUi={};
  nextClassPendingStudent=null;
  activeClassQuestCard=null;
}

function classFlowUrl({scope='owned',faculty,section,student}={}){
  const params=new URLSearchParams({scope});
  if(faculty)params.set('faculty',faculty);
  if(section)params.set('section',section);
  if(student)params.set('student',student);
  return '#class?'+params;
}

function classFlowLocation(){
  const params=new URLSearchParams(location.hash.split('?')[1]);
  const scope=params.get('scope')==='shared'?'shared':'owned';
  const sections=state.sections.filter(section=>scope==='owned'?section.owned:!section.owned);
  const facultyId=scope==='shared'?params.get('faculty'):null;
  const sectionId=params.get('section');
  const section=sections.find(item=>String(item.id)===sectionId&&(!facultyId||item.teacher_id===facultyId));
  const faculty=facultyId||(!section?.owned&&section?.teacher_id)||null;
  return {scope,faculty,sections,section,sectionId,student:params.get('student')};
}

function classFlowSettings(sectionId){
  if(classFlowUi.user!==state.user.id)classFlowUi={user:state.user.id,teacherSearch:'',classSearch:'',roster:{}};
  if(!sectionId)return classFlowUi;
  return classFlowUi.roster[sectionId]??={search:'',sort:'pending',filter:'all',submittedOnly:false};
}

function classFlowLink(view,section,student){
  return classFlowUrl({scope:view.scope,faculty:view.faculty,section:section?.id,student});
}

function classBreadcrumb(view,studentName){
  const roots=[['Classes',classFlowUrl()], [view.scope==='shared'?'Shared classes':'My classes',classFlowUrl({scope:view.scope})]];
  const teacher=view.sections.find(section=>section.teacher_id===view.faculty);
  if(teacher)roots.push([teacher.teacher_name,classFlowLink(view)]);
  if(view.section)roots.push([view.section.name,classFlowLink(view,view.section)]);
  if(view.student&&view.section)roots.push([studentName||'Student Quest Card',classFlowLink(view,view.section,view.student)]);
  return `<nav class="class-crumbs" aria-label="Breadcrumb"><ol>${roots.map(([label,href],index)=>index===roots.length-1?`<li aria-current="page">${escapeHtml(label)}</li>`:`<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`).join('')}</ol></nav>`;
}

function classFlowShell(view,title,body,studentName){
  const top=view.sectionId||view.faculty;
  shell(`<div class="teacher-page phase2-page class-flow">${classBreadcrumb(view,studentName)}
    ${teacherPageHeader('Learning community',title,'',top?'':`<button type="button" class="button primary" onclick="openSectionForm()">${icons.plus}Create class</button>`)}
    ${top?'':`<nav class="class-scope" aria-label="Class access">${[['owned','My classes'],['shared','Shared classes']].map(([scope,label])=>`<a href="${classFlowUrl({scope})}" ${scope===view.scope?'aria-current="page"':''}>${label}</a>`).join('')}</nav>`}
    ${body}</div>`);
}

function classTeacherCards(sections,search){
  const teachers=new Map();
  for(const section of sections){
    const teacher=teachers.get(section.teacher_id)||{id:section.teacher_id,name:section.teacher_name,classes:0,students:0,pending:0};
    teacher.classes++;
    teacher.students+=Number(section.studentCount)||0;
    teacher.pending+=Number(section.pendingReviews)||0;
    teachers.set(teacher.id,teacher);
  }
  const term=search.trim().toLocaleLowerCase();
  const matches=[...teachers.values()].filter(teacher=>teacher.name.toLocaleLowerCase().includes(term))
    .sort((a,b)=>b.pending-a.pending||a.name.localeCompare(b.name));
  if(!matches.length)return emptyState('No teachers found',term?'Clear your search to see teachers with shared classes.':'A class owner can grant you review access.')+
    (term?'<button type="button" class="button secondary" onclick="clearClassFlowSearch()">Clear search</button>':'');
  return `<div class="class-tile-grid">${matches.map(teacher=>`<a class="class-tile" href="${escapeHtml(classFlowUrl({scope:'shared',faculty:teacher.id}))}">
    <div class="class-tile-identity">${avatarMarkup(teacher,'default')}<div><h2>${escapeHtml(teacher.name)}</h2><p>${teacher.classes} ${teacher.classes===1?'class':'classes'} · ${formatCount(teacher.students)} student enrollments</p></div></div>
    ${classPendingBadge(teacher.pending)}</a>`).join('')}</div>`;
}

function classPendingBadge(count){
  return count>0?`<span class="class-pending-badge">${formatCount(count)} to review</span>`:'';
}

function classProgress(value,max,label){
  return `<span class="class-progress" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuenow="${value}" aria-valuemax="${max}"><i style="width:${Math.min(100,value/max*100)}%"></i></span>`;
}

function classCards(view,search){
  const term=search.trim().toLocaleLowerCase();
  const matches=view.sections.filter(section=>(!view.faculty||section.teacher_id===view.faculty)&&
    `${section.name} ${section.academic_term||''}`.toLocaleLowerCase().includes(term));
  if(!matches.length)return emptyState('No classes found',term?'Try another class name or academic term.':'Classes in this workspace will appear here.');
  return `<div class="class-tile-grid faculty-class-directory">${matches.map(section=>`<a class="class-tile" href="${escapeHtml(classFlowLink(view,section))}">
    <div><h2>${escapeHtml(section.name)}</h2><p>${escapeHtml(section.academic_term||'Term not specified')} · ${formatCount(section.studentCount)} ${Number(section.studentCount)===1?'student':'students'}</p></div>
    ${Number.isFinite(section.verifiedProgress)?`<div class="class-tile-progress"><span>${section.verifiedProgress}% verified</span>${classProgress(section.verifiedProgress,100,'Published quest progress')}</div>`:'<p>No published quest progress yet</p>'}
    ${classPendingBadge(section.pendingReviews)}</a>`).join('')}</div>`;
}

function renderClassPicker(view){
  const teachers=view.scope==='shared'&&!view.faculty;
  const faculty=view.sections.find(section=>section.teacher_id===view.faculty);
  const label=teachers?'Search teacher name':'Search classes';
  const settings=classFlowSettings();
  const search=teachers?settings.teacherSearch:settings.classSearch;
  classFlowShell(view,faculty?.teacher_name||'Classes',`<section class="scholar-panel class-flow-panel"><label class="faculty-control class-search"><span>${label}</span>
    <input id="class-flow-search" type="search" maxlength="100" placeholder="${teachers?'Search teacher name':'Class name or academic term'}" value="${escapeHtml(search)}" oninput="scheduleClassFlowSearch(this,event)"></label>
    <div id="class-picker-results" aria-live="polite">${teachers?classTeacherCards(view.sections,search):classCards(view,search)}</div></section>`);
}

function scheduleClassFlowSearch(input,event){
  const view=classFlowLocation();
  const teachers=view.scope==='shared'&&!view.faculty;
  const roster=input.id==='class-roster-search';
  classFlowSettings(roster?view.section.id:null)[roster?'search':teachers?'teacherSearch':'classSearch']=input.value;
  clearTimeout(classFlowSearchTimer);
  if(event?.isComposing)return;
  const hash=location.hash;
  classFlowSearchTimer=setTimeout(()=>{
    if(location.hash!==hash||!input.isConnected)return;
    if(roster)return paintClassRoster();
    document.getElementById('class-picker-results').innerHTML=teachers?classTeacherCards(view.sections,input.value):classCards(view,input.value);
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
  if(state.facultyPages[cacheKey])return state.facultyPages[cacheKey];
  classFlowRequest?.abort();
  for(const id of Object.keys(state.facultyPages))if(id.startsWith('class-flow:'))delete state.facultyPages[id];
  const controller=new AbortController();
  classFlowRequest=controller;
  const entry={loading:true};
  state.facultyPages[cacheKey]=entry;
  const hash=location.hash;
  load(controller.signal).then(data=>{entry.data=data;}).catch(error=>{
    if(!controller.signal.aborted)entry.error=error.message;
  }).finally(()=>{
    entry.loading=false;
    if(!controller.signal.aborted&&state.facultyPages[cacheKey]===entry&&location.hash===hash)route();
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

function filteredClassRoster(students,{search,sort,filter}){
  const term=search.trim().toLocaleLowerCase();
  return students.filter(student=>{
    if(term&&!student.name.toLocaleLowerCase().includes(term)&&!String(student.student_number||'').toLocaleLowerCase().includes(term))return false;
    if(filter==='pending')return student.submitted>0;
    if(filter==='complete')return student.verified===24;
    if(filter==='new')return !(student.verified||student.submitted||student.rejected||student.recent_at);
    return true;
  }).sort((a,b)=>{
    const primary=sort==='pending'?b.submitted-a.submitted:sort==='least'?a.verified-b.verified:sort==='most'?b.verified-a.verified:0;
    return primary||rosterStudentOrder(a,b);
  });
}

function classRosterResults(view,students){
  const shown=filteredClassRoster(students,classFlowSettings(view.section.id));
  if(!shown.length)return emptyState('No students found',students.length?'Try another search or filter.':'Enrolled students will appear here.');
  return `<p class="class-roster-count">${formatCount(shown.length)} of ${formatCount(students.length)} students</p>
    <table class="faculty-table class-roster-table" aria-label="Class roster"><thead><tr>${['Student','Student ID','Verified','Pending','Last activity'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${shown.map(student=>`<tr><th scope="row" data-label="Student"><a href="${escapeHtml(classFlowLink(view,view.section,student.id))}">${escapeHtml(student.name)}</a>${student.invitationPending?'<small>Account setup pending</small>':''}
      ${view.section.owned?`<button type="button" class="text-button class-remove-student" data-student="${escapeHtml(student.id)}" data-name="${escapeHtml(student.name)}" onclick="runClassAction('remove',this)">Remove</button>`:''}</th>
      <td data-label="Student ID">${escapeHtml(student.student_number||'—')}</td><td data-label="Verified"><span>${student.verified}/24</span>${classProgress(student.verified,24,'Verified quests')}</td>
      <td data-label="Pending">${classPendingBadge(student.submitted)}</td><td data-label="Last activity">${student.recent_at?`<time datetime="${escapeHtml(student.recent_at)}">${formatDate(student.recent_at)}</time>`:'—'}</td></tr>`).join('')}</tbody></table>`;
}

function classRosterEntry(view){
  return classFlowEntry(`roster:${view.scope}:${view.section.id}`,async signal=>{
    const id=view.section.id;
    const dashboard=view.section.owned?api(`/teacher/dashboard?sectionId=${id}&access=owned&facultyId=all`,{signal}).catch(()=>null):null;
    const [students,management]=await Promise.all([fetchClassRoster(view,signal),dashboard]);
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

function classRosterManagement(view){
  if(!view.section.owned)return '';
  return `<div class="header-actions"><button type="button" class="button primary" onclick="runClassAction('add',this)">Add student</button>
    <button type="button" class="button secondary" onclick="runClassAction('import',this)">Import roster</button>
    <details class="faculty-settings" id="class-settings-${view.section.id}"><summary>Class settings</summary><div>
    ${[['access','Review access'],['invite','Class invitation code'],['edit','Edit class'],['delete','Delete class']].map(([action,label])=>`<button type="button" class="text-button" onclick="runClassAction('${action}',this)">${label}</button>`).join('')}
    </div></details></div>`;
}

async function runClassAction(action,button){
  const view=classFlowLocation(),section=view.section;
  if(!section?.owned||button.disabled)return;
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
  const actions={add:openStudentForm,import:openStudentImport,access:openReviewAccess,invite:openJoinCodeManager,edit:()=>openSectionForm(section.id),delete:()=>deleteClass(section.id),remove:()=>removeStudent(studentId,name)};
  actions[action]?.();
}

function renderClassRoster(view){
  const entry=classRosterEntry(view),settings=classFlowSettings(view.section.id);
  const settingsId=`class-settings-${view.section.id}`;
  const managementOpen=document.getElementById(settingsId)?.open;
  const searchFocused=document.activeElement?.id==='class-roster-search';
  classFlowShell(view,view.section.name,`<section class="scholar-panel class-list-panel class-flow-panel"><div class="list-toolbar"><div><h2>Student roster</h2><p>${escapeHtml(view.section.teacher_name)} · ${escapeHtml(view.section.academic_term||'Term not specified')}</p></div>${classRosterManagement(view)}</div>
    <div class="class-roster-filters">
      <label class="faculty-control class-search"><span>Search students</span><input id="class-roster-search" type="search" maxlength="200" placeholder="Name or student ID" value="${escapeHtml(settings.search)}" oninput="scheduleClassFlowSearch(this,event)"></label>
      <label class="faculty-control"><span>Sort students</span><select onchange="classFlowSettings(classFlowLocation().section.id).sort=this.value;paintClassRoster()">${[['pending','Needs review first'],['name','A-Z'],['least','Least progress'],['most','Most progress']].map(([value,label])=>`<option value="${value}" ${settings.sort===value?'selected':''}>${label}</option>`).join('')}</select></label>
    </div><div class="class-roster-chips" role="group" aria-label="Filter roster">${[['all','All'],['pending','Has pending'],['complete','Complete'],['new','Not started']].map(([value,label])=>`<button type="button" class="button secondary" value="${value}" aria-pressed="${settings.filter===value}" onclick="setClassRosterFilter(this)">${label}</button>`).join('')}</div>
    <div id="class-roster-results" aria-live="polite">${classFlowBody(entry,data=>classRosterResults(view,data.students),'Loading roster')}</div></section>`);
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
