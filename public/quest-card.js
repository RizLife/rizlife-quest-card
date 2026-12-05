const questCardStates={
  pending:{label:'Not started',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/></svg>'},
  submitted:{label:'Submitted, awaiting review',short:'Submitted',icon:'<svg viewBox="0 0 24 24"><path d="M6 3h12M6 21h12M8 3v4c0 3 8 7 8 10v4M16 3v4c0 3-8 7-8 10v4"/></svg>'},
  rejected:{label:'Needs revision',icon:'<svg viewBox="0 0 24 24"><path d="m9 6-5 5 5 5M4 11h10a5 5 0 0 1 5 5v2"/></svg>'},
  verified:{label:'Verified',icon:'check'}
};
let activeQuestPanel;

function classProgress(value,max,label){
  return `<span class="class-progress" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuenow="${value}" aria-valuemax="${max}"><i style="width:${Math.min(100,value/max*100)}%"></i></span>`;
}

function questCardIcon(status){
  const icon=questCardStates[status].icon;
  return `<span class="quest-ball-icon" aria-hidden="true">${icons[icon]||icon}</span>`;
}

function questCardTile(slot,quest,submission,{mode,source}){
  const status=questCardStates[submission?.status]?submission.status:'pending';
  const number=String(slot).padStart(2,'0');
  const availability=!quest?'Unassigned':quest.draft?'Unpublished':quest.active===false?'Archived':'';
  const title=escapeHtml(quest?.title||'Unassigned');
  return `<button type="button" class="quest-ball-tile ${status}" data-availability="${availability}" ${quest?`data-quest-id="${Number(quest.id)}" data-quest-mode="${mode}" data-quest-source="${source}" onclick="openQuestCardPanel(this)" title="${title}"`:'disabled'}>
    <span class="quest-medallion-number">Quest ${number}</span><span class="quest-ball"><span>${number}</span>${questCardIcon(status)}</span>
    <span class="quest-ball-label">${title}</span>
    ${quest&&availability?`<small>${availability}</small>`:''}
    ${quest&&!availability?`<small class="quest-medallion-status" aria-hidden="true">${questCardStates[status].short||questCardStates[status].label}</small>`:''}
    ${quest?`<span class="sr-only">${questCardStates[status].label}</span>`:''}</button>`;
}

function QuestCard({mode,source=mode,classroom,student,quests,submissions=new Map(quests.map(quest=>[Number(quest.id),quest.submission])),permissions={}}){
  const slots=new Map(quests.map(quest=>[Number(quest.quest_slot),quest]));
  const counts={verified:0,submitted:0,rejected:0};
  const assigned=quests.filter(quest=>quest.active!==false&&!quest.draft).length;
  for(const quest of quests){
    const status=submissions.get(Number(quest.id))?.status;
    if(quest.active!==false&&!quest.draft&&Object.hasOwn(counts,status))counts[status]++;
  }
  const submittedOnly=source==='class'&&classFlowSettings(classroom.id).submittedOnly;
  const showTools=mode==='reviewer'&&source==='class'&&permissions.review;
  const tiles=Array.from({length:24},(_,i)=>{
    const slot=i+1,quest=slots.get(slot),submission=submissions.get(Number(quest?.id));
    return submittedOnly&&submission?.status!=='submitted'?'':questCardTile(slot,quest,submission,{mode,source});
  }).join('');
  const cardId=`quest-board-${source}-${classroom.id}`;
  return `<section class="quest-board quest-board-${mode}" id="${escapeHtml(cardId)}" aria-labelledby="${escapeHtml(cardId)}-name">
    <header class="quest-board-head"><div><p class="quest-journey-title">The Scholar's Journey</p><h2 id="${escapeHtml(cardId)}-name">${escapeHtml(student.name)}</h2>
    <p><span data-quest-student-id>${student.student_number?escapeHtml(student.student_number):'Student ID not recorded'}</span> · ${escapeHtml(classroom.name)}${classroom.teacher_name||classroom.teacherName?` · ${escapeHtml(classroom.teacher_name||classroom.teacherName)}`:''}</p></div>
    <div class="quest-board-progress"><strong>${assigned?`${counts.verified}/${assigned} verified`:'No published quests'}</strong>${assigned?classProgress(counts.verified,assigned,'Verified quests'):''}</div></header>
    <div class="quest-board-summary"><span class="class-pending-badge">${counts.submitted} to review</span><span class="quest-returned-chip">${counts.rejected} returned</span>
    ${mode==='student'?'<button class="button secondary" type="button" onclick="openScholarRewards()">Scholar rewards</button>':''}
    ${mode==='student'&&typeof scholarProgress==='function'&&Number.isSafeInteger(Number(classroom.id))?`<a class="quest-hall-link" href="${hallLink('section',Number(classroom.id))}">${icons.trophy} ${scholarProgress({assigned,verified:counts.verified}).title.label} · Hall of Scholars</a>`:''}</div>
    ${showTools?`<div class="quest-board-tools"><label><input type="checkbox" ${submittedOnly?'checked':''} onchange="toggleClassSubmitted(this)"> Show only submitted</label>
    <button type="button" class="button secondary" data-next-pending onclick="nextClassPending(this)">Next pending</button>
    <button type="button" class="button primary" data-batch-review ${counts.submitted?'':'disabled'} onclick="openQuestBatch()">Verify all submitted</button></div>`:''}
    ${tiles?`<div class="quest-ball-grid" aria-label="Quest slots">${tiles}</div>`:`<p role="status">No submissions awaiting review.</p>`}
    <div class="quest-board-legend" aria-label="Quest Card status legend">${Object.entries(questCardStates).map(([status,{label,short}])=>`<span class="${status}">${questCardIcon(status)}${short||label}</span>`).join('')}</div>
  </section>`;
}

function paintClassQuestCard(context){
  if(activeClassQuestCard!==context)return;
  const card=document.getElementById(`quest-board-class-${context.classroom.id}`);
  if(!card)return;
  const trigger=modalFocusOrigin,slot=trigger?.dataset.questId;
  const batch=trigger?.hasAttribute('data-batch-review');
  card.outerHTML=QuestCard(context);
  const replacement=document.getElementById(card.id);
  if(slot||batch)modalFocusOrigin=(slot?replacement.querySelector(`[data-quest-id="${slot}"]`):replacement.querySelector('[data-batch-review]:enabled'))||replacement.querySelector('[data-next-pending]');
}

function toggleClassSubmitted(input){
  classFlowSettings(activeClassQuestCard.classroom.id).submittedOnly=input.checked;
  paintClassQuestCard(activeClassQuestCard);
  document.querySelector('.quest-board-tools input')?.focus({preventScroll:true});
}

function loadQuestCardIdentity(){
  const userId=state.user.id;
  if(state.questCardIdentity?.userId===userId)return;
  const identity={userId,number:''};
  state.questCardIdentity=identity;
  api('/profile').then(({profile})=>{
    if(state.questCardIdentity!==identity)return;
    identity.number=profile.studentNumber||'';
    if(profile.studentNumber)document.querySelectorAll('#app [data-quest-student-id]').forEach(label=>label.textContent=profile.studentNumber);
  }).catch(()=>{if(state.questCardIdentity===identity)state.questCardIdentity=null;});
}

function questPanelHeader(eyebrow,title){
  return `<div class="dialog-head quest-journal-heading"><div><span class="kicker">${escapeHtml(eyebrow)}</span><h2 id="quest-evidence-title">${escapeHtml(title)}</h2></div>
    <button type="button" class="icon-btn" onclick="closeModal()" aria-label="Close" data-initial-focus>×</button></div>`;
}

function openQuestEvidenceDialog(content){
  const layer=openModal(content);
  layer.classList.add('quest-evidence-layer');
  const dialog=layer.querySelector('.dialog');
  dialog.classList.add('quest-evidence-dialog');
  dialog.setAttribute('aria-labelledby','quest-evidence-title');
  dialog.removeAttribute('aria-label');
  return dialog;
}

async function openQuestCardPanel(tile){
  const id=Number(tile.dataset.questId),source=tile.dataset.questSource;
  if(source==='desk'){
    const quest=state.studentReview?.quests.find(item=>Number(item.id)===id);
    if(quest?.submission)return openReview(quest.submission.id);
    return readStudentReviewQuest(id);
  }
  const mode=tile.dataset.questMode;
  const card=mode==='reviewer'?activeClassQuestCard:null;
  const quest=(card?.quests||state.student?.quests||[]).find(item=>Number(item.id)===id);
  if(!quest)return;
  tile.focus({preventScroll:true});
  const dialog=openQuestEvidenceDialog(`${questPanelHeader(`Quest ${quest.quest_slot}`,quest.title)}${contentSkeleton('Loading evidence')}`);
  const panel={card,dialog,quest,mode,permissions:card?.permissions||{submit:true},submission:quest.submission};
  activeQuestPanel=panel;
  if(mode==='reviewer'&&quest.submission){
    try{
      const {submission}=await api(`/teacher/submissions/${Number(quest.submission.id)}`);
      if(!dialog.isConnected)return;
      panel.submission=submission;
      quest.submission=submission;
      paintClassQuestCard(card);
    }catch(error){
      if(!dialog.isConnected)return;
      dialog.innerHTML=questPanelHeader(`Quest ${quest.quest_slot}`,quest.title)+`<p role="alert">${escapeHtml(error.message)}</p>`;
      dialog.querySelector('[data-initial-focus]').focus();
      return;
    }
  }
  showQuestEvidence(panel,true);
}

function showQuestEvidence(panel,focus=false){
  const {dialog,quest,submission,mode,permissions}=panel;
  dialog.classList.add('quest-details-drawer');
  const status=submission?.status||'pending',canReview=mode==='reviewer'&&permissions.review&&status==='submitted';
  const canSubmit=mode==='student'&&permissions.submit&&(!submission||status==='rejected');
  const notes=submission?.feedback?`<div class="feedback-block"><span>Teacher feedback</span><p class="preserve-lines">${escapeHtml(submission.feedback)}</p></div>`:'';
  const verification=status==='verified'&&submission.reviewed_at?`<p class="quest-verification">Verified by ${escapeHtml(submission.reviewer_name||'Faculty')} on ${formatDate(submission.reviewed_at)}</p>`:'';
  dialog.innerHTML=`${questPanelHeader(`Quest ${quest.quest_slot}`,quest.title)}
    <section class="quest-drawer-section" aria-labelledby="quest-instructions-title">
      <h3 id="quest-instructions-title">${icons.tasks} Instructions</h3>
      <div class="quest-instructions">${questInstructions(quest.description)}</div>
    </section>
    <section class="quest-drawer-section" aria-labelledby="quest-evidence-requirements-title">
    <h3 id="quest-evidence-requirements-title">${icons.submit} Evidence Requirements</h3>
    ${evidenceRequirementDescription(quest)}
    <div class="quest-evidence-status"><span class="quest-panel-status ${status}">${questCardIcon(status)}${questCardStates[status]?.label||'Not started'}</span>
    ${submission?`<small>Submitted <time datetime="${escapeHtml(submission.submitted_at)}">${formatDate(submission.submitted_at)}</time></small>`:'<small>No evidence submitted yet.</small>'}</div>
    ${submission?`<div class="quest-submitted-proof">${evidenceDisplay(submission)}</div>`:''}
    ${verification}${notes}${mode==='reviewer'&&submission?reviewHistory(submission):''}
    ${canSubmit?questSubmissionForm(quest):''}
    ${canReview?`<div class="quest-review-actions"><label class="form-field" for="quest-review-note"><span>Review note <small>Required when returning work</small></span></label>
    <textarea id="quest-review-note" rows="3" maxlength="280" aria-describedby="quest-review-error" placeholder="Add feedback for the student"></textarea>
    <p class="form-error" id="quest-review-error" role="alert"></p>
    <button type="button" class="button success" onclick="saveQuestDecision(this,'verified')">${icons.check}Mark verified</button>
    <button type="button" class="button secondary" onclick="saveQuestDecision(this,'rejected')">Return for revision</button></div>`:''}
    ${mode==='reviewer'?`<button type="button" class="button secondary quest-panel-next" onclick="nextClassPending(this,${Number(quest.quest_slot)})">Next pending</button>`:''}
    </section>`;
  if(focus)dialog.querySelector('[data-initial-focus]').focus({preventScroll:true});
}

function writeQuestDecision(quest,sectionId,status,feedback=''){
  return api(`/teacher/submissions/${Number(quest.submission.id)}`,{method:'PATCH',body:JSON.stringify({sectionId,status,feedback})});
}

function optimisticQuestDecision(submission,status,note=''){
  return {...submission,status,feedback:note,reviewer_name:null,reviewed_at:null};
}

function lockQuestPanel(dialog){
  const controls=dialog.querySelectorAll(':is(button,textarea,input,select):enabled');
  dialog.setAttribute('aria-busy','true');
  dialog.focus({preventScroll:true});
  controls.forEach(control=>control.disabled=true);
  return ()=>{
    dialog.removeAttribute('aria-busy');
    controls.forEach(control=>control.disabled=false);
  };
}

async function saveQuestDecision(button,status){
  const panel=activeQuestPanel;
  if(!panel||!panel.dialog.contains(button)||button.disabled||!panel.permissions.review||panel.submission?.status!=='submitted')return;
  const {dialog,quest,card,submission}=panel;
  const field=dialog.querySelector('#quest-review-note'),error=dialog.querySelector('#quest-review-error');
  const note=field.value.trim();
  if(status==='rejected'&&!note){
    field.setAttribute('aria-invalid','true');
    error.textContent='Add a note before returning this quest.';
    field.focus();
    return;
  }
  field.removeAttribute('aria-invalid');
  error.textContent='';
  const unlock=lockQuestPanel(dialog);
  button.textContent='Saving…';
  quest.submission=optimisticQuestDecision(submission,status,note);
  paintClassQuestCard(card);
  try{
    await writeQuestDecision(quest,card.classroom.id,status,note);
  }catch(failure){
    quest.submission=submission;
    paintClassQuestCard(card);
    if(dialog.isConnected){
      unlock();
      button.textContent=status==='verified'?'Mark verified':'Return for revision';
      error.textContent=failure.message;
      button.focus();
    }
    showToast(failure.message,'error');
    return;
  }
  panel.submission=quest.submission;
  if(!dialog.isConnected)return;
  try{
    const result=await api(`/teacher/submissions/${Number(submission.id)}`);
    panel.submission=quest.submission=result.submission;
  }catch{
    // The decision is already saved. The next open will fetch the official details.
  }
  if(dialog.isConnected){
    dialog.removeAttribute('aria-busy');
    showQuestEvidence(panel,true);
  }
  showToast(status==='verified'?'Quest verified.':'Quest returned for revision.');
}

function openQuestBatch(){
  const card=activeClassQuestCard;
  if(!card?.permissions.review)return;
  const quests=card.quests.filter(quest=>quest.submission?.status==='submitted');
  if(!quests.length)return;
  const dialog=openQuestEvidenceDialog(`${questPanelHeader('Student Quest Card','Verify all submitted quests?')}
    <p>Verify ${quests.length} ${quests.length===1?'submission':'submissions'} for ${escapeHtml(card.student.name)}?</p>
    <p>Each decision will be recorded individually.</p><div class="dialog-actions">
    <button type="button" class="button secondary" onclick="closeModal()">Cancel</button>
    <button type="button" class="button primary" onclick="saveQuestBatch(this)">Verify ${quests.length}</button></div>`);
  activeQuestPanel={dialog,card,quests};
}

async function saveQuestBatch(button){
  const {dialog,card,quests}=activeQuestPanel;
  if(!dialog.contains(button)||button.disabled||!card.permissions.review)return;
  lockQuestPanel(dialog);
  button.textContent='Saving…';
  const originals=quests.map(quest=>quest.submission);
  quests.forEach((quest,index)=>quest.submission=optimisticQuestDecision(originals[index],'verified'));
  paintClassQuestCard(card);
  let saved=0;
  try{
    // The current endpoint verifies one attempt at a time.
    for(const quest of quests){
      await writeQuestDecision(quest,card.classroom.id,'verified');
      saved++;
    }
    showToast(`${saved} ${saved===1?'quest':'quests'} verified.`);
  }catch(error){
    quests.slice(saved).forEach((quest,index)=>quest.submission=originals[saved+index]);
    paintClassQuestCard(card);
    showToast(`Verified ${saved} of ${quests.length}. ${error.message}`,'error');
  }finally{
    if(dialog.isConnected)closeModal({force:true});
  }
}
