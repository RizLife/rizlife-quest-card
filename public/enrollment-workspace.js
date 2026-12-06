// Owner-only Classes workspace. Every mutation is reauthorized by the server.
let enrollmentUi={};
let enrollmentSearchTimer;
function resetEnrollmentWorkspace(){clearTimeout(enrollmentSearchTimer);enrollmentUi.controller?.abort();enrollmentUi={};}
function refreshEnrollmentWorkspace(){
  if(state.user?.role!=='teacher'||state.page!=='class'||!canRenderLive())return;
  const view=classFlowLocation();
  if(view.section?.owned&&view.panel!=='students'&&!enrollmentUi.loading)void fetchEnrollmentPage(view);
}
const enrollmentReasons={eligible:'In masterlist',not_in_masterlist:'Not in masterlist',missing_masterlist:'No masterlist imported',identity_discrepancy:'Identity details differ',identity_unverified:'Microsoft identity needs verification',account_conflict:'Conflicting account',already_enrolled:'Already enrolled'};
function enrollmentBusy(layer,busy){
  layer.querySelectorAll('button,input,textarea,select').forEach(control=>{
    if(busy){control.dataset.enrollmentDisabled=String(control.disabled);control.disabled=true;}
    else if(control.dataset.enrollmentDisabled!==undefined){control.disabled=control.dataset.enrollmentDisabled==='true';delete control.dataset.enrollmentDisabled;}
  });
}
function enrollmentTabs(view){
  return `<nav class="enrollment-tabs" aria-label="Class management">${[['students','Students'],['requests','Requests'],['masterlist','Masterlist']].map(([id,label])=>`<a ${view.panel===id?'aria-current="page"':''} href="${escapeHtml(classFlowUrl({...view,section:view.section.id,panel:id}))}">${label}</a>`).join('')}</nav>`;
}
function enrollmentState(view){
  const key=`${state.user.id}:${view.section.id}:${view.panel}`;
  if(enrollmentUi.key!==key)enrollmentUi={key,page:1,search:'',data:null,loading:false};
  return enrollmentUi;
}
function renderEnrollmentWorkspace(view){
  const ui=enrollmentState(view);
  if(!ui.data&&!ui.loading&&!ui.error)void fetchEnrollmentPage(view);
  const data=ui.data,master=view.panel==='masterlist';
  const title=master?'Official masterlist':'Enrollment requests';
  classFlowShell(view,view.section.name,`${enrollmentTabs(view)}<section class="scholar-panel enrollment-panel">
    <div class="enrollment-heading"><div><h2>${title}</h2><p>${master?'Match requests using verified institutional email. Importing never enrolls students.':'Review this section only. Unselected requests stay pending.'}</p></div>
    <button type="button" class="button primary" ${!master&&!data?.counts.pending?'disabled':''} onclick="${master?'openMasterlistImport()':'openEnrollmentBulk()'}">${master?'Import masterlist':'Approve All Eligible'}</button></div>
    ${data?`<dl class="enrollment-stats"><div><dt>Masterlist</dt><dd>${data.counts.masterlist}</dd></div><div><dt>Pending requests</dt><dd>${data.counts.pending}</dd></div><div><dt>Approved requests</dt><dd>${data.counts.approved}</dd></div></dl>`:''}
    <label class="form-field"><span>Search ${master?'masterlist':'requests'}</span><input id="enrollment-search" value="${escapeHtml(ui.search)}" placeholder="Search name, email or student ID" maxlength="150" oninput="scheduleEnrollmentSearch(this.value)"></label>
    <div aria-live="polite" id="enrollment-results">${ui.loading?contentSkeleton('Loading enrollment records'):ui.error?`<p role="alert">${escapeHtml(ui.error)}</p><button class="button secondary" onclick="reloadEnrollment()">Try again</button>`:data?enrollmentRecords(data,master):''}</div>
    ${data?.total>50?`<nav class="enrollment-paging" aria-label="Enrollment pages"><button class="button secondary" ${ui.page<=1?'disabled':''} onclick="enrollmentPage(-1)">Previous</button><span>Page ${ui.page} of ${Math.ceil(data.total/50)} · ${data.total} records</span><button class="button secondary" ${ui.page*50>=data.total?'disabled':''} onclick="enrollmentPage(1)">Next</button></nav>`:''}
    ${master?'<p class="enrollment-help">CSV or XLSX · Up to 2 MB and 5,000 rows. Names and Student IDs are optional. Existing memberships and academic records are preserved when a masterlist changes.</p>':''}
    </section>`,null,{description:classCourseName,action:classRosterManagement(view)});
}
function enrollmentRecords(data,master){
  if(!data.rows.length)return emptyState(master?'No masterlist records':'No pending requests',master?'Upload the official list for this section.':'New class requests will appear here.');
  return `<div class="enrollment-records">${data.rows.map(row=>`<article class="enrollment-record"><div><strong>${escapeHtml(row.name||row.email||'Student')}</strong><span>${escapeHtml(row.email||'Verified email unavailable')}</span>${row.student_number?`<small>Student ID ${escapeHtml(row.student_number)}</small>`:''}</div>${master?'':`<div><span class="enrollment-status ${row.eligibility==='eligible'?'eligible':'caution'}">${enrollmentReasons[row.eligibility]||'Needs review'}</span><button class="button secondary" onclick="openEnrollmentIndividual(${Number(row.id)})">Review request</button></div>`}</article>`).join('')}</div>`;
}
async function fetchEnrollmentPage(view=classFlowLocation()){
  const ui=enrollmentState(view),key=ui.key,request=(ui.request||0)+1;ui.request=request;ui.controller?.abort();ui.controller=new AbortController();ui.loading=true;ui.error='';
  const controller=ui.controller;
  try{const data=await api(`/teacher/sections/${view.section.id}/${view.panel==='masterlist'?'masterlist':'enrollment'}?page=${ui.page}&search=${encodeURIComponent(ui.search)}`,{signal:controller.signal});
    if(enrollmentUi.key===key&&ui.request===request)ui.data=data;
  }catch(e){if(enrollmentUi.key===key&&ui.request===request&&!controller.signal.aborted)ui.error=e.message;}
  finally{if(ui.request===request){ui.loading=false;const active=classFlowLocation();if(state.user&&String(active.section?.id)===String(view.section.id)&&active.panel===view.panel&&enrollmentUi.key===key)renderEnrollmentWorkspace(active);}}
}
function reloadEnrollment(){enrollmentUi.data=null;enrollmentUi.error='';void fetchEnrollmentPage();}
function enrollmentPage(delta){enrollmentUi.page+=delta;void fetchEnrollmentPage();renderEnrollmentWorkspace(classFlowLocation());}
function scheduleEnrollmentSearch(value){
  clearTimeout(enrollmentSearchTimer);enrollmentSearchTimer=setTimeout(async()=>{
    enrollmentUi.search=value;enrollmentUi.page=1;await fetchEnrollmentPage();
    const input=document.getElementById('enrollment-search');input?.focus({preventScroll:true});input?.setSelectionRange(value.length,value.length);
  },150);
}
async function enrollmentAllRequests(section,startPage=1){
  const first=await api(`/teacher/sections/${section}/enrollment?size=100&page=${startPage}`),rows=[...first.rows];
  // Five bounded pages per review batch; each decision is one atomic RPC.
  for(let page=startPage+1;rows.length<Math.min(500,first.total-(startPage-1)*100);page++){
    const next=await api(`/teacher/sections/${section}/enrollment?size=100&page=${page}`);
    if(next.revision!==first.revision)throw new Error('The masterlist changed. Open the review again.');
    if(!next.rows.length)break;rows.push(...next.rows);
  }
  return {...first,rows,startPage};
}
async function openEnrollmentBulk(startPage=1){
  const section=classFlowLocation().section.id,layer=openModal(`${dialogHeader('Enrollment','Review Bulk Approval')}${contentSkeleton('Checking verified emails')}`,true);
  layer.querySelector('.dialog').classList.add('enrollment-dialog');
  try{
    const data=await enrollmentAllRequests(section,startPage);if(!layer.isConnected)return;
    const eligible=data.rows.filter(r=>r.eligibility==='eligible'),unmatched=data.rows.filter(r=>r.eligibility!=='eligible');
    layer.enrollment={section,actor:state.user.id,revision:data.revision,requestKey:crypto.randomUUID()};
    layer.querySelector('.dialog').innerHTML=`${dialogHeader('Enrollment','Review Bulk Approval')}<p>Only selected students with verified Microsoft emails matching this section’s masterlist will be enrolled.</p>
      <p class="enrollment-caution">${unmatched.length} request${unmatched.length===1?' in this batch requires':'s in this batch require'} individual verification and will remain pending.</p>
      ${data.total>500?`<nav class="enrollment-paging" aria-label="Approval batches"><button class="button secondary" ${startPage===1?'disabled':''} onclick="changeEnrollmentBatch(${Math.max(1,startPage-5)})">Previous batch</button><span>Requests ${(startPage-1)*100+1}–${Math.min((startPage-1)*100+data.rows.length,data.total)} of ${data.total}</span><button class="button secondary" ${(startPage-1)*100+data.rows.length>=data.total?'disabled':''} onclick="changeEnrollmentBatch(${startPage+5})">Next batch</button></nav><p>Each confirmation enrolls up to 500 selected students atomically. Changing batches leaves the current selection pending.</p>`:''}
      <div class="enrollment-heading"><h3>Eligible students (${eligible.length})</h3><button class="text-button" onclick="toggleEnrollmentSelection(this)">Deselect all</button></div>
      <div class="enrollment-selection">${eligible.map(row=>`<label class="enrollment-choice"><input type="checkbox" name="enrollment-selected" value="${row.id}" checked onchange="updateEnrollmentSelection()"><span><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.email)}</small></span><span class="enrollment-status eligible">In masterlist</span></label>`).join('')||'<p>No eligible requests in this batch.</p>'}</div>
      ${unmatched.length?`<h3>Requires individual verification</h3><ul class="enrollment-unmatched">${unmatched.map(r=>`<li><span>${escapeHtml(r.name)}</span><small>${enrollmentReasons[r.eligibility]||'Needs review'}</small></li>`).join('')}</ul>`:''}
      <p id="enrollment-error" role="alert" class="form-error" tabindex="-1"></p><div class="dialog-actions"><button class="button secondary" onclick="closeModal()">Cancel</button><button class="button primary" id="enrollment-confirm" onclick="submitEnrollmentDecision('approved')">Confirm enrollment</button></div>`;
    updateEnrollmentSelection();
  }catch(e){if(layer.isConnected)layer.querySelector('.dialog').innerHTML=`${dialogHeader('Enrollment','Could not load requests')}<p role="alert">${escapeHtml(e.message)}</p><button class="button secondary" onclick="closeModal()">Close</button>`;}
}
function changeEnrollmentBatch(page){closeModal({force:true});void openEnrollmentBulk(page);}
function updateEnrollmentSelection(){const n=document.querySelectorAll('[name=enrollment-selected]:checked').length,button=document.getElementById('enrollment-confirm');if(button){button.disabled=!n;button.textContent=`Confirm enrollment (${n})`;}}
function toggleEnrollmentSelection(button){const boxes=[...document.querySelectorAll('[name=enrollment-selected]')],all=boxes.every(b=>b.checked);boxes.forEach(b=>b.checked=!all);button.textContent=all?'Select all':'Deselect all';updateEnrollmentSelection();}
function openEnrollmentIndividual(id){
  const row=enrollmentUi.data?.rows.find(r=>Number(r.id)===id);if(!row)return;
  const blocked=['identity_unverified','account_conflict','already_enrolled'].includes(row.eligibility);
  const layer=openModal(`${dialogHeader('Enrollment','Review enrollment request')}<h3>${escapeHtml(row.name)}</h3><p>${escapeHtml(row.email||'Microsoft identity not verified')}</p><p class="enrollment-caution">${enrollmentReasons[row.eligibility]||'Needs review'}. Verify discrepancies against official records before approving. Rejection preserves the student account and all academic records.</p>
    ${row.eligibility!=='eligible'&&!blocked?'<label class="form-field"><span>Verification note (required)</span><textarea id="enrollment-reason" minlength="8" maxlength="500" rows="3" placeholder="Document how you verified this student’s membership in the class."></textarea></label>':''}
    <p id="enrollment-error" role="alert" class="form-error" tabindex="-1"></p><div class="dialog-actions"><button class="button secondary" onclick="closeModal()">Cancel</button><button class="button danger-text" onclick="submitEnrollmentDecision('rejected')">Reject request</button><button class="button primary" ${blocked?'disabled':''} onclick="submitEnrollmentDecision('approved')">Confirm enrollment</button></div>`);
  layer.querySelector('.dialog').classList.add('enrollment-dialog');
  layer.enrollment={section:classFlowLocation().section.id,actor:state.user.id,revision:enrollmentUi.data.revision,ids:[id],requestKey:crypto.randomUUID()};
}
async function submitEnrollmentDecision(decision){
  const layer=document.getElementById('modal'),dialog=layer?.querySelector('.dialog');if(!dialog||dialog.getAttribute('aria-busy')==='true')return;
  const settings=layer.enrollment,ids=settings.ids||[...layer.querySelectorAll('[name=enrollment-selected]:checked')].map(b=>Number(b.value));
  const reason=layer.querySelector('#enrollment-reason')?.value.trim()||'',error=layer.querySelector('#enrollment-error');
  if(decision==='approved'&&layer.querySelector('#enrollment-reason')&&reason.length<8){error.textContent='Enter a verification note of at least 8 characters.';error.focus();return;}
  dialog.setAttribute('aria-busy','true');enrollmentBusy(layer,true);
  try{const result=await api(`/teacher/sections/${settings.section}/enrollment/decisions`,{method:'POST',body:JSON.stringify({ids,decision,revision:settings.revision,requestKey:settings.requestKey,reason})});
    if(!layer.isConnected||state.user?.id!==settings.actor)return;
    closeModal({force:true});publishLiveChange('enrollment');invalidateFacultyPages();showToast(`${result.count} request${result.count===1?'':'s'} ${decision}.`);reloadEnrollment();
  }catch(e){if(!layer.isConnected||state.user?.id!==settings.actor)return;error.textContent=e.message;dialog.removeAttribute('aria-busy');enrollmentBusy(layer,false);error.focus();}
}
async function openMasterlistImport(){
  const layer=openModal(`${dialogHeader('Masterlist','Import official masterlist')}<form data-confirm-discard onsubmit="previewMasterlist(event)"><label class="form-field"><span>Institutional masterlist</span><input id="masterlist-file" type="file" accept=".csv,.xlsx" required></label><p>Upload an existing CSV or XLSX. Emails are detected automatically; names and Student IDs are optional.</p><p>Original files are processed temporarily and never stored.</p><p class="form-error" id="masterlist-error" role="alert" tabindex="-1"></p><div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button class="button primary">Preview import</button></div></form>`,true);
  layer.querySelector('.dialog').classList.add('enrollment-dialog');layer.importState={section:classFlowLocation().section.id,actor:state.user.id,options:{},requestKey:crypto.randomUUID()};
}
async function previewMasterlist(event,page=1){
  event?.preventDefault();const layer=document.getElementById('modal'),dialog=layer.querySelector('.dialog'),ui=layer.importState;
  if(dialog.getAttribute('aria-busy')==='true')return;
  const error=layer.querySelector('#masterlist-error');error.textContent='';dialog.setAttribute('aria-busy','true');
  enrollmentBusy(layer,true);
  try{
    if(!ui.file){const file=document.getElementById('masterlist-file')?.files[0];if(!file||file.size>2_000_000)throw new Error('Choose a CSV or XLSX file up to 2 MB.');
      const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});ui.file={name:file.name,data};}
    const preview=await api(`/teacher/sections/${ui.section}/masterlist/preview`,{method:'POST',body:JSON.stringify({file:ui.file,options:ui.options,page})});
    if(!layer.isConnected)return;ui.preview=preview;paintMasterlistPreview(layer);
  }catch(e){error.textContent=e.message;error.focus();}
  finally{dialog.removeAttribute('aria-busy');enrollmentBusy(layer,false);const confirm=layer.querySelector('#masterlist-confirm');if(confirm)confirm.disabled=Boolean(ui.preview?.needsSelection||!ui.preview?.counts.valid);}
}
function paintMasterlistPreview(layer){
  const {preview:p}=layer.importState;
  const select=(key,label,value,items)=>`<label class="form-field"><span>${label}</span><select aria-label="${label}" onchange="setMasterlistOption('${key}',this.value)">${items.map(([v,text])=>`<option value="${escapeHtml(v)}" ${String(v)===String(value)?'selected':''}>${escapeHtml(text)}</option>`).join('')}</select></label>`;
  const columns=[[-1,'Not included'],...p.columns.map(c=>[c.index,c.label])];
  layer.querySelector('.dialog').innerHTML=`${dialogHeader('Masterlist','Review detected students')}<p>Review the detected emails before importing. Duplicate emails are excluded for manual correction.</p>
    ${p.sectionValues?.length>1?select('sectionValue','Import section',p.sectionValue,[['','Choose section'],...p.sectionValues.map(v=>[v,v])]):''}
    <details class="masterlist-mapping" ${p.emailColumn===null?'open':''}><summary><strong>${escapeHtml(p.sheet)}</strong><span>${p.emailColumn===null?'Select the email column':'Email: '+escapeHtml(p.columns[p.emailColumn]?.label||'')} · Adjust detected columns</span></summary><div class="masterlist-options">
    ${select('sheet','Worksheet',p.sheet,p.sheets.map(s=>[s.name,s.name]))}
    ${select('headerRow','Header row',p.headerRow,[[-1,'No header'],...Array.from({length:30},(_,i)=>[i,'Row '+(i+1)])])}
    ${select('emailColumn','Institutional email column',p.emailColumn??'', [['','Choose email column'],...p.columns.map(c=>[c.index,c.label+' — '+c.sample])])}
    ${select('name','Student name (optional)',p.name,[...(p.combinedNames?[[-2,'Combine detected name columns']]:[]),...columns])}${select('student_number','Student ID (optional)',p.student_number,columns)}${select('section','Section column (optional)',p.section,columns)}
    </div></details>
    <dl class="enrollment-stats">${[['valid','Valid'],['duplicates','Duplicate rows'],['invalid','Invalid emails'],['excluded','Excluded rows']].map(([key,label])=>`<div><dt>${label}</dt><dd>${p.counts[key]||0}</dd></div>`).join('')}</dl>
    <p>${p.newRecords||0} new · ${p.existing||0} already in masterlist.${p.needsSelection?' Select the email column or a section to continue.':''}</p>
    <div class="masterlist-preview" aria-label="Import preview">${p.rows.map(r=>`<article><span>Row ${r.row}</span><strong>${escapeHtml(r.email||'(no email)')}</strong><span>${escapeHtml(r.name)}</span><span class="enrollment-status ${r.status==='valid'?'eligible':'caution'}">${r.status}</span></article>`).join('')}</div>
    ${p.previewTotal>100?`<nav class="enrollment-paging" aria-label="Import preview pages"><button class="button secondary" ${p.page<=1?'disabled':''} onclick="previewMasterlist(null,${p.page-1})">Previous</button><span>Page ${p.page} of ${Math.ceil(p.previewTotal/100)}</span><button class="button secondary" ${p.page*100>=p.previewTotal?'disabled':''} onclick="previewMasterlist(null,${p.page+1})">Next</button></nav>`:''}
    <p class="enrollment-caution">Confirming replaces this section’s matching list. Existing enrollments remain. Faculty approval is still required for every request.</p>
    <p class="form-error" id="masterlist-error" role="alert" tabindex="-1"></p><div class="dialog-actions"><button class="button secondary" onclick="closeModal()">Cancel</button><button class="button primary" id="masterlist-confirm" ${p.needsSelection||!p.counts.valid?'disabled':''} onclick="confirmMasterlistImport()">Confirm import (${p.counts.valid||0})</button></div>`;
}
function setMasterlistOption(key,value){
  const ui=document.getElementById('modal').importState;
  if(['sheet','headerRow'].includes(key))ui.options={};
  ui.requestKey=crypto.randomUUID();
  ui.options[key]=['sheet','sectionValue'].includes(key)?value:Number(value);
  if(key==='emailColumn'&&value==='')delete ui.options.emailColumn;
  void previewMasterlist();
}
async function confirmMasterlistImport(){
  const layer=document.getElementById('modal'),dialog=layer.querySelector('.dialog'),ui=layer.importState;
  if(dialog.getAttribute('aria-busy')==='true'||ui.preview.needsSelection)return;
  dialog.setAttribute('aria-busy','true');enrollmentBusy(layer,true);
  try{const result=await api(`/teacher/sections/${ui.section}/masterlist/confirm`,{method:'POST',body:JSON.stringify({file:ui.file,options:ui.options,digest:ui.preview.digest,revision:ui.preview.revision,requestKey:ui.requestKey})});
    if(!layer.isConnected||state.user?.id!==ui.actor)return;
    closeModal({force:true});showToast(`${result.count} masterlist records imported.`);publishLiveChange('enrollment');reloadEnrollment();
  }catch(e){if(!layer.isConnected||state.user?.id!==ui.actor)return;dialog.removeAttribute('aria-busy');enrollmentBusy(layer,false);const error=layer.querySelector('#masterlist-error');error.textContent=e.message;error.focus();}
}
