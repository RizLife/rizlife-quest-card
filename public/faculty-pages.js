// Paged faculty workspace. All scopes and permissions are rechecked by the server.
let facultyScopeRequest=0;
const facultyRequests=new Map();
let facultySearchTimer;
function beginButtonAction(button,label='Saving...') {
  const html=button.innerHTML, width=button.style?.minWidth, height=button.style?.minHeight, position=button.style?.position;
  const box=button.getBoundingClientRect?.();
  if(box&&button.style){button.style.minWidth=`${box.width}px`;button.style.minHeight=`${box.height}px`;button.style.position='relative';}
  button.disabled=true;button.setAttribute?.('aria-busy','true');
  button.innerHTML=`<span class="action-label-space" aria-hidden="true">${html}</span><span class="action-pending-label"><span class="button-spinner" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
  return ()=>{button.disabled=false;button.innerHTML=html;button.removeAttribute?.('aria-busy');if(button.style){button.style.minWidth=width;button.style.minHeight=height;button.style.position=position;}};
}
function facultyQuery(path) {
  const [base,query='']=path.split('?'), params=new URLSearchParams(query);
  if(!params.has('access'))params.set('access',state.facultyScope||'all');
  if(!params.has('term')&&state.academicTerm&&state.academicTerm!=='all')params.set('term',state.academicTerm);
  return `${base}?${params}`;
}
function facultySections() {
  return state.sections.filter(s=>(state.facultyScope==='all'||(state.facultyScope==='owned'?s.owned:!s.owned))
    && (state.academicTerm==='all'||(s.academic_term||'')===(state.academicTerm==='__unassigned'?'':state.academicTerm)));
}
function facultyScopeLabel() {
  const section=state.sections.find(s=>String(s.id)===String(state.sectionId));
  return section?.name || ({owned:'My sections',shared:'Other authorized sections'})[state.facultyScope] || 'All authorized sections';
}
function facultyScopeControls(allowAll=true) {
  const sections=facultySections(), terms=[...new Set(state.sections.map(s=>s.academic_term||''))].sort();
  const select=`<label class="faculty-control"><span>Section</span><select aria-label="Section scope" onchange="changeFacultySection(this.value)">${allowAll?`<option value="all" ${state.sectionId==='all'?'selected':''}>All in this scope</option>`:''}${sections.map(s=>`<option value="${s.id}" ${String(s.id)===String(state.sectionId)?'selected':''}>${escapeHtml(s.name)}${s.academic_term?` · ${escapeHtml(s.academic_term)}`:''}</option>`).join('')}</select></label>`;
  return `<div class="faculty-scope-controls"><label class="faculty-control"><span>Access</span><select aria-label="Faculty access scope" onchange="changeFacultyScope('facultyScope',this.value)">${[['all','All authorized sections'],['owned','My sections'],['shared','Other authorized sections']].map(([id,label])=>`<option value="${id}" ${state.facultyScope===id?'selected':''}>${label}</option>`).join('')}</select></label><label class="faculty-control"><span>Academic term</span><select aria-label="Academic term" onchange="changeFacultyScope('academicTerm',this.value)"><option value="all">All recorded terms</option>${terms.map(term=>`<option value="${escapeHtml(term||'__unassigned')}" ${state.academicTerm===(term||'__unassigned')?'selected':''}>${escapeHtml(term||'Term not specified')}</option>`).join('')}</select></label>${sections.length>12?facultySectionCombobox(sections):select}</div>`;
}
function facultySectionCombobox(sections) {
  const selected=sections.find(s=>String(s.id)===String(state.sectionId));
  const name=selected?`${selected.name}${selected.academic_term?` · ${selected.academic_term}`:''}`:'All in this scope';
  return `<div class="faculty-control faculty-combobox"><label for="faculty-section-search">Section</label><input id="faculty-section-search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="faculty-section-options" autocomplete="off" value="${escapeHtml(name)}" onfocus="openFacultyOptions(this)" oninput="filterFacultyOptions(this)" onkeydown="facultyOptionKey(event,this)" onblur="closeFacultyOptions(this)"><ul id="faculty-section-options" role="listbox" aria-label="Authorized sections" hidden>${[{id:'all',name:'All in this scope'},...sections].map((s,index)=>`<li id="faculty-option-${index}" role="option" aria-selected="${String(s.id)===String(state.sectionId)}" data-value="${s.id}" data-label="${escapeHtml(s.name)}"><button type="button" tabindex="-1" onmousedown="event.preventDefault()" onclick="selectFacultyOption(this)">${escapeHtml(s.name)}${s.academic_term?` · ${escapeHtml(s.academic_term)}`:''}</button></li>`).join('')}</ul><span class="sr-only" id="faculty-option-status" role="status"></span></div>`;
}
function openFacultyOptions(input){const list=document.querySelector('#faculty-section-options');list.hidden=false;input.setAttribute('aria-expanded','true');input.select();}
function filterFacultyOptions(input){openFacultyOptionsList(input);const term=input.value.toLocaleLowerCase();let count=0;document.querySelectorAll('#faculty-section-options li').forEach(li=>{li.hidden=!li.textContent.toLocaleLowerCase().includes(term);if(!li.hidden)count++;});document.querySelector('#faculty-section-options').dataset.empty=String(count===0);input.removeAttribute('aria-activedescendant');document.querySelector('#faculty-option-status').textContent=`${count} matching sections`;}
function openFacultyOptionsList(input){document.querySelector('#faculty-section-options').hidden=false;input.setAttribute('aria-expanded','true');}
function closeFacultyOptions(input){document.querySelector('#faculty-section-options')?.setAttribute('hidden','');input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');const selected=facultySections().find(s=>String(s.id)===String(state.sectionId));input.value=selected?`${selected.name}${selected.academic_term?` · ${selected.academic_term}`:''}`:'All in this scope';}
function selectFacultyOption(button){const li=button.closest('li');void changeFacultySection(li.dataset.value);}
function facultyOptionKey(event,input){
  if(event.key==='Escape'){event.preventDefault();closeFacultyOptions(input);return;}
  if(!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
  const options=[...document.querySelectorAll('#faculty-section-options li:not([hidden])')];
  const current=options.findIndex(li=>li.id===input.getAttribute('aria-activedescendant'));
  if(event.key==='Enter'){if(current>=0){event.preventDefault();void changeFacultySection(options[current].dataset.value);}return;}
  event.preventDefault();openFacultyOptionsList(input);
  if(!options.length)return;
  const index=current<0?(event.key==='ArrowDown'?0:options.length-1):(current+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
  input.setAttribute('aria-activedescendant',options[index].id);
  options.forEach((li,i)=>li.classList.toggle('highlighted',i===index));
  options[index].scrollIntoView({block:'nearest'});
}
function invalidateFacultyPages(){for(const controller of facultyRequests.values())controller.abort();facultyRequests.clear();state.facultyPages={};}
async function changeFacultyScope(key,value){state[key]=value;await changeFacultySection('all');}
async function changeFacultySection(id) {
  const request=++facultyScopeRequest;
  state.sectionId=id==='all'?'all':Number(id);
  state.reviewSection='all';state.reviewTeacher='all';state.studentPage=1;state.reviewPage=1;state.tasks=null;
  invalidateFacultyPages();
  try{localStorage.setItem('rizlife-section',state.sectionId);}catch{}
  shell(`<div class="teacher-page">${teacherPageHeader('Academic workspace','Updating scope',escapeHtml(facultyScopeLabel()),facultyScopeControls())}${contentSkeleton('Updating faculty scope')}</div>`);
  try {
    const next=await api(`/teacher/dashboard?sectionId=${state.sectionId}`);
    if(request!==facultyScopeRequest||!state.user)return;
    state.teacher=next;route();
  }catch(error){if(request===facultyScopeRequest)errorScreen(error.message);}
}
function facultyPagePath(mode) {
  const review=mode==='reviews';
  const params=new URLSearchParams({sectionId:String(state.sectionId||'all'),search:review?state.reviewSearch:state.studentSearch,
    status:review?state.reviewStatus:state.studentStatus,sort:review?state.reviewSort:state.studentSort,page:String(review?state.reviewPage:state.studentPage)});
  if(review){params.set('owner',state.reviewTeacher);if(state.reviewFrom)params.set('from',state.reviewFrom);if(state.reviewTo)params.set('through',state.reviewTo);}
  return facultyQuery(`/teacher/${review?'reviews':'directory'}?${params}`);
}
function facultyPage(mode) {
  state.facultyPages ||= {};
  const key=`${state.user.id}:${facultyPagePath(mode)}`;
  if(state.facultyPages[key])return state.facultyPages[key];
  // At most the active page per workspace is cached; returning from a dialog uses it.
  for(const oldKey of Object.keys(state.facultyPages))if(state.facultyPages[oldKey].mode===mode)delete state.facultyPages[oldKey];
  const entry={mode,loading:true,data:null,error:null};state.facultyPages[key]=entry;
  const controller=new AbortController();facultyRequests.get(mode)?.abort();facultyRequests.set(mode,controller);
  const path=facultyPagePath(mode),userId=state.user.id;
  api(path,{signal:controller.signal}).then(data=>{
    if(controller.signal.aborted||state.user?.id!==userId||path!==facultyPagePath(mode))return;
    entry.data=data;entry.loading=false;
    const pageKey=mode==='reviews'?'reviewPage':'studentPage',max=Math.max(1,Math.ceil(data.total/data.pageSize));
    if(state[pageKey]>max){state[pageKey]=max;route();return;}
    if(state.page===(mode==='reviews'?'reviews':'class'))route();
  }).catch(error=>{
    if(controller.signal.aborted||state.user?.id!==userId)return;
    entry.loading=false;entry.error=error.message;
    if(path===facultyPagePath(mode)&&state.page===(mode==='reviews'?'reviews':'class'))route();
  });
  return entry;
}
function retryFacultyPage(mode){invalidateFacultyPages();mode==='reviews'?teacherReviews():teacherSections();}
function facultyPageBody(entry,mode,render) {
  if(entry.loading)return `<div class="faculty-page-loading" role="status" aria-busy="true">${contentSkeleton('Loading results')}<span class="sr-only">Loading ${mode==='reviews'?'submissions':'students'}.</span></div>`;
  if(entry.error)return `<div class="faculty-query-error" role="alert"><p>${escapeHtml(entry.error)}</p><button class="button secondary" onclick="retryFacultyPage('${mode}')">Retry results</button></div>`;
  return render(entry.data);
}
function facultySearch(kind,input,event){state[`${kind}Search`]=input.value;state[`${kind}Page`]=1;if(event?.isComposing)return;clearTimeout(facultySearchTimer);facultySearchTimer=setTimeout(()=>{if(state.user?.role!=='teacher'||state.page!==(kind==='review'?'reviews':'class'))return;kind==='review'?teacherReviews():teacherSections();},250);}
function facultyStatus(status){return `<span class="status-pill ${status}">${({submitted:'Pending',verified:'Approved',rejected:'Returned'})[status]||escapeHtml(status)}</span>`;}
function renderFacultyOverview() {
  const d=state.teacher,s=d.summary;
  let sections=[...(d.sections||[])];
  if(state.sectionSort==='progress')sections.sort((a,b)=>(b.verifiedProgress??-1)-(a.verifiedProgress??-1));else sections.sort((a,b)=>b.pendingReviews-a.pendingReviews||a.name.localeCompare(b.name));
  shell(`<div class="teacher-page phase2-page">${teacherPageHeader("The scholar's desk",'Faculty overview',`Monitor academic progress in ${escapeHtml(facultyScopeLabel())}.`,`${facultyScopeControls()}${!state.sections.length?'<button class="button primary" onclick="openSectionForm()">Create class</button>':''}`)}
    <section class="teacher-metrics faculty-kpis" aria-label="Selected scope metrics">${teacherMetric('Active sections',s.activeSections,'Owned and explicitly shared sections','tasks')}${teacherMetric('Enrolled students',s.total,'Unique active students in this scope','people')}${teacherMetric('Pending reviews',s.pending,'Latest attempts awaiting a decision','review')}${teacherMetric('Approved submissions',s.approved,'Latest approved attempts, including archived quests','check')}</section>
    <section class="faculty-completion scholar-panel"><div><h2>Student quest completion</h2><p>${s.possible?`${s.verified} of ${s.possible} published student–quest assignments approved`:'No published quests assigned yet'}</p><small>${s.completed} students completed every published assignment in this scope.</small></div><div><strong>${s.percent===null?'—':`${s.percent}%`}</strong><div class="progress-track"><i style="width:${s.percent||0}%"></i></div></div></section>
    <section class="scholar-panel faculty-section-summary"><div class="scholar-panel-head"><div><h2>Section progress</h2><p>Showing ${Math.min(6,sections.length)} of ${sections.length} authorized sections in this scope.</p></div><label class="faculty-control"><span>Sort sections</span><select onchange="state.sectionSort=this.value;teacherOverview()"><option value="pending">Pending reviews</option><option value="progress" ${state.sectionSort==='progress'?'selected':''}>Completion rate</option></select></label></div>${facultySectionTable(sections.slice(0,6))}<a class="table-link" href="#class">View complete class directory</a></section>
    <section class="teacher-workspace-grid"><article class="scholar-panel"><div class="scholar-panel-head"><div><h2>Priority review queue</h2><p>Oldest pending submissions first.</p></div><a class="table-link" href="#reviews">${s.pending} pending</a></div>${d.queue.length?`<div class="faculty-priority-list">${d.queue.map(item=>`<button type="button" onclick="openReview(${item.id})"><span><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name)} · Quest ${item.quest_slot} · ${escapeHtml(item.teacher_name)}</small><span>${escapeHtml(item.title)}</span></span><time>${formatDate(item.submitted_at)}</time><span>Review</span></button>`).join('')}</div>`:emptyState('Review queue is clear','New pending submissions will appear here.')}</article><article class="scholar-panel"><div class="scholar-panel-head"><h2>Recent academic activity</h2></div>${recentActivityList(d.activity||[])}</article></section>
  </div>`);
}
function facultySectionTable(sections) {
  if(!sections.length)return emptyState('No sections in this scope','Choose another access scope or recorded academic term.');
  return `<div class="responsive-table" tabindex="0" aria-label="Section progress table"><table class="faculty-table"><thead><tr><th>Section / assigned faculty</th><th>Students</th><th>Published quests</th><th>Pending</th><th>Completion</th></tr></thead><tbody>${sections.map(s=>`<tr><td><button class="table-link" onclick="changeFacultySection(${s.id})">${escapeHtml(s.name)}</button><small>${escapeHtml(s.teacher_name)} · ${s.owned?'My section':'Review access'}<br>${escapeHtml(s.academic_term||'Term not specified')}</small></td><td>${s.studentCount} ${s.studentCount===1?'student':'students'}</td><td>${s.taskCount}</td><td>${s.pendingReviews}</td><td>${s.verifiedProgress===null?'No published assignments':`<span class="mini-progress"><i style="width:${s.verifiedProgress}%"></i></span> ${s.verifiedProgress}%`}</td></tr>`).join('')}</tbody></table></div>`;
}
function renderFacultyReviews() {
  const entry=facultyPage('reviews'),counts=entry.data?.counts;
  const owners=[...new Map(facultySections().map(s=>[s.teacher_id,s.teacher_name])).entries()];
  const labels=[['all','All submissions'],['pending','Pending'],['returned','Returned'],['verified','Approved']];
  shell(`<div class="teacher-page phase2-page">${teacherPageHeader('Shared RizLife review desk','Submission reviews',`Review submitted work in ${escapeHtml(facultyScopeLabel())}.`,facultyScopeControls())}
    <section class="scholar-panel review-desk"><div class="review-summary" aria-label="Review summary">${labels.map(([key,label])=>`<div class="review-summary-item"><span>${label}</span><strong>${counts?counts[key]:'—'}</strong></div>`).join('')}</div>
    <div class="review-filters" role="group" aria-label="Submission status">${labels.map(([key,label])=>`<button class="review-filter ${state.reviewStatus===key?'active':''}" type="button" aria-pressed="${state.reviewStatus===key}" onclick="setReviewStatus('${key}')">${label}</button>`).join('')}</div>
    <div class="faculty-filter-toolbar"><label class="faculty-control faculty-search"><span>Search submissions</span><input type="search" id="review-search" maxlength="200" value="${escapeHtml(state.reviewSearch)}" placeholder="Student, ID, section, quest or faculty" oninput="searchReviews(this,event)"></label><label class="faculty-control"><span>Assigned faculty</span><select onchange="state.reviewTeacher=this.value;state.reviewPage=1;teacherReviews()"><option value="all">All faculty in scope</option>${owners.map(([id,name])=>`<option value="${escapeHtml(id)}" ${state.reviewTeacher===id?'selected':''}>${escapeHtml(name)}</option>`).join('')}</select></label>
    ${[['reviewFrom','From'],['reviewTo','Through']].map(([key,label])=>`<label class="faculty-control"><span>${label} · Manila</span><input type="date" value="${escapeHtml(state[key])}" onchange="state.${key}=this.value;state.reviewPage=1;teacherReviews()"></label>`).join('')}
    <label class="faculty-control"><span>Sort</span><select onchange="state.reviewSort=this.value;state.reviewPage=1;teacherReviews()"><option value="oldest">Oldest first</option><option value="newest" ${state.reviewSort==='newest'?'selected':''}>Newest first</option></select></label><button class="button secondary" onclick="resetReviewControls()">Reset filters</button></div>
    <p class="faculty-query-note">Counts follow your search, faculty and date filters. Status tabs show latest attempts.</p>
    ${facultyPageBody(entry,'reviews',data=>`${data.items.length?`<div class="responsive-table" tabindex="0" aria-label="Submission results"><table class="faculty-table faculty-review-table"><thead><tr><th>Student / section</th><th>Quest</th><th>Assigned faculty</th><th>Status</th><th>Submitted · Manila</th><th>Action</th></tr></thead><tbody>${data.items.map(facultyReviewRow).join('')}</tbody></table></div>`:emptyState('No matching submissions','Try another search, status, faculty or date range.')}${pagination('review',state.reviewPage,Math.max(1,Math.ceil(data.total/data.pageSize)),data.total)}`)}
    </section></div>`);
}
function facultyReviewRow(item){return `<tr><td><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name)} · ${escapeHtml(item.student_number||'ID not recorded')}</small></td><td><span>Quest ${String(item.quest_slot||'').padStart(2,'0')}</span><small>${escapeHtml(item.title)}</small></td><td>${escapeHtml(item.teacher_name)}${item.cross_section?'<small>Cross-section review</small>':''}</td><td>${facultyStatus(item.status)}</td><td><time>${formatDate(item.submitted_at)}</time></td><td><button class="button secondary" onclick="openReview(${Number(item.id)})">${item.status==='submitted'?'Review':'View decision'}</button></td></tr>`;}
function findFacultyReview(id){return [...Object.values(state.facultyPages||{}).flatMap(entry=>entry.data?.items||[]),...(state.teacher?.reviews||state.teacher?.queue||[]),...(state.teacher?.notifications||[])].find(row=>Number(row.id)===Number(id));}
async function loadFacultyHistory(id,page){const container=document.getElementById(`review-history-${id}`);if(!container)return;container.setAttribute('aria-busy','true');container.querySelectorAll('button').forEach(button=>button.disabled=true);try{const {submission}=await api(`/teacher/submissions/${id}?historyPage=${page}`);if(!container.isConnected)return;const item=findFacultyReview(id);if(item)Object.assign(item,submission);container.outerHTML=reviewHistory(submission);const next=document.getElementById(`review-history-${id}`);next.open=true;next.querySelector('summary').focus();}catch(error){if(container.isConnected){container.removeAttribute('aria-busy');container.querySelectorAll('button').forEach(button=>button.disabled=false);}showToast(error.message,'error');}}
function facultyReviewAccountability(item){return `<dl class="faculty-review-metadata"><div><dt>Assigned faculty</dt><dd>${escapeHtml(item.teacher_name||'Faculty')}</dd></div><div><dt>Reviewed by</dt><dd>${escapeHtml(item.reviewer_name||'Awaiting review')}</dd></div><div><dt>Review date</dt><dd>${item.reviewed_at?formatDate(item.reviewed_at):'Not reviewed'}</dd></div><div><dt>Submission attempt</dt><dd>${item.attempt_number||1}</dd></div>${item.cross_section||item.reviewed_by&&item.teacher_id!==item.reviewed_by?'<div><dt>Review type</dt><dd>Cross-section review</dd></div>':''}</dl>`;}
function renderFacultyDirectory() {
  const entry=facultyPage('students'),selected=state.sections.find(s=>String(s.id)===String(state.sectionId));
  const sections=facultySections().filter(s=>!state.classSearch||`${s.name} ${s.teacher_name} ${s.academic_term||''}`.toLocaleLowerCase().includes(state.classSearch.toLocaleLowerCase()));
  const sectionPage=Number(state.classDirectoryPage)||1, pages=Math.max(1,Math.ceil(sections.length/8));state.classDirectoryPage=Math.min(sectionPage,pages);
  shell(`<div class="teacher-page phase2-page">${teacherPageHeader('Learning community','Classes',`Student progress and class ownership in ${escapeHtml(facultyScopeLabel())}.`,`<button class="button primary" onclick="openSectionForm()">${icons.plus}Create class</button>`)}${facultyScopeControls()}
    <section class="scholar-panel faculty-class-directory"><div class="scholar-panel-head"><div><h2>Class directory</h2><p>${sections.length} ${sections.length===1?'section':'sections'} · ownership stays with the assigned faculty.</p></div><label class="faculty-control"><span>Find a class</span><input type="search" maxlength="100" value="${escapeHtml(state.classSearch||'')}" onchange="state.classSearch=this.value;state.classDirectoryPage=1;teacherSections()" placeholder="Section or assigned faculty"></label></div>${facultySectionTable(sections.slice((state.classDirectoryPage-1)*8,state.classDirectoryPage*8))}${pages>1?`<nav class="pagination" aria-label="Class directory pages"><button class="button secondary" ${state.classDirectoryPage===1?'disabled':''} onclick="state.classDirectoryPage--;teacherSections()">Previous classes</button><span>${state.classDirectoryPage} of ${pages}</span><button class="button secondary" ${state.classDirectoryPage===pages?'disabled':''} onclick="state.classDirectoryPage++;teacherSections()">Next classes</button></nav>`:''}</section>
    <section class="scholar-panel class-list-panel"><div class="list-toolbar"><div><h2>${escapeHtml(selected?.name||'Student directory')}</h2><p>${selected?`${escapeHtml(selected.teacher_name)} · ${escapeHtml(selected.academic_term||'Term not specified')} · ${selected.owned?'Class owner':'Review access only'}`:'Search active enrollments across the selected scope.'}</p></div>${selected?.owned?`<div class="header-actions"><button class="button primary" onclick="openStudentForm()">Add student</button><button class="button secondary" onclick="openStudentImport()">Import roster</button><details class="faculty-settings"><summary>Class settings</summary><div><button class="text-button" onclick="openReviewAccess()">Review access</button><button class="text-button" onclick="openJoinCodeManager()">Class invitation code</button><button class="text-button" onclick="openSectionForm(${selected.id})">Edit section</button><button class="text-button danger-link" onclick="deleteClass(${selected.id})">Delete section</button></div></details></div>`:''}</div>
    <div class="faculty-filter-toolbar"><label class="faculty-control faculty-search"><span>Search students</span><input type="search" id="student-search" maxlength="200" value="${escapeHtml(state.studentSearch)}" placeholder="Name, Student ID, email or section" oninput="searchStudents(this,event)"></label><label class="faculty-control"><span>Progress status</span><select onchange="state.studentStatus=this.value;state.studentPage=1;teacherSections()">${[['all','All active students'],['revision','Needs revision'],['review','Awaiting review'],['complete','Published quests complete']].map(([key,label])=>`<option value="${key}" ${state.studentStatus===key?'selected':''}>${label}</option>`).join('')}</select></label><label class="faculty-control"><span>Sort students</span><select onchange="state.studentSort=this.value;state.studentPage=1;teacherSections()">${[['name','Alphabetical'],['progress','Progress'],['recent','Recent activity']].map(([key,label])=>`<option value="${key}" ${state.studentSort===key?'selected':''}>${label}</option>`).join('')}</select></label></div>
    ${facultyPageBody(entry,'students',data=>`${data.items.length?`<div class="responsive-table" tabindex="0" aria-label="Student directory"><table class="faculty-table"><thead><tr><th>Student / ID</th><th>Section</th><th>Enrollment</th><th>Quest completion</th><th>Pending</th><th>Action</th></tr></thead><tbody>${data.items.map(s=>`<tr><td><b>${escapeHtml(s.name)}</b><small>${escapeHtml(s.student_number||'ID not recorded')}${s.email?`<br>${escapeHtml(s.email)}`:''}</small></td><td>${escapeHtml(s.section_name)}</td><td>${s.invitationPending?'Account setup pending':'Active'}</td><td>${s.taskCount?`${s.verified}/${s.taskCount} approved`:'No published quests'}</td><td>${s.submitted}</td><td><button class="button secondary" onclick="openStudent('${s.id}',${s.section_id})">View progress</button>${selected?.owned?`<button class="text-button danger-link" onclick="removeStudent('${s.id}')">Remove</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:emptyState('No matching students','Choose another search or progress status.')}${pagination('student',state.studentPage,Math.max(1,Math.ceil(data.total/data.pageSize)),data.total)}`)}
    </section></div>`);
}
async function renderFacultyTasks() {
  const section=state.sections.find(s=>String(s.id)===String(state.sectionId));
  if(!section)return shell(`<div class="teacher-page phase2-page">${teacherPageHeader('Course activities','Course tasks','Choose one section to inspect its 24-slot Quest Card.',facultyScopeControls())}${emptyState('Select a section','Quest definitions and publishing belong to the class owner.')}</div>`);
  if(!state.tasks){const id=state.sectionId;shell(`<div class="teacher-page phase2-page">${teacherPageHeader('Course activities','Course tasks',escapeHtml(section.name),facultyScopeControls())}${contentSkeleton('Loading class quests')}</div>`);try{const data=await api(`/teacher/quests?sectionId=${id}`);if(id!==state.sectionId||state.page!=='tasks')return;state.tasks=data;return renderFacultyTasks();}catch(error){if(id===state.sectionId&&state.page==='tasks')errorScreen(error.message);return;}}
  const quests=state.tasks.quests,filtered=quests.filter(q=>(!state.taskSearch||q.title.toLocaleLowerCase().includes(state.taskSearch.toLocaleLowerCase()))&&(!state.taskStatus||state.taskStatus==='all'||(state.taskStatus==='published'?q.active:state.taskStatus==='draft'?q.draft:!q.active&&!q.draft)));
  shell(`<div class="teacher-page phase2-page">${teacherPageHeader('Course activities','Course tasks',`${escapeHtml(section.name)} · ${escapeHtml(section.teacher_name)} · ${quests.length} assigned · ${quests.filter(q=>q.active).length} published`,`${facultyScopeControls()}${section.owned?`<button class="button primary" onclick="openTaskForm()">${icons.plus}Create task</button>`:''}`)}${!section.owned?'<p class="faculty-permission-note">Review access only. The assigned faculty manages quests, enrollment and class settings.</p>':''}<div class="faculty-task-toolbar">${questViewToggle()}<label class="faculty-control"><span>Search quests</span><input type="search" maxlength="120" value="${escapeHtml(state.taskSearch||'')}" onchange="state.taskSearch=this.value;teacherTasks()"></label><label class="faculty-control"><span>Publication</span><select onchange="state.taskStatus=this.value;teacherTasks()">${[['all','All slots'],['published','Published'],['draft','Draft'],['archived','Archived']].map(([key,label])=>`<option value="${key}" ${(state.taskStatus||'all')===key?'selected':''}>${label}</option>`).join('')}</select></label></div>
    ${state.questView==='card'?`<section class="quest-card-panel teacher-quest-card"><header class="quest-card-head"><div><h2>24-slot Quest Card</h2><p>${section.owned?'Select a slot to create or edit a quest.':'Open an assigned quest to read its instructions.'}</p></div></header><div class="quest-card-grid">${Array.from({length:24},(_,i)=>facultyQuestSlot(i+1,quests.find(q=>Number(q.quest_slot)===i+1),filtered,section.owned)).join('')}</div></section>`:`<section class="scholar-panel"><div class="responsive-table" tabindex="0" aria-label="Course tasks"><table class="faculty-table"><thead><tr><th>Slot</th><th>Quest</th><th>Publication</th><th>Approved</th><th>Pending</th><th>Action</th></tr></thead><tbody>${filtered.map(q=>`<tr><td>${q.quest_slot}</td><td>${escapeHtml(q.title)}</td><td>${q.draft?'Draft':q.active?'Published':'Archived'}</td><td>${q.completed_count||0}/${q.student_count||0}</td><td>${q.pending_count||0}</td><td><button class="button secondary" onclick="${section.owned?'openTaskForm':'readFacultyQuest'}(${q.id})">${section.owned?'Edit task':'Read quest'}</button></td></tr>`).join('')||'<tr><td colspan="6">No quests match these filters.</td></tr>'}</tbody></table></div></section>`}</div>`);
}
function facultyQuestSlot(slot,quest,filtered,owned){
  const excluded=quest&&!filtered.some(q=>q.id===quest.id),label=quest?(quest.draft?'Draft':quest.active?'Published':'Archived'):'Unassigned';
  return `<button type="button" class="quest-slot ${quest?'teacher-filled':'teacher-empty'} ${excluded?'quest-filtered':''}" ${excluded||!quest&&!owned?'disabled':''} ${quest?`onclick="${owned?'openTaskForm':'readFacultyQuest'}(${quest.id})"`:owned?`onclick="openTaskForm(null,${slot})"`:''} aria-label="Quest ${slot}: ${escapeHtml(quest?.title|| (owned?'Add quest':'Unassigned; class owner can add a quest'))}"><span class="quest-slot-number">${String(slot).padStart(2,'0')}</span><strong class="faculty-quest-title">${escapeHtml(quest?.title|| (owned?'Add quest':'Not assigned'))}</strong><small>${excluded?'Filtered out':label}${quest?` · ${quest.pending_count||0} pending`:''}</small></button>`;
}
function readFacultyQuest(id){const q=state.tasks?.quests.find(item=>Number(item.id)===Number(id));if(!q)return;openModal(`${dialogHeader('Read-only quest',q.title)}<div class="detail-block"><span>Instructions</span><p class="preserve-lines">${escapeHtml(q.description)}</p></div><div class="detail-block"><span>Evidence requirement</span><p>${escapeHtml(q.requirement)}</p></div><p class="dialog-description">Only the assigned faculty can change this quest.</p><div class="dialog-actions"><button class="button secondary" onclick="closeModal()">Close</button></div>`);}
