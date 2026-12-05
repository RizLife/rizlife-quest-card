let rewardCatalog=null;
const rewardCatalogSections=[
  ['frames','Scholar Profile Frames','Set artwork, labels, and visibility. The six milestones stay fixed.'],
  ['badges','Achievement Badges','Manage badge artwork, names and eligibility.']
];
const catalogFrameArt={bronze:'Bronze',silver:'Silver',gold:'Gold',emerald:'Emerald',royal:'Royal',conqueror:'Conqueror'};
const catalogBadgeArt={book:'Book',compass:'Compass',edit:'Quill',monument:'Monument',trophy:'Trophy'};

function leaveRewardsManagement(){
  rewardCatalog=null;
}

function rewardCatalogLocation(){
  const params=new URLSearchParams(location.search);
  const workspace=params.get('workspace');
  const templates=workspace==='certificates'&&params.get('view')==='templates'||workspace==='rewards'&&params.get('catalog')==='templates';
  return {params,templates,active:workspace==='rewards'||templates};
}

async function loadRewardCatalog(){
  try{return {data:await api('/teacher/rewards-catalog'),editable:true};}
  catch(error){
    if(error.status!==403)throw error;
    return {data:await api('/teacher/certificates?access=shared'),editable:false};
  }
}

function renderRewardsManagement({reload=false}={}){
  const user=state.user,{params,templates}=rewardCatalogLocation();
  const category=templates?'templates':params.get('catalog');
  if(reload||rewardCatalog?.user!==user.id){
    const entry={user:user.id};
    rewardCatalog=entry;
    loadRewardCatalog().then(result=>Object.assign(entry,result),error=>{entry.error=error.message;}).finally(()=>{
      if(rewardCatalog===entry&&state.user?.id===entry.user&&state.page==='leaderboard'&&rewardCatalogLocation().active)
        renderRewardsManagement();
    });
  }
  const section=rewardCatalogSections.find(([key])=>key===category);
  const heading=templates?'':`<h2 class="hall-view-heading">${section?.[1]||'Rewards'}</h2>`;
  const navigation=templates?certificateViewNavigation(params,'templates'):section?
    '<nav class="class-crumbs" aria-label="Breadcrumb"><ol><li><a href="#leaderboard?workspace=rewards">Rewards</a></li><li aria-current="page">'+section[1]+'</li></ol></nav>':'';
  const {data,error,editable}=rewardCatalog;
  let body;
  if(error)body=`<p class="faculty-query-error" role="alert">${escapeHtml(error)}</p><button class="button secondary" onclick="renderRewardsManagement({reload:true})">Try again</button>`;
  else if(!data)body=hallLoading(templates?'Loading certificate templates':'Loading rewards');
  else if(!section&&!templates){
    const links=rewardCatalogSections.map(([key,name,detail],index)=>portalClassRow({
      href:'#leaderboard?workspace=rewards&catalog='+key,name,detail:editable?detail:
        index===0?'View frame artwork and unlock milestones.':'Catalog managers can view and edit badge definitions.',
      icon:[icons.people,scholarSymbol('medal')][index]
    }));
    body=`<div class="class-faculty-list">${links.join('')}</div>`;
  }else{
    const rows=data[category]||[];
    const canPreview=editable||data.sections?.some(item=>item.owned);
    body=`<section class="scholar-panel scholar-award-section">${templates?'<h2>Certificate templates</h2>':''}
      ${templates&&editable?'<div><button class="button primary" type="button" onclick="openRewardCatalogEditor(\'templates\')">Create template draft</button></div>':''}
      ${editable?'':'<p>Institution-wide changes require a rewards catalog manager grant.</p>'}
      ${rows.length?`<div>${rows.map(item=>renderRewardCatalogRow(category,item,{editable,params,canPreview})).join('')}</div>`:
        templates?'<p>Certificate template previews are available to owners of a class.</p>':''}</section>`;
  }
  hallFacultyWorkspace(templates?'certificates':'rewards',heading+navigation+body);
}

function renderRewardCatalogRow(category,item,{editable,params,canPreview}){
  if(category==='templates'){
    const shared=params.get('access')==='shared';
    const preview=certificateLink(params,{workspace:'certificates',view:null,catalog:null,certificate:null,page:null,
      access:null,faculty:null,section:shared?null:params.get('section'),template:item.version});
    return `<div class="scholar-certificate-row"><span><strong>${escapeHtml(item.heading)}</strong><br>
      <small>Version ${item.version} · ${item.available?'Available for issuance':'Unavailable for issuance'}${item.palette?' · '+escapeHtml(item.palette):''}</small></span>
      ${editable?`<button type="button" class="button secondary" onclick="openRewardCatalogEditor('templates',${item.version})">Preview or duplicate</button>
      <button type="button" class="button ${item.available?'secondary':'primary'}" onclick="confirmRewardTemplate(${item.version},${!item.available})">${item.available?'Retire':'Publish'}</button>`:
      canPreview?`<a class="button secondary" href="${escapeHtml(preview)}">Preview with a recipient</a>`:''}
    </div>`;
  }
  const frame=category==='frames';
  const art=frame?avatarMarkup({name:'Scholar',frameId:item.id,frameArtwork:item.artwork}):`<span class="avatar">${scholarSymbol(item.icon)}</span>`;
  return `<div class="scholar-certificate-row">${art}<span><strong>${escapeHtml(item.name)}</strong><br>
    <small>${frame?item.milestone:item.minimum_verified} verified quests${!frame&&item.minimum_percent?` · ${item.minimum_percent}% completion in the same class`:''} · ${item.visible?'Listed':'Hidden from discovery'} · ${item.available?'Available':'Paused'}</small>
    ${item.description?`<br><small>${escapeHtml(item.description)}</small>`:''}</span>
    ${editable?`<button type="button" class="button secondary" data-catalog="${category}" data-key="${escapeHtml(item.id)}"
      onclick="openRewardCatalogEditor(this.dataset.catalog,this.dataset.key)">Edit</button>`:''}</div>`;
}

function catalogFields(item,category){
  const input=(name,label,max)=>`<label class="form-field"><span>${label}</span><input name="${name}" value="${escapeHtml(item[name]||'')}" maxlength="${max}" required></label>`;
  const number=(name,label,min,max)=>`<label class="form-field"><span>${label}</span><input name="${name}" type="number" min="${min}" max="${max}" required value="${item[name]||0}"></label>`;
  const select=(name,label,options,initial)=>`<label class="form-field"><span>${label}</span><select name="${name}">${Object.entries(options).map(([key,title])=>
    `<option value="${key}" ${key===initial?'selected':''}>${title}</option>`).join('')}</select></label>`;
  if(category==='templates')return input('heading','Certificate heading',70)+input('award_title','Achievement title',80)+
    input('course_title','Course title',120)+input('achievement','Achievement description',160)+
    select('palette','Paper color',{ivory:'Ivory',parchment:'Parchment',white:'White'},item.palette||'ivory');
  const art=category==='frames'?select('artwork','Frame artwork',catalogFrameArt,item.artwork||item.id)+
    `<p>Unlock requirement remains ${item.milestone} verified quests.</p>`:
    select('icon','Badge artwork',catalogBadgeArt,item.icon)+number('minimum_verified','Minimum verified quests in one class',1,24)+
    number('minimum_percent','Minimum completion in the same class (%)',0,100);
  return input('name','Name',80)+input('description','Description',200)+art+number('position','Display order',0,999)+
    `<label><input name="visible" type="checkbox" ${item.visible?'checked':''}> Show in reward discovery</label>
    <label><input name="available" type="checkbox" ${item.available?'checked':''}> Allow new unlocks</label>`;
}

function openRewardCatalogEditor(category,id){
  if(!rewardCatalog?.editable)return;
  const template=category==='templates',frame=category==='frames';
  const rows=rewardCatalog?.data?.[category]||[];
  const item=rows.find(row=>(template?row.version:row.id)===id)||(template?rows.find(row=>row.available)||{}:{});
  if(!template&&!item.id)return;
  const modal=openModal(`${dialogHeader('Rewards Management',template?'Certificate template preview':frame?'Edit profile frame':'Edit achievement badge')}
    <div class="reward-catalog-preview" data-reward-preview></div><form class="reward-catalog-form">${catalogFields(item,category)}
    <p class="form-error" role="alert" data-catalog-error></p><div class="dialog-actions">
    <button class="button secondary" type="button" onclick="closeModal()">Cancel</button>
    <button class="button primary">${template?'Save as new draft':'Publish changes'}</button></div></form>`);
  if(!modal)return;
  const form=modal.querySelector('form'), preview=modal.querySelector('[data-reward-preview]');
  function update(){
    const values=Object.fromEntries(new FormData(form));
    if(template){
      preview.dataset.palette=values.palette;
      preview.innerHTML=`<small>UNISSUED PREVIEW · ASIA PACIFIC COLLEGE</small><h3>${escapeHtml(values.heading)}</h3>
        <strong>Sample Scholar</strong><p>${escapeHtml(values.award_title)}</p><p>${escapeHtml(values.course_title)}</p><small>${escapeHtml(values.achievement)}</small>`;
    }else{
      const art=frame?avatarMarkup({name:'Scholar',frameId:item.id,frameArtwork:values.artwork}):`<span class="avatar">${scholarSymbol(values.icon)}</span>`;
      preview.innerHTML=`<div class="scholar-achievement-item">${art}<div><strong>${escapeHtml(values.name)}</strong><p>${escapeHtml(values.description)}</p></div></div>`;
    }
  }
  form.oninput=update;
  update();
  form.onsubmit=event=>{
    event.preventDefault();
    const values=Object.fromEntries(new FormData(form));
    if(!template){
      Object.assign(values,{id:item.id,visible:form.elements.visible.checked,available:form.elements.available.checked,position:Number(values.position)});
      if(!frame)Object.assign(values,{minimum_verified:Number(values.minimum_verified),minimum_percent:Number(values.minimum_percent)});
    }
    void saveRewardCatalog(event.submitter,modal,{...values,action:template?'template':frame?'frame':'badge'});
  };
}

function confirmRewardTemplate(id,available){
  const modal=openModal(`${dialogHeader('Certificate Templates',available?'Publish template?':'Retire template?')}
    <p>New issuances use the highest available version. Issued certificates keep their original design.</p>
    <p class="form-error" role="alert" data-catalog-error></p><div class="dialog-actions">
    <button type="button" class="button secondary" onclick="closeModal()">Cancel</button>
    <button type="button" class="button primary" data-confirm-template>${available?'Publish template':'Retire template'}</button></div>`);
  if(modal)modal.querySelector('[data-confirm-template]').onclick=event=>saveRewardCatalog(event.currentTarget,modal,{id,available,action:'template-status'});
}

async function saveRewardCatalog(button,modal,payload){
  button.disabled=true;
  try{
    await api('/teacher/rewards-catalog',{method:'POST',body:JSON.stringify(payload)});
    if(modal.isConnected)closeModal();
    showToast(payload.action==='template'?'Template draft saved.':'Reward catalog updated.');
    if(rewardCatalogLocation().active)renderRewardsManagement({reload:true});
  }catch(error){
    if(modal.isConnected)modal.querySelector('[data-catalog-error]').textContent=error.message;
  }finally{button.disabled=false;}
}
