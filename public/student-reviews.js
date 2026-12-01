// Face-to-face review keeps the result page and teaching selection intact.
function setReviewMode(mode) {
  if(!['students','submissions'].includes(mode)||state.reviewMode===mode)return;
  state.reviewMode=mode;state.reviewPage=1;invalidateFacultyPages();
  try{localStorage.setItem('rizlife-review-mode',mode);}catch{}
  teacherReviews();
}
function setReviewPageSize(value) {
  const size=Number(value);if(![20,50,100].includes(size))return;
  state.reviewPageSize=size;state.reviewPage=1;invalidateFacultyPages();
  try{localStorage.setItem('rizlife-review-size',size);}catch{}
  teacherReviews();
}
function reviewDeskPagination(data) {
  const pages=Math.max(1,Math.ceil(data.total/data.pageSize)),page=state.reviewPage,type=state.reviewMode==='students'?'students':'submissions';
  const move=(label,target)=>`<button type="button" class="button secondary" ${target===page?'disabled':''} onclick="state.reviewPage=${target};teacherReviews()">${label}</button>`;
  return `<nav class="review-desk-pagination" aria-label="Review result pages"><p>${data.total?`${formatCount((page-1)*data.pageSize+1)}–${formatCount(Math.min(page*data.pageSize,data.total))}`:'0'} of ${formatCount(data.total)} ${type}</p><label class="faculty-control"><span>Per page</span><select aria-label="Review results per page" onchange="setReviewPageSize(this.value)">${[20,50,100].map(n=>`<option ${data.pageSize===n?'selected':''}>${n}</option>`).join('')}</select></label><div>${move('First',1)}${move('Previous',Math.max(1,page-1))}<span>Page ${formatCount(page)} of ${formatCount(pages)}</span>${move('Next',Math.min(pages,page+1))}${move('Last',pages)}</div></nav>`;
}
function renderReviewDesk() {
  const entry=facultyPage('reviews'),data=entry.data,labels=[['all','All submissions'],['pending','Pending'],['returned','Returned'],['verified','Approved']],mode=state.reviewMode||'students';
  const activeDates=state.reviewFrom||state.reviewTo;
  shell(`<div class="teacher-page phase2-page student-review-page">${teacherPageHeader('Shared RizLife review desk','Submission reviews','Find a student, inspect their quests, and record each decision.')}${facultyScopeControls()}<div class="teaching-review-reach"><p>${state.reviewGlobal?'Searching all authorized sections and recorded terms. Your teaching workspace selection is retained.':'Searching the selected teaching workspace.'}</p><button type="button" class="button ${state.reviewGlobal?'primary':'secondary'}" aria-pressed="${Boolean(state.reviewGlobal)}" onclick="setGlobalFacultySearch(${!state.reviewGlobal})">${state.reviewGlobal?'Return to workspace search':'Search all authorized sections'}</button></div>
    <section class="scholar-panel review-desk"><div class="review-desk-top"><div class="review-mode-control" role="group" aria-label="Review mode">${[['students','By student'],['submissions','By submission']].map(([key,label])=>`<button type="button" class="${mode===key?'selected':''}" aria-pressed="${mode===key}" onclick="setReviewMode('${key}')">${label}</button>`).join('')}</div><span>${mode==='students'?'One row per student · All matching quests':'Chronological queue · One row per submission'}</span></div>
    <div class="review-operating-search"><label class="faculty-control"><span>Find a student or quest</span><input type="search" id="review-search" maxlength="200" value="${escapeHtml(state.reviewSearch)}" placeholder="Name, student ID, email, section, faculty or quest" oninput="searchReviews(this,event)"></label><details class="review-secondary-filters" id="review-secondary-filters"><summary>More filters${activeDates?' · Date range active':''}</summary><div><fieldset><legend>Submission date range · Manila</legend>${[['reviewFrom','From'],['reviewTo','Through']].map(([key,label])=>`<label class="faculty-control"><span>${label}</span><input type="date" value="${escapeHtml(state[key])}" onchange="state.${key}=this.value;state.reviewPage=1;teacherReviews()"></label>`).join('')}</fieldset><label class="faculty-control"><span>Sort results</span><select onchange="state.reviewSort=this.value;state.reviewPage=1;teacherReviews()"><option value="oldest">Oldest first</option><option value="newest" ${state.reviewSort==='newest'?'selected':''}>Most recent first</option></select></label><button type="button" class="button secondary" onclick="resetReviewControls()">Reset filters</button></div></details></div>
    <div class="review-status-cards" role="group" aria-label="Submission status">${labels.map(([key,label])=>`<button type="button" class="${state.reviewStatus===key?'selected':''}" aria-pressed="${state.reviewStatus===key}" onclick="setReviewStatus('${key}')"><span>${label}</span><strong>${data?formatCount(data.counts[key]):'—'}</strong><small>${data?`${formatCount(data.studentCounts?.[key]??0)} students`:'Loading counts'}</small></button>`).join('')}</div><p class="faculty-query-note">${data?`${formatCount(data.counts[state.reviewStatus])} ${state.reviewStatus==='all'?'':labels.find(([key])=>key===state.reviewStatus)?.[1].toLowerCase()+' '}submissions across ${formatCount(data.studentCounts?.[state.reviewStatus]??0)} students.`:'Loading authorized results.'} Counts reflect search and submission dates. Completion appears in the student workspace.</p>
    ${facultyPageBody(entry,'reviews',result=>`${result.items.length?`<div class="responsive-table" tabindex="0" aria-label="${mode==='students'?'Student review results':'Submission results'}"><table class="faculty-table ${mode==='students'?'student-review-table':'faculty-review-table'}"><thead><tr>${(mode==='students'?['Student / ID','Section / assigned faculty','Pending','Approved','Returned','Last activity · Manila','Action']:['Student / section','Quest','Assigned faculty','Status','Submitted · Manila','Action']).map(label=>`<th>${label}</th>`).join('')}</tr></thead><tbody>${result.items.map(mode==='students'?studentReviewRow:facultyReviewRow).join('')}</tbody></table></div>`:emptyState('No matching reviews','Try another search, submission status or date range.')}${reviewDeskPagination(result)}`)}</section></div>`);
}
function studentReviewRow(student) {
  return `<tr><td><div class="review-student-identity"><span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><span><b>${escapeHtml(student.name)}</b><small>${escapeHtml(student.student_number||'ID not recorded')}</small></span></div></td><td>${student.contexts.map(c=>`<div><b>${escapeHtml(c.name)}</b><small>${escapeHtml(c.teacher_name)}</small></div>`).join('')}</td><td>${formatCount(student.pending)}</td><td>${formatCount(student.verified)}</td><td>${formatCount(student.returned)}</td><td><time>${formatDate(student.last_activity)}</time></td><td><button type="button" class="button secondary" onclick="openStudentReview('${escapeHtml(student.id)}')">View quests</button></td></tr>`;
}
async function openStudentReview(id) {
  const query=facultyPagePath('reviews').split('?')[1],path=`/teacher/review-students/${encodeURIComponent(id)}?${query}`;
  const layer=openModal(modalSkeleton(),true);
  try {const data=await api(path);if(!layer.isConnected)return;state.studentReview={...data,path};showStudentReview();}
  catch(error){if(layer.isConnected){closeModal();showToast(error.message,'error');}}
}
function studentReviewItems() {
  const context=state.studentReview;if(!context)return [];
  return context.quests.filter(q=>q.submission).map(q=>{const section=context.sections.find(s=>Number(s.id)===Number(q.section_id));return Object.assign(q.submission,{quest_id:q.id,title:q.title,quest:{id:q.id,title:q.title,description:q.description,requirement:q.requirement},student_id:context.student.id,student_name:context.student.name,section_id:q.section_id,section_name:section.name,teacher_id:section.teacher_id,teacher_name:section.teacher_name});});
}
function showStudentReview() {
  const context=state.studentReview;if(!context)return;
  const published=context.quests.filter(q=>q.active),approved=published.filter(q=>q.submission?.status==='verified').length,items=studentReviewItems(),pending=items.filter(i=>i.status==='submitted');
  closeModal();
  openModal(`<div class="student-review-workspace">${dialogHeader('Student review workspace',context.student.name)}<div class="student-review-heading"><span class="avatar" aria-hidden="true">${escapeHtml(initials(context.student.name))}</span><div><b>${escapeHtml(context.student.student_number||'Student ID not recorded')}</b><p>${context.sections.map(s=>`${escapeHtml(s.name)} · ${escapeHtml(s.teacher_name)} · ${escapeHtml(s.academic_term||'Term not specified')}`).join('<br>')}</p></div></div><section class="student-review-progress"><div><strong>${approved} / ${published.length}</strong><span>Published quests approved</span></div><div><strong>${pending.length}</strong><span>Pending reviews</span></div><div><strong>${items.filter(i=>i.status==='verified').length}</strong><span>Approved submissions</span></div><div><strong>${items.filter(i=>i.status==='rejected').length}</strong><span>Returned submissions</span></div></section><div class="student-review-actions"><p>Inspect evidence individually. Unpublished and archived quests are labeled separately.</p>${pending.length?`<button type="button" class="button primary" onclick="openReview(${pending[0].id})">Review next pending (${pending.length})</button>`:''}</div>${context.sections.map(section=>`<section class="student-review-section"><h3>${escapeHtml(section.name)}</h3><p>${escapeHtml(section.teacher_name)} · ${escapeHtml(section.academic_term||'Term not specified')}</p><div class="student-review-quest-grid">${Array.from({length:24},(_,i)=>studentReviewQuest(context.quests.find(q=>Number(q.section_id)===Number(section.id)&&Number(q.quest_slot)===i+1),i+1)).join('')}</div></section>`).join('')}</div>`,true);
}
function studentReviewQuest(quest,slot) {
  const submission=quest?.submission,label=!quest?'Unassigned':quest.draft?'Unpublished':!quest.active?'Archived':!submission?'Awaiting submission':({submitted:'Pending review',verified:'Approved',rejected:'Returned'})[submission.status];
  return `<button type="button" class="student-review-quest ${submission?.status||'unsubmitted'} ${!quest||!quest.active?'inactive':''}" ${!quest?'disabled':''} onclick="${submission?`openReview(${submission.id})`:`readStudentReviewQuest(${quest?.id})`}"><span>Quest ${String(slot).padStart(2,'0')}</span><b>${escapeHtml(quest?.title||'Not assigned')}</b><small>${label}${submission&&quest&&!quest.active?' · '+({submitted:'Pending review',verified:'Approved',rejected:'Returned'})[submission.status]:''}</small></button>`;
}
function readStudentReviewQuest(id) {const q=state.studentReview?.quests.find(q=>Number(q.id)===Number(id));if(!q)return;closeModal();openModal(`${dialogHeader(q.draft?'Unpublished quest':!q.active?'Archived quest':'Awaiting submission',q.title)}${reviewInstructions({quest:q})}<div class="dialog-actions"><button class="button secondary" onclick="showStudentReview()">Return to student</button></div>`,true);}
function reviewInstructions(item) {return item.quest?`<div class="detail-block"><span>Quest instructions</span><p class="preserve-lines">${escapeHtml(item.quest.description)}</p></div><div class="detail-block"><span>Evidence requirement</span><p>${escapeHtml(item.quest.requirement)}</p></div>`:'';}
function studentReviewNavigation(item) {
  if(state.studentReview?.student.id!==item.student_id)return '';
  const items=studentReviewItems(),index=items.findIndex(i=>Number(i.id)===Number(item.id)),pending=items.filter(i=>i.status==='submitted'&&Number(i.id)!==Number(item.id));
  return `<nav class="student-review-navigation" aria-label="Student quest navigation"><button type="button" class="button secondary" onclick="showStudentReview()">Return to student</button>${index>0?`<button type="button" class="button secondary" onclick="openReview(${items[index-1].id})">Previous quest</button>`:''}${pending.length?`<button type="button" class="button secondary" onclick="openReview(${pending[0].id})">Next pending quest (${pending.length})</button>`:''}</nav>`;
}
async function refreshStudentReview() {
  const current=state.studentReview;if(!current)return;
  const data=await api(current.path);if(state.studentReview!==current)return;
  state.studentReview={...data,path:current.path};showStudentReview();
}
