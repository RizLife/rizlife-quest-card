const staffAdminViews = {
  overview: ['Institutional Overview', 'home', 'Monitor RizLife across academic sections.'],
  faculty: ['Faculty', 'people', 'View faculty accounts and their current status.'],
  students: ['Students', 'people', 'View registered student accounts and their current status.'],
  classes: ['Classes', 'tasks', 'View institutional classes and their academic lifecycle.'],
  terms: ['Academic Terms', 'clock', 'View configured terms and assigned sections.'],
  storage: ['Storage & Retention', 'tasks', 'Review storage usage, retention settings, and cleanup activity.'],
  audit: ['Audit Logs', 'review', 'Review recorded lifecycle, enrollment, and rewards events.'],
};
const staffAdminShield = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 2.9 7.9 7 10 4.1-2.1 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>';
let staffAdminRequest;
let staffAdminExpiry;
let staffAdminCheck;
let staffAdminValidUntil = 0;
let staffAdminSuspended = false;

function preferredStaffWorkspace() {
  return state.user?.staffAdministration ? readPreference(`rizlife-workspace:${state.user.id}`) : null;
}

function rememberStaffWorkspace(workspace) {
  if (!state.user?.staffAdministration) return;
  try { localStorage.setItem(`rizlife-workspace:${state.user.id}`, workspace); } catch {}
}

function staffWorkspaceSwitcher(administration) {
  const link = (href, label, icon, active) => `<a href="${href}" class="staff-workspace-link"
    aria-label="${label} workspace" title="${label} workspace"${active ? ' aria-current="true"' : ''}>
    ${icon}<span>${label}</span>${active ? `<span class="staff-workspace-check" aria-hidden="true">${icons.check}</span>` : ''}</a>`;
  // Crossing the workspace boundary uses normal same-origin navigation. It
  // discards the previous page and its requests without clearing the session.
  return `<div class="staff-workspace-switcher" role="group" aria-label="Choose workspace">
    <span>Workspace</span>${link('/overview','Faculty',icons.home,!administration)}
    ${link('/admin','Administration',staffAdminShield,administration)}</div>`;
}

function staffAdminView() {
  const path = location.pathname.replace(/\/$/, '');
  return path === '/admin' ? 'overview' : path.slice('/admin/'.length);
}

function staffAdministrationNavigation() {
  const active = staffAdminView();
  return `<nav aria-label="Administration workspace">${Object.entries(staffAdminViews).map(([view,[title, icon]]) =>
    `<a href="${staffAdminHref(view)}" data-admin-route class="nav-link${active===view?' active':''}"
      title="${title}"${active===view?' aria-current="page"':''}>${icons[icon]}<span>${view==='overview'?'Overview':title}</span></a>`
  ).join('')}</nav>`;
}

function staffAdminHref(view, page=1) {
  return `/admin${view === 'overview' ? '' : '/'+view}${page>1?'?page='+page:''}`;
}

function staffAdminHeader(view) {
  const [title,,description] = staffAdminViews[view] || ['Page unavailable'];
  return `<header class="teacher-page-header"><div><span class="staff-admin-label">Administration</span>
    <h1 tabindex="-1">${title}</h1>${description?`<p>${description}</p>`:''}</div></header>`;
}

function staffAdminPaint(view, content) {
  shell(`<div class="teacher-page staff-admin-page">${staffAdminHeader(view)}${content}</div>`);
}

function staffAdminMetric(label, value, icon) {
  const display = typeof value === 'number' ? formatCount(value) : value ?? 'Unavailable';
  return `<article class="teacher-metric"><span class="teacher-metric-icon" aria-hidden="true">${icons[icon]}</span>
    <div><span>${label}</span><strong>${escapeHtml(display)}</strong></div></article>`;
}

function staffAdminBytes(amount) {
  if (!Number.isFinite(amount)) return 'Unavailable';
  return amount >= 1_000_000 ? `${(amount/1_000_000).toLocaleString(undefined,{maximumFractionDigits:1})} MB`
    : amount >= 1000 ? `${Math.round(amount/1000)} KB` : `${amount} B`;
}

function staffAdminSummary(view,data) {
  if(view === 'overview') {
    const metrics = [['Registered students',data.students,'people'],['Active faculty',data.faculty,'people'],
      ['Active sections',data.activeSections,'tasks'],['Archived sections',data.archivedSections,'tasks']];
    return `<div class="teacher-metrics">${metrics.map(metric=>staffAdminMetric(...metric)).join('')}</div>
      <section class="scholar-panel"><h2>Academic activity</h2><dl class="staff-admin-facts">
        <div><dt>Pending enrollment requests</dt><dd>${data.pendingRequests ?? 'Unavailable'}</dd></div>
        <div><dt>Verified quest completions</dt><dd>${data.verifiedQuests ?? 'Unavailable'}</dd></div>
        <div><dt>Certificate issuances</dt><dd>${data.issuedCertificates ?? 'Unavailable'}</dd></div>
      </dl><p class="staff-admin-note">Verified completions count the latest attempt per enrolled student and quest.</p></section>`;
  }
  const {storage, policy, cleanup} = data;
  const days = value => value == null ? 'Unset' : `${value} days`;
  const start = {term_end:'Term end',grace_end:'Grace period end',archive:'Section archive'};
  return `<div class="teacher-metrics staff-storage-metrics">
    ${staffAdminMetric('Recorded file size',storage ? staffAdminBytes(storage.bytes) : null,'tasks')}
    ${staffAdminMetric('Storage objects',storage?.objects,'tasks')}</div>
    <p class="staff-admin-note">Storage usage is estimated from object metadata.${storage?.unknownSizes ? ` ${formatCount(storage.unknownSizes)} objects lack a recorded size.` : ''}</p>
    <div class="staff-admin-panels"><section class="scholar-panel"><h2>Evidence retention</h2>${policy?`<dl class="staff-admin-facts">
      <div><dt>Database policy</dt><dd>${policy.enabled?'Active':'Disabled'}</dd></div>
      <div><dt>Retention starts</dt><dd>${start[policy.startsAt] || 'Unset'}</dd></div>
      <div><dt>Evidence</dt><dd>${days(policy.evidenceDays)}</dd></div>
      <div><dt>Orphans</dt><dd>${days(policy.orphanDays)}</dd></div></dl>`:'<p>Policy data is unavailable.</p>'}</section>
    <section class="scholar-panel"><h2>Cleanup activity</h2>${cleanup?`<dl class="staff-admin-facts">
      <div><dt>Queued objects</dt><dd>${formatCount(cleanup.queued)}</dd></div>
      <div><dt>Unresolved dispatches</dt><dd>${formatCount(cleanup.unresolved)}</dd></div>
      <div><dt>Removed objects</dt><dd>${formatCount(cleanup.removed)}</dd></div></dl>`:'<p>Cleanup records are unavailable.</p>'}</section></div>`;
}

function staffAdminTable(view, data) {
  const columns = {
    faculty:[['name','Name'],['status','Status']],
    students:[['name','Name'],['status','Status']],
    classes:[['name','Class'],['faculty','Faculty'],['term','Term'],['status','Lifecycle']],
    terms:[['name','Term'],['endsAt','Ends'],['sections','Sections']],
    audit:[['at','Date and time'],['area','Area'],['action','Event']],
  }[view];
  if(data.available===false) return emptyState('Data unavailable','The required reporting data is unavailable.');
  const cell = (row,key) => {
    const value = row[key];
    if (value == null || value==='') return '—';
    if (key==='endsAt'||key==='at') return formatDate(value);
    if (key==='action'||key==='status') return String(value).replaceAll('_',' ').replace(/^./, first=>first.toUpperCase());
    return String(value);
  };
  const pagination = (data.page>1||data.hasMore) ? `<nav class="pagination" aria-label="Page navigation">
    ${data.page>1?`<a class="button secondary" data-admin-route href="${staffAdminHref(view,data.page-1)}">Previous</a>`:''}
    <span>Page ${data.page}</span>
    ${data.hasMore?`<a class="button secondary" data-admin-route href="${staffAdminHref(view,data.page+1)}">Next</a>`:''}</nav>` : '';
  return `<section class="scholar-panel">${data.rows.length ? `<div class="staff-admin-table-scroll" tabindex="0" role="region" aria-label="${staffAdminViews[view][0]} table">
    <table class="staff-admin-table"><thead><tr>${columns.map(([,label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${data.rows.map(row=>`<tr>${columns.map(([key])=>`<td>${escapeHtml(cell(row,key))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    :emptyState('No records on this page','There is nothing to display here yet.')}${pagination}</section>`;
}

function cancelStaffAdministrationRead() {
  staffAdminRequest?.abort();
  staffAdminRequest = null;
  clearTimeout(staffAdminExpiry);
  clearTimeout(staffAdminCheck);
  staffAdminValidUntil = 0;
}

function leaveStaffAdministration() {
  cancelStaffAdministrationRead();
  state.inAdministration = false;
}

function endStaffAdministrationAccess(userId) {
  delete state.user.staffAdministration;
  try { localStorage.removeItem(`rizlife-workspace:${userId}`); } catch {}
  leaveStaffAdministration();
  showAdministrationDenied();
}

function expireStaffAdministration() {
  const view = staffAdminView();
  cancelStaffAdministrationRead();
  staffAdminPaint(view,'<section class="scholar-panel" role="status"><p>Administration access could not be confirmed. Refresh to try again.</p><button class="button secondary" onclick="renderStaffAdministration({focus:true})">Refresh</button></section>');
}

function scheduleStaffAdministrationCheck(started, controller, current, userId) {
  clearTimeout(staffAdminExpiry);
  const deadline = started + 60000;
  staffAdminValidUntil = deadline;
  staffAdminExpiry = setTimeout(expireStaffAdministration,deadline-Date.now());
  staffAdminCheck = setTimeout(async()=>{
    const checkedAt = Date.now();
    if (!current() || document.hidden || checkedAt >= deadline) return;
    try {
      const permission = await api('/admin/session',{
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(deadline-checkedAt)]), cache:'no-store',
      });
      if (current() && Date.now() < deadline && permission.authorized === true) {
        scheduleStaffAdministrationCheck(checkedAt,controller,current,userId);
      }
    } catch(error) {
      if (current() && [403,404].includes(error.status)) endStaffAdministrationAccess(userId);
      // An unavailable check cannot extend the original display deadline.
    }
  },Math.max(0,deadline-Date.now()-5000));
}

async function renderStaffAdministration({focus=false}={}) {
  if (!state.user?.staffAdministration || !isAdministrationRoute()) return;
  state.inAdministration = true;
  staffAdminSuspended = false;
  const view = staffAdminView();
  cancelStaffAdministrationRead();
  if (!Object.hasOwn(staffAdminViews,view)) {
    staffAdminPaint(view,emptyState('Page unavailable','Choose a destination in the Administration navigation.'));
    return;
  }
  const userId = state.user.id;
  const controller = new AbortController();
  staffAdminRequest = controller;
  const current = () => staffAdminRequest===controller && !controller.signal.aborted
    && state.user?.id===userId && isAdministrationRoute();
  const page = new URLSearchParams(location.search).get('page') || '1';
  staffAdminPaint(view, contentSkeleton('Loading Administration'));
  const started = Date.now();
  try {
    const data = await api(`/admin/${view}?page=${encodeURIComponent(page)}`,{
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)]), cache:'no-store',
    });
    if (!current() || document.hidden) return;
    if (Date.now()-started >= 60000) return expireStaffAdministration();
    rememberStaffWorkspace('administration');
    staffAdminPaint(view,['overview','storage'].includes(view)?staffAdminSummary(view,data):staffAdminTable(view,data));
    if (focus) app.querySelector('h1')?.focus({preventScroll:true});
    scheduleStaffAdministrationCheck(started,controller,current,userId);
  } catch(error) {
    if (!current()) return;
    if ([403,404].includes(error.status)) return endStaffAdministrationAccess(userId);
    staffAdminPaint(view,`<section class="scholar-panel" role="alert"><p>${escapeHtml(error.message)}</p>
      <button class="button secondary" onclick="renderStaffAdministration({focus:true})">Try again</button></section>`);
  }
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[data-admin-route]');
  if (!link || event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  closeMobileNav();
  history.pushState(null,'',link.href);
  void renderStaffAdministration({focus:true});
});

function suspendStaffAdministration() {
  if (!state.inAdministration || !isAdministrationRoute()) return;
  cancelStaffAdministrationRead();
  staffAdminSuspended = true;
  // Scrub sensitive rows without rebuilding navigation or changing focus.
  const content = app.querySelector('#workspace-content');
  if (content) content.replaceChildren();
}

function resumeStaffAdministration() {
  if (document.hidden || !state.inAdministration) return;
  if (staffAdminSuspended) void renderStaffAdministration();
  else if (staffAdminValidUntil && Date.now() >= staffAdminValidUntil) expireStaffAdministration();
}

document.addEventListener('visibilitychange',()=>document.hidden?suspendStaffAdministration():resumeStaffAdministration());
window.addEventListener('pagehide',suspendStaffAdministration);
window.addEventListener('pageshow',resumeStaffAdministration);
window.addEventListener('focus',resumeStaffAdministration);
