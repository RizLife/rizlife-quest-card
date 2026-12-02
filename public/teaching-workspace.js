// One selection model for the toolbar, page queries, boot and background refresh.
let facultyScopeRequest=0;
const teachingBookIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2Z"/></svg>';
function teachingSelection(sections,selection) {
  const facultyScope=selection.facultyScope==='shared'?'shared':'owned';
  const workspace=sections.filter(s=>facultyScope==='owned'?s.owned:!s.owned);
  let academicTerm=selection.academicTerm||'all';
  if(academicTerm!=='all'&&!workspace.some(s=>(s.academic_term||'')===(academicTerm==='__unassigned'?'':academicTerm)))academicTerm='all';
  const inTerm=workspace.filter(s=>academicTerm==='all'||(s.academic_term||'')===(academicTerm==='__unassigned'?'':academicTerm));
  const assignedFacultyId=facultyScope==='shared'&&inTerm.some(s=>s.teacher_id===selection.assignedFacultyId)?selection.assignedFacultyId:'all';
  const allowed=inTerm.filter(s=>assignedFacultyId==='all'||s.teacher_id===assignedFacultyId);
  const selected=allowed.find(s=>String(s.id)===String(selection.sectionId));
  return {facultyScope,academicTerm,assignedFacultyId,sectionId:selected?selected.id:'all'};
}
function facultyQuery(path) {
  const [base,query='']=path.split('?'),params=new URLSearchParams(query);
  if(!params.has('access'))params.set('access',state.facultyScope==='shared'?'shared':'owned');
  if(!params.has('term')&&state.academicTerm&&state.academicTerm!=='all')params.set('term',state.academicTerm);
  if(!params.has('facultyId'))params.set('facultyId',params.get('access')==='shared'?state.assignedFacultyId||'all':'all');
  return `${base}?${params}`;
}
function teachingWorkspaceSections(sections=state.sections) {return sections.filter(s=>state.facultyScope==='shared'?!s.owned:s.owned);}
function teachingTermSections(sections=state.sections) {return teachingWorkspaceSections(sections).filter(s=>state.academicTerm==='all'||(s.academic_term||'')===(state.academicTerm==='__unassigned'?'':state.academicTerm));}
function facultySections() {return teachingTermSections().filter(s=>state.facultyScope!=='shared'||!state.assignedFacultyId||state.assignedFacultyId==='all'||s.teacher_id===state.assignedFacultyId);}
function teachingFacultyOptions() {
  const faculty=new Map();
  for(const section of teachingTermSections()) {
    const entry=faculty.get(section.teacher_id)||{id:section.teacher_id,name:section.teacher_name,sections:0,enrollments:0};
    entry.sections++;entry.enrollments+=Number(section.studentCount)||0;faculty.set(entry.id,entry);
  }
  return [...faculty.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
function facultyScopeLabel() {
  const shared=state.facultyScope==='shared',section=facultySections().find(s=>String(s.id)===String(state.sectionId));
  const owner=shared&&state.assignedFacultyId!=='all'?teachingFacultyOptions().find(f=>f.id===state.assignedFacultyId):null;
  return [shared?'Shared classes':'My classes',shared?(owner?.name||'All shared faculty'):null,section?.name].filter(Boolean).join(' · ');
}
function teachingSectionAggregate() {return state.facultyScope==='shared'?(state.assignedFacultyId==='all'?'All shared classes':'All classes for this faculty'):'All my classes';}
function toggleTeachingWorkspace() {
  if (state.page === 'tasks') state.taskWorkspaceCollapsed = state.taskWorkspaceCollapsed === false;
  else {
    state.workspaceCollapsed = !state.workspaceCollapsed;
    try { localStorage.setItem('rizlife-workspace-collapsed', String(state.workspaceCollapsed)); } catch {}
  }
  route();
  document.getElementById('teaching-workspace-toggle')?.focus({preventScroll:true});
}
function teachingCombo(kind,label,selected,options) {
  const current=options.find(option=>String(option.id)===String(selected))||options[0],id=`teaching-${kind}`;
  return `<div class="teaching-control teaching-combobox" data-kind="${kind}"><label for="${id}-input">${label}</label><div class="teaching-input-wrap"><input id="${id}-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-options" autocomplete="off" spellcheck="false" value="${escapeHtml(current?.name||'')}" onfocus="openTeachingOptions(this)" oninput="filterTeachingOptions(this)" onkeydown="teachingOptionKey(event,this)" onblur="closeTeachingOptions(this)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></div><ul id="${id}-options" role="listbox" aria-label="${label} options" hidden>${options.map((option,index)=>`<li id="${id}-option-${index}" role="option" aria-selected="${String(option.id)===String(selected)}" data-value="${escapeHtml(option.id)}" data-label="${escapeHtml(option.name)}" onmousedown="event.preventDefault()" onclick="selectTeachingOption(this)">${kind==='faculty'?`<span class="teaching-option-avatar" aria-hidden="true">${option.id==='all'?icons.people:escapeHtml(initials(option.name))}</span>`:''}<span><b>${escapeHtml(option.name)}</b>${option.detail?`<small>${escapeHtml(option.detail)}</small>`:''}</span><span class="teaching-option-check" aria-hidden="true">${icons.check}</span></li>`).join('')}</ul><span class="sr-only teaching-option-status" role="status" aria-live="polite"></span></div>`;
}
function facultyScopeControls() {
  const shared=state.facultyScope==='shared',sections=facultySections(),terms=[...new Set(teachingWorkspaceSections().map(s=>s.academic_term||''))].sort();
  const faculty=shared?teachingFacultyOptions():[];
  const facultyOptions=[{id:'all',name:'All shared faculty',detail:`${faculty.length} faculty · ${teachingTermSections().length} accessible classes`},...faculty.map(f=>({...f,detail:`${f.sections} ${f.sections===1?'class':'classes'} · ${f.enrollments} student enrollments`}))];
  const sectionOptions=[{id:'all',name:teachingSectionAggregate()},...sections.map(s=>({id:s.id,name:s.name,detail:`${s.studentCount} ${s.studentCount===1?'student':'students'}${Number.isFinite(s.pendingReviews)?` · ${s.pendingReviews} pending`:''}`}))];
  const taskPage = state.page === 'tasks';
  const collapsed = taskPage ? state.taskWorkspaceCollapsed !== false : state.workspaceCollapsed;
  return `<section class="teaching-workspace ${collapsed?'collapsed':''}" aria-labelledby="teaching-workspace-title"><div class="teaching-workspace-heading"><h2 id="teaching-workspace-title">${teachingBookIcon} Teaching workspace</h2><p class="teaching-collapsed-summary" title="${escapeHtml(facultyScopeLabel())}">${escapeHtml(facultyScopeLabel())}${state.academicTerm!=='all'?` · ${escapeHtml(state.academicTerm==='__unassigned'?'Term not specified':state.academicTerm)}`:''}</p><button type="button" id="teaching-workspace-toggle" aria-expanded="${!collapsed}" aria-controls="teaching-workspace-body" onclick="toggleTeachingWorkspace()" aria-label="${collapsed?'Show':'Hide'} ${taskPage?'class':'teaching workspace'} filters">${icons.tasks}<span>${taskPage?(collapsed?'Class filters':'Hide filters'):(collapsed?'Show':'Hide')}</span></button></div><div id="teaching-workspace-body" ${collapsed?'hidden':''}><div class="teaching-workspace-choices" role="group" aria-label="Teaching workspace"><button type="button" id="teaching-owned" class="teaching-choice ${!shared?'selected':''}" aria-pressed="${!shared}" onclick="changeFacultyScope('facultyScope','owned')">${teachingBookIcon}<b>My classes</b><small>Your assigned classes</small></button><button type="button" id="teaching-shared" class="teaching-choice ${shared?'selected':''}" aria-pressed="${shared}" onclick="changeFacultyScope('facultyScope','shared')">${icons.people}<b>Shared classes</b><small>Collaborative faculty access</small></button></div><div class="teaching-workspace-fields ${shared?'shared':'owned'}"><label class="teaching-control"><span>Academic term</span><select id="teaching-term" aria-label="Academic term" onchange="changeFacultyScope('academicTerm',this.value)"><option value="all" ${state.academicTerm==='all'?'selected':''}>All recorded terms</option>${terms.map(term=>`<option value="${escapeHtml(term||'__unassigned')}" ${state.academicTerm===(term||'__unassigned')?'selected':''}>${escapeHtml(term||'Term not specified')}</option>`).join('')}</select></label>${shared?teachingCombo('faculty','Assigned faculty',state.assignedFacultyId||'all',facultyOptions):''}${teachingCombo('section','Class',state.sectionId,sectionOptions)}</div><div class="teaching-workspace-footer"><p id="teaching-workspace-summary" role="status" aria-live="polite">${teachingBookIcon}<span>${escapeHtml(facultyScopeLabel())}</span></p><button type="button" class="teaching-reset" onclick="resetTeachingWorkspace()">Reset<span class="sr-only"> workspace</span></button></div>${!sections.length?`<p class="teaching-workspace-empty">${shared?'No shared classes match this selection. A class owner can grant you review access.':'No assigned classes match this selection.'}</p>`:''}</div></section>`;
}
function openTeachingOptions(input) {
  if(input.dataset.restoreFocus==='true')return;
  const root=input.closest('.teaching-combobox'),list=root.querySelector('[role="listbox"]');
  list.querySelectorAll('[role="option"]').forEach(option=>{option.hidden=false;option.classList.remove('highlighted');});
  list.dataset.empty='false';list.hidden=false;input.setAttribute('aria-expanded','true');input.select();
}
function filterTeachingOptions(input) {
  const root=input.closest('.teaching-combobox'),list=root.querySelector('[role="listbox"]');list.hidden=false;input.setAttribute('aria-expanded','true');input.removeAttribute('aria-activedescendant');
  const term=input.value.toLocaleLowerCase();let count=0;
  list.querySelectorAll('[role="option"]').forEach(option=>{option.hidden=!option.textContent.toLocaleLowerCase().includes(term);option.classList.remove('highlighted');if(!option.hidden)count++;});
  list.dataset.empty=String(count===0);root.querySelector('[role="status"]').textContent=`${count} matching options`;
}
function closeTeachingOptions(input) {
  const root=input.closest('.teaching-combobox');root.querySelector('[role="listbox"]').hidden=true;
  input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
  input.value=root.querySelector('[aria-selected="true"]')?.dataset.label||input.value;
}
function teachingOptionKey(event,input) {
  if(event.key==='Escape'){event.preventDefault();closeTeachingOptions(input);return;}
  if(!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
  const list=input.closest('.teaching-combobox').querySelector('[role="listbox"]'),options=[...list.querySelectorAll('[role="option"]:not([hidden])')];
  const current=options.findIndex(option=>option.id===input.getAttribute('aria-activedescendant'));
  if(event.key==='Enter'){if(current>=0&&!list.hidden){event.preventDefault();selectTeachingOption(options[current]);}return;}
  event.preventDefault();list.hidden=false;input.setAttribute('aria-expanded','true');if(!options.length)return;
  const index=current<0?(event.key==='ArrowDown'?0:options.length-1):(current+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
  input.setAttribute('aria-activedescendant',options[index].id);options.forEach((option,i)=>option.classList.toggle('highlighted',i===index));options[index].scrollIntoView({block:'nearest'});
}
function selectTeachingOption(option) {
  const root=option.closest('.teaching-combobox'),input=root.querySelector('input');input.value=option.dataset.label;
  root.querySelector('[role="listbox"]').hidden=true;input.setAttribute('aria-expanded','false');
  if(root.dataset.kind==='faculty')void changeFacultyScope('assignedFacultyId',option.dataset.value);
  else void changeFacultySection(option.dataset.value);
}
async function changeFacultyScope(key,value) {
  if(!['facultyScope','academicTerm','assignedFacultyId'].includes(key))return;
  if(key==='facultyScope'&&!['owned','shared'].includes(value))return;
  if(state[key]===value)return;
  state[key]=value;
  if(key==='facultyScope')state.assignedFacultyId='all';
  Object.assign(state,teachingSelection(state.sections,state));
  await changeFacultySection('all',key==='facultyScope'?`teaching-${value}`:key==='academicTerm'?'teaching-term':'teaching-faculty-input');
}
async function resetTeachingWorkspace(){state.facultyScope='owned';state.academicTerm='all';state.assignedFacultyId='all';await changeFacultySection('all','teaching-owned');}
async function changeFacultySection(id,focusId='teaching-section-input') {
  if(id!=='all'&&!facultySections().some(s=>String(s.id)===String(id)))return showToast('Choose a class in your teaching workspace.','error');
  const request=++facultyScopeRequest;state.sectionId=id==='all'?'all':Number(id);state.studentReview=null;
  state.reviewSection='all';state.reviewTeacher='all';state.reviewGlobal=false;state.studentPage=1;state.reviewPage=1;state.tasks=null;state.classDirectoryPage=1;
  invalidateFacultyPages();try{localStorage.setItem('rizlife-section',state.sectionId);}catch{}
  shell(`<div class="teacher-page phase2-page">${teacherPageHeader('Academic workspace','Updating workspace',escapeHtml(facultyScopeLabel()))}${facultyScopeControls()}${contentSkeleton('Updating teaching workspace')}</div>`);
  try {
    const next=await api(`/teacher/dashboard?sectionId=${state.sectionId}`);
    if(request!==facultyScopeRequest||!state.user)return;
    state.teacher=next;route();
    const control=document.getElementById(focusId);if(control){control.dataset.restoreFocus='true';control.focus({preventScroll:true});delete control.dataset.restoreFocus;}
  }catch(error){if(request===facultyScopeRequest)errorScreen(error.message);}
}
function setGlobalFacultySearch(global) {state.reviewGlobal=Boolean(global);state.reviewTeacher='all';state.reviewPage=1;invalidateFacultyPages();teacherReviews();document.getElementById('review-search')?.focus({preventScroll:true});}
