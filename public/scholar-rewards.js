let rewardSnapshot=null;
let rewardRequest=null;
let certificatePage=null;
let certificateSelection=new Map();
let claimingRewardsFor=null;

function leaveCertificateWorkspace(){
  certificatePage?.controller.abort();
  certificatePage=null;
  certificateSelection.clear();
}

function loadScholarRewards({refresh=false,notify=false}={}){
  const user=state.user;
  if(user?.role!=='student')return Promise.resolve(null);
  if(rewardRequest?.user===user.id)return rewardRequest.promise;
  if(!refresh&&rewardSnapshot?.user===user.id)return Promise.resolve(rewardSnapshot.data);
  const promise=api('/student/rewards').then(data=>{
    if(state.user?.id!==user.id)return null;
    rewardSnapshot={user:user.id,data,loadedAt:Date.now()};
    syncScholarAvatar();
    if(notify&&data.hasNotices)void claimScholarNotices(user.id);
    return data;
  }).finally(()=>{if(rewardRequest?.promise===promise)rewardRequest=null;});
  rewardRequest={user:user.id,promise};
  return promise;
}

function syncScholarAvatar(){
  const data=rewardSnapshot?.user===state.user?.id?rewardSnapshot.data:null;
  if(!data)return;
  state.user.frameId=data.equipped;
  state.user.frameArtwork=data.frames.find(item=>item.id===data.equipped)?.artwork;
  for(const holder of document.querySelectorAll('.sidebar-profile-trigger .avatar, .profile-avatar-button .avatar'))
    holder.innerHTML=avatarContent(state.user);
}

async function claimScholarNotices(userId){
  if(claimingRewardsFor===userId)return;
  claimingRewardsFor=userId;
  try{
    const {frames,unlockedFrames=[],badges=[],notices,awardNotices}=await api('/student/rewards',{method:'PATCH',body:JSON.stringify({action:'claim'})});
    if(state.user?.id!==userId)return;
    const updates=(awardNotices||notices.map(kind=>({kind}))).map(({kind,section})=>({
      eligible:`${section?section+': ':''}Certificate eligible and awaiting faculty issuance.`,
      issued:`${section?section+': ':''}Your RizLife certificate is ready to download.`,
      attention:`${section?section+': ':''}A verification changed after issuance. Contact your professor with questions.`,
      revoked:`${section?section+': ':''}Certificate revoked. See My certificates for its status.`
    })[kind]).filter(Boolean);
    const messages=[frames.length?'Unlocked '+frames.join(', ')+'.':'',badges.length?'Earned '+badges.join(', ')+'.':'',...updates].filter(Boolean);
    if(messages.length){
      showScholarAchievement(unlockedFrames,[...new Set(messages)]);
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
        document.querySelector('.sidebar-profile-trigger .avatar, .profile-avatar-button .avatar')?.animate?.(
          [{scale:1},{scale:1.08},{scale:1}],{duration:420});
    }
  }catch{}finally{if(claimingRewardsFor===userId)claimingRewardsFor=null;}
}

function clearScholarAchievement(){
  document.getElementById('scholar-achievement-notice')?.remove();
}

function showScholarAchievement(frames,messages){
  clearScholarAchievement();
  const notice=document.createElement('aside');
  notice.id='scholar-achievement-notice';
  notice.className='scholar-achievement-notice';
  notice.setAttribute('aria-label','Scholar achievements');
  notice.innerHTML=`<div role="status"><h2>${frames.length?'Scholar frame unlocked':'Scholar rewards update'}</h2>
    ${frames.map(item=>`<div class="scholar-achievement-item">${avatarMarkup({...state.user,frameId:item.id,frameArtwork:item.artwork})}
      <div><strong>${escapeHtml(item.name)}</strong><br><small>${escapeHtml(item.description||`${item.milestone} verified quests`)}</small></div></div>`).join('')}
    ${messages.filter(message=>!frames.length||!message.startsWith('Unlocked ')).map(message=>`<p>${escapeHtml(message)}</p>`).join('')}</div>
    <div class="scholar-award-actions"><button class="button primary" type="button">View Scholar rewards</button><button class="button secondary" type="button">Dismiss</button></div>`;
  const [open,dismiss]=notice.querySelectorAll('button');
  open.onclick=()=>{notice.remove();void openScholarRewards();};
  dismiss.onclick=()=>notice.remove();
  document.body.appendChild(notice);
}

async function openScholarRewards(){
  const layer=openModal(modalSkeleton(),true);
  if(!layer)return;
  try{
    const data=await loadScholarRewards({refresh:true,notify:true});
    if(data&&layer.isConnected)renderScholarRewards(layer,data,data.equipped);
  }catch(error){if(layer.isConnected)layer.querySelector('.dialog').innerHTML=dialogHeader('Achievements','Scholar rewards')+
    `<p class="form-error" role="alert">${escapeHtml(error.message)}</p>`;}
}

function renderScholarRewards(layer,data,preview){
  const frame=data.frames.find(frame=>frame.id===preview);
  const progress=data.progress.reduce((best,item)=>item.framesEnabled?Math.max(best,item.verified):best,0);
  const next=data.frames.filter(frame=>frame.available!==false&&!frame.unlocked&&frame.milestone>progress).sort((a,b)=>a.milestone-b.milestone)[0];
  layer.querySelector('.dialog').innerHTML=`${dialogHeader('Achievements','Scholar rewards')}
    <div class="scholar-preview">${avatarMarkup({...state.user,frameId:preview,frameArtwork:frame?.artwork},'profile')}
      <div><h3>${escapeHtml(frame?.name||'No frame')}</h3><p>${next?`${next.milestone-progress} more verified quests for ${escapeHtml(next.name)}.`:`${progress} verified quests in your strongest eligible class.`}</p></div>
    </div>
    <div class="scholar-frame-collection">${data.frames.map(item=>`<button type="button" class="scholar-frame-choice" data-preview-frame="${escapeHtml(item.id)}" aria-pressed="${item.id===preview}">
      ${avatarMarkup({...state.user,frameId:item.id,frameArtwork:item.artwork},'default')}<strong>${escapeHtml(item.name)}</strong>
      <small>${item.id===data.equipped?'Equipped':item.unlocked?'Unlocked':item.available===false?'Paused':'Locked'} · ${item.milestone?item.milestone+' verified':'Approved enrollment'}</small>
    </button>`).join('')}</div>
    <div class="scholar-award-actions"><button type="button" class="button secondary" data-frame-save="" ${data.equipped?'':'disabled'}>Unequip frame</button>
      ${frame?`<button type="button" class="button primary" data-frame-save="${escapeHtml(frame.id)}" ${frame.unlocked&&frame.id!==data.equipped?'':'disabled'}>Equip frame</button>`:''}</div>
    <p data-award-error class="form-error" role="alert"></p>
    <section class="scholar-certificate-summary"><h3>My certificates</h3>
      ${data.certificates.some(item=>!item.revoked)?'':`<div class="scholar-certificate-sample"><img src="/assets/scholar-frames/conqueror.svg" width="46" height="46" alt=""><div><strong>Certificate of Completion</strong><br><small>The RizLife Conqueror · Preview</small></div></div>`}
      <p>Complete all 24 required quests in a finalized class. Your professor then approves and issues your certificate.</p>
      ${data.progress.map(item=>{
        const issued=data.certificates.some(cert=>!cert.revoked&&cert.sectionId===item.sectionId&&cert.term===item.term);
        const status=issued?'Issued':item.verified===24?(item.finalized?'Eligible · awaiting faculty issuance':'Locked · awaiting class finalization'):`Locked · ${24-item.verified} remaining`;
        return `<p><strong>${escapeHtml(item.section)}</strong> · ${item.verified}/24 verified · ${status}</p>`;
      }).join('')}
      ${data.certificates.map(item=>`<div class="scholar-certificate-row"><span><strong>${escapeHtml(item.section)}</strong> · ${escapeHtml(item.term)}<br><small>${item.revoked?'Revoked':`Issued ${formatDate(item.issuedAt)} by ${escapeHtml(item.issuer)}`}</small></span>
      ${item.revoked?'':`<a class="button secondary" href="/api/certificates/${item.id}" target="_blank" rel="noopener">Preview or print</a><a class="button primary" href="/api/certificates/${item.id}?download=1">Download PDF</a>`}</div>`).join('')}
    </section>
    <details class="scholar-help"><summary>Ask Rizal about rewards</summary><form onsubmit="askRizalAboutRewards(event)">
      <label class="form-field"><span>Your question</span><input name="question" maxlength="500" required placeholder="Am I eligible for my certificate?"></label>
      <button class="button secondary">Ask Rizal</button><p role="status"></p>
    </form></details>`;
  for(const button of layer.querySelectorAll('[data-preview-frame]'))button.onclick=()=>{
    renderScholarRewards(layer,data,button.dataset.previewFrame);
    layer.querySelector(`[data-preview-frame="${CSS.escape(button.dataset.previewFrame)}"]`)?.focus();
  };
  for(const button of layer.querySelectorAll('[data-frame-save]'))button.onclick=async()=>{
    const buttons=[...layer.querySelectorAll('[data-frame-save]:enabled')];
    buttons.forEach(item=>item.disabled=true);
    try{
      const saved=await api('/student/rewards',{method:'PATCH',body:JSON.stringify({action:'equip',frame:button.dataset.frameSave||null})});
      if(!layer.isConnected)return;
      rewardSnapshot={user:state.user.id,data:saved,loadedAt:Date.now()};
      syncScholarAvatar();
      renderScholarRewards(layer,saved,saved.equipped);
      layer.querySelector('.dialog').focus();
      showToast('Profile frame updated.');
    }catch(error){
      if(layer.isConnected){layer.querySelector('[data-award-error]').textContent=error.message;buttons.forEach(item=>item.disabled=false);}
    }
  };
}

async function askRizalAboutRewards(event){
  event.preventDefault();
  const form=event.currentTarget,button=event.submitter,result=form.querySelector('[role=status]');
  button.disabled=true;
  try{
    const question=new FormData(form).get('question');
    const reply=await api('/student/rewards/help',{method:'POST',body:JSON.stringify({question})});
    result.textContent=reply.answer;
  }catch(error){result.textContent=error.message;}
  finally{button.disabled=false;}
}

function renderCertificateWorkspace(params){
  const user=state.user, key=`${user.id}:${params}`;
  if(certificatePage?.user!==user.id)certificateSelection.clear();
  if(certificatePage?.key!==key){
    certificatePage?.controller.abort();
    const controller=new AbortController();
    const entry={key,user:user.id,controller,loadedAt:Date.now()};
    certificatePage=entry;
    const token=params.get('certificate');
    const path=token?`/certificates/${encodeURIComponent(token)}/verify`:`/teacher/certificates?${params}`;
    api(path,{signal:controller.signal}).then(data=>{entry.data=data;}).catch(error=>{entry.error=error.message;})
      .finally(()=>{if(certificatePage===entry&&state.user?.id===user.id&&state.page==='leaderboard'&&new URLSearchParams(location.search).toString()===params.toString())renderCertificateWorkspace(params);});
  }
  const {data,error}=certificatePage;
  const verify=params.has('certificate');
  const heading=teacherPageHeader('',verify?'Verify a RizLife certificate':'Certificates',verify?'Verification for authorized faculty.':'Approve and manage RizLife Conqueror certificates.',
    `<a class="button secondary" href="#leaderboard">Leaderboard</a>${data?.canManageRewards?'<a class="button secondary" href="#leaderboard?workspace=rewards">Rewards Management</a>':''}`);
  const body=error?`<p class="faculty-query-error" role="alert">${escapeHtml(error)}</p>`:!data?hallLoading():verify?
    `<section class="scholar-panel"><h2>${data.revoked?'Revoked certificate':'Active issuance record'}</h2><p>${escapeHtml(data.awardTitle)} · ${escapeHtml(data.courseTitle)}</p><p>Issued ${formatDate(data.issuedAt)}</p>
      ${data.revoked?'':`<form onsubmit="checkCertificateRecipient(event)"><label class="form-field"><span>Name printed on the certificate</span><input name="recipient" maxlength="300" autocomplete="off" required></label><button class="button secondary">Confirm recipient</button><p role="status"></p></form>`}</section>`:
    certificateWorkspaceBody(data,params);
  shell(`<div class="teacher-page scholar-award-page">${heading}${body}</div>`);
}

async function checkCertificateRecipient(event){
  event.preventDefault();
  const form=event.currentTarget,button=event.submitter,status=form.querySelector('[role=status]');
  button.disabled=true;
  try{
    const token=new URLSearchParams(location.search).get('certificate');
    const data=await api('/certificates/'+encodeURIComponent(token)+'/verify',{method:'POST',body:JSON.stringify({recipient:new FormData(form).get('recipient')})});
    status.textContent=data.revoked?'This certificate has been revoked.':data.recipientMatches?'The recipient matches the issuance record.':'The recipient does not match the issuance record.';
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
}

function refreshCertificateScreen(){
  const params=new URLSearchParams(location.search);
  if(state.user?.role!=='teacher'||state.page!=='leaderboard'||params.get('workspace')!=='certificates'||
    !certificatePage||Date.now()-certificatePage.loadedAt<60000||document.hidden||
    document.querySelector('#modal')||document.activeElement?.matches('input,select,textarea'))return false;
  const entry=certificatePage;
  entry.loadedAt=Date.now();
  api('/teacher/certificates?'+params,{signal:entry.controller.signal})
    .then(data=>{
      if(certificatePage!==entry||state.user?.id!==entry.user||new URLSearchParams(location.search).toString()!==params.toString())return;
      if(JSON.stringify(data)!==JSON.stringify(entry.data)){entry.data=data;entry.error=null;renderCertificateWorkspace(params);}
    }).catch(()=>{});
  return true;
}

window.addEventListener('focus',()=>{
  if(state.user?.role==='student'&&Date.now()-(rewardSnapshot?.loadedAt||0)>60000)
    void loadScholarRewards({refresh:true,notify:true}).catch(()=>{});
});

function certificateLink(params,changes){
  const next=new URLSearchParams(params);
  for(const [key,value] of Object.entries(changes))value===null?next.delete(key):next.set(key,value);
  return '#leaderboard?'+next;
}

function certificateWorkspaceBody(data,params){
  const selected=data.sections.find(item=>String(item.id)===params.get('section'));
  const page=Number(params.get('page')||1);
  const scope=params.get('access')==='shared'?'shared':'owned';
  const faculty=params.get('faculty');
  const facets=data.sections.filter(item=>item.owned===(scope==='owned')&&(!faculty||item.teacherId===faculty));
  const history=params.get('view')==='history';
  const rows=history?data.history:data.rows;
  const link=changes=>escapeHtml(certificateLink(params,changes));
  const scopeTabs=portalScopeTabs('Certificate classes',scope,[
    ['owned','My classes',teachingBookIcon,certificateLink(params,{access:null,section:null,faculty:null,page:null})],
    ['shared','Shared classes',icons.people,certificateLink(params,{access:'shared',section:null,faculty:null,page:null})]
  ]);
  const directory=scope==='shared'&&!faculty?[...new Map(facets.map(item=>[item.teacherId,item.teacher]))].map(([id,name])=>portalClassRow({
    href:certificateLink(params,{faculty:id,section:null,page:null}),name,icon:icons.people
  })).join(''):facets.map(item=>portalClassRow({href:certificateLink(params,{section:item.id,page:null}),name:item.name,icon:teachingBookIcon})).join('');
  const settings=selected?.owned?`<div class="scholar-award-actions">
    <button class="button secondary" type="button" onclick="saveCertificateAction(this,{action:'settings',section:${selected.id},enabled:${!selected.framesEnabled}})">${selected.framesEnabled?'Disable frame unlocks':'Enable frame unlocks'}</button>
    <button class="button secondary" type="button" onclick="saveCertificateAction(this,{action:'attestation',section:${selected.id},enabled:${!selected.attestation}})">${selected.attestation?'Disable electronic signature':'Use verified name as electronic signature'}</button>
    <button class="button secondary" type="button" onclick="confirmCertificateAction({action:'finalize',section:${selected.id}})" ${selected.finalized?'disabled':''}>${selected.finalized?'Quest set finalized':'Finalize 24 required quests'}</button>
  </div>`:'';
  const sectionTitle=selected?.name||(scope==='owned'?'All my classes':facets[0]?.teacher||'Shared classes');
  return `${scopeTabs}<section class="scholar-panel scholar-award-section"><h2>${escapeHtml(sectionTitle)}</h2>
    ${scope==='owned'&&selected?`<a href="${link({section:null,page:null})}">All my classes</a>`:''}
    ${scope==='shared'&&faculty?`<a href="${link({section:null,faculty:null,page:null})}">Back to shared faculty</a>`:''}
    ${selected?'':`<div class="class-faculty-list">${directory||'<p>No classes available.</p>'}</div>`}
    ${settings}
    <details><summary>Frame designs and milestones</summary><ul class="scholar-frame-rules">${data.frames.map(item=>`<li>${avatarMarkup({name:'Scholar',frameId:item.id,frameArtwork:item.artwork})}<span>${escapeHtml(item.name)}<br><small>${item.milestone?item.milestone+' verified quests':'Approved enrollment'}</small></span></li>`).join('')}</ul></details>
  </section>
  ${scope==='owned'||selected?`<section class="scholar-panel scholar-award-section"><nav class="hall-tabs" aria-label="Certificate views"><a class="button secondary" href="${link({view:null,page:null})}" ${history?'':'aria-current="page"'}>Recipients</a><a class="button secondary" href="${link({view:'history',page:null})}" ${history?'aria-current="page"':''}>Issuance history</a></nav>
    <form class="hall-search" onsubmit="searchCertificateWorkspace(event)"><div>${portalSearch({id:'certificate-search',name:'search',label:'Search students',value:params.get('search')||'',maxlength:100})}<button class="button secondary">Search</button></div></form>
    ${!history&&data.templates?.length?`<label class="form-field"><span>Preview template</span><select onchange="selectCertificatePreviewTemplate(this.value)"><option value="">Current published template</option>${data.templates.map(t=>`<option value="${Number(t.version)}">Version ${Number(t.version)} · ${escapeHtml(t.heading)}${t.available?'':' (unpublished)'}</option>`).join('')}</select></label>`:''}
    <div class="scholar-award-rows">${rows.slice(0,25).map(row=>history?certificateHistoryRow(row,data):certificateRecipientRow(row,data)).join('')||emptyState(history?'No certificates found':'No students found','Try another class or search.')}</div>
    ${history?'':`<div class="scholar-award-actions"><button class="button secondary" type="button" onclick="selectVisibleCertificateRecipients()">Select eligible on this page</button><button class="button primary" type="button" onclick="confirmCertificateAction({action:'issue',recipients:[...certificateSelection.values()]})">Issue selected (<span id="certificate-selection-count">${certificateSelection.size}</span>)</button></div>`}
    <nav class="hall-pagination" aria-label="Certificate results">${page>1?`<a class="button secondary" href="${link({page:page-1})}">Previous</a>`:''}${rows.length>25?`<a class="button secondary" href="${link({page:page+1})}">Next</a>`:''}</nav>
  </section>`:''}`;
}

function certificateRecipientRow(row,data){
  const section=data.sections.find(item=>item.id===row.section);
  const key=`${row.section}:${row.student}`;
  const status=row.active?'Issued':row.eligible?'Eligible · awaiting issuance':`${row.verified}/24 verified`;
  return `<div class="scholar-certificate-row">
    ${section.owned&&row.eligible&&!row.active?`<input type="checkbox" data-certificate-selection="${key}" aria-label="Select ${escapeHtml(row.name)} in ${escapeHtml(section.name)}" ${certificateSelection.has(key)?'checked':''} onchange="pickCertificateRecipient(this)">`:''}
    ${avatarMarkup({name:row.name,frameId:row.frame,frameArtwork:row.artwork})}<span><strong>${escapeHtml(row.name)}</strong><br><small>${escapeHtml(section.name)} · ${status}</small></span>
    ${section.owned&&row.eligible&&!row.active?`<a class="button secondary" data-certificate-preview href="/api/teacher/certificates?section=${row.section}&amp;student=${row.student}" target="_blank" rel="noopener">Preview</a>`:''}
  </div>`;
}

function selectCertificatePreviewTemplate(version){
  for(const link of document.querySelectorAll('[data-certificate-preview]')){
    const url=new URL(link.href);
    if(version)url.searchParams.set('template',version);
    else url.searchParams.delete('template');
    link.href=url;
  }
}

function certificateHistoryRow(row,data){
  const section=data.sections.find(item=>item.id===row.section_id);
  return `<div class="scholar-certificate-row"><span><strong>${escapeHtml(row.recipient)}</strong><br>
    <small>${escapeHtml(row.section_name)} · ${escapeHtml(row.term)} · ${formatDate(row.issued_at)} · ${row.revoked_at?'Revoked':row.needs_review?'Issued · review required':'Issued'}</small>
    ${row.reason?`<br><small>${escapeHtml(row.reason)}</small>`:''}${row.replaces?`<br><small>Replaces ${escapeHtml(row.replaces)}</small>`:''}</span>
    ${section?.owned&&row.public_visible?`<button class="button secondary" type="button" data-publication="${row.id}" data-withdraw="true">Withdraw public access</button>`:
      section?.owned&&data.publicVerificationEnabled&&!row.revoked_at?`<button class="button secondary" type="button" data-publication="${row.id}">Approve public verification</button>`:''}
    <a class="button secondary" href="#leaderboard?certificate=${row.id}">Faculty verification</a>
    ${row.revoked_at?'':`<a class="button secondary" href="/api/certificates/${row.id}" target="_blank" rel="noopener">View PDF</a>${section?.owned?`<button class="button secondary" type="button" onclick="confirmCertificateAction({action:'revoke',id:'${row.id}'})">Revoke</button>`:''}`}
  </div>`;
}

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-publication]');
  if(!button)return;
  const withdraw=Boolean(button.dataset.withdraw);
  const layer=openModal(`${dialogHeader('Certificates',withdraw?'Withdraw public access?':'Approve public verification?')}
    <p>${withdraw?'Anyone using the public QR code will lose access to the certificate details.':
    'Anyone with the new PDF’s QR link can see the approved name, award, date, certificate ID, institution, and validity.'}</p>
    <form>${withdraw?'':'<label class="form-field"><span>Institution-approved display name</span><input name="displayName" maxlength="200" autocomplete="off" required></label>'}
    <p data-award-error class="form-error" role="alert"></p><div class="dialog-actions">
    <button type="button" class="button secondary" onclick="closeModal()">Cancel</button>
    <button class="button primary">${withdraw?'Withdraw':'Approve public verification'}</button></div></form>`);
  if(layer)layer.querySelector('form').onsubmit=submit=>{
    submit.preventDefault();
    const displayName=new FormData(submit.currentTarget).get('displayName');
    void saveCertificateAction(submit.submitter,{id:button.dataset.publication,action:withdraw?'withdraw':'publish',displayName},layer);
  };
});

function searchCertificateWorkspace(event){
  event.preventDefault();
  appRoute.hash=certificateLink(new URLSearchParams(location.search),{search:new FormData(event.currentTarget).get('search').trim()||null,page:null});
}

function pickCertificateRecipient(input){
  const key=input.dataset.certificateSelection,[section,student]=key.split(':');
  if(input.checked&&certificateSelection.size>=50&&!certificateSelection.has(key)){
    input.checked=false;
    return showToast('Select up to 50 students per issuance.','error');
  }
  if(input.checked)certificateSelection.set(key,{section:Number(section),student});
  else certificateSelection.delete(key);
  document.getElementById('certificate-selection-count').textContent=certificateSelection.size;
}

function selectVisibleCertificateRecipients(){
  for(const input of document.querySelectorAll('[data-certificate-selection]:not(:checked)')){
    if(certificateSelection.size>=50)break;
    input.checked=true;
    pickCertificateRecipient(input);
  }
}

function confirmCertificateAction(payload){
  if(payload.action==='issue'&&!payload.recipients.length)return showToast('Select at least one eligible student.','error');
  const revoke=payload.action==='revoke',issue=payload.action==='issue';
  const title=revoke?'Revoke certificate':issue?`Approve issuance for ${payload.recipients.length} students?`:'Finalize the required quest set?';
  const copy=revoke?'The current certificate will stop validating. You can issue a corrected replacement after revocation.':issue?'RizLife will recheck eligibility and record your approval before issuing.':'Use the current 24 published quest slots for certificate eligibility.';
  const layer=openModal(`${dialogHeader('Certificates',title)}<p>${copy}</p><form>
    ${revoke?'<label class="form-field"><span>Reason for revocation</span><textarea name="reason" required minlength="3" maxlength="280"></textarea></label>':''}
    <p data-award-error class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" type="button" onclick="closeModal()">Cancel</button>
    <button class="button primary">${revoke?'Revoke':issue?'Approve and issue':'Finalize quests'}</button></div></form>`);
  if(layer)layer.querySelector('form').onsubmit=event=>{
    event.preventDefault();
    if(revoke)payload.reason=new FormData(event.currentTarget).get('reason').trim();
    void saveCertificateAction(event.submitter,payload,layer);
  };
}

async function saveCertificateAction(button,payload,layer){
  button.disabled=true;
  try{
    const result=await api('/teacher/certificates',{method:'POST',body:JSON.stringify(payload)});
    if(payload.action==='issue')certificateSelection.clear();
    if(layer?.isConnected)closeModal();
    showToast(result.issued?`${result.issued} certificate${result.issued===1?'':'s'} issued.`:result.revoked?'Certificate revoked.':
      result.published?'Public verification approved. Download the PDF again for the new QR code.':result.withdrawn?'Public access withdrawn.':'Settings saved.');
    const params=new URLSearchParams(location.search);
    if(state.page==='leaderboard'&&params.get('workspace')==='certificates'){certificatePage=null;renderCertificateWorkspace(params);}
  }catch(error){
    const target=layer?.querySelector('[data-award-error]');
    if(target)target.textContent=error.message;
    else showToast(error.message,'error');
  }finally{button.disabled=false;}
}
