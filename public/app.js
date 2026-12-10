const app = document.querySelector('#app');
function readPreference(key){try{return localStorage.getItem(key)}catch{return null}}
const savedSection=readPreference('rizlife-section');
function formatCount(value){return Number(value||0).toLocaleString('en-US');}
function reviewNavigationBadge(value){const exact=formatCount(value),compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(value).toLowerCase();return `<em title="${exact} pending submissions in the selected teaching workspace" aria-label="${exact} pending submissions in the selected teaching workspace">${compact}</em>`;}
const state = { facultyScope:'owned', assignedFacultyId:'all', reviewGlobal:false, reviewMode:readPreference('rizlife-review-mode')==='submissions'?'submissions':'students', reviewPageSize:[20,50,100].includes(Number(readPreference('rizlife-review-size')))?Number(readPreference('rizlife-review-size')):20, workspaceCollapsed:readPreference('rizlife-workspace-collapsed')!=='false', studentReview:null, academicTerm:'all', facultyPages:{}, user: null, student: null, studentClasses:null, teacher: null, sections:[], sectionId:savedSection==='all'?'all':Number(savedSection)||null, tasks: null, page: '', questFilter: 'all', questSearch:'', questSort:'number', questView:readPreference('rizlife-quest-view')||'card', selectedQuestId:null, studentSearch: '', studentStatus:'all', studentSort:'name', studentPage:1, reviewStatus:'pending', reviewSearch:'', reviewSection:'all', reviewSort:'oldest', reviewTeacher:'all', reviewFrom:'', reviewTo:'', classScope:'all', reviewPage:1, sidebarCollapsed:readPreference('rizlife-sidebar')==='collapsed', assistantOpen:false, assistantMessages:[] };

const icons = {
  trophy:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4M12 14v5m-4 1h8"/></svg>',
  home:'<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5V21h-6v-6H9v6H3z"/></svg>',
  tasks:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"/><rect x="9" y="2" width="6" height="5" rx="1"/><path d="M8 11h8m-8 5h5"/></svg>',
  submit:'<svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M5 20h14"/></svg>',
  send:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 4.5 17 7.5-17 7.5 3-7.5-3-7.5Zm3 7.5h14"/></svg>',
  review:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"/><rect x="9" y="2" width="6" height="5" rx="1"/><path d="m8 14 3 3 5-6"/></svg>',
  bell:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 9h18c0-2-3-3-3-9ZM10 21h4"/></svg>',
  people:'<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7-1a3 3 0 1 0 0-6M2 21v-3c0-3 3-5 7-5s7 2 7 5v3m1-8c3 0 5 2 5 4v4"/></svg>',
  plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  logout:'<svg viewBox="0 0 24 24"><path d="M10 4H4v16h6m5-4 4-4-4-4m4 4H9"/></svg>',
  menu:'<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  check:'<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>',
  clock:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/></svg>',
  checkCircle:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>',
  settings:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4l.7 2.5 1.6.9 2.5-.7 2 3.5-1.8 1.8v2l1.8 1.8-2 3.5-2.5-.7-1.6.9L14 21h-4l-.7-2.5-1.6-.9-2.5.7-2-3.5L5 13v-2L3.2 9.2l2-3.5 2.5.7 1.6-.9z"/><circle cx="12" cy="12" r="3"/></svg>',
  search:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/></svg>',
  sort:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 19V5m-4 4 4-4 4 4m4-4v14m-4-4 4 4 4-4"/></svg>',
  ticket:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 7v2m0 2v2m0 2v2"/></svg>',
  key:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 10a4 4 0 1 0-4 4H8l-4 4v2h4v-2h2v-2l2.1-2.1A4 4 0 0 0 14 10Z"/><path d="M10 10h.01"/></svg>',
  copy:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 5V4H4v12h1"/></svg>',
  chevron:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
  edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5H5v14h14v-6M9 15l1-4 8-8 3 3-8 8z"/></svg>',
  personAdd:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 9-5m5-1v8m-4-4h8"/></svg>',
  trash:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6"/></svg>',
  replace:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 8a8 8 0 0 0-13-2L4 9m0-5v5h5m-5 7a8 8 0 0 0 13 2l3-3m0 5v-5h-5"/></svg>',
  revoke:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/></svg>',
  chat:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 1-8 8 8 8 0 0 1-3-1l-5 2 1.4-4A8 8 0 1 1 20 11Z"/><path d="M8 11h8"/></svg>',
  minimize:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15h14"/></svg>',
  close:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>'
};

const escapeHtml = (value='') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formatDate = value => value ? new Date(value).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'}) : '—';
const statusLabel = value => ({pending:'Not submitted',submitted:'For review',verified:'Completed',rejected:'Needs revision'})[value] || value;
const initials = name => {const parts=String(name||'').trim().split(/\s+/).filter(Boolean);while(parts.length>1&&/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(parts.at(-1)))parts.pop();return `${parts[0]?.[0]||'R'}${parts.length>1?parts.at(-1)[0]:''}`.toUpperCase()};
let toastTimer;
function dismissToast(){
  clearTimeout(toastTimer);
  const toast=document.querySelector('#toast'), close=toast.querySelector('.toast-close');
  if(document.activeElement===close)document.querySelector('#auth-title')?.focus({preventScroll:true});
  close.hidden=true;
  toast.classList.remove('show');
  document.querySelector('#toast-message').textContent='';
}
function showToast(message, type='success', {logout=false}={}){
  clearTimeout(toastTimer);
  const toast=document.querySelector('#toast');
  toast.className=`toast show ${type}${logout?' logout-toast':''}`;
  toast.querySelector('.toast-check').hidden=!logout;
  toast.querySelector('.toast-close').hidden=!logout;
  document.querySelector('#toast-message').textContent=message;
  toastTimer=setTimeout(dismissToast,logout?4000:2800);
}

let sessionRefresh=null;
async function api(path, options={}, allowRefresh=true, initialRead) {
  if(path.startsWith('/teacher/dashboard?') && typeof facultyQuery==='function') path=facultyQuery(path);
  let response,result;
  try{
    // Bound startup reads/refreshes without interrupting long roster imports or uploads.
    const bounded=!options.method||options.method==='GET'||['/refresh','/invitations/session'].includes(path);
    if(initialRead){
      const probe=await initialRead;
      if(probe.error)throw probe.error;
      ({response,result}=probe);
    }else{
      const requestOptions={...options,signal:options.signal||(bounded?AbortSignal.timeout(25000):undefined),headers:{'content-type':'application/json',...options.headers}};
      response=typeof options.uploadProgress==='function'&&typeof uploadJsonWithProgress==='function'?await uploadJsonWithProgress('/api'+path,requestOptions,options.uploadProgress):await fetch('/api'+path,requestOptions);
      result=await response.json().catch(error=>{if(error.name==='TimeoutError'||error.name==='AbortError')throw error;return {error:'The server returned an invalid response.'}});
    }
  }catch(error){
    if(error.name==='TimeoutError'||error.name==='AbortError')throw new Error('The request took too long. Check your connection and try again.');
    throw error;
  }
  if(response.status===401&&allowRefresh&&result?.sessionRefreshAvailable!==false&&!['/login','/refresh','/invitations/session'].includes(path)){
    if(!sessionRefresh)sessionRefresh=api('/refresh',{method:'POST'},false).finally(()=>{sessionRefresh=null});
    const refreshed=await sessionRefresh;
    if(refreshed)return api(path,options,false);
  }
  if(!response.ok){
    const error=new Error(result.error||'The request could not be completed.');
    error.status=response.status;
    if(path==='/me'&&typeof result.microsoftStudentSignIn==='boolean'){
      error.microsoftStudentSignIn=result.microsoftStudentSignIn;
      error.portal=result.portal;
    }
    if(response.status===401&&state.user&&!['/login','/auth/microsoft/setup'].includes(path))signOut(false);
    throw error;
  }
  if(path.startsWith('/teacher/dashboard?')&&result&&typeof result==='object'&&typeof dashboardQueries!=='undefined')dashboardQueries.set(result,dashboardQueryKey(path));
  if(options.method&&!['GET','HEAD'].includes(options.method.toUpperCase())&&state.user&&!['/refresh','/login','/logout','/assistant'].includes(path)){if(state.user.role==='teacher')invalidateFacultyPages();window.publishLiveChange?.();}
  return result;
}

let modalFocusOrigin=null;
function focusDialog(layer) {
  if (!layer.isConnected) return;
  const dialog = layer.querySelector('.dialog');
  const target = dialog.querySelector('[data-initial-focus]') || dialog.querySelector('.dialog-head button') || dialog;
  target.focus({preventScroll:true});
}

function trapFocus(event, container) {
  if (event.key !== 'Tab') return;
  const items = [...container.querySelectorAll('a[href],button,input,textarea,select,summary,[tabindex]')]
    .filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length && getComputedStyle(item).visibility === 'visible');
  const first = items[0], last = items.at(-1);
  if (!first || event.shiftKey && (document.activeElement === first || document.activeElement === container) ||
    !event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    (event.shiftKey ? last || container : first || container).focus();
  }
}

function openModal(content, wide = false) {
  closeMobileNav({restoreFocus:true});
  if(state.assistantOpen)toggleAssistant(false,{restoreFocus:false});
  modalFocusOrigin = document.activeElement;
  const layer = document.createElement('div');
  layer.className = 'modal-layer';
  layer.id = 'modal';
  layer.innerHTML = `<section class="dialog ${wide ? 'dialog-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="dialog-title" aria-label="RizLife" tabindex="-1">${content}</section>`;
  layer.onclick = event => { if (event.target === layer) closeModal(); };
  layer.addEventListener('keydown', event => trapFocus(event, layer.querySelector('.dialog')));
  document.body.appendChild(layer);
  watchOverlayViewport();
  const workspace = document.querySelector('.app-shell');
  if (workspace) workspace.inert = true;
  queueMicrotask(() => focusDialog(layer));
  document.addEventListener('keydown', closeOnEscape);
  return layer;
}

function closeOnEscape(event) {
  if (event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    closeModal();
  }
}

function dialogHasEdits(form) {
  return [...form.elements].some(field => {
    if (field.disabled || field.readOnly) return false;
    if (field.type === 'file') return field.files.length > 0;
    if (field.type === 'checkbox' || field.type === 'radio') return field.checked !== field.defaultChecked;
    if (field.tagName === 'SELECT') {
      const initial = [...field.options].find(option => option.defaultSelected) || field.options[0];
      return field.value !== initial?.value;
    }
    return ['text','email','textarea'].includes(field.type) && field.value !== field.defaultValue;
  });
}

function confirmAction(title,message,label,{danger=false}={}){
  if(document.querySelector('.confirmation-dialog'))return Promise.resolve(false);
  const dialog=document.createElement('dialog');
  dialog.className='confirmation-dialog';
  dialog.setAttribute('aria-labelledby','confirmation-title');
  dialog.setAttribute('aria-describedby','confirmation-description');
  dialog.innerHTML=`<form method="dialog"><h2 id="confirmation-title">${escapeHtml(title)}</h2>
    <p id="confirmation-description">${escapeHtml(message)}</p>
    <div class="dialog-actions"><button class="button secondary" value="cancel" autofocus>Cancel</button>
    <button class="button ${danger?'danger':'primary'}" value="confirm">${escapeHtml(label)}</button></div></form>`;
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      const accepted=dialog.returnValue==='confirm';
      dialog.remove();
      resolve(accepted);
    },{once:true});
    dialog.showModal();
  });
}

function closeModal({force=false}={}){
  const layer=document.querySelector('#modal');
  if(force)document.querySelector('.confirmation-dialog')?.close?.();
  const busyDialog=layer?.querySelector(':is(.logout-dialog,.quest-evidence-dialog,.class-editor-dialog,.enrollment-dialog)[aria-busy="true"]');
  if(!force&&busyDialog){
    busyDialog.focus({preventScroll:true});
    return;
  }
  const questEditor=layer?.classList.contains('quest-editor-layer');
  const guardedForm=layer?.querySelector(questEditor?'form':'form[data-confirm-discard]');
  if(!force&&guardedForm){
    if(guardedForm.getAttribute('aria-busy')==='true'||guardedForm.querySelector('[aria-busy="true"]'))return;
    const dirty=questEditor?questEditorIsDirty(guardedForm):dialogHasEdits(guardedForm);
    if(dirty){
      void confirmAction('Discard your changes?','Your unsaved changes will be lost.','Discard changes')
        .then(accepted=>{if(accepted&&layer.isConnected)closeModal({force:true});});
      return;
    }
  }
  if(layer?.classList.contains('quest-editor-layer')){
    window.removeEventListener('beforeunload',warnUnsavedQuest);
  }
  if(document.querySelector('#profile-crop-layer'))closeProfileCrop();
  if(layer?.classList.contains('quest-evidence-layer'))activeQuestPanel=null;
  if(typeof releaseEvidencePreview==='function')layer?.querySelectorAll('#image-preview').forEach(releaseEvidencePreview);
  layer?.remove();
  watchOverlayViewport();
  const workspace=document.querySelector('.app-shell');
  if(workspace)workspace.inert=false;
  document.removeEventListener('keydown',closeOnEscape);
  if(modalFocusOrigin?.isConnected)modalFocusOrigin.focus({preventScroll:true});
  modalFocusOrigin=null;
  window.flushLiveRender?.();
  return true;
}
const dialogHeader = (eyebrow,title) => `<div class="dialog-head"><div><span class="kicker">${escapeHtml(eyebrow)}</span><h2 id="dialog-title">${escapeHtml(title)}</h2></div><button type="button" class="icon-btn" onclick="closeModal()" aria-label="Close">×</button></div>`;

// Authentication stays in the existing cookie-based API flow. Registration values
// live only in this form's DOM; switching steps never serializes or stores them.
const registrationSteps = ['Student identity', 'Class enrollment', 'Account security'];
const registrationFields = [
  ['first-name', 'last-name', 'middle-initial', 'student-number'],
  ['email', 'code'],
  ['password', 'confirm']
];
const passwordRules = [
  ['length', 'At least 10 characters', value => value.trim().length >= 10],
  ['upper', 'An uppercase letter', value => /[A-Z]/.test(value)],
  ['lower', 'A lowercase letter', value => /[a-z]/.test(value)],
  ['number', 'A number', value => /\d/.test(value)]
];
const authSymbols = {
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M10 5.2 12 5c6.5 0 10 7 10 7a18 18 0 0 1-3 3.9M6.1 6.1A21 21 0 0 0 2 12s3.5 7 10 7a12 12 0 0 0 5-1.1M10 10a3 3 0 0 0 4 4"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></svg>'
};

function authBrand(registration=false) {
  const description = authPortal === 'faculty' ? 'Manage classes, review submissions, and track student progress.'
    : 'Course quests, student submissions, and verified progress in one place.';
  return `<aside class="auth-brand" aria-label="About RizLife">
    <div class="auth-brand-inner">
      <div class="auth-institution"><img src="assets/apc-seal.webp" width="56" height="56" alt="Asia Pacific College seal"><div><b>Asia Pacific College</b><span>RizLife Quest Card</span></div></div>
      <div class="auth-story"><span class="auth-label">${registration?'Your RizLife journey':'RizLife Academic Workspace'}</span><p class="auth-headline">${registration?'Begin your journey.':'Learn with purpose.'}<br><em>Live the legacy.</em></p><p class="auth-description">${description}</p></div>
      <div class="auth-brand-bottom"><div><div class="auth-course"><span>YOUR COURSE</span><b>Life and Works of Rizal</b></div><div class="auth-trust"><span>${icons.check} Quest-based learning</span><span>${icons.check} Academic progress tracking</span></div></div><div class="auth-rizal-visual" aria-hidden="true"><img src="assets/rizal-assistant.webp" width="270" height="300" alt="" decoding="async"></div></div>
    </div>
  </aside>`;
}
function mobileAuthBrand() {
  const name = {student:'Student Portal', faculty:'Faculty Portal'}[authPortal] || 'Academic Workspace';
  return `<div class="mobile-brand"><img src="assets/apc-seal.webp" width="44" height="44" alt="Asia Pacific College seal"><div><b>Asia Pacific College</b><span>RizLife ${name}</span></div></div>`;
}
function authLayout(content, registration=false) {
  app.innerHTML = `<main class="auth-layout${registration?' registration-layout':''}">${authBrand(registration)}<section class="auth-form-wrap" aria-label="${registration?'Student registration':'Sign in'}"><div class="auth-content">${mobileAuthBrand()}${content}<p class="auth-sr-only" id="auth-request-status" role="status" aria-live="polite"></p></div></section></main>`;
}
function passwordControl(id, label, autocomplete, extra='') {
  return `<div class="form-field"><label for="${id}">${label}</label><div class="password-field"><input id="${id}" name="${id}" type="password" autocomplete="${autocomplete}" required ${extra}><button type="button" class="password-toggle" onclick="togglePassword('${id}',this)" aria-label="Show ${label.toLowerCase()}" aria-controls="${id}" aria-pressed="false">${authSymbols.eye}</button></div><span class="field-error" id="${id}-error"></span></div>`;
}
let microsoftStudentSignIn = false;
let authPortal = 'combined';
let permanentDeletionEnabled = false;
const microsoftSignInMessages = {
  cancelled:'Microsoft sign-in was cancelled or the account was refused. Try again with your official APC student account.',
  denied:'Use your official @student.apc.edu.ph Microsoft account. If you already did, ask your teacher to check your enrollment.',
  expired:'That Microsoft sign-in request expired. Please start again.',
  failed:'Microsoft sign-in could not be completed. Try again, or contact your course administrator if it continues.',
  unavailable:'Microsoft sign-in is temporarily unavailable. Please contact your course administrator.',
};

function microsoftSignInButton(label = 'Continue with Microsoft') {
  return `<a class="button secondary full microsoft-sign-in" href="/api/auth/microsoft/start"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path fill="#f25022" d="M1 1h8v8H1z"/><path fill="#7fba00" d="M11 1h8v8h-8z"/><path fill="#00a4ef" d="M1 11h8v8H1z"/><path fill="#ffb900" d="M11 11h8v8h-8z"/></svg>${label}</a>`;
}

function loginPage(microsoftMessage = '') {
  const error = microsoftMessage ? `<p class="form-error microsoft-error" role="alert">${escapeHtml(microsoftMessage)}</p>` : '';
  if (authPortal === 'student') {
    authLayout(`<section class="auth-card"><span class="auth-label dark">RizLife Student Portal</span><h1 class="auth-title" id="auth-title" tabindex="-1">Student sign-in</h1><p class="form-intro">Use your official @student.apc.edu.ph Microsoft account.</p>${microsoftSignInButton('Log in with Microsoft')}${error}<p class="auth-help">New to RizLife? <a class="auth-link" href="/create-account">Create an account</a></p></section>`);
  } else {
    const faculty = authPortal === 'faculty';
    authLayout(`<form class="auth-card" id="login-form" onsubmit="signIn(event)" novalidate>
    <span class="auth-label dark">${faculty ? 'RizLife Faculty Portal' : 'RizLife Academic Workspace'}</span><h1 class="auth-title" id="auth-title" tabindex="-1">${faculty ? 'Faculty sign-in' : 'Welcome back.'}</h1><p class="form-intro">${faculty ? 'Sign in with your authorized RizLife faculty account.' : 'Sign in to your RizLife account.'}</p>
    ${!faculty && microsoftStudentSignIn ? `<div class="microsoft-student-sign-in"><p class="microsoft-account-hint">Students, sign in with your @student.apc.edu.ph Microsoft account.</p>${microsoftSignInButton()}${error}</div><h2 class="faculty-sign-in-heading">Faculty sign-in</h2>` : ''}
    <div class="form-field"><label for="login-email">Email address</label><input id="login-email" name="email" type="email" autocomplete="email" placeholder="name@apc.edu.ph" required maxlength="200" aria-describedby="login-email-error"><span class="field-error" id="login-email-error"></span></div>
    ${passwordControl('login-password','Password','current-password','aria-describedby="login-password-error"')}
    <p class="form-error" id="login-error" role="alert" aria-atomic="true"></p><button type="submit" class="button primary full" id="login-button">Sign in</button>
    ${faculty ? '' : '<p class="auth-switch">New to RizLife? <button type="button" class="auth-link" onclick="registrationPage()">Create student account</button></p>'}
    <p class="auth-help">Having trouble signing in?<br>Contact your course administrator.</p>
  </form>`);
    document.querySelector('#login-form').addEventListener('input', event => clearAuthFieldError(event.target));
  }
  document.querySelector('#auth-title').focus({preventScroll:true});
  if(history.state?.loggedOut){
    history.replaceState(null,'');
    showToast("You've been logged out successfully.",'success',{logout:true});
  }
}
function togglePassword(id, button) {
  const input = document.getElementById(id), visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  button.innerHTML = visible ? authSymbols.eyeOff : authSymbols.eye;
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', `${visible?'Hide':'Show'} ${document.querySelector(`label[for="${id}"]`)?.textContent.toLowerCase() || 'password'}`);
}
function registrationStepper(step=0) {
  return `<p class="registration-progress-mobile">Step ${step+1} of 3 <span>— ${registrationSteps[step]}</span></p><ol class="registration-progress" aria-label="Registration progress">${registrationSteps.map((label,index)=>`<li class="${index<step?'complete':index===step?'current':'upcoming'}" ${index===step?'aria-current="step"':''}><span class="step-number" aria-hidden="true">${index<step?icons.check:index+1}</span><span><span class="auth-sr-only">Step ${index+1}: </span>${label}<span class="auth-sr-only">${index<step?', completed':index===step?', current':', upcoming'}</span></span></li>`).join('')}</ol>`;
}
function registrationActions(step) {
  return `<div class="registration-actions">${step?`<button class="button secondary" type="button" onclick="goToRegistrationStep(${step-1})">Back</button>`:''}<button class="button primary" type="submit" ${step===2?'id="register-submit"':''}>${step===2?'Submit registration':'Continue'}</button></div>`;
}
function registrationPage() {
  if (authPortal === 'faculty') return loginPage();
  if (microsoftStudentSignIn) {
    authLayout(`<section class="auth-card microsoft-setup"><span class="auth-label dark">Student registration</span><h1 class="auth-title" id="auth-title" tabindex="-1">Create your student account</h1><p class="form-intro">Verify your school email with Microsoft. If you’re new to RizLife, you’ll complete your profile and enter your teacher’s class invitation code to request approval.</p>${microsoftSignInButton('Verify with Microsoft')}<p class="auth-switch">Already have an account? <a class="auth-link" href="/">Log in</a></p></section>`, true);
    document.querySelector('#auth-title').focus({preventScroll:true});
    return;
  }
  authLayout(`<form class="auth-card registration-card" id="registration-form" data-step="0" onsubmit="registerStudent(event)" novalidate>
    <span class="auth-label dark">Student registration</span><div id="registration-stepper">${registrationStepper()}</div>
    <fieldset id="registration-step-0" aria-labelledby="identity-title"><legend class="auth-sr-only">Student identity</legend>
      <div class="registration-step-content">
        <h1 class="auth-title" id="identity-title" tabindex="-1">Let's get to know you.</h1><p class="form-intro">Enter your details exactly as they appear on your APC student record.</p>
        <div class="registration-identity-fields">
          <div class="registration-name-grid">
            <div class="form-field"><label for="register-first-name">First name</label><input id="register-first-name" name="firstName" maxlength="50" autocomplete="given-name" placeholder="Juan" required aria-describedby="register-first-name-error"><span class="field-error" id="register-first-name-error"></span></div>
            <div class="form-field"><label for="register-last-name">Last name</label><input id="register-last-name" name="lastName" maxlength="50" autocomplete="family-name" placeholder="Dela Cruz" required aria-describedby="register-last-name-error"><span class="field-error" id="register-last-name-error"></span></div>
          </div>
          <div class="registration-id-grid">
            <div class="form-field middle-initial-field"><label for="register-middle-initial">Middle initial</label><input id="register-middle-initial" name="middleInitial" maxlength="1" autocomplete="additional-name" autocapitalize="characters" placeholder="Optional" aria-describedby="register-middle-initial-error"><span class="field-error" id="register-middle-initial-error"></span></div>
            <div class="form-field"><label for="register-student-number">Student ID</label><input id="register-student-number" name="studentNumber" maxlength="100" autocomplete="off" placeholder="Your official Student ID" required aria-describedby="register-student-number-error"><span class="field-error" id="register-student-number-error"></span></div>
          </div>
        </div>
        ${registrationActions(0)}
      </div>
    </fieldset>
    <fieldset id="registration-step-1" aria-labelledby="enrollment-title" hidden disabled><legend class="auth-sr-only">Class enrollment</legend>
      <div class="registration-step-content">
        <h1 class="auth-title" id="enrollment-title" tabindex="-1">Connect to your class.</h1><p class="form-intro">Enter your APC student email and the class code provided by your teacher.</p>
        <div class="form-field"><label for="register-email">APC student email</label><input id="register-email" name="email" type="email" maxlength="200" autocomplete="email" placeholder="name@student.apc.edu.ph" required aria-describedby="register-email-error"><span class="field-error" id="register-email-error"></span></div>
        <div class="form-field"><label for="register-code">Class join code</label><input id="register-code" name="code" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="RZ-ABC123-DEF456" required aria-describedby="register-code-help register-code-error"><small id="register-code-help">Your class will be verified when you submit registration.</small><span class="field-error" id="register-code-error"></span></div>
        ${registrationActions(1)}
      </div>
    </fieldset>
    <fieldset id="registration-step-2" aria-labelledby="security-title" hidden disabled><legend class="auth-sr-only">Account security</legend>
      <h1 class="auth-title" id="security-title" tabindex="-1">Secure your account.</h1><p class="form-intro">Create a strong password to protect your RizLife account.</p>
      <div class="registration-passwords">
        ${passwordControl('register-password','Password','new-password','minlength="10" maxlength="200" aria-describedby="password-requirements password-space-help register-password-error"')}
        <ul class="password-requirements" id="password-requirements" aria-label="Password requirements">${passwordRules.map(([key,label])=>`<li id="password-rule-${key}"><span class="requirement-icon" aria-hidden="true">○</span><span>${label}</span><span class="auth-sr-only requirement-status">: not met</span></li>`).join('')}</ul>
        <p class="password-space-help" id="password-space-help"></p>
        ${passwordControl('register-confirm','Confirm password','new-password','minlength="10" maxlength="200" aria-describedby="password-match register-confirm-error"')}
      </div>
      <p class="password-match" id="password-match" role="status" aria-live="polite"></p>
      <div class="registration-confirmation">
        <section class="registration-review" aria-labelledby="review-title"><div class="registration-review-header"><h2 id="review-title">Review your details</h2></div><dl id="registration-review-details"></dl></section>
        <aside class="approval-notice">${authSymbols.info}<div><h2>What happens next?</h2><p>Your teacher will review your registration before activating your RizLife account. You can access your class once your registration is approved.</p></div></aside>
      </div>
      ${registrationActions(2)}
    </fieldset>
    <p class="form-error" id="register-error" role="alert" aria-atomic="true"></p>
    <p class="auth-switch">Already have an account? <button type="button" class="auth-link" onclick="loginPage()">Sign in</button></p>
  </form>`, true);
  document.querySelector('#registration-form').addEventListener('input', event => {
    clearAuthFieldError(event.target);
    if (['register-password','register-confirm'].includes(event.target.id)) updatePasswordFeedback();
  });
  document.querySelector('#identity-title').focus({preventScroll:true});
  window.scrollTo({top:0,behavior:'instant'});
}
function registrationValues() {
  return Object.fromEntries(registrationFields.flat().map(key=>[key, document.getElementById(`register-${key}`).value]));
}
function registrationErrors(values, step=null) {
  const errors = {}, active = key => step===null || registrationFields[step].includes(key);
  const required = (key,label,max) => {
    if (!active(key)) return;
    if (!values[key].trim()) errors[key] = `${label} is required.`;
    else if (values[key].trim().length > max) errors[key] = `${label} is too long.`;
  };
  required('first-name','First name',50);
  required('last-name','Last name',50);
  required('student-number','Student ID',100);
  const middle = values['middle-initial'].trim().replace(/\.$/,'');
  if (active('middle-initial') && middle && !/^\p{L}$/u.test(middle)) errors['middle-initial'] = 'Middle initial must be one letter.';
  if (active('email') && (!/^[^\s@]+@student\.apc\.edu\.ph$/i.test(values.email.trim()) || values.email.trim().length>200)) errors.email = 'Use your official @student.apc.edu.ph email address.';
  if (active('code') && !/^RZ[A-F0-9]{12}$/.test(values.code.trim().toUpperCase().replace(/[^A-Z0-9]/g,''))) errors.code = 'Enter a class join code in the format RZ-ABC123-DEF456.';
  if (active('password') && (!passwordRules.every(([, , check])=>check(values.password)) || values.password.length>200)) errors.password = 'Use 10–200 characters with an uppercase letter, lowercase letter, and number.';
  if (active('confirm') && (!values.confirm || values.password!==values.confirm)) errors.confirm = 'The passwords do not match.';
  return errors;
}
function clearAuthFieldError(input) {
  if (!input?.id || !document.getElementById(`${input.id}-error`)) return;
  input.removeAttribute('aria-invalid');
  document.getElementById(`${input.id}-error`).textContent = '';
}
function showAuthFieldErrors(prefix, errors) {
  for (const [key,message] of Object.entries(errors)) {
    const input = document.getElementById(`${prefix}-${key}`);
    input.setAttribute('aria-invalid','true');
    document.getElementById(`${prefix}-${key}-error`).textContent = message;
  }
  document.getElementById(`${prefix}-${Object.keys(errors)[0]}`)?.focus();
}
function goToRegistrationStep(step, focus=true) {
  const form = document.querySelector('#registration-form');
  if (!form || form.dataset.submitting==='true' || step<0 || step>2) return;
  form.dataset.step = String(step);
  registrationSteps.forEach((_,index)=>{
    const fieldset = document.getElementById(`registration-step-${index}`);
    fieldset.hidden = index!==step;
    fieldset.disabled = index!==step;
  });
  document.querySelector('#registration-stepper').innerHTML = registrationStepper(step);
  document.querySelector('#register-error').textContent = '';
  if (step===2) { updatePasswordFeedback(); updateRegistrationReview(); }
  if (focus) {
    const heading = document.querySelector(`#registration-step-${step} .auth-title`);
    heading.focus({preventScroll:true});
    document.querySelector('#registration-stepper').scrollIntoView({block:'nearest',behavior:'instant'});
  }
}
function updatePasswordFeedback() {
  const password = document.querySelector('#register-password').value, confirmation = document.querySelector('#register-confirm').value;
  passwordRules.forEach(([key, , check])=>{
    const item = document.getElementById(`password-rule-${key}`), met = check(password);
    item.classList.toggle('met',met);
    item.querySelector('.requirement-icon').innerHTML = met ? icons.check : '○';
    item.querySelector('.requirement-status').textContent = met ? ': met' : ': not met';
  });
  const match = document.querySelector('#password-match');
  document.querySelector('#password-space-help').textContent = password!==password.trim() ? 'Leading and trailing spaces are preserved, but do not count toward the 10-character minimum.' : '';
  match.textContent = confirmation ? (password===confirmation ? 'Passwords match.' : 'Passwords do not match yet.') : '';
  match.classList.toggle('met',Boolean(confirmation && password===confirmation));
}
function updateRegistrationReview() {
  const values = registrationValues(), middle = values['middle-initial'].trim().replace(/\.$/,'').toUpperCase();
  const name = `${values['first-name'].trim()}${middle?` ${middle}.`:''} ${values['last-name'].trim()}`;
  document.querySelector('#registration-review-details').innerHTML = `<div><dt>Student name</dt><dd>${escapeHtml(name)}</dd></div><div><dt>Student ID</dt><dd>${escapeHtml(values['student-number'].trim())}</dd></div><div><dt>APC email</dt><dd>${escapeHtml(values.email.trim().toLowerCase())}</dd></div><div class="review-edit"><button class="auth-link" type="button" onclick="goToRegistrationStep(0)">Edit identity</button><button class="auth-link" type="button" onclick="goToRegistrationStep(1)">Edit enrollment</button></div>`;
}
function registrationPendingPage(sectionName) {
  authLayout(`<section class="auth-card registration-success-card"><div class="registration-success-icon" aria-hidden="true">${icons.check}</div><span class="auth-label dark">Student registration</span><h1 class="auth-title" id="auth-title" tabindex="-1">Registration submitted!</h1><p class="form-intro">Your registration is now awaiting teacher approval. Once approved, you can sign in and begin your RizLife learning journey.</p><p class="approval-status">${icons.clock} Pending teacher approval</p>${sectionName?`<p class="submitted-class">Class: <b>${escapeHtml(sectionName)}</b></p>`:''}<button type="button" class="button primary full" onclick="loginPage()">Return to sign in</button></section>`,true);
  document.querySelector('#auth-title').focus();
}
function authRequestError(error, registration=false) {
  if (!error.status) return registration
    ? 'We could not confirm registration. Check your connection and try again, or ask your teacher if you already submitted.'
    : 'Unable to connect. Check your connection and try again.';
  if (error.status>=500) return 'RizLife is temporarily unavailable. Please try again shortly.';
  if (error.status===429) return 'Too many attempts. Please wait before trying again.';
  if (registration) {
    if (error.status===409) return 'Registration could not be completed with these details. Sign in or ask your teacher for help.';
    if (error.status===404) return 'The class join code is invalid or unavailable. Check it with your teacher.';
    return 'Registration could not be completed. Check your details and class join code, or ask your teacher for help.';
  }
  if (error.status===403) return 'Your account is not active yet. If you recently registered, please wait for teacher approval or contact your teacher.';
  return 'Unable to sign in. Check your email and password and try again.';
}
async function registerStudent(event) {
  event.preventDefault();
  const form = document.querySelector('#registration-form');
  if (form.dataset.submitting==='true') return;
  const step = Number(form.dataset.step), values = registrationValues();
  const errors = registrationErrors(values,step===2?null:step);
  form.querySelectorAll('input').forEach(clearAuthFieldError);
  if (Object.keys(errors).length) {
    const first = Object.keys(errors)[0], invalidStep = registrationFields.findIndex(fields=>fields.includes(first));
    goToRegistrationStep(invalidStep,false);
    showAuthFieldErrors('register',errors);
    document.querySelector('#register-error').textContent = 'Please correct the highlighted fields to continue.';
    return;
  }
  if (step<2) { goToRegistrationStep(step+1); return; }
  const button = document.querySelector('#register-submit'), error = document.querySelector('#register-error');
  form.dataset.submitting = 'true';
  form.setAttribute('aria-busy','true');
  form.querySelectorAll('button').forEach(control=>control.disabled=true);
  form.querySelector('#registration-step-2').disabled = true;
  button.innerHTML = '<span class="button-spinner" aria-hidden="true"></span>Submitting registration...';
  document.querySelector('#auth-request-status').textContent = 'Submitting registration...';
  error.textContent = '';
  try {
    const result = await api('/register',{method:'POST',signal:AbortSignal.timeout(25000),body:JSON.stringify({firstName:values['first-name'],middleInitial:values['middle-initial'],lastName:values['last-name'],email:values.email,studentNumber:values['student-number'],code:values.code,password:values.password})},false);
    if (result.pending!==true) throw new Error('Registration was not confirmed.');
    registrationPendingPage(result.sectionName);
  } catch (failure) {
    // Keep every value in the existing form so a recoverable error is editable.
    error.textContent = authRequestError(failure,true);
    document.querySelector('#auth-request-status').textContent = '';
    error.tabIndex = -1;
    form.dataset.submitting = 'false';
    form.removeAttribute('aria-busy');
    form.querySelector('#registration-step-2').disabled = false;
    form.querySelectorAll('button').forEach(control=>control.disabled=false);
    button.textContent = 'Submit registration';
    error.focus();
  }
}

function trustedInvitationUrl(value){try{const url=new URL(value);return url.protocol==='https:'&&url.hostname.endsWith('.supabase.co')&&url.pathname==='/auth/v1/verify'?url.toString():null}catch{return null}}
function invitationLandingPage(value){const invitationUrl=trustedInvitationUrl(value);if(!invitationUrl)return errorScreen('This invitation link is not valid. Ask your teacher to send a new invitation.');app.innerHTML=`<main class="invite-layout"><section class="invite-card"><div class="invite-emblem">R</div><span class="kicker">Rizal Life invitation</span><h1>Join your class</h1><p>Your teacher invited you to the Rizal Life learning workspace. Continue to verify your email and activate your student account.</p><div class="invite-notice">Use the same browser until your account setup is complete.</div><a class="button primary full invite-button" href="${escapeHtml(invitationUrl)}">Accept invitation</a><a class="invite-return" href="/">Return to sign in</a></section></main>`}
async function acceptInvitation(params){app.innerHTML=loadingScreen();try{const result=await api('/invitations/session',{method:'POST',body:JSON.stringify({accessToken:params.get('access_token'),refreshToken:params.get('refresh_token')})},false);state.user=result.user;history.replaceState(null,'',location.pathname);invitationPasswordPage()}catch(e){history.replaceState(null,'',location.pathname);errorScreen(e.message)}}
function invitationPasswordPage(){
  const sections=state.user.sectionNames?.length?' You will join '+state.user.sectionNames.map(escapeHtml).join(', ')+'.':'';
  authLayout(`<form class="auth-card" onsubmit="finishInvitation(event)"><span class="auth-label dark">Account setup</span><h1 class="auth-title">Welcome, ${escapeHtml(state.user.name.split(' ')[0])}</h1><p class="form-intro">Create your password to activate your student account.${sections}</p>${passwordControl('invite-password','New password','new-password','minlength="10" maxlength="200" aria-describedby="invite-password-help invite-password-error"')}<p id="invite-password-help" class="form-intro">Use at least 10 characters with uppercase, lowercase, and a number.</p>${passwordControl('invite-password-confirm','Confirm password','new-password','minlength="10" maxlength="200"')}<p class="form-error" id="invite-error" role="alert"></p><button class="button primary full" id="invite-submit">Activate account</button></form>`);
}
async function finishInvitation(event){event.preventDefault();const password=document.querySelector('#invite-password').value,confirmPassword=document.querySelector('#invite-password-confirm').value,error=document.querySelector('#invite-error'),button=document.querySelector('#invite-submit');if(password!==confirmPassword){error.textContent='The passwords do not match.';return}button.disabled=true;button.innerHTML='<span class="button-spinner"></span>Activating account';error.textContent='';try{await api('/invitations/password',{method:'POST',body:JSON.stringify({password})});showToast('Your student account is ready.');history.replaceState(null,'','/overview');await loadData()}catch(e){error.textContent=e.message;button.disabled=false;button.textContent='Activate account'}}

async function signIn(event) {
  event.preventDefault();
  const form = document.querySelector('#login-form'), button = document.querySelector('#login-button'), error = document.querySelector('#login-error');
  if (form.dataset.submitting==='true') return;
  const email = document.querySelector('#login-email'), password = document.querySelector('#login-password'), errors = {};
  [email,password].forEach(clearAuthFieldError);
  if (!email.value.trim() || !email.validity.valid) errors.email = 'Enter a valid email address.';
  if (!password.value) errors.password = 'Password is required.';
  if (Object.keys(errors).length) {
    showAuthFieldErrors('login',errors);
    error.textContent = 'Please correct the highlighted fields to sign in.';
    return;
  }
  form.dataset.submitting = 'true';
  form.setAttribute('aria-busy','true');
  form.querySelectorAll('button').forEach(control=>control.disabled=true);
  button.innerHTML = '<span class="button-spinner" aria-hidden="true"></span>Signing in...';
  document.querySelector('#auth-request-status').textContent = 'Signing in...';
  error.textContent = '';
  try {
    const result = await api('/login',{method:'POST',signal:AbortSignal.timeout(25000),body:JSON.stringify({email:email.value,password:password.value})});
    state.user = result.user;
    if (!isAdministrationRoute() && !result.user.staffAdministration) appRoute.hash = 'overview';
    await loadData();
  } catch (failure) {
    error.textContent = microsoftStudentSignIn && [401, 403].includes(failure.status)
      ? 'Check your faculty email and password. Students sign in with Microsoft.'
      : authRequestError(failure);
    document.querySelector('#auth-request-status').textContent = '';
    form.dataset.submitting = 'false';
    form.removeAttribute('aria-busy');
    form.querySelectorAll('button').forEach(control=>control.disabled=false);
    button.textContent = 'Sign in';
  }
}
async function signOut(callServer=true,{confirmed=false}={}){
  const returnPath=state.inAdministration?'/':location.pathname;
  if(callServer){
    const request=api('/logout',{method:'POST'});
    await (confirmed?request:request.catch(()=>{}));
    window.publishLiveChange?.('logout');
  }
  if(typeof invalidateFacultyPages==='function')invalidateFacultyPages();
  globalThis.leaveStaffAdministration?.();
  globalThis.clearScholarAchievement?.();
  state.facultyScope='owned';state.assignedFacultyId='all';state.reviewGlobal=false;state.academicTerm='all';state.user=null;state.student=null;state.studentClasses=null;state.teacher=null;state.sections=[];state.tasks=null;state.pendingReviewDecision=null;state.studentReview=null;state.assistantMessages=[];state.assistantSending=false;state.assistantOpen=false;
  state.assistantContext=null;state.assistantFailure=null;
  if(typeof resetLeaderboard==='function')resetLeaderboard();
  watchOverlayViewport();
  if(typeof resetClassFlow==='function')resetClassFlow();
  state.questCardIdentity=null;
  closeProfileMenu();
  closeModal({force:true});
  history.replaceState(confirmed?{loggedOut:true}:null,'',returnPath);
  loginPage();
}
function confirmLogout(){
  closeProfileMenu({restoreFocus:true});
  if(!closeModal())return;
  const layer=openModal(`<span class="kicker">Account</span>
    <h2 id="logout-title">Log out</h2>
    <button type="button" class="icon-btn logout-close" onclick="closeModal()" aria-label="Close">×</button>
    <p class="dialog-description" id="logout-description">Are you sure you want to log out?</p>
    <p class="logout-error" role="alert"></p>
    <div class="dialog-actions">
      <button type="button" class="button secondary" data-initial-focus onclick="closeModal()">Cancel</button>
      <button type="button" class="button primary logout-submit" onclick="performLogout(this)">
        <span class="logout-ready">Log out</span>
        <span class="logout-pending"><span class="button-spinner" aria-hidden="true"></span>Logging out...</span>
      </button>
    </div>`);
  layer.classList.add('logout-layer');
  const dialog=layer.querySelector('.dialog');
  dialog.classList.add('logout-dialog');
  dialog.removeAttribute('aria-label');
  dialog.setAttribute('aria-labelledby','logout-title');
  dialog.setAttribute('aria-describedby','logout-description');
}
async function performLogout(button){
  const dialog=button.closest('.logout-dialog');
  if(!dialog||dialog.getAttribute('aria-busy')==='true')return;
  const controls=dialog.querySelectorAll('button'), error=dialog.querySelector('.logout-error');
  error.textContent='';
  dialog.setAttribute('aria-busy','true');
  dialog.focus({preventScroll:true});
  controls.forEach(control=>control.disabled=true);
  try{
    await signOut(true,{confirmed:true});
  }catch{
    error.textContent="Couldn't log out. Please try again.";
  }finally{
    if(dialog.isConnected){
      dialog.removeAttribute('aria-busy');
      controls.forEach(control=>control.disabled=false);
      button.focus();
    }
  }
}

function navigation(){const teacher=state.user.role==='teacher';return [...(teacher?[['overview','Overview','home'],['tasks','Tasks','tasks'],['reviews','Reviews','review'],['class','Classes','people']]:[['overview','My Journey','home'],['quests','Quests','tasks'],['submissions','Submissions','submit'],['class','My Class','people']]),['leaderboard','Leaderboard','trophy']];}
function isAdministrationRoute(){return /^\/admin(?:\/|$)/.test(location.pathname);}
function showAdministrationDenied(){
  app.innerHTML=`<main class="system-state"><h1>Administration access unavailable</h1><p>This account does not currently have access to this workspace.</p><a class="button primary" href="/overview">Return to workspace</a></main>`;
  app.querySelector('h1').setAttribute('tabindex','-1');
  app.querySelector('h1').focus();
}
function avatarContent(user=state.user,motion=false){
  const frame=user?.frameId;
  const portrait=user?.avatarUrl?`<img src="${escapeHtml(user.avatarUrl)}" alt="">`:`<span aria-hidden="true">${escapeHtml(initials(user?.name||'R'))}</span>`;
  const file=user?.frameArtwork||frame;
  const artwork=frame&&/^[a-z][a-z0-9-]{0,63}$/.test(file)?`<scholar-decoration class="scholar-frame-art" artwork="${file}" ${motion?'motion ':''}aria-hidden="true"></scholar-decoration>`:'';
  return portrait+artwork;
}
function avatarMarkup(user=state.user,size='default',label=''){return `<span class="avatar avatar-${size}" ${label?`role="img" aria-label="${escapeHtml(label)}"`:'aria-hidden="true"'}>${avatarContent(user,['profile','scholar-current','scholar-card'].includes(size))}</span>`}
function reconcileView(current,next){
  if(current.isEqualNode(next))return;
  if(current.nodeType!==next.nodeType||(current.nodeType===1&&current.tagName!==next.tagName)){
    current.replaceWith(next.cloneNode(true));return;
  }
  if(current.nodeType===3){current.textContent=next.textContent;return}
  if(current.nodeType!==1)return;
  // Keep a user's disclosure open during data refreshes of the same control.
  const preserveDisclosure=current.tagName==='DETAILS'&&current.id&&current.id===next.id&&current.hasAttribute('open');
  for(const attribute of [...current.attributes])if(!next.hasAttribute(attribute.name)&&!(attribute.name==='open'&&preserveDisclosure))current.removeAttribute(attribute.name);
  for(const attribute of [...next.attributes])if(current.getAttribute(attribute.name)!==attribute.value)current.setAttribute(attribute.name,attribute.value);
  if(current instanceof HTMLInputElement&&current!==document.activeElement&&current.value!==next.value)current.value=next.value;
  const oldChildren=[...current.childNodes],newChildren=[...next.childNodes];
  for(let index=0;index<Math.max(oldChildren.length,newChildren.length);index++){
    if(!newChildren[index])oldChildren[index].remove();
    else if(!oldChildren[index])current.appendChild(newChildren[index].cloneNode(true));
    else reconcileView(oldChildren[index],newChildren[index]);
  }
}
function patchShell(content){
  const existing=app.querySelector(':scope > .app-shell');
  if(!existing||state.inAdministration||existing.classList.contains('student-shell')!==(state.user.role==='student')
    ||existing.classList.contains('has-staff-switcher')!==Boolean(state.user.staffAdministration&&globalThis.staffWorkspaceSwitcher))return false;
  const main=existing.querySelector('main.content');
  const next=document.createElement('main');
  next.className='content';
  next.id='workspace-content';
  next.tabIndex=-1;
  next.inert=Boolean(state.assistantOpen&&assistantCompactQuery.matches);
  next.innerHTML=content;
  reconcileView(main,next);
  for(const link of existing.querySelectorAll('.sidebar nav a, .student-bottom-nav a')){
    const active=(link.dataset.appRoute||link.getAttribute('href'))===`#${state.page}`;
    link.classList.toggle('active',active);
    if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    if(link.closest('.sidebar')&&(link.dataset.appRoute||link.getAttribute('href'))==='#reviews'){
      const count=state.teacher?.summary?.pending??state.teacher?.queue?.length??0;
      link.querySelector('em')?.remove();
      if(count)link.insertAdjacentHTML('beforeend',reviewNavigationBadge(count));
    }
  }
  const profile=existing.querySelector('.sidebar-profile-trigger');
  if(profile){profile.querySelector('.avatar').innerHTML=avatarContent(state.user);profile.querySelector('b').textContent=state.user.name;profile.title=state.user.name;profile.setAttribute('aria-label','Open profile menu for '+state.user.name)}
  const headerAvatar=existing.querySelector('.profile-avatar-button .avatar');
  if(headerAvatar)headerAvatar.innerHTML=avatarContent(state.user);
  existing.querySelector('.profile-avatar-button')?.setAttribute('aria-label', `Open profile menu · ${initials(state.user.name)}`);
  const menu=document.querySelector('#profile-dropdown .profile-dropdown-head');
  if(menu){menu.querySelector('.avatar').innerHTML=avatarContent(state.user);menu.querySelector('b').textContent=state.user.name;menu.querySelector('small').textContent=state.user.email}
  return true;
}
function studentMobileNavigation(nav){
  const labels={overview:'Journey',quests:'Quests',submissions:'Submissions',leaderboard:'Ranks'};
  const links=nav.filter(([id])=>labels[id]).map(([id,label,icon])=>`<a href="#${id}" aria-label="${label}"
    ${state.page===id?'class="active" aria-current="page"':''} onclick="prepareNavigation('${id}')">${icons[icon]}<span>${labels[id]}</span></a>`);
  return `<nav class="student-bottom-nav" aria-label="Student navigation">${links.join('')}
    <button type="button" class="student-more-button" onclick="toggleSidebar(this)" aria-expanded="false" aria-controls="workspace-sidebar">${icons.menu}<span>More</span></button></nav>`;
}
function shell(content){
  if(typeof clearEvidencePreviews==='function')clearEvidencePreviews();
  if(patchShell(content))return;
  const nav=navigation(),student=state.user.role==='student',collapsed=state.sidebarCollapsed?'sidebar-collapsed':'';
  const administration=Boolean(state.inAdministration);
  const workspaceSwitcher=state.user.staffAdministration?globalThis.staffWorkspaceSwitcher?.(administration):'';
  const roleLabel=student?'Student account':workspaceSwitcher?'Faculty & Administration':'Faculty account';
  const mobileNav=student?studentMobileNavigation(nav):'';
  const profileTrigger=`<button type="button" class="sidebar-user sidebar-profile-trigger" onclick="toggleProfileMenu(this,event)" onkeydown="profileTriggerKeydown(event,this)" title="${escapeHtml(state.user.name)}" aria-label="Open profile menu for ${escapeHtml(state.user.name)}" aria-haspopup="menu" aria-expanded="false"><span class="sr-only">Open profile menu for </span>${avatarMarkup(state.user,'sidebar')}<span class="sidebar-user-copy"><b>${escapeHtml(state.user.name)}</b><span>${roleLabel}</span></span><span class="sidebar-profile-more" aria-hidden="true">⋯</span></button>`;
    app.innerHTML=`<div class="app-shell ${student?'student-shell':'teacher-shell'} ${collapsed}${workspaceSwitcher?' has-staff-switcher':''}${administration?' administration-shell':''}"><a class="skip-link" href="#workspace-content" onclick="event.preventDefault();document.getElementById('workspace-content').focus()">Skip to content</a><button type="button" class="sidebar-scrim" tabindex="-1" onclick="closeMobileNav()" aria-label="Close navigation"></button><aside class="sidebar" id="workspace-sidebar" onkeydown="workspaceNavKeydown(event,this)"><div class="sidebar-brand"><img class="apc-logo" src="assets/apc-seal.webp" alt="Asia Pacific College seal"><div class="sidebar-brand-copy"><b>RizLife</b><span>Asia Pacific College</span></div><button class="sidebar-collapse-button" onclick="toggleSidebar()" aria-label="${state.sidebarCollapsed?'Expand':'Collapse'} sidebar" aria-expanded="${!state.sidebarCollapsed}" aria-controls="workspace-sidebar" title="${state.sidebarCollapsed?'Expand':'Collapse'} sidebar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-11-3 3 3 3"/></svg></button><button type="button" class="sidebar-drawer-close" aria-label="Close navigation" onclick="closeMobileNav({restoreFocus:true})">×</button></div>${workspaceSwitcher||`<div class="nav-context"><span>Workspace</span><b>${student?'Student Portal':'Faculty Portal'}</b></div>`}${administration?globalThis.staffAdministrationNavigation():`<nav aria-label="${student?'Student':'Teacher'} workspace">${nav.map(([id,label,icon])=>`<a href="#${id}" class="nav-link ${state.page===id?'active':''}" title="${escapeHtml(label)}" ${state.page===id?'aria-current="page"':''} onclick="prepareNavigation('${id}')">${icons[icon]}<span>${label}</span>${id==='reviews'&&(state.teacher?.summary?.pending??state.teacher?.queue?.length)?reviewNavigationBadge(state.teacher?.summary?.pending??state.teacher.queue.length):''}</a>`).join('')}</nav><div class="sidebar-course"><span>Current Course</span><b>Life and Works of Rizal</b></div>`}${profileTrigger}</aside><div class="main-column"><header class="workspace-header"><button class="icon-btn workspace-menu" onclick="toggleSidebar()" aria-label="Open navigation" aria-expanded="false" aria-controls="workspace-sidebar">${icons.menu}</button><div class="mobile-logo"><img class="apc-logo" src="assets/apc-seal.webp" alt="Asia Pacific College seal"><div><b>RizLife</b><span>Asia Pacific College</span></div></div><button class="profile-avatar-button" onclick="toggleProfileMenu(this,event)" onkeydown="profileTriggerKeydown(event,this)" aria-label="Open profile menu · ${escapeHtml(initials(state.user.name))}" aria-haspopup="menu" aria-expanded="false">${avatarMarkup(state.user,'header')}</button></header><main class="content" id="workspace-content" tabindex="-1">${content}</main>${administration?'':assistantWidget(student)}${mobileNav}</div></div>`;
}
function closeProfileMenu({restoreFocus=false}={}){const trigger=document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]');document.querySelector('#profile-dropdown')?.remove();trigger?.setAttribute('aria-expanded','false');document.removeEventListener('click',closeProfileMenu);document.removeEventListener('keydown',profileMenuKeydown);if(restoreFocus)trigger?.focus()}
function profileTriggerKeydown(event,button){if(['ArrowDown','Enter',' '].includes(event.key)){event.preventDefault();if(!document.querySelector('#profile-dropdown'))toggleProfileMenu(button,event);queueMicrotask(()=>document.querySelector('#profile-dropdown [role="menuitem"]')?.focus())}}
function profileMenuKeydown(event){const menu=document.querySelector('#profile-dropdown');if(!menu)return;if(event.key==='Escape'){event.preventDefault();closeProfileMenu({restoreFocus:true});return}const items=[...menu.querySelectorAll('[role="menuitem"]')],index=items.indexOf(document.activeElement);if(event.key==='ArrowDown'){event.preventDefault();items[(index+1+items.length)%items.length]?.focus()}if(event.key==='ArrowUp'){event.preventDefault();items[(index-1+items.length)%items.length]?.focus()}if(event.key==='Home'){event.preventDefault();items[0]?.focus()}if(event.key==='End'){event.preventDefault();items.at(-1)?.focus()}}
function toggleProfileMenu(button,event){event?.stopPropagation();if(document.querySelector('#profile-dropdown')){closeProfileMenu();return}const menu=document.createElement('div'),rect=button.getBoundingClientRect();menu.id='profile-dropdown';menu.className='profile-dropdown';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Account menu');menu.innerHTML=`<div class="profile-dropdown-head">${avatarMarkup(state.user,'dropdown')}<div><b>${escapeHtml(state.user.name)}</b><small>${escapeHtml(state.user.email)}</small></div></div><button role="menuitem" tabindex="-1" onclick="openProfile('view')">View Profile</button><button role="menuitem" tabindex="-1" onclick="openProfile('edit')">Edit Profile</button>${state.user.role==='student'?'<button role="menuitem" tabindex="-1" onclick="closeProfileMenu({restoreFocus:true});openScholarRewards()">Profile frames</button>':''}<button role="menuitem" tabindex="-1" class="logout-menu-item" onclick="confirmLogout()">${icons.logout}Log Out</button>`;(button.closest('.sidebar.open')||document.body).appendChild(menu);const width=Math.min(300,innerWidth-24),left=Math.max(12,Math.min(rect.left,innerWidth-width-12)),height=menu.offsetHeight,top=rect.top>height+16?rect.top-height-8:Math.min(innerHeight-height-12,rect.bottom+8);menu.style.cssText=`width:${width}px;left:${left}px;top:${Math.max(12,top)}px`;button.setAttribute('aria-expanded','true');setTimeout(()=>document.addEventListener('click',closeProfileMenu),0);document.addEventListener('keydown',profileMenuKeydown)}
function toggleSidebar(trigger){
  const shell=document.querySelector('.app-shell'), sidebar=document.querySelector('.sidebar');
  if(!shell||!sidebar)return;
  if(matchMedia('(max-width: 900px)').matches){
    trigger||=shell.querySelector('.workspace-menu');
    if(sidebar.classList.contains('open'))return closeMobileNav({restoreFocus:true});
    closeProfileMenu();
    if(state.assistantOpen)toggleAssistant(false,{restoreFocus:false});
    sidebar.classList.add('open');
    shell.classList.add('drawer-open');
    trigger?.setAttribute('aria-expanded','true');
    sidebar.setAttribute('role','dialog');
    sidebar.setAttribute('aria-modal','true');
    sidebar.setAttribute('aria-label','Workspace navigation');
    const main=shell.querySelector('.main-column');
    if(main)main.inert=true;
    (sidebar.querySelector('[aria-current="page"]')||sidebar.querySelector('.sidebar-drawer-close'))?.focus();
    return;
  }
  shell.classList.toggle('sidebar-collapsed');
  state.sidebarCollapsed=shell.classList.contains('sidebar-collapsed');
  try{localStorage.setItem('rizlife-sidebar',state.sidebarCollapsed?'collapsed':'expanded');}catch{}
  const button=document.querySelector('.sidebar-collapse-button');
  button?.setAttribute('aria-expanded',String(!state.sidebarCollapsed));
  button?.setAttribute('aria-label',`${state.sidebarCollapsed?'Expand':'Collapse'} sidebar`);button?.setAttribute('title',`${state.sidebarCollapsed?'Expand':'Collapse'} sidebar`);
}
function closeMobileNav({restoreFocus=false}={}){
  const shell=document.querySelector('.app-shell');
  if(!shell?.classList.contains('drawer-open'))return;
  const sidebar=shell.querySelector('.sidebar');
  closeProfileMenu();
  sidebar.classList.remove('open');
  sidebar.removeAttribute('role');
  sidebar.removeAttribute('aria-modal');
  sidebar.removeAttribute('aria-label');
  shell?.classList.remove('drawer-open');
  const main=shell?.querySelector('.main-column');
  if(main)main.inert=false;
  const button=shell.querySelector('[aria-controls="workspace-sidebar"][aria-expanded="true"]:is(.workspace-menu,.student-more-button)');
  button?.setAttribute('aria-expanded','false');
  if(restoreFocus)button?.focus();
}
function workspaceNavKeydown(event,sidebar){
  if(!sidebar.classList.contains('open'))return;
  if(event.key==='Escape'&&document.getElementById('profile-dropdown'))return;
  if(event.key==='Escape'){
    event.preventDefault();
    closeMobileNav({restoreFocus:true});
  }else{
    trapFocus(event,sidebar);
  }
}
matchMedia('(max-width: 900px)').addEventListener('change',()=>closeMobileNav());
function prepareNavigation(page){const reopenQuestList=page==='quests'&&state.page==='quests'&&state.selectedQuestId;if(page==='quests')state.selectedQuestId=null;closeMobileNav();if(reopenQuestList)queueMicrotask(()=>studentQuests(state.student.quests))}
function toggleMobileNav(){toggleSidebar()}
function pageHeader(title,description,action=''){return `<header class="page-header"><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>${action}</header>`}
function metric(label,value,note,tone=''){return `<article class="metric ${tone}"><span>${escapeHtml(label)}</span><strong>${value}</strong><small>${escapeHtml(note)}</small></article>`}
function statusPill(status){return `<span class="status-pill ${status}"><i></i>${statusLabel(status)}</span>`}
function emptyState(title,message,icon=icons.tasks){return `<div class="empty-state"><div class="empty-icon" aria-hidden="true">${icon}</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p></div>`}
function counts(quests){const result={verified:0,submitted:0,rejected:0,pending:0};quests.forEach(q=>result[q.submission?.status||'pending']++);return result}

function loadingScreen(){return `<div class="loading-shell" role="status" aria-label="Loading workspace"><aside><span class="skeleton brand-skeleton"></span>${[1,2,3,4].map(()=>'<span class="skeleton nav-skeleton"></span>').join('')}</aside><main><span class="skeleton title-skeleton"></span><div class="skeleton-grid">${[1,2,3,4].map(()=>'<span class="skeleton metric-skeleton"></span>').join('')}</div><span class="skeleton content-skeleton"></span></main></div>`}
function contentSkeleton(label='Loading content'){return `<section class="content-loading" role="status" aria-label="${escapeHtml(label)}"><span class="skeleton title-skeleton"></span><div class="skeleton-grid">${[1,2,3,4].map(()=>'<span class="skeleton metric-skeleton"></span>').join('')}</div><span class="skeleton content-skeleton"></span></section>`}
function modalSkeleton(){return `<div class="modal-skeleton" role="status" aria-label="Loading details"><span class="skeleton modal-title-skeleton"></span><span class="skeleton modal-line-skeleton"></span><span class="skeleton modal-block-skeleton"></span>${[1,2,3].map(()=>'<span class="skeleton modal-line-skeleton"></span>').join('')}</div>`}
function errorScreen(message){app.innerHTML=`<main class="system-state"><div class="brand-mark brand-mark-large">R</div><p class="kicker">Rizal Life</p><h1>We couldn't load your workspace</h1><p>${escapeHtml(message)}</p><button class="button primary" onclick="state.user ? loadData() : start()">Try again</button><a class="text-button" href="/">Return to sign in</a></main>`}
async function loadData(){
  try{
    if(!state.user){
      const session=await api('/me');
      applyAuthOptions(session);
      state.user=session.user;
    }
    if(!app.querySelector('.app-shell'))app.innerHTML=loadingScreen();
    const user=state.user;
    const portalReady=globalThis.loadRizLifePortal?.(user.role);
    if(user.role==='teacher'&&isAdministrationRoute()&&!user.staffAdministration){showAdministrationDenied();return;}
    if(user.staffAdministration){
      await globalThis.loadRizLifeAdministration?.().catch(()=>{
        if(isAdministrationRoute())throw new Error('Administration resources could not load.');
      });
      if(state.user?.id!==user.id)return;
      if(location.pathname==='/'&&globalThis.preferredStaffWorkspace?.()==='administration'){
        history.replaceState(null,'','/admin');
      }
      if(isAdministrationRoute()){
        await portalReady;
        if(state.user?.id===user.id)globalThis.renderStaffAdministration?.();
        return;
      }
      globalThis.rememberStaffWorkspace?.('faculty');
    }
    if(user.role==='student'){
      const [student,classes]=await Promise.all([api('/student/card'),api('/student/classes'),portalReady]);
      if(state.user?.id!==user.id)return;
      state.student=student;
      state.studentClasses=classes;
      void globalThis.loadScholarRewards?.({notify:true}).catch(()=>{});
    }else{
      const [{sections}]=await Promise.all([api('/teacher/sections'),portalReady]);
      if(state.user?.id!==user.id)return;
      state.sections=sections;
      if(typeof teachingSelection==='function')Object.assign(state,teachingSelection(state.sections,state));
      if(state.sectionId!=='all'&&!state.sections.some(s=>Number(s.id)===Number(state.sectionId)))state.sectionId=state.sections.length>1?'all':state.sections[0]?.id||null;
      if(state.sectionId){
        try{localStorage.setItem('rizlife-section',state.sectionId)}catch{}
        state.teacher=await api(`/teacher/dashboard?sectionId=${state.sectionId}`);
      }else state.teacher=await api('/teacher/dashboard?sectionId=all');
    }
    route();
  }catch(error){
    if(error.status===401)loginPage();else errorScreen(error.message);
    showToast(error.message,'error');
  }
}
function route(){
  if(state.user?.role==='teacher'&&isAdministrationRoute()){
    if(state.user.staffAdministration)globalThis.renderStaffAdministration?.();else showAdministrationDenied();
    return;
  }
  if(!state.user||(state.user.role==='student'?!state.student||!state.studentClasses:!state.teacher))return;
  const allowed=navigation().map(x=>x[0]),requested=appRoute.hash.slice(1).split('?')[0];
  if(authPortal!=='combined'&&!allowed.includes(requested))return appRoute.replace('overview');
  state.page=allowed.includes(requested)?requested:'overview';
  if(state.page==='leaderboard')return renderLeaderboard();
  if(typeof leaveLeaderboard==='function')leaveLeaderboard();
  if(state.user.role==='student')renderStudent();else{renderTeacher();queueMicrotask(enhanceTeacherPage)}
}
window.addEventListener('hashchange',()=>{
  if(document.querySelector('.quest-evidence-layer'))closeModal({force:true});
  if(!state.user)return;
  if(state.user.role==='teacher'&&document.querySelector('.class-flow #review-search')&&document.querySelector('#modal'))closeModal({force:true});
  if(state.user.role==='teacher'&&/^#reviews(?:\?|$)/.test(appRoute.hash)){
    state.reviewPage=1;
    state.studentReview=null;
  }
  route();
  if((state.page==='class'||state.page==='reviews'||state.page==='overview')&&state.user.role==='teacher'){
    const heading=app.querySelector(state.page==='overview'?'#overview-classes-title':'.class-flow h1');
    heading?.setAttribute('tabindex','-1');
    heading?.focus({preventScroll:true});
  }
});
const compactNavigationQuery=matchMedia('(max-width: 900px)');
compactNavigationQuery.addEventListener?.('change',closeMobileNav);

function renderStudent(){const q=state.student.quests;if(state.page==='overview')return studentOverview(q);if(state.page==='quests')return state.selectedQuestId?studentQuestDetail(state.selectedQuestId):studentQuests(q);if(state.page==='class')return myClassesPage();studentSubmissions(q)}
function joinClassForm(){
  return `<section class="scholar-panel join-code-panel"><h2>Join your class</h2>
    <form onsubmit="redeemJoinCode(event)"><label class="form-field"><span>Class invitation code</span>
      <span class="join-code-form-row"><input id="student-join-code" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="RZ-ABC123-DEF456" aria-describedby="join-code-help join-code-error" required><button class="button primary">Request to join</button></span>
      <small id="join-code-help">Ask your teacher for your class invitation code.</small></label><p class="form-error" id="join-code-error" role="alert"></p></form></section>`;
}

function myClassesPage(){
  const classes=state.studentClasses?.classes||[];
  const current=classes.filter(classroom=>classroom.lifecycle!=='historical');
  const historical=classes.filter(classroom=>classroom.lifecycle==='historical');
  const card=classroom=>{
    const progress=classroom.myProgress;
    const preview=previewClassmates(classroom);
    const term=classroom.term?`<span class="student-class-term">${escapeHtml(classroom.term)}</span>`:'';
    return `<section class="scholar-panel my-class-card"><div class="my-class-heading">
      <div>${term}<h2>${escapeHtml(classroom.name)}</h2><p class="my-class-teacher">Teacher · ${escapeHtml(classroom.teacherName)}</p>
      <p>${classroom.classmateCount} students · ${classroom.questCount} published quests</p></div>
      <div class="my-class-progress"><span>Published quest progress</span><strong>${progress.verified}/${progress.total} verified</strong>
      ${progress.total?`<progress aria-label="Published quest progress" max="${progress.total}" value="${progress.verified}"></progress>`:''}</div>
      </div><div class="classmate-heading"><h3>Classmates</h3>
      <button type="button" class="button secondary class-member-open" onclick="openClassMembers(${Number(classroom.id)})">View all members</button></div>
      ${preview.length?`<div class="classmate-grid">${preview.map(classmateCard).join('')}</div>`:'<p>No classmates to show yet.</p>'}</section>`;
  };
  const requests=state.studentClasses?.requests||[];
  shell(`<div class="journey-page student-list-page student-class-page"><header class="journey-heading"><h1>My Class</h1><p>See your section, teacher, and classmates.</p></header>
    ${requests.map(request=>`<section class="enrollment-request-status"><strong>${escapeHtml(request.sections?.name||'Class request')}</strong><span>${request.status==='pending'?'Awaiting teacher approval':'Request declined. Contact the class teacher.'}</span></section>`).join('')}
    ${current.length?`<div class="my-classes-list">${current.map(card).join('')}</div>`:joinClassForm()}
    ${historical.length?`<section class="student-class-history"><h2>Previous classes</h2><div class="my-classes-list">${historical.map(card).join('')}</div></section>`:''}</div>`);
}
async function redeemJoinCode(event){event.preventDefault();const button=event.submitter,error=document.querySelector('#join-code-error');button.disabled=true;button.textContent='Sending request';error.textContent='';try{const result=await api('/join-codes/redeem',{method:'POST',body:JSON.stringify({code:document.querySelector('#student-join-code').value})});showToast(`Your request to join ${result.section.name} is awaiting teacher approval.`);appRoute.hash='class';await loadData()}catch(e){error.textContent=e.message;button.disabled=false;button.textContent='Request to join'}}
function questAction(q){const status=q.submission?.status||'pending';return status==='rejected'?'View feedback':status==='pending'?'Begin quest':status==='submitted'?'View submission':'View completed quest'}
function studentOverview(quests){
  const classes=state.studentClasses?.classes||[];
  const classroom=classes.find(item=>item.lifecycle!=='historical')||classes[0];
  const published=classroom?quests.filter(q=>Number(q.section_id)===Number(classroom.id)):quests;
  const {verified,submitted,rejected}=counts(published);
  const courseTotal=24;
  const {percent,title}=scholarProgress({assigned:published.length,verified});
  const next=published.find(q=>q.submission?.status==='rejected')||published.find(q=>!q.submission);
  const nextHeading=next?next.title:submitted?'Submissions in review':published.length?'You’re caught up':'No published quests yet';
  const nextDetail=next?(next.submission?.status==='rejected'?'Review your teacher’s feedback before resubmitting.':'Open the quest to read its instructions.')
    :submitted?'Check My submissions for feedback and review updates.':published.length?'All quests published for your class have been verified.':'New quests will appear here when your teacher publishes them.';
  const stats=[
    ['Verified quests',verified,icons.checkCircle,'verified'],
    ['Published quests',published.length,icons.tasks,'published'],
    ['Awaiting review',submitted,icons.clock,'submitted'],
    ['Returned quests',rejected,icons.replace,'returned'],
  ];
  const firstName=escapeHtml(state.user.name.trim().split(/\s+/)[0]);
  const preview=published.slice(0,4);
  shell(`<div class="journey-page student-journey">
    <header class="journey-heading"><h1>My Journey</h1><p>Welcome, ${firstName}${classroom?` <span>· ${escapeHtml(classroom.name)}</span>`:'.'}</p></header>
    <section class="student-journey-hero" aria-labelledby="student-hero-title">
      <div class="student-journey-intro">
        <p class="student-gold-label">Life and Works of Rizal</p>
        <h2 id="student-hero-title">Discover the past.<br><em>Carry it forward.</em></h2>
        <p class="student-journey-lede">Explore Rizal’s life, ideas, and legacy one quest at a time.</p>
        <a class="button" href="#quests">View Quest Card</a>
      </div>
      <div class="student-journey-portrait"><img src="assets/rizal-journey.webp" width="768" height="816" alt="José Rizal holding a book" decoding="async"></div>
    </section>
    <dl class="student-journey-stats" aria-label="Quest summary">
      ${stats.map(([label,count,icon,status])=>`<div class="student-journey-stat ${status}"><dt><span class="student-journey-icon" aria-hidden="true">${icon}</span>${label}</dt><dd>${count}</dd></div>`).join('')}
    </dl>
    <div class="student-journey-details">
      <section class="student-course-progress" aria-labelledby="student-course-title">
        <h2 id="student-course-title">Course progress</h2>
        <div class="student-course-track">
          <p>All course quests <strong>${verified}<span> / ${courseTotal} verified</span></strong></p>
          <progress max="${courseTotal}" value="${verified}" aria-label="Course completion"></progress>
        </div>
        <div class="student-course-track published">
          <p>Published quests <strong>${published.length?`${verified} of ${published.length} verified`:'None yet'}</strong></p>
          ${published.length?`<progress max="${published.length}" value="${verified}" aria-label="Published quest completion" aria-valuetext="${verified} of ${published.length} verified (${percent}%)"></progress>`:''}
        </div>
        <a class="student-scholar-shortcut" href="${hallLink('section',classroom?.id)}">
          <span class="student-journey-medal" aria-hidden="true">${scholarSymbol(title.icon)}</span>
          <span><small>Hall of Scholars</small><strong>${escapeHtml(title.label)}</strong></span>
          <span class="student-card-arrow" aria-hidden="true">${icons.chevron}</span>
        </a>
      </section>
      <section class="student-journey-next" aria-labelledby="student-next-title">
        <header>
          <span class="student-journey-icon" aria-hidden="true">${scholarSymbol('book')}</span>
          <h2 id="student-next-title">${next?'Next quest':'What’s next'}</h2>
          ${next?`<span class="student-next-number">Quest ${String(questNumber(next)).padStart(2,'0')}</span>`:''}
        </header>
        <div class="student-journey-next-copy"><h3>${escapeHtml(nextHeading)}</h3><p>${nextDetail}</p></div>
        ${next||submitted||rejected?`<div class="student-journey-actions">
          ${next?`<button class="button primary" type="button" onclick="openQuest(${next.id})">${questAction(next)}</button>`:''}
          ${submitted||rejected?'<a class="button secondary" href="#submissions">My submissions</a>':''}
        </div>`:''}
      </section>
    </div>
    ${preview.length?`<section class="student-journey-quests" aria-labelledby="student-preview-title">
      <header><h2 id="student-preview-title">Your quests</h2></header>
      <div class="student-quest-preview">${preview.map(studentQuestRow).join('')}</div></section>`:''}
  </div>`);
}
function questNumber(q){return Number(q.quest_slot)||state.student.quests.indexOf(q)+1}
function questPreview(text,max=150){const clean=String(text||'').replace(/\s+/g,' ').trim();return clean.length>max?`${clean.slice(0,max).trimEnd()}…`:clean}
function questDueDate(q){return q.due_date||q.dueDate||null}
function questFilters(quests){return [['all','All'],['pending','Not submitted'],['submitted','For review'],['rejected','Needs revision'],['verified','Completed']].map(([id,label])=>`<button class="filter-button ${state.questFilter===id?'active':''}" onclick="setQuestFilter('${id}')" aria-pressed="${state.questFilter===id}">${label}<span>${id==='all'?quests.length:quests.filter(q=>(q.submission?.status||'pending')===id).length}</span></button>`).join('')}
function questViewToggle(){return `<div class="quest-view-toggle" role="group" aria-label="Choose quest view"><button type="button" class="${state.questView==='card'?'active':''}" onclick="setQuestView('card')" aria-pressed="${state.questView==='card'}">Quest Card</button><button type="button" class="${state.questView==='list'?'active':''}" onclick="setQuestView('list')" aria-pressed="${state.questView==='list'}">List</button></div>`}
function setQuestView(view){state.questView=view==='list'?'list':'card';try{localStorage.setItem('rizlife-quest-view',state.questView);}catch{}state.user.role==='student'?studentQuests(state.student.quests):teacherTasks()}
function studentQuestCardClass(classroom,quests){
  return QuestCard({mode:'student',classroom,quests,student:{name:state.user.name,student_number:state.questCardIdentity?.number},permissions:{submit:true}});
}
function studentQuestCard(quests){loadQuestCardIdentity();const classes=state.studentClasses?.classes||[],bySection=new Map();for(const quest of quests){const key=Number(quest.section_id);if(!bySection.has(key))bySection.set(key,[]);bySection.get(key).push(quest)}const cards=classes.map(classroom=>studentQuestCardClass(classroom,bySection.get(Number(classroom.id))||[]));if(!cards.length){const sectionIds=[...bySection.keys()];for(const sectionId of sectionIds)cards.push(studentQuestCardClass({id:sectionId,name:'Your class'},bySection.get(sectionId)))}return cards.join('')||studentQuestCardClass({id:'empty',name:'Your Quest Card'},[])}
function studentQuests(quests){const query=state.questSearch.trim().toLowerCase();let shown=quests.filter(q=>(state.questFilter==='all'||(q.submission?.status||'pending')===state.questFilter)&&(!query||q.title.toLowerCase().includes(query)||`quest ${String(questNumber(q)).padStart(2,'0')}`.includes(query)));if(state.questSort==='status')shown=[...shown].sort((a,b)=>statusLabel(a.submission?.status||'pending').localeCompare(statusLabel(b.submission?.status||'pending'))||questNumber(a)-questNumber(b));else shown=[...shown].sort((a,b)=>questNumber(a)-questNumber(b));const list=`<section class="quest-list-tools" aria-label="Quest list controls"><div class="filter-row" aria-label="Filter quests by status">${questFilters(quests)}</div><div class="quest-search-row">${portalSearch({id:'quest-search',label:'Search quests',placeholder:'Title or quest number',value:state.questSearch,oninput:'searchQuests(this,event)',className:'quest-search'})}<label class="quest-sort"><span>Sort</span><select onchange="sortQuests(this.value)"><option value="number" ${state.questSort==='number'?'selected':''}>Quest number</option><option value="status" ${state.questSort==='status'?'selected':''}>Status</option></select></label></div></section><p class="quest-result-count" aria-live="polite">${shown.length} of ${quests.length} quest${quests.length===1?'':'s'}</p><section class="quest-assignment-list" aria-label="Quest assignments">${shown.map(studentQuestRow).join('')||emptyState('No quests found',query?'Try another title, quest number, or status filter.':'There are no quests in this status.')}</section>`;shell(`<div class="journey-page student-list-page quest-list-page" tabindex="-1"><header class="journey-heading quest-page-heading"><div><h1>Rizal quests</h1><p>View your Quest Card or browse assigned quests.</p></div>${questViewToggle()}</header>${state.questView==='card'?studentQuestCard(quests):list}</div>`)}
function setQuestFilter(value){state.questFilter=value;studentQuests(state.student.quests)}
function searchQuests(input,event){state.questSearch=input.value;if(event?.isComposing)return;const start=input.selectionStart,end=input.selectionEnd;studentQuests(state.student.quests);restoreSearchFocus('#quest-search',start,end)}
function sortQuests(value){state.questSort=value;studentQuests(state.student.quests)}
function studentQuestRow(q){const status=q.submission?.status||'pending',number=String(questNumber(q)).padStart(2,'0'),due=questDueDate(q);return `<button type="button" class="quest-assignment-row ${status}" onclick="openQuest(${q.id})" aria-label="Open Quest ${number}: ${escapeHtml(q.title)}"><span class="quest-row-number">Quest ${number}</span><span class="quest-row-copy"><strong>${escapeHtml(q.title)}</strong><span>${escapeHtml(questPreview(q.description))}</span></span><span class="quest-row-meta">${due?`<time datetime="${escapeHtml(due)}">Due ${formatDate(due)}</time>`:''}${statusPill(status)}</span><svg class="quest-row-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>`}
function studentSubmissions(quests){
  const submissions=quests.filter(q=>q.submission).sort((a,b)=>b.submission.id-a.submission.id);
  const cards=submissions.map(q=>{
    const submission=q.submission;
    const date=`<time datetime="${escapeHtml(submission.submitted_at)}">${formatDate(submission.submitted_at)}</time>`;
    return `<article class="submission-card ${submission.status}">
      <header class="submission-card-head"><div><span class="quest-chapter">Quest ${String(questNumber(q)).padStart(2,'0')}</span><h2>${escapeHtml(q.title)}</h2></div>${statusPill(submission.status)}</header>
      <p class="student-submission-date">Submitted ${date}${submission.reviewed_at?` · Reviewed ${formatDate(submission.reviewed_at)}`:''}</p>
      ${submission.feedback?`<div class="submission-feedback"><strong>Teacher feedback</strong><span>${escapeHtml(submission.feedback)}</span></div>`:''}
      <details class="student-submission-evidence"><summary>Submitted evidence</summary><div>${evidenceDisplay(submission)}</div></details>
      <button class="button secondary" onclick="openQuest(${q.id})">${submission.status==='rejected'?'Revise quest':'View submission'}</button>
    </article>`;
  }).join('');
  const empty=`<section class="student-inline-empty"><span aria-hidden="true">${icons.submit}</span><div><h2>No submissions yet</h2><p>Open a quest to submit your first piece of evidence.</p></div><a class="button primary" href="#quests">Explore quests</a></section>`;
  shell(`<div class="journey-page student-list-page student-submissions"><header class="journey-heading"><h1>My submissions</h1><p>Track reviews, teacher feedback, and quests to revise.</p></header>
    ${cards?`<section class="submission-cards" aria-label="Submitted quests">${cards}</section>`:empty}</div>`);
}
function evidenceDisplay(submission){if(submission.evidence_removed_at){const link=submission.proof_link?evidenceDisplay({evidence_type:'link',evidence:submission.proof_link}):'';return link+'<p class="evidence-unavailable">This image was removed under the evidence retention policy.</p>';}if(submission.proof_link){const {proof_link,...image}=submission;return evidenceDisplay({evidence_type:'link',evidence:proof_link})+evidenceDisplay(image);}if(submission.evidence_type==='image')return submission.evidence_url?`<a class="proof-image-link" href="${escapeHtml(submission.evidence_url)}" target="_blank" rel="noopener"><img class="proof-image" src="${escapeHtml(submission.evidence_url)}" alt="Submitted evidence image. Open full image to inspect small text." loading="lazy" decoding="async"><span>Open full image ↗</span></a>`:'<p class="evidence-unavailable">Image preview is temporarily unavailable.</p>';if(submission.evidence_type==='link')return `<a class="evidence-link" href="${escapeHtml(submission.evidence)}" target="_blank" rel="noopener">${escapeHtml(submission.evidence)} ↗</a>`;return `<p class="preserve-lines">${escapeHtml(submission.evidence)}</p>`}
function setEvidenceType(type){const text=document.querySelector('#evidence-text-wrap'),image=document.querySelector('#evidence-image-wrap'),field=document.querySelector('#evidence-value');text.hidden=type==='image';image.hidden=type!=='image';field.required=type!=='image';const upload=document.getElementById('evidence-image');if(upload)upload.required=type==='image'&&!document.querySelector('[data-reuse-evidence]')?.checked;const label=document.getElementById('evidence-value-label');if(label)label.textContent=type==='text'?'Text response':'Evidence link';field.placeholder=type==='text'?'Enter your response':'Paste a shareable link';}
function previewEvidenceImage(input){void prepareEvidencePreview(input);}
function removeEvidenceImage(form=document.querySelector('.quest-submit-form')){
  if(!form)return;
  const input=form.querySelector('#evidence-image'),preview=form.querySelector('#image-preview'),remove=form.querySelector('#remove-image');
  if(input)input.value='';if(preview){releaseEvidencePreview(preview);preview.removeAttribute('src');preview.hidden=true;}if(remove)remove.hidden=true;
  preparedQuestEvidence.delete(form);const reuse=form.querySelector('[data-reuse-evidence]');if(reuse)reuse.checked=false;
  const submit=form.querySelector('button[type=submit]');if(submit&&form.getAttribute('aria-busy')!=='true')submit.disabled=false;
  const error=form.querySelector('[data-evidence-error]');if(error)error.textContent='';
  const progress=form.querySelector('[data-upload-progress]');if(progress)progress.hidden=true;
  const message=form.querySelector('[data-upload-status]');if(message)message.textContent='';
}
function readImage(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('The image could not be read.'));reader.readAsDataURL(file)})}
async function compressQuestEvidence(file){return preparedImagePayload(null,file);}
function beginButtonAction(button,label='Saving...') {
  const html=button.innerHTML, width=button.style?.minWidth, height=button.style?.minHeight, position=button.style?.position;
  const box=button.getBoundingClientRect?.();
  if(box&&button.style){button.style.minWidth=`${box.width}px`;button.style.minHeight=`${box.height}px`;button.style.position='relative';}
  button.disabled=true;button.setAttribute?.('aria-busy','true');
  button.innerHTML=`<span class="action-label-space" aria-hidden="true">${html}</span><span class="action-pending-label"><span class="button-spinner" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
  return ()=>{button.disabled=false;button.innerHTML=html;button.removeAttribute?.('aria-busy');if(button.style){button.style.minWidth=width;button.style.minHeight=height;button.style.position=position;}};
}

async function openProfile(mode='view') {
  closeProfileMenu({restoreFocus:true});
  if (!closeModal()) return;
  profileCropData=null;
  const layer=openModal(modalSkeleton());
  try {
    const {profile}=await api('/profile');
    if (!layer.isConnected) return;
    renderProfileModal(profile,mode);
    focusDialog(layer);
  } catch(error) {
    if (!layer.isConnected) return;
    closeModal();
    showToast(error.message,'error');
  }
}
function renderProfileModal(profile,mode){
  if(mode==='edit'&&profile.role==='student')return renderStudentPhotoEditor(document.querySelector('#modal .dialog'),profile);
  const editing=mode==='edit',student=profile.role==='student',roleLabel=student?'Student profile':'Teacher profile',identityFields=`<label class="form-field"><span>Full name</span><input id="profile-name" value="${escapeHtml(profile.name)}" ${student||!editing?'readonly aria-readonly="true"':'maxlength="100" required'}>${student?'<small>Your name is verified during registration and can only be corrected by a teacher.</small>':''}</label><label class="form-field"><span>Account email</span><input value="${escapeHtml(profile.email)}" readonly aria-readonly="true"><small>Email changes are restricted to protect account access.</small></label>${student&&profile.studentNumber?`<label class="form-field"><span>Student ID</span><input value="${escapeHtml(profile.studentNumber)}" readonly aria-readonly="true"></label>`:''}`;document.querySelector('#modal .dialog').innerHTML=`${dialogHeader(roleLabel,editing?'Edit profile':'View profile')}<div class="profile-summary">${avatarMarkup({...profile,frameId:student?state.user?.frameId:null,frameArtwork:student?state.user?.frameArtwork:null},'profile',`${profile.name}'s profile picture`)}<div><b>${escapeHtml(profile.displayName||profile.name)}</b><span>${escapeHtml(profile.email)}</span></div></div>${editing?`<form data-confirm-discard onsubmit="saveProfile(event,'${profile.role}')">${identityFields}<label class="form-field"><span>Profile picture</span><input id="profile-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" onchange="openProfileCrop(this)"><small>Choose a JPG, PNG, or WebP image. Position and crop it before saving.</small><span id="profile-crop-status" class="profile-crop-status" aria-live="polite"></span></label>${profile.avatarUrl?'<button type="button" class="text-button danger-link remove-profile-photo" onclick="removeProfilePicture(this)">Remove profile picture</button>':''}<p id="profile-save-error" class="form-error" role="alert" tabindex="-1"></p><div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button class="button primary">Save changes</button></div></form>`:`${identityFields}<div class="dialog-actions"><button type="button" class="button secondary" onclick="openProfile('edit')">Edit profile</button><button type="button" class="button primary" onclick="closeModal()">Done</button></div>`}${student?'<button type="button" class="button secondary" onclick="openScholarRewards()">Profile frames</button>':''}<button type="button" class="profile-logout-link" onclick="confirmLogout()">${icons.logout}Log out</button>`}
function updateOwnClassmateProfile(){for(const classroom of state.studentClasses?.classes||[])for(const classmate of classroom.classmates||[])if(classmate.isCurrentUser){classmate.name=state.user.name;classmate.avatarUrl=state.user.avatarUrl}}
function renderStudentPhotoEditor(dialog,profile) {
  const avatar={...profile,frameId:state.user?.frameId,frameArtwork:state.user?.frameArtwork};
  dialog.classList.add('student-photo-dialog');
  dialog.innerHTML=`${dialogHeader('Student profile','Edit profile picture')}
    <form class="student-photo-form" data-confirm-discard onsubmit="saveProfile(event,'student')">
      <div class="student-photo-preview profile-summary">
        ${avatarMarkup(avatar,'profile','Profile picture preview')}
        <p>Choose a photo and adjust the crop before saving.</p>
      </div>
      <div class="student-photo-controls">
        <input id="profile-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" onchange="openProfileCrop(this)" hidden>
        <button id="profile-choose-photo" type="button" class="button secondary" onclick="document.getElementById('profile-avatar-file').click()" aria-describedby="profile-photo-help" data-initial-focus>${profile.avatarUrl?'Change photo':'Choose photo'}</button>
        ${profile.avatarUrl?'<button type="button" class="text-button danger-link" onclick="removeProfilePicture(this)">Remove photo</button>':''}
      </div>
      <small id="profile-photo-help">JPG, PNG, or WebP. Up to 10 MB.</small>
      <p id="profile-crop-status" class="profile-crop-status" role="status"></p>
      <p id="profile-save-error" class="form-error" role="alert" tabindex="-1"></p>
      <div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button id="student-photo-save" class="button primary" type="submit" disabled>Save photo</button></div>
    </form>`;
}

async function saveProfile(event,role) {
  event.preventDefault();
  const form=event.currentTarget;
  const button=event.submitter||form.querySelector('button[type="submit"]');
  const file=form.querySelector('#profile-avatar-file')?.files[0];
  if (!button||button.disabled||form.getAttribute('aria-busy')==='true') return;
  if (file && !['image/jpeg','image/png','image/webp'].includes(file.type)) return showToast('Choose a JPG, PNG, or WebP image.','error');
  if (file && !profileCropData) return showToast('Crop your selected picture before saving.','error');
  if (role==='student'&&!profileCropData) return;
  const controls=[...form.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(control=>control!==button);
  form.setAttribute('aria-busy','true');
  controls.forEach(control=>{control.disabled=true;});
  const restore=beginButtonAction(button,'Saving…');
  const field=document.getElementById('profile-name'), error=document.getElementById('profile-save-error');
  error.textContent='';
  try {
    if (role==='teacher' && field && field.value!==field.defaultValue) {
      const {profile}=await api('/profile',{method:'PATCH',body:JSON.stringify({name:field.value})});
      state.user.name=profile.displayName||profile.name;
      field.defaultValue=field.value;
    }
    if (profileCropData) {
      const {avatarUrl}=await api('/profile/avatar',{method:'POST',body:JSON.stringify({image:{type:'image/jpeg',data:profileCropData}})});
      state.user.avatarUrl=avatarUrl;
    }
    updateOwnClassmateProfile();
    closeModal({force:true});
    route();
    showToast(role==='student'?'Profile picture saved.':'Profile changes saved.');
  } catch(failure) {
    restore();
    controls.forEach(control=>{control.disabled=false;});
    form.removeAttribute('aria-busy');
    error.textContent=failure.message;
    error.focus();
  }
}
async function removeProfilePicture(button){
  const form=button.form;
  if(button.disabled||form.getAttribute('aria-busy')==='true')return;
  const controls=[...form.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(control=>control!==button);
  const error=form.querySelector('#profile-save-error');
  error.textContent='';
  form.setAttribute('aria-busy','true');
  controls.forEach(control=>{control.disabled=true;});
  const restore=beginButtonAction(button,'Removing…');
  try {
    await api('/profile/avatar',{method:'DELETE'});
    state.user.avatarUrl=null;
    updateOwnClassmateProfile();
    closeModal({force:true});
    route();
    showToast('Profile picture removed.');
  } catch(failure) {
    restore();
    controls.forEach(control=>{control.disabled=false;});
    form.removeAttribute('aria-busy');
    error.textContent=failure.message;
    error.focus();
  }
}
function questInstructions(text){
  const inline=line=>line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g).map((part,index)=>{
    if(index%2===0)return escapeHtml(part);
    if(part.startsWith('**'))return `<strong>${escapeHtml(part.slice(2,-2))}</strong>`;
    const tag=part.startsWith('`')?'code':'em';
    return `<${tag}>${escapeHtml(part.slice(1,-1))}</${tag}>`;
  }).join('');
  const blocks=[];
  let paragraph=[],list=null;
  function flush(){
    if(paragraph.length){blocks.push(`<p>${paragraph.map(inline).join('\n')}</p>`);paragraph=[];}
    if(list){blocks.push(`<${list.tag}>${list.items.join('')}</${list.tag}>`);list=null;}
  }
  for(const line of String(text??'').split(/\r\n|\r|\n/)){
    const heading=line.match(/^#{1,6}[ \t]+(.+)$/);
    const item=line.match(/^(?:([-*+•])|(\d{1,9})[.)])[ \t]+(.+)$/);
    if(heading){flush();blocks.push(`<h3>${inline(heading[1])}</h3>`);}
    else if(item){
      const tag=item[2]?'ol':'ul';
      if(list?.tag!==tag){flush();list={tag,items:[]};}
      list.items.push(`<li${tag==='ol'?` value="${Number(item[2])}"`:''}>${inline(item[3])}</li>`);
    }else if(!line.trim())flush();
    else {if(list)flush();paragraph.push(line);}
  }
  flush();
  return blocks.join('');
}

function formatTaskInstructions(format){
  const field=document.getElementById('task-description');
  const {selectionStart:start,selectionEnd:end,value}=field;
  const selected=value.slice(start,end);
  if(format==='bold'){
    const content=selected||'Bold text';
    if(value.length+content.length+4-(end-start)>field.maxLength)return;
    field.setRangeText(`**${content}**`,start,end);
    field.focus();field.setSelectionRange(start+2,start+2+content.length);
    return;
  }
  const from=start===0?0:value.lastIndexOf('\n',start-1)+1;
  const after=value.indexOf('\n',Math.max(start,end-1));
  const to=after<0?value.length:after;
  const lines=value.slice(from,to).split('\n');
  const replacement=lines.map((line,index)=>`${format==='heading'?'### ':format==='numbered'?`${index+1}. `:'- '}${line}`).join('\n');
  if(value.length+replacement.length-(to-from)>field.maxLength)return;
  field.setRangeText(replacement,from,to,'end');
  field.focus();
}
function questSubmissionForm(q){if(q.evidence_policy)return policySubmissionForm(q);return `<form class="quest-submit-form" data-confirm-discard onsubmit="submitQuest(event,${q.id})"><div class="form-field"><span>Evidence type</span><div class="segmented"><label><input type="radio" name="evidence-type" value="link" checked onchange="setEvidenceType(this.value)"><span>Link</span></label><label><input type="radio" name="evidence-type" value="text" onchange="setEvidenceType(this.value)"><span>Text response</span></label><label><input type="radio" name="evidence-type" value="image" onchange="setEvidenceType(this.value)"><span>Upload image</span></label></div></div><label class="form-field" id="evidence-text-wrap"><span id="evidence-value-label">Evidence link</span><textarea id="evidence-value" rows="6" required placeholder="Paste a shareable link"></textarea></label><div class="form-field upload-field" id="evidence-image-wrap" hidden><span>Proof image</span>${evidenceImageFields(q,{required:false})}</div>${evidenceUploadStatus()}<p class="form-error" data-evidence-error role="alert" tabindex="-1"></p><div class="quest-submit-actions"><button type="submit" class="button primary">Submit for review</button><small>Your teacher will be notified when your evidence is submitted.</small></div></form>`}
function studentQuestDetail(id){
  const q=state.student.quests.find(item=>Number(item.id)===Number(id));
  if(!q){state.selectedQuestId=null;return studentQuests(state.student.quests);}
  const s=q.submission,status=s?.status||'pending',canSubmit=!s||status==='rejected';
  const number=String(questNumber(q)).padStart(2,'0'),due=questDueDate(q);
  shell(`<article class="quest-detail-page" tabindex="-1">
    <button class="quest-back-button" onclick="backToQuests()">${icons.tasks}<span>Back to quests</span></button>
    <header class="quest-detail-header"><div><span class="journey-eyebrow">Quest ${number}</span><h1>${escapeHtml(q.title)}</h1>
      ${due?`<div class="quest-detail-meta"><time datetime="${escapeHtml(due)}">Due ${formatDate(due)}</time></div>`:''}</div></header>
    <div class="quest-detail-main">
      <section class="quest-detail-section"><h2>Instructions</h2><div class="quest-instructions">${questInstructions(q.description)}</div></section>
      <section class="quest-detail-section"><h2>Evidence Requirements</h2>
        ${evidenceRequirementDescription(q)}
        <div class="quest-evidence-status">${statusPill(status)}<small>${s?`Submitted ${formatDate(s.submitted_at)}`:'No evidence submitted yet.'}</small></div>
        ${s?`<div class="quest-existing-submission">${evidenceDisplay(s)}</div>`:''}
        ${s?.feedback?`<div class="feedback-block"><span>Teacher feedback</span><p class="preserve-lines">${escapeHtml(s.feedback)}</p></div>`:''}
        ${s?.reviewed_at?`<p class="quest-verification">Reviewed by ${escapeHtml(s.reviewer_name||'Faculty')} on ${formatDate(s.reviewed_at)}</p>`:''}
        ${canSubmit?questSubmissionForm(q):''}
      </section>
    </div></article>`);
}
function openQuest(id){state.selectedQuestId=Number(id);if(state.page!=='quests'){appRoute.hash='quests';return}studentQuestDetail(id);requestAnimationFrame(()=>document.querySelector('.quest-detail-page')?.focus?.())}
function backToQuests(){state.selectedQuestId=null;studentQuests(state.student.quests);requestAnimationFrame(()=>document.querySelector('.quest-list-page')?.focus())}
async function submitQuest(event,id){
  event.preventDefault();const button=event.submitter;if(button.disabled)return;
  const form=button.form||event.currentTarget,query=selector=>form?.querySelector(selector)||document.querySelector(selector);
  const errorMessage=form?.querySelector('[data-evidence-error]');if(errorMessage)errorMessage.textContent='';
  const progress=(message,percent)=>{if(typeof evidenceProgress==='function')evidenceProgress(form,message,percent);};
  const dialog=button.closest('.quest-evidence-dialog'),unlock=dialog?lockQuestPanel(dialog):null,actor=state.user?.id;
  button.disabled=true;button.textContent='Preparing...';form?.setAttribute('aria-busy','true');
  try{
    const type=query('input[name="evidence-type"]:checked, input[type="hidden"][name="evidence-type"]').value,payload={type};
    const link=form?.querySelector('#policy-proof-link');if(link)payload.proofLink=link.value;
    if(type==='image'){
      const reuse=form?.querySelector('[data-reuse-evidence]');
      if(reuse?.checked)payload.reuseImageFrom=Number(reuse.value);
      else{const file=query('#evidence-image').files[0];if(!file)throw new Error('Choose an image to upload.');payload.image=await preparedImagePayload(form,file);}
    }else payload.evidence=query('#evidence-value').value;
    button.textContent='Submitting...';progress(payload.image?'Uploading image...':'Submitting for review...');
    const {submission,replayed}=await api('/quests/'+id+'/submit',{method:'POST',body:JSON.stringify(payload),uploadProgress:percent=>progress(percent<100?'Uploading '+percent+'%':'Finishing submission...',percent)});
    if(actor&&state.user?.id!==actor)return;
    const quest=state.student?.quests.find(item=>Number(item.id)===Number(id));if(quest&&submission)quest.submission=submission;
    if(!dialog||dialog.isConnected){unlock?.();closeModal({force:true});route();}
    if(quest)showToast(replayed?'Your evidence is already submitted.':'Evidence submitted for teacher review.');
  }catch(e){
    if(actor&&state.user?.id!==actor)return;
    if(errorMessage){errorMessage.textContent=e.message;errorMessage.focus();}else showToast(e.message,'error');
    progress('Not submitted. Your response is kept here so you can retry.');unlock?.();button.disabled=false;button.textContent='Submit for review';
  }finally{form?.removeAttribute('aria-busy');}
}
function renderTeacher(){if(state.page==='overview')return teacherOverview();if(state.page==='tasks')return teacherTasks();if(state.page==='reviews')return teacherReviews();teacherSections()}
function sectionSelector(allowAll=true){if(state.teacher?.serverPaged)return facultyScopeControls(allowAll);if(!state.sections.length)return '';return `<label class="section-select"><span>Section</span><select onchange="changeSection(this.value)">${allowAll?`<option value="all" ${state.sectionId==='all'?'selected':''}>All Sections</option>`:''}${state.sections.map(s=>`<option value="${s.id}" ${Number(s.id)===Number(state.sectionId)?'selected':''}>${escapeHtml(s.name)}${s.academic_term?` / ${escapeHtml(s.academic_term)}`:''}</option>`).join('')}</select></label>`}
async function changeSection(id){if(state.teacher?.serverPaged)return changeFacultySection(id);state.sectionId=id==='all'?'all':Number(id);state.studentPage=1;state.reviewPage=1;state.reviewSection='all';try{localStorage.setItem('rizlife-section',state.sectionId);}catch{}state.tasks=null;shell(contentSkeleton('Switching section'));try{state.teacher=await api(`/teacher/dashboard?sectionId=${state.sectionId}`);route()}catch(e){errorScreen(e.message)}}
function teacherOverviewStats(d){
  if(d.summary)return d.summary;
  const byStudent=new Map();
  for(const student of d.students){const current=byStudent.get(student.id)||{assigned:0,verified:0};current.assigned+=Number(student.taskCount||0);current.verified+=Number(student.verified||0);byStudent.set(student.id,current)}
  const total=byStudent.size;
  const completed=[...byStudent.values()].filter(student=>student.assigned>0&&student.verified===student.assigned).length;
  const returned=(d.reviews||[]).filter(item=>item.status==='rejected').length;
  const verified=d.students.reduce((sum,student)=>sum+Number(student.verified||0),0);
  const possible=d.students.reduce((sum,student)=>sum+Number(student.taskCount||0),0);
  return {total,completed,returned,verified,possible,percent:possible?Math.round(verified/possible*100):0,pending:d.queue.length};
}
function teacherOverview(){
  if(state.teacher?.serverPaged)return renderFacultyOverview();
  const firstName=state.user.name.split(' ')[0];
  if(!state.sectionId)return shell(`<div class="teacher-page">${teacherPageHeader("The scholar's desk",`Welcome, ${firstName}`,"Begin by creating a class for your students.",`<button class="button primary" onclick="openSectionForm()">${icons.plus}Create class</button>`)}<section class="scholar-empty">${emptyState('Your desk is ready','Create your first class to begin organizing learning expeditions.')}</section></div>`);
  const d=state.teacher;
  const {total,completed,returned,verified,possible,percent,pending}=teacherOverviewStats(d);
  shell(`<div class="teacher-page teacher-overview-page">${teacherPageHeader("The scholar's desk",`Welcome, ${firstName}`,`A clear view of ${escapeHtml(d.section.name)}.`,sectionSelector())}<section class="teacher-summary" aria-label="Class progress and review priorities"><div class="teacher-summary-progress"><div class="teacher-summary-heading"><span class="teacher-eyebrow">Completed task progress</span><strong>${possible?`${percent}%`:"—"}</strong></div><div class="progress-track"><i style="width:${percent}%"></i></div><p>${possible?`${verified} of ${possible} assigned tasks completed`:"No published quests assigned yet"}</p><small>${completed} of ${total} students completed every active task in their class.</small></div><div class="teacher-summary-review"><span class="teacher-eyebrow">Needs your review</span><strong>${pending}</strong><p>${pending===1?'submission awaiting a decision':'submissions awaiting a decision'}</p><a href="#reviews" class="button ${pending?'primary':'secondary'}">${pending?'Review submissions':'Open review desk'}</a></div></section><section class="teacher-metrics" aria-label="Class statistics">${teacherMetric('Total Students',total,`${d.sections?.filter(section=>section.owned).length||0} managed · ${d.sections?.filter(section=>!section.owned).length||0} shared sections`,'people')}${teacherMetric('Pending Reviews',pending,'Awaiting a decision','review')}${teacherMetric('Approved submissions',(d.reviews||[]).filter(item=>item.status==='verified').length,'Latest verified attempts','check')}${teacherMetric('Returned Submissions',returned,'Awaiting student revision','tasks')}</section>${d.sections?.length>1?sectionComparison(d.sections):''}<section class="teacher-workspace-grid"><article class="scholar-panel priority-panel"><div class="scholar-panel-head"><div><span class="teacher-eyebrow">Tasks requiring attention</span><h2>Pending submissions</h2><p>Oldest work appears first.</p></div><a href="#reviews">View all ${pending}</a></div>${reviewQueue(d.queue.slice(0,5))}</article><article class="scholar-panel journal-panel"><div class="scholar-panel-head"><div><span class="teacher-eyebrow">Latest changes</span><h2>Recent activity</h2></div></div>${recentActivityList(d.activity||[])}</article></section></div>`);
}
function recentActivityList(items,reviews=state.teacher.reviews){
  if(!items.length)return emptyState('No activity yet','Student submissions and class changes will appear here.');
  return `<div class="decision-list teacher-activity-list">${items.map(item=>{
    const action=item.kind==='submitted'?`submitted ${escapeHtml(item.title)}`:item.kind==='verified'?`completed ${escapeHtml(item.title)}`:item.kind==='rejected'?`was asked to revise ${escapeHtml(item.title)}`:`joined ${escapeHtml(item.section_name)}`;
    const click=item.kind!=='enrolled'&&reviews?.some(review=>Number(review.id)===Number(item.id))?` onclick="openReview(${Number(item.id)})"`:'';
    return `<${click?'button':'div'}${click} class="teacher-activity-item"><span class="activity-dot ${item.kind}">${item.kind==='verified'?icons.check:item.kind==='enrolled'?icons.people:icons.review}</span><span><b>${escapeHtml(item.student_name)}</b><small>${action}</small></span><time datetime="${escapeHtml(item.occurred_at)}">${formatDate(item.occurred_at)}</time></${click?'button':'div'}>`;
  }).join('')}</div>`;
}
function sectionComparison(items){return `<section class="scholar-panel section-comparison"><div class="scholar-panel-head"><div><span class="teacher-eyebrow">Section comparison</span><h2>Progress by section</h2><p>Completed task progress and pending workload.</p></div></div><div class="responsive-table"><table><thead><tr><th>Section</th><th>Students</th><th>Completed progress</th><th>Pending reviews</th></tr></thead><tbody>${items.map(s=>`<tr><td><button class="table-link" onclick="changeSection(${s.id})">${escapeHtml(s.name)}</button></td><td>${s.studentCount}</td><td><span class="mini-progress"><i style="width:${s.verifiedProgress??0}%"></i></span> ${s.verifiedProgress===null?"No assigned quests":`${s.verifiedProgress}%`}</td><td>${s.pendingReviews}</td></tr>`).join('')}</tbody></table></div></section>`}
function portalSearch({id,label,placeholder=label,value='',oninput,name,maxlength,className=''}){
  return `<label class="portal-search ${className}"><span aria-hidden="true">${icons.search}</span><span class="sr-only">${escapeHtml(label)}</span><input id="${id}" type="search" autocomplete="off"${name?` name="${name}"`:''}${maxlength?` maxlength="${maxlength}"`:''} value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}"${oninput?` oninput="${oninput}"`:''}></label>`;
}

function portalScopeTabs(label,current,items){
  return `<nav class="portal-scope-tabs${items.length===3?' portal-scope-tabs-three':' class-browser-tabs'}" aria-label="${escapeHtml(label)}">${items.map(([key,name,icon,href])=>`<a href="${escapeHtml(href)}"${key===current?' aria-current="page"':''}><span aria-hidden="true">${icon}</span>${escapeHtml(name)}</a>`).join('')}</nav>`;
}

function portalClassRow({href,name,icon,detail,aside='',heading='h2',className=''}){
  return `<a class="class-tile portal-class-row ${className}" href="${escapeHtml(href)}"><div class="class-tile-identity"><span class="portal-row-mark" aria-hidden="true">${icon}</span><div><${heading}>${escapeHtml(name)}</${heading}>${detail?`<p>${escapeHtml(detail)}</p>`:''}</div></div>${aside?`<div class="portal-row-aside">${aside}</div>`:''}<span class="class-tile-arrow" aria-hidden="true">${icons.chevron}</span></a>`;
}

function teacherPageHeader(eyebrow,title,description,action=''){return `<header class="teacher-page-header"><div>${eyebrow?`<span class="teacher-eyebrow">${escapeHtml(eyebrow)}</span>`:''}<h1>${escapeHtml(title)}</h1>${description?`<p>${description}</p>`:''}</div><div class="teacher-header-action teacher-header-tools">${action}${notificationBell()}</div></header>`}
function teacherMetric(label,value,note,icon){return `<article class="teacher-metric"><span class="teacher-metric-icon">${icons[icon]}</span><div><span>${escapeHtml(label)}</span><strong>${typeof value==='number'?formatCount(value):value}</strong><small>${escapeHtml(note)}</small></div></article>`}
function reviewQueue(items){if(!items.length)return emptyState('Review queue is clear','New student submissions will appear here.');return `<div class="queue-list">${items.map(s=>`<button onclick="openReview(${s.id})"><span class="avatar">${initials(s.student_name)}</span><span><b>${escapeHtml(s.student_name)}</b><small>${escapeHtml(s.title)}</small></span><time>${formatDate(s.submitted_at)}</time><strong>Review</strong></button>`).join('')}</div>`}
function recentDecisions(items=[]){if(!items.length)return emptyState('No decisions recorded','Approved and returned submissions will appear here.');return `<div class="decision-list">${items.map(s=>`<div><span class="activity-dot ${s.status}">${s.status==='verified'?icons.check:'!'}</span><span><b>${escapeHtml(s.student_name)}</b><small>${statusLabel(s.status)} · ${escapeHtml(s.title)}</small></span><time>${formatDate(s.reviewed_at)}</time></div>`).join('')}</div>`}
function studentProgressRows(items){if(!items.length)return emptyState('No students need attention','Students with returned work will appear here.');return `<div class="progress-rows">${items.map(s=>{const tasks=s.taskCount??state.teacher.taskCount,pct=tasks?Math.round(Number(s.verified)/tasks*100):0;return `<button onclick="openStudent('${s.id}',${s.section_id||state.sectionId})"><span class="avatar">${initials(s.name)}</span><span class="student-name"><b>${escapeHtml(s.name)}</b><small>${escapeHtml(s.section_name||'Student')}</small></span><span class="progress-cell"><span><i style="width:${pct}%"></i></span><small>${s.verified}/${tasks} verified</small></span><strong>${pct}%</strong></button>`}).join('')}</div>`}
function courseTaskPage(content, canCreate = false) {
  const paged = state.teacher?.serverPaged;
  if(paged){const view=classFlowLocation();return classFlowShell(view,view.section?.name||'Course tasks',content,null,{description:'Quest Card and task management',action:canCreate?'<button type="button" class="button primary" onclick="openTaskForm()">Create task</button>':''});}
  const sections = paged ? facultySections() : state.sections;
  const select = sections.length ? `<label class="course-task-field" for="course-task-section">
    <span>Class section</span><select id="course-task-section" onchange="selectCourseTaskSection(this.value)">
    <option value="all">Select a section</option>
    ${sections.map(item => `<option value="${Number(item.id)}" ${String(item.id) === String(state.sectionId) ? 'selected' : ''}>${escapeHtml(item.name)}${item.academic_term ? ` · ${escapeHtml(item.academic_term)}` : ''}</option>`).join('')}
    </select></label>` : '';
  shell(`<div class="teacher-page course-tasks">
    <header class="course-task-header"><div><h1>Course tasks</h1><p>Organize and publish learning quests for your class.</p></div>${notificationBell()}</header>
    ${select || canCreate ? `<div class="course-task-actions">${select}${canCreate ? `<button id="create-quest" class="button primary course-task-primary" type="button" onclick="openTaskForm()" ${state.tasks.quests.length >= 24 ? 'disabled aria-describedby="quest-capacity"' : ''}>${icons.plus}Create quest</button>` : ''}</div>` : ''}
    ${paged ? facultyScopeControls() : ''}
    ${content}
  </div>`);
}

async function selectCourseTaskSection(id) {
  if (state.teacher?.serverPaged) return changeFacultySection(id, 'course-task-section');
  await changeSection(id);
  document.getElementById('course-task-section')?.focus({preventScroll:true});
}

let courseTaskRequest = 0;
async function teacherTasks(){
  const user=state.user;
  if(globalThis.loadRizLifeTasks){
    if(typeof renderTaskWorkspace!=='function')shell(contentSkeleton('Loading course tasks'));
    try {
      await globalThis.loadRizLifeTasks();
    } catch(error) {
      if(state.user===user&&state.page==='tasks')shell(`<section class="course-task-error" role="alert"><p>${escapeHtml(error.message)}</p><button class="button secondary" onclick="teacherTasks()">Try again</button></section>`);
      return;
    }
    if(state.user?.id!==user?.id||state.page!=='tasks')return;
  }
  return state.teacher?.serverPaged?renderTaskWorkspace():renderSelectedCourseTasks();
}
async function renderSelectedCourseTasks() {
  const section = state.sections.find(item => String(item.id) === String(state.sectionId));
  if (!section) return courseTaskPage(emptyState('Select a section', 'Choose a class section to view its Quest Card.'));
  if (!section.owned && !state.teacher?.serverPaged) {
    return courseTaskPage('<p class="course-task-access">This class is shared for verification. Its owner manages quests.</p><div><a class="button secondary" href="#reviews">Open review desk</a></div>');
  }
  if (!state.tasks) {
    const request = ++courseTaskRequest;
    const isCurrent = () => request === courseTaskRequest && String(section.id) === String(state.sectionId) && state.page === 'tasks';
    courseTaskPage(`<div role="status" aria-label="Loading class quests">${contentSkeleton('Loading class quests')}</div>`);
    try {
      const data = await api(`/teacher/quests?sectionId=${section.id}`);
      if (!isCurrent()) return;
      state.tasks = data;
    } catch (error) {
      if (isCurrent()) courseTaskPage(`<div class="course-task-error"><p role="alert">${escapeHtml(error.message)}</p><button type="button" class="button secondary" onclick="teacherTasks()">Retry</button></div>`);
      return;
    }
  }
  const quests = state.tasks.quests;
  const assigned = quests.length;
  const published = quests.filter(quest => questStatus(quest) === 'published').length;
  const drafts = quests.filter(quest => questStatus(quest) === 'draft').length;
  const archived = quests.some(quest => questStatus(quest) === 'archived');
  const options = [['all','All quests'], ['published','Published'], ['draft','Drafts'], ['empty','Empty slots']];
  if (archived) options.push(['archived','Archived']);
  if (!options.some(([value]) => value === state.taskStatus)) state.taskStatus = 'all';
  const restoreSectionFocus = document.activeElement?.id === 'course-task-section';
  courseTaskPage(`
    ${section.owned ? '' : '<p class="course-task-access">Review access only. The class owner can create and edit quests.</p>'}
    <dl class="course-task-overview" aria-label="Quest overview">
      <div><dt>Assigned quests</dt><dd>${assigned}<span> / 24</span></dd></div>
      <div><dt>Published quests</dt><dd>${published}</dd></div>
      <div><dt>Draft quests</dt><dd>${drafts}</dd></div>
    </dl>
    ${section.owned && assigned === 24 ? '<p class="course-task-access" id="quest-capacity">All 24 slots are assigned. Open a quest to edit it.</p>' : ''}
    <section class="teacher-quest-card course-task-board" aria-labelledby="course-quest-heading">
      <header class="course-quest-heading"><h2 id="course-quest-heading">Quest Card</h2>
        <div class="course-quest-progress"><label for="quest-slot-progress">${assigned} of 24 slots assigned</label><progress id="quest-slot-progress" value="${assigned}" max="24"></progress></div>
      </header>
      <div class="course-quest-toolbar">
        <label class="course-task-field" for="course-quest-filter"><span>Status</span><select id="course-quest-filter" onchange="state.taskStatus=this.value;updateCourseQuestResults()">${options.map(([value,label]) => `<option value="${value}" ${state.taskStatus === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        ${portalSearch({id:'course-quest-search',label:'Search quests',placeholder:'Title or quest number',value:state.taskSearch,maxlength:120,oninput:'state.taskSearch=this.value;updateCourseQuestResults()',className:'course-task-field course-quest-search'})}
        <div class="course-quest-view" role="group" aria-label="Quest view">${[['card','Grid'],['list','List']].map(([value,label]) => `<button type="button" data-course-view="${value}" aria-pressed="${state.questView === value}" onclick="setCourseQuestView('${value}')">${label}</button>`).join('')}</div>
      </div>
      <p class="course-quest-result-count" id="course-quest-result-count" role="status"></p>
      <div id="course-quest-results"></div>
    </section>`, section.owned);
  updateCourseQuestResults();
  if (restoreSectionFocus) document.getElementById('course-task-section')?.focus({preventScroll:true});
}

function questStatus(quest) {
  if (!quest) return 'empty';
  if (quest.draft) return 'draft';
  return quest.active ? 'published' : 'archived';
}
const courseQuestStatusLabels = {empty:'Empty', draft:'Draft', published:'Published', archived:'Archived'};

function setCourseQuestView(view) {
  state.questView = view;
  try { localStorage.setItem('rizlife-quest-view', view); } catch {}
  document.querySelectorAll('[data-course-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.courseView === view)));
  updateCourseQuestResults();
}

function updateCourseQuestResults() {
  const list = state.questView === 'list';
  const slots = new Map(state.tasks.quests.map(quest => [Number(quest.quest_slot), quest]));
  const query = (state.taskSearch || '').trim().toLocaleLowerCase();
  const visible = Array.from({length:24}, (_, index) => index + 1).filter(slot => {
    const quest = slots.get(slot);
    const number = String(slot).padStart(2, '0');
    return (state.taskStatus === 'all' || questStatus(quest) === state.taskStatus) &&
      (!query || `quest ${number} ${slot} ${quest?.title || ''}`.toLocaleLowerCase().includes(query));
  });
  const owned = ownsCurrentSection();
  document.getElementById('course-quest-result-count').textContent = `${visible.length} of 24 slots shown`;
  document.getElementById('course-quest-results').innerHTML = visible.length
    ? `<ul class="course-quest-slots ${list ? 'course-quest-list' : 'course-quest-grid'}">${visible.map(slot => `<li>${teacherQuestSlot(slot, slots.get(slot), owned, list)}</li>`).join('')}</ul>`
    : emptyState('No matching slots', 'Try a different status or search term.');
}

function teacherQuestSlot(slot, quest, owned, list) {
  const number = String(slot).padStart(2, '0');
  const status = questStatus(quest);
  const title = quest?.title || (owned ? 'Add quest' : 'Unassigned');
  const label = courseQuestStatusLabels[status];
  const emblem = `<span class="course-task-medallion" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="16" cy="16" r="11" stroke-dasharray="1 2"/>${status === 'published' ? '<path d="m21 10-3 9-8 3 3-9Z" fill="currentColor"/>' : status === 'draft' ? '<path d="M11 9h10M11 23h10M13 9v5l6 4v5M19 9v5l-6 4v5"/>' : '<circle cx="16" cy="16" r="5" stroke-dasharray="2 2"/>'}</svg></span>`;
  const content = `<span class="course-slot-number">Quest ${number}</span>${list ? '' : emblem}<strong class="course-slot-title">${escapeHtml(title)}</strong>
    ${quest ? `<span class="course-slot-status ${status}">${label}</span>` : owned ? `<span class="course-slot-plus" aria-hidden="true">${icons.plus}</span>` : ''}
    ${list && quest ? `<span class="course-slot-progress">${Number(quest.completed_count) || 0}/${Number(quest.student_count) || 0} approved · ${Number(quest.pending_count) || 0} pending</span>` : ''}`;
  if (!quest && !owned) return `<div class="quest-slot course-slot empty">${content}</div>`;
  const action = quest ? (owned ? `openTaskForm(${quest.id})` : `readFacultyQuest(${quest.id})`) : `openTaskForm(null,${slot})`;
  return `<button id="course-slot-${slot}" type="button" class="quest-slot course-slot ${status}" onclick="${action}" title="${escapeHtml(title)}">${content}</button>`;
}

function openTaskForm(id = null, preferredSlot = null) {
  if (!state.tasks || !ownsCurrentSection() || document.getElementById('modal')) return;
  const quest = id === null ? null : state.tasks.quests.find(item => Number(item.id) === Number(id));
  if (id !== null && !quest) return;
  const section = state.sections.find(item => String(item.id) === String(state.sectionId));
  const used = new Set(state.tasks.quests.filter(item => item !== quest).map(item => Number(item.quest_slot)));
  const slots = Array.from({length:24}, (_, index) => index + 1);
  const available = slots.filter(slot => !used.has(slot));
  if (!available.length) return showToast('All 24 Quest Card slots are already assigned.', 'error');
  const selected = available.includes(preferredSlot) ? preferredSlot : Number(quest?.quest_slot || available[0]);
  const options = slots.map(slot => `<option value="${slot}" ${slot === selected ? 'selected' : ''} ${used.has(slot) ? 'disabled' : ''}>Quest ${String(slot).padStart(2, '0')}${used.has(slot) ? ' · Assigned' : ''}</option>`).join('');
  const status = questStatus(quest);
  const title = quest ? 'Edit task' : 'Create task';
  const saveAction = quest ? 'Save changes' : 'Save draft';
  const footer = `<button class="button secondary" type="button" onclick="closeModal()">Cancel</button>
    <button class="button ${status === 'published' || status === 'archived' ? 'primary course-task-primary' : 'secondary'}" type="submit" value="${quest ? 'save' : 'draft'}">${saveAction}</button>
    ${status === 'published' ? '' : `<button class="button primary course-task-primary" type="submit" value="publish">Publish quest</button>`}`;
  const layer = openModal(`<form id="quest-editor-form" class="quest-editor-form" data-section="${section.id}" data-status="${status}" onsubmit="saveTask(event,${id})">
    <header class="quest-editor-header">
      <button class="icon-btn quest-editor-close" type="button" aria-label="Close quest editor" onclick="closeModal()" data-initial-focus>×</button>
      <h2 id="quest-editor-title">${title}</h2>
      <p class="quest-editor-context">${escapeHtml(section.name)} · <span id="quest-editor-slot-number">Quest ${String(selected).padStart(2, '0')}</span>${quest ? ` · ${courseQuestStatusLabels[status]}` : ''}</p>
      <p id="quest-editor-description">Set the instructions and evidence students will submit.</p>
    </header>
    <div class="quest-editor-fields">
      <section aria-labelledby="quest-editor-details"><h3 id="quest-editor-details">Quest details</h3>
        <label class="course-task-field" for="task-slot"><span>Quest slot</span><select id="task-slot" required aria-describedby="task-slot-help" onchange="document.getElementById('quest-editor-slot-number').textContent=this.selectedOptions[0].textContent;updateAssignmentEligibility()">${options}</select><small id="task-slot-help">Each slot can hold one quest in this class.</small></label>
        <label class="course-task-field" for="task-title"><span>Quest title</span><input id="task-title" required minlength="2" maxlength="120" placeholder="e.g. Reflect on Rizal’s education" value="${escapeHtml(quest?.title || '')}"></label>
        <div class="course-task-field"><label for="task-description">Instructions</label>
          <div class="quest-format-tools" role="group" aria-label="Instruction formatting">
            <button type="button" class="button secondary" onclick="formatTaskInstructions('heading')">Heading</button>
            <button type="button" class="button secondary" onclick="formatTaskInstructions('bold')"><strong>Bold</strong></button>
            <button type="button" class="button secondary" onclick="formatTaskInstructions('bullets')">Bulleted list</button>
            <button type="button" class="button secondary" onclick="formatTaskInstructions('numbered')">Numbered list</button>
          </div>
          <textarea id="task-description" rows="6" required minlength="5" maxlength="2000" aria-describedby="task-description-help" placeholder="Describe what students should do.">
${escapeHtml(quest?.description || '')}</textarea>
          <small id="task-description-help">Select text to format it. Leave a blank line between paragraphs.</small>
        </div>
      </section>
      <input type="hidden" id="task-requirement" value="${escapeHtml(quest?.requirement||'Provide the configured evidence.')}">
      ${evidenceEditor(quest?.evidence_policy)}${assignmentEditor(id,section.id)}${status === 'published' ? `<button type="button" value="archive" class="button quest-unpublish" onclick="saveTask(event,${quest.id})">Unpublish quest</button>` : ''}
    </div>
    <footer class="quest-editor-footer">
      <p id="quest-editor-error" class="quest-editor-error" role="alert" tabindex="-1" hidden></p>
      <p>Drafts are hidden from students until published.</p>
      <div class="quest-editor-actions">${footer}</div>
    </footer>
  </form><span id="quest-editor-operation" class="sr-only" role="status"></span>`);
  layer.classList.add('quest-editor-layer');
  modalFocusOrigin = document.getElementById(quest || preferredSlot ? `course-slot-${selected}` : 'create-quest') || modalFocusOrigin;
  const dialog = layer.querySelector('.dialog');
  dialog.classList.add('quest-editor');
  dialog.removeAttribute('aria-label');
  dialog.setAttribute('aria-labelledby', 'quest-editor-title');
  dialog.setAttribute('aria-describedby', 'quest-editor-description');
  const form = layer.querySelector('form');
  updateEvidenceEditor();if(!id){updateAssignmentCount();void loadAssignmentEligibility(layer.querySelector('form'));}
  form.dataset.initial = JSON.stringify(questEditorFields());
  window.addEventListener('beforeunload', warnUnsavedQuest);
}

function questEditorFields() {
  return {
    questSlot:Number(document.querySelector('#task-slot').value),
    title:document.querySelector('#task-title').value,
    description:document.querySelector('#task-description').value,
    requirement:document.querySelector('#task-requirement').value,
    ...(document.getElementById('task-evidence-instructions')?{evidencePolicy:readEvidencePolicy()}:{}),
    ...(document.querySelector('[name=task-section]')?{sectionIds:[...document.querySelectorAll('[name=task-section]:checked')].map(input=>Number(input.value))}:{})
  };
}

function questEditorIsDirty(form) {
  return form.dataset.initial !== JSON.stringify(questEditorFields());
}

function warnUnsavedQuest(event) {
  const form = document.getElementById('quest-editor-form');
  if (form && questEditorIsDirty(form)) {
    event.preventDefault();
    event.returnValue = '';
  }
}
function applySavedTask(quest){
  if(!state.tasks)state.tasks={quests:[]};
  const index=state.tasks.quests.findIndex(item=>Number(item.id)===Number(quest.id));
  if(index>=0)state.tasks.quests[index]={...state.tasks.quests[index],...quest};
  else state.tasks.quests.push({...quest,completed_count:0,student_count:state.sections?.find(s=>String(s.id)===String(state.sectionId))?.studentCount??state.teacher?.students?.length??0});
  state.tasks.quests.sort((a,b)=>Number(a.quest_slot)-Number(b.quest_slot));
}
async function refreshTeacherSummary(sectionId=state.sectionId){
  try{
    const dashboard=await api(`/teacher/dashboard?sectionId=${sectionId}`);
    if(state.user?.role==='teacher'&&String(state.sectionId)===String(sectionId)){
      state.teacher=dashboard;
      if(state.page!=='tasks')route();
    }
  }catch(error){console.warn('Dashboard will retry its update:',error.message)}
}
async function saveTask(event, id) {
  event.preventDefault();
  const trigger = event.currentTarget;
  const form = trigger.form || trigger;
  if (form.getAttribute('aria-busy') === 'true') return;
  const sectionId = Number(form.dataset.section);
  const status = form.dataset.status;
  const button = event.submitter || (trigger.form ? trigger : null);
  const action = button?.value || (id ? 'save' : 'draft');
  const errorMessage = form.querySelector('#quest-editor-error');
  const archive = action === 'archive';
  if (archive && questEditorIsDirty(form) &&
      !await confirmAction('Unpublish quest?','Your unsaved edits will be discarded.','Unpublish')) return;

  const payload = archive ? {active:false, sectionId} : {...questEditorFields(), sectionId};
  if (!archive && (action !== 'save' || status !== 'archived')) {
    payload.draft = action === 'draft' || (action === 'save' && status === 'draft');
  }
  if(!id&&!archive&&Array.isArray(payload.sectionIds)){if(!payload.sectionIds.length){errorMessage.hidden=false;errorMessage.textContent='Select at least one class.';return;}form.dataset.publishRequest ||= crypto.randomUUID();payload.requestId=form.dataset.publishRequest;if(action==='publish'&&!await confirmAction('Publish task?',payload.sectionIds.map(id=>state.sections.find(s=>Number(s.id)===id)?.name).join(', '),'Publish to '+payload.sectionIds.length+' classes'))return;}
  if(!archive&&payload.evidencePolicy&&!payload.evidencePolicy.types.length){errorMessage.hidden=false;errorMessage.textContent='Select at least one evidence type.';return;}
  const path = archive ? `/teacher/quests/${id}/status` : id ? `/teacher/quests/${id}` : '/teacher/quests';
  const method = archive ? 'PATCH' : id ? 'PUT' : 'POST';
  const controls = [...form.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled)')];
  const originalLabel = button?.textContent;
  form.setAttribute('aria-busy', 'true');
  errorMessage.hidden = true;
  const operation = document.getElementById('quest-editor-operation');
  operation.textContent = action === 'publish' ? 'Publishing quest…' : archive ? 'Unpublishing quest…' : 'Saving quest…';
  if (button) button.textContent = operation.textContent;
  controls.forEach(control => { control.disabled = true; });
  try {
    const {quest} = await api(path, {method, body:JSON.stringify(payload)});
    if(typeof invalidateFacultyPages==='function')invalidateFacultyPages();
    const inCurrentClass = String(state.sectionId) === String(sectionId) && (!quest.section_id||String(quest.section_id)===String(sectionId));
    if (inCurrentClass) applySavedTask(quest);
    closeModal({force:true});
    if (inCurrentClass && state.page === 'tasks') {
      teacherTasks();
      (document.getElementById(`course-slot-${quest.quest_slot}`) ||
        document.querySelector('#create-quest:not(:disabled)') ||
        document.getElementById('course-quest-filter'))?.focus({preventScroll:true});
    }
    showToast(archive ? 'Quest unpublished.' : action === 'publish' ? 'Quest published.' : quest.draft ? 'Draft saved.' : 'Quest changes saved.');
    void refreshTeacherSummary(sectionId);
  } catch (error) {
    controls.forEach(control => { control.disabled = false; });
    if (button) button.textContent = originalLabel;
    form.removeAttribute('aria-busy');
    operation.textContent = '';
    errorMessage.textContent = error.message || 'The quest could not be saved. Try again.';
    errorMessage.hidden = false;
    errorMessage.focus();
  }
}
function teacherReviewItems(all,status,search,sort,section='all',teacher='all',from='',to=''){
  const statusMap={pending:'submitted',verified:'verified',returned:'rejected'};
  const term=search.trim().toLocaleLowerCase();
  return all.filter(item=>(status==='all'||item.status===statusMap[status])&&(section==='all'||String(item.section_id)===String(section))&&(teacher==='all'||item.teacher_id===teacher)&&(!from||new Date(item.submitted_at)>=new Date(`${from}T00:00:00+08:00`))&&(!to||new Date(item.submitted_at)<=new Date(`${to}T23:59:59.999+08:00`))&&`${item.student_name} ${item.title} ${item.section_name||''} quest ${item.quest_slot||''} ${String(item.quest_slot||'').padStart(2,'0')} ${item.teacher_name||''}`.toLocaleLowerCase().includes(term))
    .sort((a,b)=>(sort==='newest'?-1:1)*(new Date(a.submitted_at)-new Date(b.submitted_at)));
}
function teacherReviews(){
  if(state.teacher?.serverPaged)return renderFacultyReviews();
  if(!state.sectionId)return shell(`<div class="teacher-page">${teacherPageHeader('Manuscript review','Submission reviews','Create a class before reviewing submissions.')}<section class="scholar-empty">${emptyState('No class selected','Create a class from the Class page.')}</section></div>`);
  const all=state.teacher.reviews||state.teacher.queue||[];
  const statusMap={pending:'submitted',verified:'verified',returned:'rejected'};
  const term=state.reviewSearch.trim();
  const sectionRows=[...new Map(all.filter(item=>item.section_id).map(item=>[String(item.section_id),{id:String(item.section_id),name:item.section_name||'Section'}])).values()].sort((a,b)=>a.name.localeCompare(b.name));
  if(state.reviewSection!=='all'&&!sectionRows.some(section=>section.id===String(state.reviewSection)))state.reviewSection='all';
  const scoped=teacherReviewItems(all,'all','',state.reviewSort,state.reviewSection);
  const items=teacherReviewItems(all,state.reviewStatus,term,state.reviewSort,state.reviewSection,state.reviewTeacher,state.reviewFrom,state.reviewTo);
  const pageSize=20,totalPages=Math.max(1,Math.ceil(items.length/pageSize));
  state.reviewPage=Math.min(state.reviewPage,totalPages);
  const pageItems=items.slice((state.reviewPage-1)*pageSize,state.reviewPage*pageSize);
  const reviewCounts={all:scoped.length,pending:scoped.filter(item=>item.status==='submitted').length,returned:scoped.filter(item=>item.status==='rejected').length,verified:scoped.filter(item=>item.status==='verified').length};
  const filters=[['all','All'],['pending','Pending'],['returned','Returned'],['verified','Completed']];
  const tabs=filters.map(([key,label])=>`<button type="button" class="review-filter ${key==='pending'&&reviewCounts.pending?'attention':''} ${state.reviewStatus===key?'active':''}" onclick="setReviewStatus('${key}')" aria-pressed="${state.reviewStatus===key}">${label}<span>${reviewCounts[key]}</span></button>`).join('');
  const emptyCopy=term?['No submissions match your search','Try another student name or task title.']:state.reviewStatus==='pending'?["You're all caught up",'No submissions are waiting for review.']:state.reviewStatus==='verified'?['No completed reviews yet','Completed submissions will appear here.']:state.reviewStatus==='returned'?['No returned submissions','Work returned for revision will appear here.']:['No submissions available','Student submissions will appear here.'];
  const resetActive=Boolean(term||state.reviewSection!=='all'||state.reviewSort!=='oldest'||state.reviewTeacher!=='all'||state.reviewFrom||state.reviewTo);
  const sectionFilter=sectionRows.length>1?`<label class="review-select"><span>Section</span><select aria-label="Filter by section" onchange="state.reviewSection=this.value;state.reviewPage=1;teacherReviews()"><option value="all">All sections</option>${sectionRows.map(section=>`<option value="${escapeHtml(section.id)}" ${String(state.reviewSection)===section.id?'selected':''}>${escapeHtml(section.name)}${section.academic_term?` / ${escapeHtml(section.academic_term)}`:''}</option>`).join('')}</select></label>`:'';
  const summary=[['all','Total submissions'],['pending','Pending reviews'],['returned','Returned'],['verified','Completed']].map(([key,label])=>`<button type="button" class="review-summary-item ${state.reviewStatus===key?'active':''}" onclick="setReviewStatus('${key}')" aria-pressed="${state.reviewStatus===key}"><span>${label}</span><strong>${reviewCounts[key]}</strong></button>`).join('');
  shell(`<div class="teacher-page review-page">${teacherPageHeader('Manuscript review','Submission reviews',`Review work from ${escapeHtml(state.teacher.section.name)} without losing your place.`,sectionSelector())}<section class="scholar-panel review-desk"><div class="review-summary" aria-label="Submission summary">${summary}</div><div class="review-filters" aria-label="Filter submissions by status">${tabs}</div><div class="review-controls">${portalSearch({id:'review-search',label:'Search submissions',placeholder:'Student, class or quest',value:state.reviewSearch,oninput:'searchReviews(this,event)'})}${sectionFilter}${reviewExtraFilters()}<label class="review-select"><span>Sort</span><select aria-label="Sort submissions" onchange="state.reviewSort=this.value;state.reviewPage=1;teacherReviews()"><option value="oldest" ${state.reviewSort==='oldest'?'selected':''}>Oldest first</option><option value="newest" ${state.reviewSort==='newest'?'selected':''}>Newest first</option></select></label>${resetActive?'<button type="button" class="review-reset" onclick="resetReviewControls()">Reset</button>':''}</div>${pageItems.length?`<div class="review-results">${pageItems.map(reviewListItem).join('')}</div>`:`<div class="review-empty">${emptyState(emptyCopy[0],emptyCopy[1])}</div>`}${pagination('review',state.reviewPage,totalPages,items.length)}</section></div>`);
}
function setReviewStatus(value){state.reviewStatus=value;state.reviewPage=1;teacherReviews()}
function resetReviewControls(){state.reviewTeacher='all';state.reviewFrom='';state.reviewTo='';state.reviewSearch='';state.reviewSection='all';state.reviewSort='oldest';state.reviewPage=1;teacherReviews()}
function reviewListItem(item){if(state.teacher?.serverPaged)return facultyReviewRow(item);return `<button type="button" class="review-result ${item.status}" onclick="openReview(${Number(item.id)})"><span class="avatar">${initials(item.student_name)}</span><span class="review-result-copy"><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.title)}</small></span><span class="review-result-context"><small>${escapeHtml(item.section_name||'Section')}</small><time datetime="${escapeHtml(item.submitted_at)}">${formatDate(item.submitted_at)}</time></span>${statusPill(item.status)}<span class="review-open">Open review <b aria-hidden="true">›</b></span></button>`}
function restoreSearchFocus(selector,start,end){const input=document.querySelector(selector);if(!input)return;input.focus({preventScroll:true});input.setSelectionRange(start,end)}
function searchReviews(input,event){if(state.teacher?.serverPaged)return facultySearch('review',input,event);state.reviewSearch=input.value;state.reviewPage=1;if(event?.isComposing)return;const start=input.selectionStart,end=input.selectionEnd;teacherReviews();restoreSearchFocus('#review-search',start,end)}
async function openReview(id){
  const item=findFacultyReview(id);
  if(!item)return showToast('This submission is no longer available.','error');
  closeModal();
  const layer=openModal(modalSkeleton(),true);
  try {
    const {submission}=await api(`/teacher/submissions/${id}`);
    if(!layer.isConnected)return;
    Object.assign(item,submission);
  } catch(error) {if(layer.isConnected)closeModal();showToast(error.message,'error');return}
  closeModal();
  const pending=item.status==='submitted';
  const studentNavigation=typeof studentReviewNavigation==='function'?studentReviewNavigation(item):'';
  const instructions=typeof reviewInstructions==='function'?reviewInstructions(item):'';
  const feedback=reviewHistory(item)+(item.feedback?`<div class="feedback-block"><span>Teacher feedback</span><p>${escapeHtml(item.feedback)}</p><small>Reviewed by ${escapeHtml(item.reviewer_name||'Faculty')} · ${formatDate(item.reviewed_at)}</small></div>`:'');
  openModal(`${dialogHeader('Submission review',item.title)}${studentNavigation}<div class="student-strip"><span class="avatar">${initials(item.student_name)}</span><div><b>${escapeHtml(item.student_name)}</b><small>${escapeHtml(item.section_name||'')} · Submitted ${formatDate(item.submitted_at)}</small></div></div>${facultyReviewAccountability(item)}${instructions}<div class="review-detail-status">${statusPill(item.status)}<time datetime="${escapeHtml(item.submitted_at)}">${formatDate(item.submitted_at)}</time></div><div class="detail-block"><span>Evidence · ${escapeHtml(item.evidence_type)}</span>${evidenceDisplay(item)}</div>${feedback}${pending?`<label class="form-field"><span>Teacher remarks <small>(optional)</small></span><textarea id="review-feedback" rows="4" maxlength="2000" placeholder="Add specific, helpful feedback"></textarea></label><div class="dialog-actions review-decision-actions"><button type="button" class="button danger-text" onclick="confirmReviewDecision(${Number(id)},'rejected')">Return for revision</button><button type="button" class="button primary" onclick="confirmReviewDecision(${Number(id)},'verified')">${icons.check}Mark completed</button></div>`:'<div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Close</button></div>'}`,true);
}
function confirmReviewDecision(id,status){
  const item=findFacultyReview(id);
  if(!item||item.status!=='submitted')return showToast('This submission has already been reviewed.','error');
  const feedback=document.querySelector('#review-feedback')?.value.trim()||'';
  state.pendingReviewDecision={id,status,feedback,sectionId:item.section_id};
  const title=status==='verified'?'Mark submission completed?':'Return for revision?';
  const action=status==='verified'?'Verification will count toward the student’s completed tasks.':'The student will see this work as needing revision.';
  document.querySelector('#modal .dialog').innerHTML=`${dialogHeader('Confirm decision',title)}<p class="dialog-description">${escapeHtml(item.student_name)} · ${escapeHtml(item.title)}</p><p class="review-confirm-copy">${action}</p>${feedback?`<div class="feedback-block"><span>Your remarks</span><p>${escapeHtml(feedback)}</p></div>`:''}<div class="dialog-actions"><button type="button" class="button secondary" onclick="returnToReview()">Back</button><button type="button" class="button ${status==='verified'?'primary':'danger'}" onclick="decideSubmission(this)">${status==='verified'?'Mark completed':'Return for revision'}</button></div>`;
}
async function returnToReview(){const decision=state.pendingReviewDecision;if(!decision)return;await openReview(decision.id);const field=document.querySelector('#review-feedback');if(field)field.value=decision.feedback}
async function decideSubmission(button){
  const decision=state.pendingReviewDecision;
  if(!decision||button.disabled)return;
  const restoreAction=beginButtonAction(button);
  const reviewScroll=window.scrollY||0;

  try{
    await api(`/teacher/submissions/${decision.id}`,{method:'PATCH',body:JSON.stringify({status:decision.status,feedback:decision.feedback,sectionId:decision.sectionId})});
    state.pendingReviewDecision=null;
    invalidateFacultyPages();
    closeModal();
    showToast(decision.status==='verified'?'Submission completed.':'Submission returned for revision.');
    if(state.studentReview&&typeof refreshStudentReview==='function'){
      try{await refreshStudentReview();}catch(error){state.studentReview=null;showToast('Decision saved. Reopen the student to refresh their quests.','error');}
    }
    try{state.teacher=await api(`/teacher/dashboard?sectionId=${state.sectionId}`);route();window.scrollTo?.({top:reviewScroll,behavior:'instant'})}
    catch(error){showToast('Decision saved. The dashboard will update shortly.');window.refreshLiveData?.()}
  }catch(error){
    if(error.status===409){state.pendingReviewDecision=null;closeModal();if(state.studentReview&&typeof refreshStudentReview==='function'){try{await refreshStudentReview()}catch{state.studentReview=null;window.refreshLiveData?.()}}else window.refreshLiveData?.()}
    showToast(error.message,'error');
    restoreAction();
    button.textContent=decision.status==='verified'?'Mark completed':'Return for revision';
  }
}
function teacherSections(){if(state.teacher?.serverPaged)return renderFacultyDirectory();const selected=state.sections.find(s=>Number(s.id)===Number(state.sectionId));const term=state.studentSearch.toLowerCase();let students=state.teacher.students.filter(s=>(state.classScope==='all'||(state.classScope==='owned'?s.owned:!s.owned))&&`${s.name} ${s.email||''} ${s.student_number||''} ${s.section_name||''}`.toLowerCase().includes(term));if(state.studentStatus==='revision')students=students.filter(s=>s.rejected>0);if(state.studentStatus==='review')students=students.filter(s=>s.submitted>0);if(state.studentStatus==='complete')students=students.filter(s=>s.taskCount&&s.verified===s.taskCount);students.sort((a,b)=>state.studentSort==='progress'?(b.verified/Math.max(1,b.taskCount)-a.verified/Math.max(1,a.taskCount)):state.studentSort==='recent'?(new Date(b.recent_at||0)-new Date(a.recent_at||0)):a.name.localeCompare(b.name));const pageSize=25,totalPages=Math.max(1,Math.ceil(students.length/pageSize));state.studentPage=Math.min(state.studentPage,totalPages);const pageItems=students.slice((state.studentPage-1)*pageSize,state.studentPage*pageSize),scope=selected?.name||'All accessible classes';shell(`<div class="teacher-page">${teacherPageHeader('Learning community','Classes','Manage each class roster and enrollment.',`<div class="header-actions">${sectionSelector()}<button class="button primary" onclick="openSectionForm()">${icons.plus}Create class</button></div>`)}${classScopeControls()}<section class="section-grid compact-sections">${state.sections.filter(s=>state.classScope==='all'||(state.classScope==='owned'?s.owned:!s.owned)).map(s=>`<button class="section-card ${Number(s.id)===Number(state.sectionId)?'active':''}" onclick="changeSection(${s.id})"><span class="section-card-mark">${icons.people}</span><b>${escapeHtml(s.name)}</b><span>${s.studentCount} students · ${s.taskCount} quests</span><small>${s.owned?"My class":`Shared by ${escapeHtml(s.teacher_name)}`}${s.academic_term?` / ${escapeHtml(s.academic_term)}`:''}</small></button>`).join('')}</section><section class="scholar-panel class-list-panel"><div class="list-toolbar"><div><span class="teacher-eyebrow">Student directory</span><h2>${escapeHtml(scope)}</h2><p>Showing ${students.length} of ${state.teacher.students.length} enrollment records</p></div>${selected?.owned?`<div class="header-actions"><button class="button secondary" onclick="openStudentForm()">Enroll student</button><button class="button primary" onclick="openJoinCodeManager()">Class invitation code</button></div>`:''}</div><div class="directory-filters">${portalSearch({id:'student-search',label:'Search students',placeholder:'Name or email',value:state.studentSearch,oninput:'searchStudents(this,event)'})}<select aria-label="Filter students" onchange="state.studentStatus=this.value;state.studentPage=1;teacherSections()"><option value="all">All statuses</option><option value="revision" ${state.studentStatus==='revision'?'selected':''}>Needs revision</option><option value="review" ${state.studentStatus==='review'?'selected':''}>Awaiting review</option><option value="complete" ${state.studentStatus==='complete'?'selected':''}>Journey complete</option></select><select aria-label="Sort students" onchange="state.studentSort=this.value;state.studentPage=1;teacherSections()"><option value="name">Alphabetical</option><option value="progress" ${state.studentSort==='progress'?'selected':''}>Progress</option><option value="recent" ${state.studentSort==='recent'?'selected':''}>Recent activity</option></select></div>${sectionStudentRows(pageItems)}${pagination('student',state.studentPage,totalPages,students.length)}${selected?.owned?`<div class="class-actions"><button class="button secondary" onclick="openSectionForm(${selected.id})">Edit section</button>${permanentDeletionEnabled?`<button class="button danger-text" onclick="deleteClass(${selected.id})">Delete section</button>`:''}</div>`:''}</section></div>`)}
function searchStudents(input,event){if(state.teacher?.serverPaged)return facultySearch('student',input,event);state.studentSearch=input.value;state.studentPage=1;if(event?.isComposing)return;const start=input.selectionStart,end=input.selectionEnd;teacherSections();restoreSearchFocus('#student-search',start,end)}
async function openJoinCodeManager(sectionId=state.sectionId){
  const section=state.sections.find(item=>item.owned&&String(item.id)===String(sectionId));
  if(!section||document.getElementById('modal'))return;
  const layer=openModal(modalSkeleton()),dialog=layer.querySelector('.dialog');
  dialog.classList.add('class-editor-dialog');
  dialog.dataset.sectionId=section.id;
  dialog.dataset.sectionName=section.name;
  await loadJoinCodeManager(dialog);
}
async function loadJoinCodeManager(dialog){
  dialog.innerHTML=modalSkeleton();
  dialog.focus({preventScroll:true});
  try{
    const status=await api('/teacher/sections/'+dialog.dataset.sectionId+'/join-code');
    if(dialog.isConnected){updateClassInvitationStatus(dialog.dataset.sectionId,status);renderJoinCodeManager(dialog,status);}
  }catch(error){
    if(!dialog.isConnected)return;
    dialog.innerHTML=`${dialogHeader('Class invitation code',dialog.dataset.sectionName)}<p class="form-error" role="alert">${escapeHtml(error.message)}</p><div class="dialog-actions"><button type="button" class="button primary" onclick="loadJoinCodeManager(this.closest('.dialog'))">Try again</button></div>`;
    dialog.querySelector('.dialog-actions button').focus();
  }
}
function classActionHeader(icon,title,subtitle='',danger=false){
  return `<div class="dialog-head class-action-heading"><span class="class-action-icon${danger?' destructive':''}">${icon}</span>
    <div><h2 id="dialog-title">${escapeHtml(title)}</h2>${subtitle?`<p>${escapeHtml(subtitle)}</p>`:''}</div>
    <button type="button" class="icon-btn" aria-label="Close" onclick="closeModal()">${icons.close}</button></div>`;
}

function renderJoinCodeManager(dialog,{active,code,recoverable,revoked}){
  dialog.classList.add('class-action-dialog');
  const status=recoverable?`<div class="class-code-card"><span>Invitation code</span><code id="teacher-join-code">${escapeHtml(code)}</code><span class="class-code-active">${icons.checkCircle}Active invitation code</span></div>`:active?
    '<p class="invite-notice">This older code is active. Replace it to get a code you can copy.</p>':
    `<p class="invite-notice">${revoked?'Invitation code revoked. Create a new code to invite students.':'Create a code to invite students.'}</p>`;
  dialog.innerHTML=`${classActionHeader(icons.ticket,'Class invitation code',`${dialog.dataset.sectionName} · Life and Works of Rizal`)}
    <p class="dialog-description">Share this code with your students. New registrations require your approval.</p>
    ${status}<p class="form-error" id="join-manager-error" role="alert" tabindex="-1"></p>
    ${recoverable?`<button type="button" class="button primary full" onclick="copyJoinCode(this)">${icons.copy}Copy invitation code</button>`:''}
    <div class="class-code-actions"><button type="button" class="button ${active?'secondary':'primary'}" onclick="updateJoinCode(this,'POST')">${active?icons.replace:icons.plus}${active?'Replace code':revoked?'Generate new code':'Create code'}</button>
    ${active?`<button type="button" class="button danger-text" onclick="updateJoinCode(this,'DELETE')">${icons.revoke}Revoke code</button>`:''}</div>
    ${active?'<p class="class-code-note">The code remains valid until you replace or revoke it.</p>':''}`;
  dialog.querySelector('.icon-btn').focus({preventScroll:true});
}
async function copyJoinCode(button){
  const code=button.closest('.dialog').querySelector('#teacher-join-code')?.textContent;
  if(!code)return;
  try{await navigator.clipboard.writeText(code);showToast('Invitation code copied.');}
  catch{showToast('Copy was blocked. Select the code and copy it manually.','error');}
}
async function updateJoinCode(button,method){
  const dialog=button.closest('.dialog');
  const actor=state.user.id;
  if(button.disabled)return;
  const existing=Boolean(dialog.querySelector('.danger-text'));
  const revoke=method==='DELETE';
  if(existing&&!await confirmAction(revoke?'Revoke invitation code?':'Replace invitation code?',
    revoke?'Students will need a new code to join this class.':'The current code will stop working immediately.',
    revoke?'Revoke code':'Replace code',{danger:revoke}))return;
  if(!dialog.isConnected||button.disabled)return;
  const controls=dialog.querySelectorAll('button');
  const error=dialog.querySelector('#join-manager-error');
  error.textContent='';
  controls.forEach(control=>control.disabled=true);
  dialog.setAttribute('aria-busy','true');
  dialog.focus({preventScroll:true});
  const path='/teacher/sections/'+dialog.dataset.sectionId+'/join-code';
  try{
    const result=await api(path,{method,...(method==='POST'?{body:JSON.stringify({replace:existing})}:{})});
    if(state.user?.id===actor)updateClassInvitationStatus(dialog.dataset.sectionId,{active:!revoke,revoked:revoke});
    if(dialog.isConnected)renderJoinCodeManager(dialog,{active:!revoke,revoked:revoke,code:result.code,recoverable:Boolean(result.code)});
    showToast(method==='DELETE'?'Invitation code revoked.':'Invitation code ready.');
  }catch(failure){if(dialog.isConnected){error.textContent=failure.message;controls.forEach(control=>control.disabled=false);error.focus();}}
  finally{dialog.removeAttribute('aria-busy');}
}
function enhanceTeacherPage(){
  if(state.page!=='class'||state.teacher?.serverPaged)return;
  const toolbar=document.querySelector('.class-list-panel .list-toolbar');
  if(!toolbar)return;
  const view=state.teacher.serverPaged?classFlowLocation():null;
  const management=view?(view.section?.owned?classRosterEntry(view).data?.management:null):(ownsCurrentSection()?state.teacher:null);
  const requests=management?.pendingRequests||[];if(requests.length&&!document.querySelector('.pending-registration-panel')){const panel=document.createElement('section');panel.className='pending-registration-panel';panel.innerHTML=`<div class="pending-registration-head"><div><span class="teacher-eyebrow">Teacher approval required</span><h3>Pending student registrations</h3><p>Compare each request with your official class list before approving access.</p></div><strong>${requests.length}</strong></div><div class="pending-registration-list">${requests.map(request=>`<article><span class="avatar">${initials(request.name)}</span><div><b>${escapeHtml(request.name)}</b><small>${escapeHtml(request.email)} · Student ID ${escapeHtml(request.student_number)} · ${formatDate(request.created_at)}</small></div><div><button class="button danger-text" onclick="reviewRegistration(${request.section_id},${request.id},'rejected',this)">Reject</button><button class="button primary" onclick="reviewRegistration(${request.section_id},${request.id},'approved',this)">Approve</button></div></article>`).join('')}</div>`;toolbar.after(panel)}}
async function reviewRegistration(sectionId,requestId,decision,button){if(decision==='rejected'&&!await confirmAction('Reject registration?','Only this class request will be declined. The student account and academic records are preserved.','Reject registration',{danger:true}))return;const actions=button.closest('article').querySelectorAll('button');actions.forEach(item=>item.disabled=true);try{await api(`/teacher/sections/${sectionId}/registration-requests/${requestId}`,{method:'PATCH',body:JSON.stringify({decision})});showToast(decision==='approved'?'Student approved and enrolled.':'Registration rejected.');await loadData()}catch(e){showToast(e.message,'error');actions.forEach(item=>item.disabled=false)}}
function prepareOutlookWindow(){const popup=window.open('','_blank');if(!popup){showToast('Allow pop-ups for RizLife so Outlook can open.','error');return null}popup.document.title='Preparing Outlook invitation';popup.document.body.innerHTML='<p style="font:16px system-ui;padding:32px;color:#263238">Preparing your secure Outlook invitation…</p>';return popup}
function outlookInvitationContent(invitation){return{subject:`Invitation to join ${invitation.sectionName} in RizLife`,body:`Hello ${invitation.name},\n\nYou have been invited to join ${invitation.sectionName} in RizLife.\n\nOpen your secure invitation:\n${invitation.invitationUrl}\n\nThis one-time invitation is intended for your school account and will expire.`}}
function openOutlookInvitation(invitation,popup=null){if(!invitation?.invitationUrl){popup?.close();return showToast('The invitation link is unavailable.','error')}const{subject,body}=outlookInvitationContent(invitation),url=`https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(invitation.email)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;if(popup){popup.location.replace(url);popup.opener=null}else window.open(url,'_blank','noopener')}
function showOutlookInvitation(invitation){state.pendingOutlookInvitation=invitation;const{subject,body}=outlookInvitationContent(invitation);openModal(`${dialogHeader('Invitation ready',invitation.name)}<div class="invite-explainer"><span>${icons.submit}</span><div><b>Send from your Outlook account</b><p>If Microsoft asks you to sign in and opens your Inbox, return here and click Open Outlook.</p></div></div><label class="form-field"><span>Recipient</span><input value="${escapeHtml(invitation.email)}" readonly></label><label class="form-field"><span>Subject</span><input value="${escapeHtml(subject)}" readonly></label><label class="form-field"><span>Invitation message</span><textarea rows="8" readonly>${escapeHtml(body)}</textarea></label><div class="dialog-actions split"><button class="button secondary" onclick="copyOutlookInvitation()">Copy invitation</button><div><button class="button secondary" onclick="closeModal()">Done</button><button class="button primary" onclick="openOutlookInvitation(state.pendingOutlookInvitation)">Open Outlook</button></div></div>`,true)}
async function copyOutlookInvitation(){const invitation=state.pendingOutlookInvitation;if(!invitation)return;const{subject,body}=outlookInvitationContent(invitation);try{await navigator.clipboard.writeText(`To: ${invitation.email}\nSubject: ${subject}\n\n${body}`);showToast('Invitation copied. Paste it into a new Outlook email.')}catch{showToast('Copy was blocked. Select the invitation message and copy it manually.','error')}}
function pagination(kind,page,totalPages,total){if(totalPages<=1)return `<p class="result-count">${total} result${total===1?'':'s'}</p>`;return `<nav class="pagination" aria-label="${kind} pages"><button class="button secondary" ${page===1?'disabled':''} onclick="setPage('${kind}',${page-1})">Previous</button><span>Page ${page} of ${totalPages} · ${total} results</span><button class="button secondary" ${page===totalPages?'disabled':''} onclick="setPage('${kind}',${page+1})">Next</button></nav>`}
function setPage(kind,page){if(kind==='student'){state.studentPage=page;teacherSections()}else{state.reviewPage=page;teacherReviews()}}
function sectionStudentRows(students){if(!students.length)return emptyState('No matching students','Share the class invitation code so students can register and join.');return `<div class="section-students">${students.map(s=>`<div><button class="student-main" onclick="openStudent('${s.id}',${s.section_id||state.sectionId})"><span class="avatar">${initials(s.name)}</span><span><b>${escapeHtml(s.name)}</b><small>${s.invitationPending?`Account setup incomplete · ${escapeHtml(s.email)}`:`${escapeHtml(s.section_name||'')} · ${s.verified}/${s.taskCount??state.teacher.taskCount??0} tasks completed`}</small></span></button><div class="student-row-actions">${s.owned&&state.sectionId!=='all'?`<button class="text-button danger-link" onclick="removeStudent('${s.id}')">Remove</button>`:''}</div></div>`).join('')}</div>`}
async function resendStudentInvitation(id,button){const popup=prepareOutlookWindow();if(!popup)return;button.disabled=true;button.textContent='Preparing';try{const result=await api(`/teacher/sections/${state.sectionId}/students/${id}/invitation`,{method:'POST'});openOutlookInvitation(result,popup);showToast('A new Outlook invitation is ready.');await loadData();showOutlookInvitation(result)}catch(e){popup.close();showToast(e.message,'error');button.disabled=false;button.textContent='Prepare invitation'}}
function openSectionForm(id=null){
  const current=id?state.sections.find(s=>Number(s.id)===Number(id)):null;
  const layer=openModal(`${dialogHeader(current?'Edit class':'New class',current?'Rename class':'Create a class')}
    <form data-confirm-discard onsubmit="saveSection(event,${id||'null'})">
      <div class="form-field"><label for="section-name">Class name</label><input id="section-name" maxlength="50" required value="${escapeHtml(current?.name||'')}" data-initial-focus></div>
      <div class="form-field"><label for="section-term">Academic term <small>(optional)</small></label><input id="section-term" maxlength="100" value="${escapeHtml(current?.academic_term||'')}" placeholder="AY 2026-2027 / Term 2"></div>
      <p class="form-error" id="class-editor-error" role="alert" tabindex="-1"></p>
      <div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button class="button primary">${current?'Save changes':'Create class'}</button></div></form>`);
  layer.querySelector('.dialog').classList.add('class-editor-dialog');
}
async function saveSection(event,id) {
  event.preventDefault();
  const button=event.submitter, error=document.getElementById('class-editor-error');
  if(button.disabled)return;
  const restore=beginButtonAction(button);
  error.textContent='';
  try {
    const section=await api(id?`/teacher/sections/${id}`:'/teacher/sections',{method:id?'PATCH':'POST',body:JSON.stringify({name:document.querySelector('#section-name').value,academicTerm:document.querySelector('#section-term').value})});
    state.facultyScope='owned';
    state.academicTerm='all';
    state.sectionId=section.id;
    state.tasks=null;
    closeModal({force:true});
    showToast(id?'Class updated.':'Class created.');
    await loadData();
    appRoute.hash=state.teacher?.serverPaged?classFlowUrl({section:section.id}):'class';
  } catch(failure) {
    restore();
    error.textContent=failure.message;
    error.focus();
  }
}
function deleteClass(id){
  if (!permanentDeletionEnabled) return;
  const section=state.sections.find(item=>Number(item.id)===Number(id)&&item.owned);
  if(!section)return;
  dismissToast();
  const layer=openModal(`${classActionHeader(icons.trash,`Delete ${section.name}?`,'',true)}
    <p class="dialog-description">You can permanently delete a class without student or academic history. This removes its class settings, tasks and invitation codes.</p>
    <p class="dialog-description">For a class with students or submitted work, open Academic lifecycle to archive it.</p>
    <form onsubmit="confirmClassDeletion(event,${Number(id)})">
      <label class="form-field"><span>Type CONFIRM to continue</span><input name="confirmation" type="text" required pattern="CONFIRM" autocomplete="off" spellcheck="false" data-initial-focus oninput="this.form.querySelector('[type=submit]').disabled=this.value!=='CONFIRM'"></label>
      <p class="form-error" role="alert" tabindex="-1"></p>
      <div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button type="submit" class="button danger" disabled>Delete class</button></div>
    </form>`);
  layer.querySelector('.dialog').classList.add('class-editor-dialog','class-action-dialog');
}

async function confirmClassDeletion(event,id){
  event.preventDefault();
  const form=event.currentTarget,dialog=form.closest('.dialog'),button=event.submitter;
  const confirmation=form.elements.confirmation.value,error=form.querySelector('[role="alert"]');
  if(!button||button.disabled||confirmation!=='CONFIRM')return;
  const controls=[...dialog.querySelectorAll('button,input')];
  const restore=beginButtonAction(button,'Deleting…');
  controls.forEach(control=>control.disabled=true);
  dialog.setAttribute('aria-busy','true');
  dialog.focus({preventScroll:true});
  error.textContent='';
  try{
    await api(`/teacher/sections/${id}`,{method:'DELETE',body:JSON.stringify({confirmation})});
    state.sectionId=null;
    state.tasks=null;
    try{localStorage.removeItem('rizlife-section');}catch{}
    closeModal({force:true});
    appRoute.hash='class';
    showToast('Class deleted.');
    await loadData();
  }catch(failure){
    restore();
    controls.forEach(control=>control.disabled=false);
    dialog.removeAttribute('aria-busy');
    error.textContent=failure.message;
    error.focus();
  }
}

function openStudentForm(section=state.teacher.section){
  const input=(name,label,autocomplete,{optional=false,type='text',max=100}={})=>
    `<label class="form-field"><span>${label} ${optional?'<small>(optional)</small>':'<span class="required-mark" aria-hidden="true">*</span>'}</span>
      <input name="${name}" type="${type}" maxlength="${max}" autocomplete="${autocomplete}" ${optional?'':'required'} ${name==='firstName'?'data-initial-focus':''}></label>`;
  const layer=openModal(`${classActionHeader(icons.personAdd,'Enroll student',`Add a student to ${section.name}.`)}
    <form class="class-enroll-form" data-section="${Number(section.id)}" data-confirm-discard onsubmit="createStudent(event)">
      <div class="class-enroll-names">${input('firstName','First name','given-name')}${input('lastName','Last name','family-name')}</div>
      ${input('middleName','Middle name','additional-name',{optional:true})}
      ${input('studentNumber','Student ID','off')}
      ${input('email','School email','email',{type:'email',max:200})}
      <p class="class-code-note">Fields marked with * are required. Use an @student.apc.edu.ph email address.</p>
      <p class="form-error" id="student-enrollment-error" role="alert" tabindex="-1"></p>
      <div class="dialog-actions"><button type="button" class="button secondary" onclick="closeModal()">Cancel</button><button type="submit" class="button primary">${icons.personAdd}Enroll student</button></div>
    </form>`);
  layer.querySelector('.dialog').classList.add('class-editor-dialog','class-action-dialog');
}

async function createStudent(event) {
  event.preventDefault();
  const form=event.currentTarget,button=event.submitter,error=form.querySelector('#student-enrollment-error');
  if(!button||button.disabled)return;
  const fields=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()]));
  error.textContent='';
  const invalidName=['firstName','middleName','lastName'].find(key=>fields[key]&&!/^(?=.*\p{L})[\p{L}\p{M} .’'ʼ\p{Pd}]+$/u.test(fields[key].normalize('NFC').replace(/\s+/gu,' ')));
  const invalid=invalidName||(!fields.firstName?'firstName':!fields.lastName?'lastName':!fields.studentNumber?'studentNumber':
    !/^[^\s@]+@student\.apc\.edu\.ph$/i.test(fields.email)?'email':null);
  [...form.querySelectorAll('input')].forEach(field=>field.removeAttribute('aria-invalid'));
  if(invalid){
    const field=form.elements[invalid];
    field.setAttribute('aria-invalid','true');
    error.textContent=invalid==='email'?'Use the student’s official @student.apc.edu.ph email address.':
      `Enter a valid ${({firstName:'first name',middleName:'middle name',lastName:'last name',studentNumber:'student ID'})[invalid]}.`;
    field.focus();
    return;
  }
  const restore=beginButtonAction(button,'Enrolling…');
  const dialog=form.closest('.dialog');
  dialog.setAttribute('aria-busy','true');
  try {
    const result=await api(`/teacher/sections/${form.dataset.section}/students`,{method:'POST',body:JSON.stringify(fields)});
    closeModal({force:true});
    showToast(result.invitationPrepared?'Student enrolled. Invitation ready to send.':'Student enrolled.');
    await loadData();
    if(result.invitationPrepared)showOutlookInvitation(result);
  } catch(failure) {
    restore();
    dialog.removeAttribute('aria-busy');
    error.textContent=failure.message;
    error.focus();
  }
}
async function removeStudent(id,rosterName){const name=rosterName||state.teacher.students.find(student=>student.id===id)?.name||'this student';if(!await confirmAction(`Remove ${name}?`,`This removes their enrollment in ${state.teacher.section.name}. Their account stays active.`,'Remove student',{danger:true}))return;try{await api(`/teacher/sections/${state.sectionId}/students/${id}`,{method:'DELETE'});showToast('Student removed from the class.');await loadData();}catch(e){showToast(e.message,'error')}}
async function openStudent(id,sectionId=state.sectionId){const layer=openModal(modalSkeleton(),true);try{const result=await api(`/teacher/students/${id}?sectionId=${sectionId}`),c=counts(result.quests);layer.querySelector('.dialog').innerHTML=`${dialogHeader('Student progress',result.student.name)}<section class="compact-metrics"><div><strong>${c.verified}</strong><span>Completed</span></div><div><strong>${c.submitted}</strong><span>For review</span></div><div><strong>${c.rejected}</strong><span>Revision</span></div><div><strong>${c.pending}</strong><span>Not submitted</span></div></section>${result.quests.length?`<div class="student-quest-list">${result.quests.map(q=>`<div><b>${escapeHtml(q.title)}</b>${statusPill(q.submission?.status||'pending')}</div>`).join('')}</div>`:emptyState('No tasks assigned','Create and publish tasks from the Tasks page.')}`}catch(e){closeModal();showToast(e.message,'error')}}

function assistantAnswerHtml(text){
  const inline=value=>escapeHtml(value).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>');
  const blocks=[],lines=String(text).trim().split(/\r?\n/);
  let list=null;
  const flush=()=>{if(list){blocks.push(`<${list.kind}>${list.items.join('')}</${list.kind}>`);list=null;}};
  for(const line of lines){
    const item=line.match(/^\s*([-*•]|\d+[.)])\s+(.+)$/);
    if(item){
      const kind=/^\d/.test(item[1])?'ol':'ul';
      if(list?.kind!==kind){flush();list={kind,items:[]};}
      list.items.push(`<li>${inline(item[2])}</li>`);
    }else{
      flush();
      if(line.trim())blocks.push(`<p>${inline(line.replace(/^#{1,6}\s+/,''))}</p>`);
    }
  }
  flush();
  return blocks.join('');
}

function assistantMessageHtml(message,previous){
  const assistant=message.role==='assistant',grouped=previous?.role===message.role;
  const cards=assistant&&Array.isArray(message.cards)?message.cards.slice(0,4).map(assistantCard).join(''):'';
  return `<div class="assistant-message ${assistant?'assistant':'user'}${grouped?' grouped':''}${cards?' assistant-structured':''}">
    <div>${grouped?'':`<span>${assistant?'Ask Rizal':'You'}</span>`}
    <div class="assistant-bubble">${assistant?assistantAnswerHtml(message.text):`<p class="preserve-lines">${escapeHtml(message.text)}</p>`}</div>${cards}</div></div>`;
}

function assistantSectionLink(section,page='class'){
  if(!Number.isSafeInteger(section?.id)||section.id<1)return '';
  return classFlowUrl({page,scope:section.owned===true?'owned':'shared',section:section.id,faculty:section.owned===true?null:section.facultyId});
}

function assistantExpandable(items,render,label='results'){
  const first=items.slice(0,5).map(render).join('');
  if(items.length<=5)return first;
  return first+`<details class="assistant-expand"><summary><span class="assistant-expand-more">Show ${items.length-5} more ${label}</span><span class="assistant-expand-less">Show less</span></summary>${items.slice(5).map(render).join('')}</details>`;
}

function assistantAcademicRows(rows){
  return rows.map(row=>`<li><span>${escapeHtml(row.name||'')}</span><strong>${escapeHtml(row.status||'')}</strong></li>`).join('');
}

function assistantAcademicRoster(card){
  const item=card.kind==='student_activities'?'activities':'students';
  const rows=Array.isArray(card.rows)?card.rows:[];
  const shown=card.expanded?rows:rows.slice(0,5);
  const more=card.total>5||rows.length>5;
  return `<ol class="assistant-roster">${assistantAcademicRows(shown)}</ol>
    ${more?`<div class="assistant-roster-controls">
      ${card.expanded&&card.nextPage?`<button type="button" class="button secondary" onclick="loadAssistantRoster(this)">Show more ${item}</button>`:''}
      <button type="button" class="button secondary" aria-expanded="${Boolean(card.expanded)}" onclick="toggleAssistantRoster(this)">${card.expanded?'Show less':card.total<=25?`View all ${card.total} ${item} (+${card.total-5} more)`:`Show more ${item}`}</button>
    </div>`:''}
    <small role="status" class="assistant-roster-count">Showing ${shown.length} of ${card.total} ${item}</small>`;
}

let assistantRosterSequence=0;
function assistantRosterEntry(button){
  const panel=button.closest('.assistant-academic-roster');
  const card=state.assistantMessages.flatMap(message=>message.cards||[]).find(item=>item.viewId===panel?.dataset.roster&&['academic_students','student_activities'].includes(item.kind));
  return {panel,card};
}

function toggleAssistantRoster(button){
  const {panel,card}=assistantRosterEntry(button);
  if(!card||card.loading)return;
  if(!card.expanded&&card.rows.length<=5&&card.nextPage){void loadAssistantRoster(button);return;}
  card.expanded=!card.expanded;
  panel.innerHTML=assistantAcademicRoster(card);
  panel.querySelector('[aria-expanded]')?.focus({preventScroll:true});
}

async function loadAssistantRoster(button){
  const {panel,card}=assistantRosterEntry(button);
  if(!card?.nextPage||card.loading||state.assistantSending||state.user?.role!=='teacher')return;
  const messages=state.assistantMessages;
  card.loading=true;
  button.disabled=true;
  const count=panel.querySelector('.assistant-roster-count');
  count.textContent=card.kind==='student_activities'?'Loading activities…':'Loading students…';
  try{
    const result=await api('/assistant',{method:'POST',signal:AbortSignal.timeout(15_000),body:JSON.stringify({resultPage:card.nextPage})});
    if(messages!==state.assistantMessages)return;
    if(!Array.isArray(result.rows)||!Number.isSafeInteger(result.total))throw new Error('Could not read the student list.');
    card.rows.push(...result.rows);
    card.total=result.total;
    card.nextPage=result.nextPage;
    card.expanded=true;
    if(panel.isConnected){
      panel.innerHTML=assistantAcademicRoster(card);
      panel.querySelector('button')?.focus({preventScroll:true});
    }
  }catch(error){
    if(panel.isConnected)count.textContent=error.message||'Could not load more students. Try again.';
  }finally{
    card.loading=false;
    button.disabled=false;
  }
}

function chooseAssistantOption(button){
  if(state.assistantSending||button.disabled||button.dataset.context!==state.assistantContext)return;
  void sendAssistantText(button.textContent.trim(),null,Number(button.dataset.choice));
}

function chooseAssistantStudentFollowUp(button){
  if(state.assistantSending||button.disabled||button.dataset.context!==state.assistantContext)return;
  void sendAssistantText(button.textContent.trim(),null,null,button.dataset.studentView);
}

function assistantCard(card){
  const text=value=>escapeHtml(typeof value==='string'?value:'');
  const count=value=>Number.isSafeInteger(value)&&value>=0?formatCount(value):'—';
  const list=(value,size)=>Array.isArray(value)?value.filter(item=>item&&typeof item==='object').slice(0,size):[];
  const link=(section,page,label)=>{
    const href=assistantSectionLink(section,page);
    return href?`<a class="assistant-card-link" onclick="toggleAssistant(false,{restoreFocus:false})" href="${escapeHtml(href)}">${label}</a>`:'';
  };
  const box=(heading,body,source)=>`<section class="assistant-card" aria-label="${text(heading)}"><h3>${text(heading)}</h3>${body}<small class="assistant-source">${text(source)}</small></section>`;
  const classes=(items,page='class')=>assistantExpandable(list(items,8),section=>`<ul><li>${link(section,page,text(section.name))}<span>${text(section.facultyName)}</span></li></ul>`,'classes');
  switch(card?.kind){
    case 'choices': return `<div class="assistant-choices" role="group" aria-label="Choose ${text(card.entity)}">${assistantExpandable(list(card.options,16),option=>
      `<button type="button" class="button secondary" data-choice="${Number.isSafeInteger(option.id)?option.id:''}" data-context="${text(card.context)}" onclick="chooseAssistantOption(this)" ${state.assistantSending||card.context!==state.assistantContext?'disabled':''}><span>${text(option.label)}</span>${option.detail?` <small>${text(option.detail)}</small>`:''}</button>`,'options')}</div>`;
    case 'student_profile': {
      const student=card.student||{}, stats=card.stats||{};
      const sectionLinks=list(card.sections,24);
      const links=sectionLinks.map(section=>{
        if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(student.id||'')||!assistantSectionLink(section))return '';
        const href=classFlowUrl({page:'reviews',scope:section.owned?'owned':'shared',section:section.id,faculty:section.owned?null:section.facultyId,student:student.id});
        return `<a class="assistant-card-link" onclick="toggleAssistant(false,{restoreFocus:false})" href="${escapeHtml(href)}">View student profile${sectionLinks.length>1?` · ${text(section.name)}`:''}</a>`;
      }).join('');
      const followUps=card.context?`<div class="assistant-choices" role="group" aria-label="Student follow-ups">${[
        ['missing','Show missing activities'],['progress','Summarize academic progress'],['pending','Show pending submissions'],
      ].map(([view,label])=>`<button type="button" class="button secondary" data-student-view="${view}" data-context="${text(card.context)}"
        onclick="chooseAssistantStudentFollowUp(this)" ${state.assistantSending||card.context!==state.assistantContext?'disabled':''}>${label}</button>`).join('')}</div>`:'';
      return box(student.name,`<dl class="assistant-profile-fields"><div><dt>Student ID</dt><dd>${text(student.number||'Not recorded')}</dd></div>
        <div><dt>School email</dt><dd>${text(student.email||'Unavailable')}</dd></div>
        <div><dt>Sections</dt><dd>${text((card.sections||[]).map(section=>section.name).join(', '))}</dd></div>
        <div><dt>Enrollment</dt><dd>Active</dd></div></dl>
        <dl class="assistant-academic-stats assistant-profile-stats"><div><dt>Verified</dt><dd>${count(stats.completed)}/${count(card.total)}</dd></div>
        <div><dt>Pending review</dt><dd>${count(stats.pending)}</dd></div><div><dt>Not submitted</dt><dd>${count(stats.missing)}</dd></div>
        <div><dt>Returned</dt><dd>${count(stats.returned)}</dd></div></dl>${links}${followUps}`,'Active enrollment and published activities');
    }
    case 'student_activities': {
      if(!card.viewId)card.viewId=String(++assistantRosterSequence);
      return box(card.title,`<div class="assistant-academic-roster" data-roster="${card.viewId}">${assistantAcademicRoster(card)}</div>`,'Published activities and latest submissions');
    }
    case 'academic_students': {
      if(!card.viewId)card.viewId=String(++assistantRosterSequence);
      const progress=Number.isSafeInteger(card.submitted)&&Number.isSafeInteger(card.enrolled)&&card.enrolled>0
        ?`<progress max="${card.enrolled}" value="${card.submitted}" aria-label="Students who submitted"></progress><small>${count(card.submitted)} of ${count(card.enrolled)} students have submitted</small>`:'';
      return box(card.title,`<p>${text(card.section?.name)} · ${text(card.status)}</p><dl class="assistant-academic-stats"><div><dt>Enrolled students</dt><dd>${count(card.enrolled)}</dd></div><div><dt>${text(card.status)}</dt><dd>${count(card.total)}</dd></div></dl>${progress}<div class="assistant-academic-roster" data-roster="${card.viewId}">${assistantAcademicRoster(card)}</div>${link(card.section,'tasks','Open class tasks')}`,'Active enrollment and latest submission records');
    }
    case 'activity_comparison': return box('Compare activities',`<ul>${list(card.rows,3).map(row=>`<li><span>${text(row.title)} <small>${text(row.status)}</small></span><strong>${count(row.count)}/${count(card.enrolled)} (${Math.round(100*row.count/card.enrolled)}%)</strong></li>`).join('')}</ul>`,'Active enrollment and latest submission records');
    case 'missing_ranking': return box('Missing submissions by class',assistantExpandable(list(card.rows,24),row=>`<ul><li>${link(row.section,'class',text(row.section?.name))}<strong>${count(row.missing)} missing</strong></li></ul>`,'classes'),'Active enrollment and published activities');
    case 'invitations': return list(card.rows,8).filter(row=>row.kind==='invitation').map(assistantCard).join('');
    case 'invitation': {
      if(card.section?.owned!==true||!assistantSectionLink(card.section))return '';
      const code=card.status==='Active'&&typeof card.code==='string'&&/^RZ-[A-F0-9]{6}-[A-F0-9]{6}$/.test(card.code)?card.code:'';
      return box(card.section.name,`<p>${text(card.section.facultyName)} <span class="assistant-code-status">${text(card.status)}</span></p>
        ${code?`<code>${code}</code><button class="button secondary" type="button" data-section="${card.section.id}" data-section-name="${text(card.section.name)}" onclick="copyAssistantCode(this)">${icons.copy}Copy code</button><span class="assistant-copy-status" role="status"></span>`:''}${link(card.section,'class','Open class settings')}`,'Class invitation records');
    }
    case 'classes': return box('Classes',classes(card.sections),'Class directory');
    case 'summary':
    case 'comparison': return box(card.kind==='comparison'?'Compare classes':'Class progress',`<div class="assistant-summary-grid">${list(card.rows,8).map(row=>`<article><h4>${text(row.section?.name)}</h4><p>${text(row.section?.facultyName)}</p>
      <dl><div><dt>Enrolled</dt><dd>${count(row.students)}</dd></div><div><dt>Completed</dt><dd>${count(row.completed)}</dd></div>
      ${Number.isSafeInteger(row.notStarted)?`<div><dt>No submissions yet</dt><dd>${count(row.notStarted)}</dd></div>`:''}<div><dt>Pending reviews</dt><dd>${count(row.pending)}</dd></div><div><dt>Approved</dt><dd>${count(row.approved)}</dd></div><div><dt>Quest progress</dt><dd>${Number.isFinite(row.progress)?`${count(row.progress)}%`:'—'}</dd></div></dl>${Number.isSafeInteger(row.progress)?`<progress max="100" value="${Math.max(0,Math.min(100,row.progress))}" aria-label="${text(row.section?.name)} verified quest assignments">${count(row.progress)}%</progress>`:''}${link(row.section,'class','Open class')}</article>`).join('')}</div>`,'Active enrollments; progress counts published quest assignments. Review totals include unpublished quests.');
    case 'reviews': return box('Review workload',`<p>${count(card.pending)} pending · ${count(card.approved)} approved</p>
      ${list(card.classes,5).length?`<ul>${list(card.classes,5).map(row=>`<li>${link(row.section,'reviews',text(row.section?.name))}<strong>${count(row.pending)} pending</strong></li>`).join('')}</ul>`:''}
      ${assistantExpandable(list(card.rows,8),row=>`<ul><li><span>${text(row.title)} <small>${text(row.section?.name)}</small></span><strong>${count(row.pending)} pending</strong></li></ul>`,'activities')}${card.moreActivities?'<p>Showing the first eight activities.</p>':''}`,'Latest submissions');
    case 'students': return box(card.heading,`<p>${text(card.section?.name)}</p>${assistantExpandable(list(card.students,10),student=>`<ul><li><span>${text(student.name)}</span><strong>${count(student.approved)}/${count(card.questCount)} verified</strong>${Number.isSafeInteger(student.missing)?`<small>${count(student.missing)} missing · ${count(student.pending)} pending review · ${count(student.returned)} returned</small>`:''}</li></ul>`,'students')}${link(card.section,'class','Open class roster')}`,'Active enrollments and published quests');
    case 'student_groups': return box(card.heading,assistantExpandable(list(card.rows,10),row=>`<ul><li><span>${text(row.name)}</span><strong>${count(row.approved)}/${count(row.questCount)} verified</strong><small>${count(row.missing)} missing · ${count(row.pending)} pending review · ${count(row.returned)} returned</small>${link(row.section,'class',text(row.section?.name))}</li></ul>`,'enrollments'),'Active class enrollments and published quests; students may appear in more than one class');
    case 'quest_progress': return box('Quest completion',`<ul>${list(card.rows,10).map(row=>`<li><span>${text(row.title)} <small>${text(row.section?.name)}</small></span><strong>${count(row.approved)}/${count(row.students)} verified</strong>${Number.isSafeInteger(row.progress)?`<progress max="100" value="${Math.max(0,Math.min(100,row.progress))}" aria-label="${text(row.title)} completion">${count(row.progress)}%</progress><small>${count(row.progress)}% complete</small>`:'<small>No active enrollments</small>'}${link(row.section,'tasks','Open quests')}</li>`).join('')}</ul>`,'Published quests and latest verified submissions');
    case 'tasks': return box('Published quests',assistantExpandable(list(card.rows,10),row=>`<ul><li><span>${count(row.slot)}. ${text(row.title)}</span>${link(row.section,'tasks',text(row.section?.name))}</li></ul>`,'quests'),'Published class quests');
    case 'shortcut': {
      const destinations={class:['#class?scope=owned','Open Classes'],shared:['#class?scope=shared','Open Shared classes'],reviews:['#reviews?scope=owned','Open Reviews'],tasks:['#tasks','Open Tasks']};
      if(!Object.hasOwn(destinations,card.destination))return '';
      const [url,label]=destinations[card.destination];
      return `<a class="assistant-card-link" onclick="toggleAssistant(false,{restoreFocus:false})" href="${url}">${label}</a>`;
    }
    default:return '';
  }
}

async function copyAssistantCode(button){
  if(state.user?.role!=='teacher'||button.disabled)return;
  const status=button.parentElement.querySelector('.assistant-copy-status'),code=button.parentElement.querySelector('code');
  const classId=Number(button.dataset.section),sectionName=button.dataset.sectionName,messages=state.assistantMessages;
  const refreshCards=(value,label)=>{
    for(const message of messages)for(const card of message.cards||[]){
      const invitations=card.kind==='invitations'?card.rows:[card];
      for(const entry of invitations||[]){
        if(entry.kind==='invitation'&&entry.section.id===classId&&entry.section.name===sectionName){entry.code=value;entry.status=label;}
      }
    }
  };
  button.disabled=true;
  try{
    const current=await api(`/teacher/sections/${classId}/join-code`);
    if(messages!==state.assistantMessages)return;
    if(!sectionName||Number(current.section?.id)!==classId||current.section.name!==sectionName){
      refreshCards(null,'Code unavailable');code.textContent='Code unavailable';status.textContent='The class no longer matches this card. Request a new code.';return;
    }
    if(!current.active||!/^RZ-[A-F0-9]{6}-[A-F0-9]{6}$/.test(current.code||'')){
      refreshCards(null,current.revoked?'Revoked':'Code unavailable');
      code.textContent='Code unavailable';status.textContent='This code is no longer active or available.';return;
    }
    refreshCards(current.code,'Active');
    code.textContent=current.code;
    await navigator.clipboard.writeText(current.code);
    status.textContent='Current code copied.';
  }catch(error){
    if(error.status===403||error.status===404){refreshCards(null,'Code unavailable');code.textContent='Code unavailable';}
    status.textContent='Could not copy the current code. Check Class Settings.';
  }finally{button.disabled=false;}
}

function assistantPage(){
  if(state.page==='leaderboard'&&typeof hallLocation==='function'){
    const view=hallLocation();
    return {sectionId:view.section?Number(view.section):null,scope:view.scope==='shared'?'shared':'owned',facultyId:view.faculty,rankingScope:view.scope};
  }
  const view=classFlowLocation();
  return {sectionId:view.section?.id||null,scope:view.global?'all':view.scope,facultyId:view.faculty,studentId:view.student};
}

function assistantSuggestions(){
  if(state.page==='leaderboard')return [['How rankings work','How does the Hall of Scholars leaderboard score quests?'],['Section standings','Who is leading the leaderboard in this class?']];
  const view=classFlowLocation();
  if(state.page==='reviews')return [['Summarize pending reviews',view.section?'Summarize pending reviews for this class.':'Summarize pending reviews in this scope.'],['Find activities needing review',view.section?'Which activities in this class have the most pending submissions?':'Which activities have the most pending submissions in this scope?']];
  if(view.section)return [
    ...(view.section.owned?[['Show invitation code','Show the invitation code for this class.']]:[]),
    ['Summarize this class','Summarize this class.'],['Who hasn’t started?',"Which students haven't started their published quests in this class?"],
    ['Show pending submissions','Show pending submissions for this class.']
  ];
  return [['Summarize my classes','Summarize my classes.'],['Show pending reviews','Show my pending reviews.'],['Which class has the most reviews pending?','Which of my classes has the most pending reviews?'],['List published quests','What quests are currently published in my classes?']];
}

function assistantConversation(typing){
  const messages=state.assistantMessages;
  if(messages.length===1&&!typing)return `<div class="assistant-welcome">
    <h3>How can I help?</h3><p>${escapeHtml(messages[0].text)}</p>
    <div class="assistant-suggestions" aria-label="Suggested questions">${assistantSuggestions().map(([label,question])=>
      `<button type="button" class="button secondary" data-question="${escapeHtml(question)}" onclick="sendAssistantText(this.dataset.question)">${escapeHtml(label)}</button>`).join('')}</div></div>`;
  return messages.map((message,index)=>assistantMessageHtml(message,messages[index-1])).join('')+
    (typing?`<div class="assistant-status" role="status"><span class="assistant-typing" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>Rizal is preparing a response…</span></div>`:'');
}
const assistantCompactQuery=matchMedia('(max-width: 1199px)');
assistantCompactQuery.addEventListener?.('change',syncAssistantPresentation);

function assistantWidget(student) {
  if(student||state.user?.role!=='teacher')return '';
  if (!state.assistantMessages.length) state.assistantMessages=[{role:'assistant',text:'Ask me about class progress, navigating RizLife, or reviewing submissions.'}];
  return `<section class="assistant-panel ${state.assistantOpen?'open':''}" id="rizal-assistant" aria-labelledby="assistant-title" tabindex="-1" onkeydown="assistantKeydown(event)" ${state.assistantOpen?'':'hidden'}>
    <header class="assistant-head"><div class="assistant-identity"><span class="assistant-head-avatar"><img src="assets/rizal-assistant.webp" alt=""></span><div><h2 id="assistant-title">Ask Rizal</h2><p>Faculty assistant</p></div></div>
    <div class="assistant-header-actions"><button class="icon-btn" type="button" onclick="resetAssistantConversation()" aria-label="Start a new conversation" title="New conversation" ${state.assistantSending?'disabled':''}>${icons.plus}</button><button class="icon-btn" type="button" onclick="toggleAssistant(false)" aria-label="Minimize Ask Rizal" title="Minimize">${icons.minimize}</button>
    <button class="icon-btn assistant-close" type="button" onclick="toggleAssistant(false)" aria-label="Close Ask Rizal" title="Close">${icons.close}</button></div></header>
    <div class="assistant-messages" role="log" aria-label="Conversation" tabindex="0">${assistantConversation(state.assistantSending)}</div>
    <div class="assistant-feedback"><p class="assistant-error form-error" role="alert">${escapeHtml(state.assistantFailure?.message||'')}</p><button type="button" class="text-button assistant-retry" onclick="retryAssistant()" ${state.assistantFailure?.retryable?'':'hidden'}>Retry message</button></div>
    <form class="assistant-compose" onsubmit="sendAssistant(event)"><label for="assistant-input" class="sr-only">Ask Rizal a question</label>
    <textarea id="assistant-input" rows="1" maxlength="500" placeholder="Ask about your classes" oninput="syncAssistantComposer()" onkeydown="assistantComposerKeydown(event)" ${state.assistantSending?'readonly':''}></textarea>
    <button class="button primary" type="submit" aria-label="Send message" title="Send message" disabled>${icons.send}</button></form>
  </section><button type="button" class="assistant-launcher ${state.assistantOpen?'open':''}" onclick="toggleAssistant()" aria-label="Open Ask Rizal" title="Ask Rizal · Faculty assistant" aria-controls="rizal-assistant" aria-expanded="${state.assistantOpen}">
    <span class="assistant-launcher-avatar"><img src="assets/rizal-assistant.webp" alt=""></span><span class="assistant-launcher-label">Ask Rizal</span><span class="assistant-launcher-icon">${icons.chat}</span></button>`;
}

function syncOverlayViewport() {
  const viewport=globalThis.visualViewport,style=document.documentElement?.style;
  if(!style)return;
  if(viewport?.scale===1&&(state.assistantOpen||document.getElementById('modal'))){
    style.setProperty('--visible-height',`${viewport.height}px`);
    style.setProperty('--visible-top',`${viewport.offsetTop}px`);
  }else{
    style.removeProperty('--visible-height');
    style.removeProperty('--visible-top');
  }
}

function watchOverlayViewport(){
  const viewport=globalThis.visualViewport;
  if(!viewport)return;
  const listen=state.assistantOpen||document.getElementById('modal')?'addEventListener':'removeEventListener';
  for(const event of ['resize','scroll'])viewport[listen](event,syncOverlayViewport);
  syncOverlayViewport();
}

function syncAssistantPresentation() {
  const panel=document.getElementById('rizal-assistant');
  if(!panel)return;
  const modal=state.assistantOpen&&assistantCompactQuery.matches;
  panel.setAttribute('role',modal?'dialog':'region');
  if(modal)panel.setAttribute('aria-modal','true');
  else panel.removeAttribute('aria-modal');
  document.querySelectorAll('.teacher-shell :is(.sidebar,.workspace-header,.content,.skip-link)').forEach(element=>element.inert=modal);
}

function toggleAssistant(force,{restoreFocus=true}={}) {
  if(state.user?.role!=='teacher')return;
  state.assistantOpen=typeof force==='boolean'?force:!state.assistantOpen;
  const panel=document.querySelector('.assistant-panel'), launcher=document.querySelector('.assistant-launcher');
  if(!panel || !launcher)return;
  panel.hidden=!state.assistantOpen;
  panel.classList.toggle('open',state.assistantOpen);
  launcher.classList.toggle('open',state.assistantOpen);
  launcher.setAttribute('aria-expanded',String(state.assistantOpen));
  syncAssistantPresentation();
  watchOverlayViewport();
  if (state.assistantOpen) {
    if(state.assistantMessages.length===1)renderAssistantMessages(false);
    requestAnimationFrame(()=>{
      if(!state.assistantOpen)return;
      const messages=panel.querySelector('.assistant-messages');
      messages.scrollTop=messages.scrollHeight;
      panel.querySelector('.assistant-close').focus({preventScroll:true});
    });
  } else {
    if(restoreFocus)launcher.focus({preventScroll:true});
  }
}

function assistantKeydown(event) {
  if(event.key==='Escape'){
    event.preventDefault();
    toggleAssistant(false);
  }else if(assistantCompactQuery.matches)trapFocus(event,event.currentTarget);
}

function sendAssistant(event) {
  event.preventDefault();
  if(state.user?.role!=='teacher'||state.assistantSending)return;
  const input=document.querySelector('#assistant-input'), text=input?.value.trim();
  if(!text)return;
  input.value='';
  syncAssistantComposer();
  void sendAssistantText(text);
}

function assistantComposerKeydown(event){
  if(event.key!=='Enter'||event.shiftKey||event.isComposing||!matchMedia('(pointer:fine)').matches)return;
  event.preventDefault();
  if(!event.repeat&&!state.assistantSending&&event.currentTarget.value.trim())event.currentTarget.form.requestSubmit();
}

function syncAssistantComposer(){
  const input=document.getElementById('assistant-input');
  if(!input)return;
  input.style.height='auto';
  input.style.height=`${Math.min(116,input.scrollHeight+2)}px`;
  input.form.querySelector('[type="submit"]').disabled=state.assistantSending||!input.value.trim();
}

function showAssistantFeedback(failure){
  state.assistantFailure=failure;
  const error=document.querySelector('.assistant-error'),retry=document.querySelector('.assistant-retry');
  if(error)error.textContent=failure?.message||'';
  if(retry)retry.hidden=!failure?.retryable;
}

function retryAssistant(){
  const failure=state.assistantFailure;
  if(failure?.retryable)void sendAssistantText(failure.text,failure);
}

function resetAssistantConversation(){
  if(state.assistantSending||state.user?.role!=='teacher')return;
  state.assistantContext=null;
  state.assistantMessages=[{role:'assistant',text:'Ask me about class progress, navigating RizLife, or reviewing submissions.'}];
  showAssistantFeedback(null);
  renderAssistantMessages(false,true);
  document.getElementById('assistant-input')?.focus();
}

async function sendAssistantText(text,retry=null,choice=null,studentFollowUp=null) {
  text=text.trim();
  if(!text||state.assistantSending||state.user?.role!=='teacher')return;
  const userId=state.user.id,messages=state.assistantMessages,page=retry?.page||assistantPage(),context=retry?.context??state.assistantContext;
  const current=()=>state.user?.id===userId&&state.user?.role==='teacher'&&state.assistantMessages===messages;
  showAssistantFeedback(null);
  state.assistantSending=true;
  if(!retry)messages.push({role:'user',text});
  const suggestionFocused=document.activeElement?.closest('.assistant-suggestions');
  renderAssistantMessages(true,true);
  if(suggestionFocused)document.querySelector('.assistant-messages')?.focus({preventScroll:true});
  setAssistantControlsDisabled(true);
  try {
    const selected=retry?.choice??choice;
    const followUp=retry?.studentFollowUp??studentFollowUp;
    const result=await api('/assistant',{method:'POST',signal:AbortSignal.timeout(28_000),body:JSON.stringify({question:text,context,page,...(selected!==null?{choice:selected}:{}),...(followUp?{studentFollowUp:followUp}:{})})});
    if(current()){
      if(typeof result.answer!=='string'||!result.answer.trim())throw new Error('Ask Rizal returned an unreadable reply. Please try again.');
      state.assistantContext=typeof result.context==='string'?result.context:null;
      const cards=Array.isArray(result.cards)?result.cards.map(card=>card.kind==='choices'||(card.kind==='student_profile'&&result.cards.length===1)
        ?{...card,context:state.assistantContext}:card):[];
      messages.push({role:'assistant',text:result.answer,cards});
    }
  } catch(error) {
    if(current())showAssistantFeedback({text,page,context,choice:retry?.choice??choice,studentFollowUp:retry?.studentFollowUp??studentFollowUp,message:error.message||'Could not send your question. Try again.',retryable:!error.status||error.status===409||error.status===429||error.status>=500});
  } finally {
    if(current()){
      state.assistantSending=false;
      renderAssistantMessages(false);
      setAssistantControlsDisabled(false);
      if(state.assistantOpen&&!document.querySelector('#modal')&&document.activeElement===document.body)document.querySelector('#assistant-input')?.focus({preventScroll:true});
    }
  }
}

function setAssistantControlsDisabled(disabled) {
  const input=document.getElementById('assistant-input');
  if(input)input.readOnly=disabled;
  const reset=document.querySelector('[aria-label="Start a new conversation"]');
  if(reset)reset.disabled=disabled;
  syncAssistantComposer();
}

function renderAssistantMessages(typing,forceScroll=false) {
  const container=document.querySelector('.assistant-messages');
  if(!container)return;
  const previous=container.scrollTop;
  const stickToBottom=forceScroll||container.scrollHeight-container.clientHeight-previous<48;
  container.innerHTML=assistantConversation(typing);
  if(stickToBottom)container.scrollTo({top:container.scrollHeight,behavior:forceScroll||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  else container.scrollTop=previous;
}

function progressCelebration(percent){if(percent>=100)return ['Outstanding work!','Every class quest is verified.','complete'];if(percent>=75)return ['Almost there!','The class is close to the finish line.','active'];if(percent>=50)return ['Strong progress!','More than half the journey is complete.','active'];if(percent>=25)return ['Good job!','The class is building real momentum.','active'];if(percent>0)return ['Great start!','Every verified quest moves the class forward.','active'];return ['Ready to begin','The first verified quest will start the celebration.','idle']}
function enhanceTeacherProgress(){const progress=app.querySelector('.teacher-brief .brief-progress');if(!progress||progress.querySelector('.progress-cheer'))return;const percent=Math.max(0,Math.min(100,Number.parseInt(progress.querySelector('strong')?.textContent,10)||0)),[title,note,band]=progressCelebration(percent),cheer=document.createElement('div');cheer.className='progress-cheer';cheer.innerHTML='<span aria-hidden="true">✦</span><div><b></b><small></small></div>';cheer.querySelector('b').textContent=title;cheer.querySelector('small').textContent=note;progress.append(cheer);progress.closest('.teacher-brief')?.setAttribute('data-progress-band',band)}
function enhanceProgressMoments(){enhanceTeacherProgress()}
const progressObserver=new MutationObserver(enhanceProgressMoments);progressObserver.observe(app,{childList:true,subtree:true});

function microsoftSetupNotice(title, description, actions) {
  authLayout(`<section class="auth-card microsoft-setup"><span class="auth-label dark">Student account</span><h1 class="auth-title" id="auth-title" tabindex="-1">${title}</h1><p class="form-intro">${description}</p>${actions}</section>`, true);
  document.querySelector('#auth-title').focus({preventScroll:true});
}

async function leaveMicrosoftSetup(button) {
  button.disabled = true;
  try {
    await api('/logout', {method:'POST', signal:AbortSignal.timeout(15000)});
    location.replace('/');
  } catch {
    button.disabled = false;
    document.querySelector('#student-setup-error').textContent = 'Could not sign out. Please try again.';
  }
}

const setupExit = `<p id="student-setup-error" class="form-error" role="alert"></p><p class="auth-switch"><button class="auth-link" type="button" onclick="leaveMicrosoftSetup(this)">Sign out</button></p>`;

async function studentSetup(result) {
  try {
    const account = result || await api('/auth/microsoft/setup');
    if (account.status === 'ready') return location.replace('/');
    if (account.status === 'pending') return microsoftSetupNotice('Waiting for teacher approval', 'Your school email is verified. You can access your class once your teacher approves your enrollment.', `<button class="button secondary full" type="button" onclick="studentSetup()">Check approval status</button>${setupExit}`);
    if (account.status === 'rejected') return microsoftSetupNotice('Registration was not approved', 'Ask your teacher to review your enrollment details.', setupExit);

    const field = (name, label, value, attributes) => `<div class="form-field"><label for="setup-${name}">${label}</label><input id="setup-${name}" name="${name}" value="${escapeHtml(String(value || '').slice(0, 200))}" ${attributes}></div>`;
    authLayout(`<form class="auth-card microsoft-setup" onsubmit="submitMicrosoftSetup(event)"><span class="auth-label dark">Student account setup</span><h1 class="auth-title" id="auth-title" tabindex="-1">Complete your student profile.</h1><p class="form-intro">Enter your details as they appear on your APC student record.</p>
      <div class="microsoft-name-fields">${field('firstName','First name',account.firstName,'autocomplete="given-name" maxlength="100" required')}${field('lastName','Last name',account.lastName,'autocomplete="family-name" maxlength="100" required')}</div>
      ${field('middleName','Middle name (optional)',account.middleName,'autocomplete="additional-name" maxlength="100"')}
      ${field('studentNumber','Student ID','','maxlength="100" required')}
      ${field('email','Verified APC email',account.email,'type="email" readonly')}
      ${account.needsCode ? field('code','Class invitation code','','maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" required') : ''}
      <button class="button primary full" type="submit">${account.needsCode ? 'Request teacher approval' : 'Save and continue'}</button>${setupExit}</form>`, true);
    document.querySelector('#auth-title').focus({preventScroll:true});
  } catch (error) {
    if (error.status === 401) return location.replace('/?microsoft=expired');
    microsoftSetupNotice('Student setup is unavailable', escapeHtml(error.message), `<button class="button secondary full" type="button" onclick="studentSetup()">Try again</button>${setupExit}`);
  }
}

async function submitMicrosoftSetup(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  const error = form.querySelector('#student-setup-error');
  const {firstName,middleName,lastName,studentNumber,code} = Object.fromEntries(new FormData(form));
  submit.disabled = true;
  form.setAttribute('aria-busy', 'true');
  error.textContent = '';
  try {
    const data = await api('/auth/microsoft/setup', {method:'POST', signal:AbortSignal.timeout(25000), body:JSON.stringify({firstName,middleName,lastName,studentNumber,code})});
    await studentSetup(data);
  } catch (failure) {
    if (failure.status === 401) return location.replace('/?microsoft=expired');
    error.textContent = failure.message;
  } finally {
    submit.disabled = false;
    form.removeAttribute('aria-busy');
  }
}

async function loadAuthOptions() {
  const options = await api('/auth/options', {}, false);
  applyAuthOptions(options);
}

function applyAuthOptions(options) {
  authPortal = ['student', 'faculty'].includes(options.portal) ? options.portal : 'combined';
  microsoftStudentSignIn = options.microsoftStudentSignIn === true;
  permanentDeletionEnabled = options.permanentDeletionEnabled === true;
}

async function start() {
  const query = new URLSearchParams(location.search);
  const confirmationUrl = query.get('confirmation_url');
  const hash = new URLSearchParams(appRoute.hash.slice(1));
  const invitePath = location.pathname === '/accept-invite';
  const createAccountPath = location.pathname === '/create-account';
  if (createAccountPath || location.pathname === '/student-setup' || query.has('microsoft') || invitePath || confirmationUrl || hash.get('type') === 'invite') {
    try { await loadAuthOptions(); }
    catch (error) { return errorScreen(error.message); }
    if (authPortal === 'faculty') {
      history.replaceState(null, '', '/');
      return loginPage();
    }
  }
  if (createAccountPath) return registrationPage();
  if (location.pathname === '/student-setup') {
    return studentSetup();
  }
  if (query.has('microsoft')) {
    history.replaceState(null, '', '/');
    return loginPage(microsoftSignInMessages[query.get('microsoft')] || microsoftSignInMessages.failed);
  }
  if (invitePath || confirmationUrl || hash.get('type') === 'invite') {
    if (microsoftStudentSignIn) {
      history.replaceState(null, '', '/accept-invite');
      return microsoftSetupNotice('Join your class', 'Sign in with your official APC Microsoft account to access your enrollment.', microsoftSignInButton());
    }
    if (confirmationUrl) return invitationLandingPage(confirmationUrl);
    if (hash.get('type') === 'invite' && hash.get('access_token') && hash.get('refresh_token')) return acceptInvitation(hash);
    if (invitePath) return errorScreen('This invitation link is incomplete, invalid, or has expired. Open the latest invitation sent by your teacher.');
  }
  try {
    const initialRead = globalThis.rizlifeSessionProbe;
    delete globalThis.rizlifeSessionProbe;
    const session = await api('/me',{},true,initialRead);
    applyAuthOptions(session);
    state.user = session.user;
    await loadData();
  } catch (error) {
    if (error.status === 409) return location.replace('/student-setup');
    if (error.status !== 401) return errorScreen(error.message);
    if(typeof error.microsoftStudentSignIn==='boolean')applyAuthOptions(error);
    else {
      try { await loadAuthOptions(); }
      catch (failure) { return errorScreen(failure.message); }
    }
    loginPage();
  }
}
start();
