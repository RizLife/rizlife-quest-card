// Enrollment management remains owner-only; the server rechecks both sections.
function studentSectionAction(student,section){
  if(state.user?.role!=='teacher'||!section?.owned)return '';
  return `<button type="button" class="roster-action" aria-label="Edit section for ${escapeHtml(student.name||'student')}" data-section="${Number(section.id)}" data-student="${escapeHtml(student.id)}" onclick="openStudentSectionEditor(Number(this.dataset.section),this.dataset.student)">Edit section</button>`;
}

async function openStudentSectionEditor(sectionId,studentId){
  if(state.user?.role!=='teacher'||!state.sections.some(s=>Number(s.id)===sectionId&&s.owned))return;
  if(!closeModal())return;
  const actor=state.user.id,path=`/teacher/sections/${sectionId}/students/${encodeURIComponent(studentId)}/transfer`;
  const layer=openModal(`${dialogHeader('Enrollment','Edit section')}${modalSkeleton()}`);
  const current=()=>layer.isConnected&&state.user?.id===actor;
  try{
    const data=await api(path);
    if(!current())return;
    const eligible=data.targets.filter(item=>!item.reason);
    const history=data.history.length?`<details><summary>Recent section changes</summary><ul>${data.history.map(item=>`<li><b>${escapeHtml(item.from_name)} → ${escapeHtml(item.to_name)}</b><br>${escapeHtml(item.actor_name)} · <time datetime="${escapeHtml(item.created_at)}">${escapeHtml(new Date(item.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}))} (Manila)</time>${item.reason?`<br>${escapeHtml(item.reason)}`:''}</li>`).join('')}</ul></details>`:'';
    layer.querySelector('.dialog').innerHTML=`${dialogHeader('Enrollment',`Edit section · ${data.student.name}`)}
      <form data-confirm-discard>
        <label class="form-field"><span>Current section</span><input value="${escapeHtml(data.current.name)}" readonly></label>
        <label class="form-field"><span>New section</span><select name="section" required>
          <option value="">${eligible.length?'Choose a section':'No available destination sections'}</option>${data.targets.map(item=>`<option value="${Number(item.id)}" ${item.reason?'disabled':''}>${escapeHtml(item.name)}${item.term?` · ${escapeHtml(item.term)}`:''}${item.reason?` — ${escapeHtml(item.reason)}`:''}</option>`).join('')}</select></label>
        <p>Choose a section you own in the same term. Existing work, points, and completion times will be preserved.</p>
        <div class="transfer-effect" role="status"></div>
        <label class="transfer-ack" hidden><input type="checkbox" name="acknowledge"> I understand how different quests affect this transfer.</label>
        ${!eligible.length?'<p role="status">No destination sections are currently available.</p>':''}
        ${data.targets.some(item=>item.reason)?`<details ${eligible.length?'':'open'}><summary>Why some sections are unavailable</summary><ul>${data.targets.filter(item=>item.reason).map(item=>`<li><b>${escapeHtml(item.name)}:</b> ${escapeHtml(item.reason)}</li>`).join('')}</ul></details>`:''}
        <label class="form-field"><span>Reason (optional)</span><textarea name="reason" maxlength="500" rows="2"></textarea></label>
        <p>This change records your name, the time, and both sections.</p>
        <p class="form-error" role="alert" tabindex="-1"></p>
        <div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button type="submit" class="button primary" disabled>Save section</button></div>
      </form>${history}`;
    const form=layer.querySelector('form'),select=form.elements.section,save=form.querySelector('[type="submit"]');
    const acknowledge=form.elements.acknowledge,effect=form.querySelector('.transfer-effect'),ackLabel=form.querySelector('.transfer-ack');
    select.onchange=()=>{
      const selected=eligible.find(item=>Number(item.id)===Number(select.value));
      acknowledge.checked=false;ackLabel.hidden=!selected?.warning;
      effect.textContent=selected?.warning||'';
      save.disabled=!selected||Boolean(selected.warning);
    };
    acknowledge.onchange=()=>{save.disabled=!select.value||(!ackLabel.hidden&&!acknowledge.checked);};
    form.onsubmit=event=>saveStudentSection(event,{layer,actor,path,studentId,eligible});
    select.focus();
  }catch(error){
    if(current())layer.querySelector('.dialog').innerHTML=`${dialogHeader('Enrollment','Edit section')}<p class="form-error" role="alert">${escapeHtml(error.message)}</p><button type="button" class="button secondary" onclick="closeModal()">Close</button>`;
  }
}

async function saveStudentSection(event,{layer,actor,path,studentId,eligible}){
  event.preventDefault();
  const form=event.currentTarget,current=()=>layer.isConnected&&state.user?.id===actor;
  if(!current()||form.getAttribute('aria-busy')==='true')return;
  const sectionId=Number(form.elements.section.value),reason=form.elements.reason.value.trim();
  const error=form.querySelector('[role="alert"]');
  if(!eligible.some(item=>Number(item.id)===sectionId)){error.textContent='Choose an available destination section.';error.focus();return;}
  const destination=eligible.find(item=>Number(item.id)===sectionId);
  if(destination.warning&&!form.elements.acknowledge?.checked){error.textContent='Review and acknowledge the effect of different quests before saving.';error.focus();return;}
  const fingerprint=JSON.stringify([sectionId,reason]);
  if(form.transferFingerprint!==fingerprint){form.transferKey=crypto.randomUUID();form.transferFingerprint=fingerprint;}
  form.setAttribute('aria-busy','true');
  enrollmentBusy(form,true);
  error.textContent='';
  try{
    const result=await api(path,{method:'POST',body:JSON.stringify({sectionId,reason,requestKey:form.transferKey,cardVersion:destination.cardVersion})});
    if(!current())return;
    // Invalidate all enrollment-dependent views before refreshing their data.
    invalidateFacultyPages();
    resetLeaderboard();
    resetEnrollmentWorkspace();
    state.studentReview=null;state.tasks=null;
    const view=classFlowLocation();
    closeModal({force:true});
    if(view.student===studentId)appRoute.hash=classFlowUrl({page:'class',scope:'owned',section:result.sectionId});
    publishLiveChange('section-transfer');
    showToast(`Section changed to ${result.sectionName}. Existing work and points were preserved.`);
    await loadData();
  }catch(failure){
    if(current()){error.textContent=failure.message||'The section change could not be confirmed. Try again.';error.focus();}
  }finally{
    if(current()){form.setAttribute('aria-busy','false');enrollmentBusy(form,false);}
  }
}
