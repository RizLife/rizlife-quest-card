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
function renderReviewDesk(view) {
  const entry=facultyPage('reviews'),data=entry.data,labels=[['all','All submissions'],['pending','Pending review'],['returned','Needs revision'],['verified','Approved']],mode=state.reviewMode||'students';
  const activeDates=state.reviewFrom||state.reviewTo;
  const title=view.global?'Search all authorized classes':view.section.name;
  const description=view.global?'Search submissions across every class you are authorized to review.':['Submission reviews',view.section.teacher_name,view.section.academic_term?.trim()].filter(Boolean).join(' · ');
  const globalLink=classFlowUrl({page:'reviews',scope:view.scope,global:true});
  classFlowShell(view,title,`
    <section class="scholar-panel review-desk"><div class="review-desk-top"><div class="review-mode-control" role="group" aria-label="Review mode">${[['students','By student'],['submissions','By submission']].map(([key,label])=>`<button type="button" class="${mode===key?'selected':''}" aria-pressed="${mode===key}" onclick="setReviewMode('${key}')">${label}</button>`).join('')}</div><span>${mode==='students'?'One row per student · All matching quests':'Chronological queue · One row per submission'}</span></div>
    <div class="review-operating-search">${portalSearch({id:'review-search',label:'Find a student or quest',placeholder:'Student, class or quest',value:state.reviewSearch,maxlength:200,oninput:'searchReviews(this,event)'})}<details class="review-secondary-filters" id="review-secondary-filters"><summary>More filters${activeDates?' · Date range active':''}</summary><div><fieldset><legend>Submission date range · Manila</legend>${[['reviewFrom','From'],['reviewTo','Through']].map(([key,label])=>`<label class="faculty-control"><span>${label}</span><input type="date" value="${escapeHtml(state[key])}" onchange="state.${key}=this.value;state.reviewPage=1;teacherReviews()"></label>`).join('')}</fieldset><label class="faculty-control"><span>Sort results</span><select onchange="state.reviewSort=this.value;state.reviewPage=1;teacherReviews()"><option value="oldest">Oldest first</option><option value="newest" ${state.reviewSort==='newest'?'selected':''}>Most recent first</option></select></label><button type="button" class="button secondary" onclick="resetReviewControls()">Reset filters</button></div></details></div>
    <div class="review-status-cards compact-review-status" role="group" aria-label="Submission status">${labels.map(([key,label])=>`<button type="button" class="${state.reviewStatus===key?'selected':''}" aria-pressed="${state.reviewStatus===key}" onclick="setReviewStatus('${key}')"><span>${label}</span><strong>${data?formatCount(data.counts[key]):'—'}</strong></button>`).join('')}</div><p class="faculty-query-note" role="status">${data?`${formatCount(data.counts[state.reviewStatus])} ${state.reviewStatus==='all'?'':labels.find(([key])=>key===state.reviewStatus)?.[1].toLowerCase()+' '}submissions across ${formatCount(data.studentCounts?.[state.reviewStatus]??0)} students.`:''}</p>
    ${facultyPageBody(entry,'reviews',result=>`${result.items.length?`<div class="responsive-table" tabindex="0" aria-label="${mode==='students'?'Student review results':'Submission results'}"><table class="faculty-table ${mode==='students'?'student-review-table':'faculty-review-table'}"><thead><tr>${(mode==='students'?['Student / ID','Class / assigned faculty','Pending','Approved','Returned','Last activity · Manila','Action']:['Student / class','Quest','Assigned faculty','Status','Submitted · Manila','Action']).map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${result.items.map(mode==='students'?studentReviewRow:facultyReviewRow).join('')}</tbody></table></div>`:emptyState(state.reviewSearch||activeDates||result.counts.all?'No matching reviews':'No submissions yet',state.reviewSearch||activeDates?'Try another search or date range.':result.counts.all?'Choose another submission status.':'Student evidence will appear here after it is submitted.')}${reviewDeskPagination(result)}`)}</section>`,null,{description,action:view.global?'':`<a class="button secondary" href="${escapeHtml(globalLink)}">Search all authorized classes</a>`});
}
function studentReviewRow(student) {
  return `<tr><td data-label="Student"><div class="review-student-identity"><span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><span><b>${escapeHtml(student.name)}</b><small>${escapeHtml(student.student_number||'ID not recorded')}</small></span></div></td><td data-label="Class / faculty">${student.contexts.map(c=>`<div><b>${escapeHtml(c.name)}</b><small>${escapeHtml(c.teacher_name)}</small></div>`).join('')}</td><td data-label="Pending">${formatCount(student.pending)}</td><td data-label="Approved">${formatCount(student.verified)}</td><td data-label="Returned">${formatCount(student.returned)}</td><td data-label="Last activity"><time>${formatDate(student.last_activity)}</time></td><td><button type="button" class="button secondary" onclick="openStudentReview('${escapeHtml(student.id)}')">View quests</button></td></tr>`;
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
  const pending=studentReviewItems().filter(item=>item.status==='submitted');
  const cards=context.sections.map(classroom=>QuestCard({mode:'reviewer',source:'desk',classroom,student:context.student,quests:context.quests.filter(quest=>Number(quest.section_id)===Number(classroom.id)),permissions:{review:true}}));
  closeModal();
  openModal(`<div class="student-review-workspace">${dialogHeader('Student review workspace',context.student.name)}
    ${context.sections.filter(section=>section.owned).map(section=>`<div>${escapeHtml(section.name)} ${globalThis.studentSectionAction?.(context.student,section)||''}</div>`).join('')}
    ${pending.length?`<div class="student-review-actions"><button type="button" class="button primary" onclick="openReview(${Number(pending[0].id)})">Review next pending (${pending.length})</button></div>`:''}
    ${cards.join('')}</div>`,true);
}
function readStudentReviewQuest(id) {const q=state.studentReview?.quests.find(q=>Number(q.id)===Number(id));if(!q)return;closeModal();openModal(`${dialogHeader(q.draft?'Unpublished quest':!q.active?'Archived quest':'Awaiting submission',q.title)}${reviewInstructions({quest:q})}<div class="dialog-actions"><button class="button secondary" onclick="showStudentReview()">Return to student</button></div>`,true);}
function reviewInstructions(item) {return item.quest?`<div class="detail-block"><span>Quest instructions</span><div class="quest-instructions">${questInstructions(item.quest.description)}</div></div><div class="detail-block"><span>Evidence requirement</span>${evidenceRequirementDescription(item.quest)}</div>`:'';}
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
