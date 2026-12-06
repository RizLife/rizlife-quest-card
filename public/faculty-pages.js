// Paged faculty workspace. All scopes and permissions are rechecked by the server.
const facultyRequests=new Map();
const dashboardQueries=new WeakMap();
let facultySearchTimer;
function beginButtonAction(button,label='Saving...') {
  const html=button.innerHTML, width=button.style?.minWidth, height=button.style?.minHeight, position=button.style?.position;
  const box=button.getBoundingClientRect?.();
  if(box&&button.style){button.style.minWidth=`${box.width}px`;button.style.minHeight=`${box.height}px`;button.style.position='relative';}
  button.disabled=true;button.setAttribute?.('aria-busy','true');
  button.innerHTML=`<span class="action-label-space" aria-hidden="true">${html}</span><span class="action-pending-label"><span class="button-spinner" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
  return ()=>{button.disabled=false;button.innerHTML=html;button.removeAttribute?.('aria-busy');if(button.style){button.style.minWidth=width;button.style.minHeight=height;button.style.position=position;}};
}
function invalidateFacultyPages(){for(const controller of facultyRequests.values())controller.abort();facultyRequests.clear();if(typeof cancelClassFlowRequests==='function')cancelClassFlowRequests();state.facultyPages={};}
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
  if(entry.loading)return `<div class="faculty-page-loading" role="status" aria-busy="true">${Array.from({length:4},()=>'<div class="review-row-skeleton"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>').join('')}<span class="sr-only">Loading ${mode==='reviews'?'submissions':'students'}.</span></div>`;
  if(entry.error)return `<div class="faculty-query-error" role="alert"><p>${escapeHtml(entry.error)}</p><button class="button secondary" onclick="retryFacultyPage('${mode}')">Retry results</button></div>`;
  return render(entry.data);
}
function facultySearch(kind,input,event){state[`${kind}Search`]=input.value;state[`${kind}Page`]=1;if(event?.isComposing)return;clearTimeout(facultySearchTimer);facultySearchTimer=setTimeout(()=>{if(state.user?.role!=='teacher'||state.page!==(kind==='review'?'reviews':'class'))return;kind==='review'?teacherReviews():teacherSections();},250);}
function facultyStatus(status){return `<span class="status-pill ${status}">${({submitted:'Pending',verified:'Approved',rejected:'Returned'})[status]||escapeHtml(status)}</span>`;}
function dashboardQueryKey(path){
  const params=new URLSearchParams(path.split('?')[1]);
  return JSON.stringify(['sectionId','access','term','facultyId'].map(name=>params.get(name)||'all'));
}

function overviewSummary(view){
  if(view.faculty&&!view.sections.some(section=>section.teacher_id===view.faculty)){
    if(!view.facultyName)return {loading:view.directory?.loading};
    return {data:{summary:{activeSections:0,total:0,pending:0,approved:0,possible:0},queue:[],activity:[]}};
  }
  const params=new URLSearchParams({sectionId:'all',access:view.scope,term:'all',facultyId:view.faculty||'all'});
  const path=`/teacher/dashboard?${params}`;
  if(dashboardQueries.get(state.teacher)===dashboardQueryKey(path))return {data:state.teacher};
  return classFlowEntry(`overview-summary:${params}`,signal=>api(path,{signal}));
}

function overviewMetrics(entry){
  const summary=entry.data?.summary;
  const cards=[['Active classes','activeSections',teachingBookIcon],['Enrolled students','total',icons.people,'Each student is counted once in this view.'],
    ['Pending reviews','pending',icons.review],['Approved submissions','approved',icons.check]];
  return `<section aria-label="Class statistics" ${entry.loading?'aria-busy="true"':''}><dl class="overview-metrics">${cards.map(([label,key,icon,note])=>
    `<div${note?` title="${note}"`:''}><dt><span class="overview-metric-icon" aria-hidden="true">${icon}</span>${label}</dt><dd>${entry.loading?'<span class="skeleton" aria-label="Loading"></span>':Number.isFinite(summary?.[key])?formatCount(summary[key]):'—'}</dd></div>`).join('')}</dl>
    ${entry.error?`<div class="faculty-query-error" role="alert"><p>Class statistics couldn’t load. ${escapeHtml(entry.error)}</p><button class="button secondary" onclick="invalidateFacultyPages();route()">Retry statistics</button></div>`:''}</section>`;
}

function renderFacultyOverview(){
  const view=classPickerContext(classFlowLocation());
  const entry=overviewSummary(view),data=entry.data,summary=data?.summary;
  const facultyTrail=view.faculty?`<nav class="class-crumbs overview-crumbs" aria-label="Breadcrumb"><ol><li><a href="${classFlowUrl({page:'overview',scope:'shared'})}">Shared classes</a></li><li aria-current="page">${escapeHtml(view.facultyName||(view.directory?.loading?'Loading faculty':'Faculty unavailable'))}</li></ol></nav>`:'';
  const reviewUrl=classFlowUrl({page:'reviews',scope:view.scope,faculty:view.faculty});
  shell(`<div class="teacher-page phase2-page class-flow faculty-overview">
    ${teacherPageHeader('','Faculty overview','Manage your classes and monitor student progress.',!state.sections.some(section=>section.owned)?'<button class="button primary" onclick="openSectionForm()">Create class</button>':'')}
    ${overviewMetrics(entry)}
    <section class="scholar-panel class-flow-panel faculty-overview-browser" aria-labelledby="overview-classes-title"><h2 id="overview-classes-title">Classes</h2>
      ${classScopeLinks(view)}${facultyTrail}${classPickerBody(view,{overview:true})}</section>
    ${data&&!view.directory?.loading&&summary.activeSections>0?`
      ${summary.possible?`<section class="faculty-completion scholar-panel"><div><h2>Student quest completion</h2><p>${formatCount(summary.verified)} of ${formatCount(summary.possible)} published assignments approved</p></div><div><strong>${summary.percent===null?'—':`${summary.percent}%`}</strong><div class="progress-track"><i style="width:${summary.percent||0}%"></i></div></div></section>`:''}
      <section class="teacher-workspace-grid"><article class="scholar-panel"><div class="scholar-panel-head"><h2>Priority review queue</h2><a class="table-link" href="${escapeHtml(reviewUrl)}">Open reviews</a></div>${data.queue.length?`<div class="faculty-priority-list">${data.queue.map(item=>`<button type="button" onclick="openReview(${Number(item.id)})"><span><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name)} · Quest ${item.quest_slot} · ${escapeHtml(item.teacher_name)}</small><span>${escapeHtml(item.title)}</span></span><time>${formatDate(item.submitted_at)}</time><span>Review</span></button>`).join('')}</div>`:emptyState('Review queue is clear','New pending submissions will appear here.')}</article><article class="scholar-panel"><div class="scholar-panel-head"><h2>Recent academic activity</h2></div>${recentActivityList(data.activity||[],data.reviews)}</article></section>`:''}
  </div>`);
}
function renderFacultyReviews() {
  const view=classFlowLocation();
  if(view.student&&view.section)return renderClassStudent(view);
  if(view.sectionId&&!view.section)return classFlowShell(view,'Class unavailable',emptyState('Class unavailable','Choose a class you have review access to.'));
  if(!view.section&&!view.global)return renderClassPicker(view);
  return renderReviewDesk(view);
}
function facultyReviewRow(item){return `<tr><td data-label="Student"><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name)} · ${escapeHtml(item.student_number||'ID not recorded')}</small></td><td data-label="Quest"><span>Quest ${String(item.quest_slot||'').padStart(2,'0')}</span><small>${escapeHtml(item.title)}</small></td><td data-label="Assigned faculty">${escapeHtml(item.teacher_name)}${item.cross_section?'<small>Cross-section review</small>':''}</td><td data-label="Status">${facultyStatus(item.status)}</td><td data-label="Submitted"><time>${formatDate(item.submitted_at)}</time></td><td><button class="button secondary" onclick="openReview(${Number(item.id)})">${item.status==='submitted'?'Review':'View decision'}</button></td></tr>`;}
function findFacultyReview(id){return [...(typeof studentReviewItems==='function'?studentReviewItems():[]),...Object.values(state.facultyPages||{}).flatMap(entry=>entry.data?.items||entry.data?.reviews||[]),...(state.teacher?.reviews||state.teacher?.queue||[]),...(state.teacher?.notifications||[])].find(row=>Number(row.id)===Number(id));}
async function loadFacultyHistory(id,page){const container=document.getElementById(`review-history-${id}`);if(!container)return;container.setAttribute('aria-busy','true');container.querySelectorAll('button').forEach(button=>button.disabled=true);try{const {submission}=await api(`/teacher/submissions/${id}?historyPage=${page}`);if(!container.isConnected)return;const item=findFacultyReview(id);if(item)Object.assign(item,submission);container.outerHTML=reviewHistory(submission);const next=document.getElementById(`review-history-${id}`);next.open=true;next.querySelector('summary').focus();}catch(error){if(container.isConnected){container.removeAttribute('aria-busy');container.querySelectorAll('button').forEach(button=>button.disabled=false);}showToast(error.message,'error');}}
async function openPastEvidence(button,id){
 if(button.disabled)return;
 const article=button.closest('article');let panel=article.querySelector('.historical-evidence');
 if(panel&&!panel.hidden){panel.hidden=true;button.textContent='View evidence';return;}
 if(panel&&Date.now()-Number(panel.dataset.loadedAt)<300000){panel.hidden=false;button.textContent='Hide evidence';return;}
 if(!panel){panel=document.createElement('div');panel.className='historical-evidence';article.append(panel);}
 panel.hidden=false;panel.textContent='Loading this attempt’s evidence…';panel.setAttribute('role','status');button.disabled=true;
 try{const {submission}=await api(`/teacher/submissions/${Number(id)}`);if(!panel.isConnected)return;panel.innerHTML=evidenceDisplay(submission);panel.dataset.loadedAt=Date.now();button.textContent='Hide evidence';}
 catch(error){if(panel.isConnected){panel.textContent=error.message;panel.setAttribute('role','alert');button.textContent='Retry evidence';}}
 finally{button.disabled=false;}
}
function facultyReviewAccountability(item){return `<dl class="faculty-review-metadata"><div><dt>Assigned faculty</dt><dd>${escapeHtml(item.teacher_name||'Faculty')}</dd></div><div><dt>Reviewed by</dt><dd>${escapeHtml(item.reviewer_name||'Awaiting review')}</dd></div><div><dt>Review date</dt><dd>${item.reviewed_at?formatDate(item.reviewed_at):'Not reviewed'}</dd></div><div><dt>Submission attempt</dt><dd>${item.attempt_number||1}</dd></div>${item.cross_section||item.reviewed_by&&item.teacher_id!==item.reviewed_by?'<div><dt>Review type</dt><dd>Cross-section review</dd></div>':''}</dl>`;}
function renderFacultyDirectory(){renderClassFlow();}
function readFacultyQuest(id){const q=state.tasks?.quests.find(item=>Number(item.id)===Number(id));if(!q)return;openModal(`${dialogHeader('Read-only quest',q.title)}<div class="detail-block"><span>Instructions</span><div class="quest-instructions">${questInstructions(q.description)}</div></div><div class="detail-block"><span>Evidence requirement</span>${evidenceRequirementDescription(q)}</div><p class="dialog-description">Only the assigned faculty can change this quest.</p><div class="dialog-actions"><button class="button secondary" onclick="closeModal()">Close</button></div>`);}
