// Vercel requests are short lived, so active workspaces check their authenticated
// API data while visible. Local tabs receive a change signal immediately.
const liveChannel = 'BroadcastChannel' in window ? new BroadcastChannel('rizlife-changes') : null;
let liveInFlight = false;
let livePromise;
let livePendingRender = false;
let liveMutationEpoch = 0;
let liveLastRender = Date.now();
let liveMessageTimer = null;

function liveFingerprint(value) {
  return JSON.stringify(value, (key, item) => {
    if (typeof item === 'string' && ['avatarUrl', 'evidence_url'].includes(key)) return item.split('?')[0];
    return item;
  });
}

function publishLiveChange(kind = 'change') {
  liveMutationEpoch++;
  livePendingRender = false;
  const message = { kind, userId: state.user?.id, at: Date.now() };
  liveChannel?.postMessage(message);
  try { localStorage.setItem('rizlife-live-change', JSON.stringify(message)); } catch {}
}

function canRenderLive() {
  if (document.querySelector('#modal, #profile-crop-layer')) return false;
  const active = document.activeElement;
  return !active?.matches('input, textarea, select, [contenteditable="true"]');
}

function flushLiveRender() {
  if (typeof state === 'undefined') return;
  if (!livePendingRender || !state.user || !canRenderLive()) return;
  livePendingRender = false;
  liveLastRender = Date.now();
  const scroll = window.scrollY;
  route();
  window.scrollTo(0, scroll);
}

function refreshLiveData(options){
  if(livePromise)return livePromise;
  livePromise=refreshLiveDataNow(options).finally(()=>{livePromise=null;});
  return livePromise;
}
async function refreshLiveDataNow({metadataOnly=false}={}) {
  if (typeof state === 'undefined') return;
  if (liveInFlight || !state.user || globalThis.isAdministrationRoute?.() || document.hidden || document.querySelector('#modal, #profile-crop-layer')) return;
  if(state.user.role==='teacher'&&state.page==='leaderboard'){
    const workspace=new URLSearchParams(location.search).get('workspace');
    if(workspace==='rewards')return;
    if(workspace==='certificates'){window.refreshCertificateScreen?.();return;}
  }
  liveInFlight = true;
  const epoch = liveMutationEpoch;
  const userId = state.user.id;
  const facultyScopeKey=JSON.stringify([state.sectionId,state.facultyScope,state.academicTerm,state.assignedFacultyId]);
  try {
    let nextUser, nextStudent, nextClasses, nextSections, nextTeacher, nextTasks;
    if (state.user.role === 'student') {
      const results = await Promise.all([api('/me'), api('/student/classes')]);
      nextUser = results[0].user;
      nextClasses = results[1];
      const signature=data=>JSON.stringify((data?.classes||[]).map(c=>[c.id,c.questRevision||0,c.questCount,c.myProgress?.verified]));
      // Review-cursor changes request a full refresh. The periodic fallback only
      // reloads long instructions/evidence when class/quest/progress metadata changes.
      nextStudent=!metadataOnly||!state.student||signature(nextClasses)!==signature(state.studentClasses)?await api('/student/card'):state.student;
    } else {
      const results = await Promise.all([api('/me'), api('/teacher/sections')]);
      nextUser = results[0].user;
      nextSections = results[1].sections;
      let sectionId = state.sectionId;
      if (sectionId !== 'all' && !nextSections.some(section => Number(section.id) === Number(sectionId))) {
        sectionId = nextSections.length > 1 ? 'all' : nextSections[0]?.id || null;
      }
      const oldTerm=state.academicTerm||'all';
      let nextTerm=oldTerm==='all'||nextSections.some(section=>(section.academic_term||'')===(oldTerm==='__unassigned'?'':oldTerm))?oldTerm:'all';
      const selected=nextSections.find(section=>String(section.id)===String(sectionId));
      if(selected&&((state.facultyScope==='owned'&&!selected.owned)||(state.facultyScope==='shared'&&selected.owned)||(nextTerm!=='all'&&(selected.academic_term||'')!==(nextTerm==='__unassigned'?'':nextTerm))))sectionId='all';
      let nextFaculty=state.assignedFacultyId||'all',nextScope=state.facultyScope;
      if(state.teacher?.serverPaged&&typeof teachingSelection==='function') {
        const selection=teachingSelection(nextSections,state);
        sectionId=selection.sectionId;nextTerm=selection.academicTerm;nextFaculty=selection.assignedFacultyId;nextScope=selection.facultyScope;
      }
      const scopeQuery=state.teacher?.serverPaged?`&access=${encodeURIComponent(nextScope||'owned')}&term=${encodeURIComponent(nextTerm)}&facultyId=${encodeURIComponent(nextFaculty)}`:'';
      nextTeacher = sectionId||state.teacher?.serverPaged ? await api(`/teacher/dashboard?sectionId=${sectionId||'all'}${scopeQuery}`) : { students:[], queue:[], recent:[], taskCount:0, section:null, sections:[] };
      if (state.page === 'tasks' && sectionId && sectionId !== 'all') nextTasks = await api(`/teacher/quests?sectionId=${sectionId}`);
      nextSections = { sections:nextSections, sectionId, academicTerm:nextTerm,assignedFacultyId:nextFaculty,facultyScope:nextScope };
    }
    if (epoch !== liveMutationEpoch || !state.user || state.user.id !== userId) return;
    if(nextUser.role==='teacher'&&facultyScopeKey!==JSON.stringify([state.sectionId,state.facultyScope,state.academicTerm,state.assignedFacultyId]))return;
    if(nextUser.role==='student'&&state.user.frameId!==undefined){
      nextUser.frameId=state.user.frameId;
      nextUser.frameArtwork=state.user.frameArtwork;
    }
    const questChanges=nextUser.role==='student'&&liveFingerprint(state.student)!==liveFingerprint(nextStudent);
    const oldData = state.user.role === 'student'
      ? [state.user, state.student, state.studentClasses]
      : [state.user, state.sections, state.sectionId, state.teacher, state.page === 'tasks' ? state.tasks : null];
    const newData = nextUser.role === 'student'
      ? [nextUser, nextStudent, nextClasses]
      : [nextUser, nextSections.sections, nextSections.sectionId, nextTeacher, state.page === 'tasks' ? nextTasks : null];
    const changed = liveFingerprint(oldData) !== liveFingerprint(newData);
    if(changed&&nextTeacher?.serverPaged&&typeof invalidateFacultyPages==='function')invalidateFacultyPages();
    state.user = nextUser;
    if (nextUser.role === 'student') {
      state.student = nextStudent;
      state.studentClasses = nextClasses;
      if(nextStudent.awardPending)void window.claimScholarNotices?.(userId);
      else if(questChanges&&nextStudent.awardPending===undefined)void window.loadScholarRewards?.({refresh:true,notify:true}).catch(()=>{});
    } else {
      state.sections = nextSections.sections;
      state.sectionId = nextSections.sectionId;
      if(nextTeacher.serverPaged){state.academicTerm=nextSections.academicTerm;state.assignedFacultyId=nextSections.assignedFacultyId;state.facultyScope=nextSections.facultyScope;}
      state.teacher = nextTeacher;
      if (nextTasks) state.tasks = nextTasks;
      else state.tasks = null;
    }
    if(typeof refreshEnrollmentWorkspace==='function')refreshEnrollmentWorkspace();
    if (changed || Date.now() - liveLastRender > 30 * 60 * 1000) {
      livePendingRender = true;
      flushLiveRender();
    }
  } catch (error) {
    // Keep the last working view during transient network failures. The next
    // interval or focus event retries; auth failures are handled by api().
    if (navigator.onLine && state.user) console.warn('Live update retry:', error.message);
  } finally {
    liveInFlight = false;
  }
}

function onLiveMessage(message) {
  if (typeof state === 'undefined') return;
  if (!message || !state.user) return;
  if (message.kind === 'logout') { if (message.userId === state.user.id) signOut(false); return; }
  if(typeof refreshLeaderboard==='function')refreshLeaderboard();
  clearTimeout(liveMessageTimer);
  liveMessageTimer = setTimeout(refreshLiveData, 300);
}

liveChannel?.addEventListener('message', event => onLiveMessage(event.data));
window.addEventListener('storage', event => {
  if (!liveChannel && event.key === 'rizlife-live-change' && event.newValue) {
    try { onLiveMessage(JSON.parse(event.newValue)); } catch {}
  }
});
document.addEventListener('focusout', () => setTimeout(flushLiveRender, 0));
