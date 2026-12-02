// Paged faculty workspace. All scopes and permissions are rechecked by the server.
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
function invalidateFacultyPages(){for(const controller of facultyRequests.values())controller.abort();facultyRequests.clear();if(typeof classFlowRequest!=='undefined')classFlowRequest?.abort();state.facultyPages={};}
function facultyPagePath(mode) {
  const review=mode==='reviews';
  const params=new URLSearchParams({sectionId:String(state.sectionId||'all'),search:review?state.reviewSearch:state.studentSearch,
    status:review?state.reviewStatus:state.studentStatus,sort:review?state.reviewSort:state.studentSort,page:String(review?state.reviewPage:state.studentPage)});
  if(review&&state.reviewGlobal){params.set('access','all');params.set('term','all');params.set('facultyId','all');params.set('sectionId','all');}
  if(review&&typeof classFlowLocation==='function'&&state.page==='reviews'){
    const view=classFlowLocation();
    params.set('access',view.global?'all':view.scope);
    params.set('term','all');
    params.set('facultyId',view.faculty||'all');
    params.set('sectionId',view.sectionId||'all');
  }
  if(review)params.set('pageSize',String(state.reviewPageSize||20));
  if(review){params.set('owner',state.reviewTeacher);if(state.reviewFrom)params.set('from',state.reviewFrom);if(state.reviewTo)params.set('through',state.reviewTo);}
  return facultyQuery(`/teacher/${review?(state.reviewMode==='students'?'review-students':'reviews'):'directory'}?${params}`);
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
  shell(`<div class="teacher-page phase2-page">${teacherPageHeader("The scholar's desk",'Faculty overview',`Monitor academic progress in ${escapeHtml(facultyScopeLabel())}.`,`${!state.sections.length?'<button class="button primary" onclick="openSectionForm()">Create class</button>':''}`)}${facultyScopeControls()}
    <section class="teacher-metrics faculty-kpis" aria-label="Selected scope metrics">${teacherMetric('Active classes',s.activeSections,'Owned and explicitly shared classes','tasks')}${teacherMetric('Enrolled students',s.total,'Unique active students in this scope','people')}${teacherMetric('Pending reviews',s.pending,'Latest attempts awaiting a decision','review')}${teacherMetric('Approved submissions',s.approved,'Latest approved attempts, including archived quests','check')}</section>
    <section class="faculty-completion scholar-panel"><div><h2>Student quest completion</h2><p>${s.possible?`${formatCount(s.verified)} of ${formatCount(s.possible)} published student–quest assignments approved`:'No published quests assigned yet'}</p><small>${s.completed} students completed every published assignment in this scope.</small></div><div><strong>${s.percent===null?'—':`${s.percent}%`}</strong><div class="progress-track"><i style="width:${s.percent||0}%"></i></div></div></section>
    <section class="scholar-panel faculty-section-summary"><div class="scholar-panel-head"><div><h2>Class progress</h2><p>Showing ${Math.min(6,sections.length)} of ${sections.length} authorized classes in this scope.</p></div><label class="faculty-control"><span>Sort sections</span><select onchange="state.sectionSort=this.value;teacherOverview()"><option value="pending">Pending reviews</option><option value="progress" ${state.sectionSort==='progress'?'selected':''}>Completion rate</option></select></label></div>${facultySectionTable(sections.slice(0,6))}<a class="table-link" href="#class">View complete class directory</a></section>
    <section class="teacher-workspace-grid"><article class="scholar-panel"><div class="scholar-panel-head"><div><h2>Priority review queue</h2><p>Oldest pending submissions first.</p></div><a class="table-link" href="#reviews">${formatCount(s.pending)} pending</a></div>${d.queue.length?`<div class="faculty-priority-list">${d.queue.map(item=>`<button type="button" onclick="openReview(${item.id})"><span><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name)} · Quest ${item.quest_slot} · ${escapeHtml(item.teacher_name)}</small><span>${escapeHtml(item.title)}</span></span><time>${formatDate(item.submitted_at)}</time><span>Review</span></button>`).join('')}</div>`:emptyState('Review queue is clear','New pending submissions will appear here.')}</article><article class="scholar-panel"><div class="scholar-panel-head"><h2>Recent academic activity</h2></div>${recentActivityList(d.activity||[])}</article></section>
  </div>`);
}
function facultySectionTable(sections) {
  if(!sections.length)return emptyState('No classes in this scope','Choose another access scope or recorded academic term.');
  return `<div class="responsive-table" tabindex="0" aria-label="Class progress table"><table class="faculty-table"><thead><tr><th>Class / assigned faculty</th><th>Students</th><th>Published quests</th><th>Pending</th><th>Completion</th></tr></thead><tbody>${sections.map(s=>`<tr><td><button class="table-link" onclick="changeFacultySection(${s.id})">${escapeHtml(s.name)}</button><small>${escapeHtml(s.teacher_name)} · ${s.owned?'My section':'Review access'}<br>${escapeHtml(s.academic_term||'Term not specified')}</small></td><td>${s.studentCount} ${s.studentCount===1?'student':'students'}</td><td>${s.taskCount}</td><td>${s.pendingReviews}</td><td>${s.verifiedProgress===null?'No published assignments':`<span class="mini-progress"><i style="width:${s.verifiedProgress}%"></i></span> ${s.verifiedProgress}%`}</td></tr>`).join('')}</tbody></table></div>`;
}
function renderFacultyReviews() {
  const view=classFlowLocation();
  if(view.sectionId&&!view.section)return classFlowShell(view,'Class unavailable',emptyState('Class unavailable','Choose a class you have review access to.'));
  if(!view.section&&!view.global)return renderClassPicker(view);
  return renderReviewDesk(view);
}
function facultyReviewRow(item){return `<tr><td data-label="Student"><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name)} · ${escapeHtml(item.student_number||'ID not recorded')}</small></td><td data-label="Quest"><span>Quest ${String(item.quest_slot||'').padStart(2,'0')}</span><small>${escapeHtml(item.title)}</small></td><td data-label="Assigned faculty">${escapeHtml(item.teacher_name)}${item.cross_section?'<small>Cross-section review</small>':''}</td><td data-label="Status">${facultyStatus(item.status)}</td><td data-label="Submitted"><time>${formatDate(item.submitted_at)}</time></td><td><button class="button secondary" onclick="openReview(${Number(item.id)})">${item.status==='submitted'?'Review':'View decision'}</button></td></tr>`;}
function findFacultyReview(id){return [...(typeof studentReviewItems==='function'?studentReviewItems():[]),...Object.values(state.facultyPages||{}).flatMap(entry=>entry.data?.items||[]),...(state.teacher?.reviews||state.teacher?.queue||[]),...(state.teacher?.notifications||[])].find(row=>Number(row.id)===Number(id));}
async function loadFacultyHistory(id,page){const container=document.getElementById(`review-history-${id}`);if(!container)return;container.setAttribute('aria-busy','true');container.querySelectorAll('button').forEach(button=>button.disabled=true);try{const {submission}=await api(`/teacher/submissions/${id}?historyPage=${page}`);if(!container.isConnected)return;const item=findFacultyReview(id);if(item)Object.assign(item,submission);container.outerHTML=reviewHistory(submission);const next=document.getElementById(`review-history-${id}`);next.open=true;next.querySelector('summary').focus();}catch(error){if(container.isConnected){container.removeAttribute('aria-busy');container.querySelectorAll('button').forEach(button=>button.disabled=false);}showToast(error.message,'error');}}
function facultyReviewAccountability(item){return `<dl class="faculty-review-metadata"><div><dt>Assigned faculty</dt><dd>${escapeHtml(item.teacher_name||'Faculty')}</dd></div><div><dt>Reviewed by</dt><dd>${escapeHtml(item.reviewer_name||'Awaiting review')}</dd></div><div><dt>Review date</dt><dd>${item.reviewed_at?formatDate(item.reviewed_at):'Not reviewed'}</dd></div><div><dt>Submission attempt</dt><dd>${item.attempt_number||1}</dd></div>${item.cross_section||item.reviewed_by&&item.teacher_id!==item.reviewed_by?'<div><dt>Review type</dt><dd>Cross-section review</dd></div>':''}</dl>`;}
function renderFacultyDirectory(){renderClassFlow();}
function readFacultyQuest(id){const q=state.tasks?.quests.find(item=>Number(item.id)===Number(id));if(!q)return;openModal(`${dialogHeader('Read-only quest',q.title)}<div class="detail-block"><span>Instructions</span><p class="preserve-lines">${escapeHtml(q.description)}</p></div><div class="detail-block"><span>Evidence requirement</span><p>${escapeHtml(q.requirement)}</p></div><p class="dialog-description">Only the assigned faculty can change this quest.</p><div class="dialog-actions"><button class="button secondary" onclick="closeModal()">Close</button></div>`);}
