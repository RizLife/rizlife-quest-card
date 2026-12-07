// Poll a small authorized revision cursor; download workspace metadata only when
// a verification actually changes. Existing full refresh handles roster/quest edits.
let reviewRevisionInFlight=false;
async function refreshReviewRevision(){
  if(typeof state==='undefined')return;
  if(reviewRevisionInFlight||!state.user||globalThis.isAdministrationRoute?.()||document.hidden||document.querySelector('#modal, #profile-crop-layer'))return;
  if(state.user.role==='teacher'&&state.page==='leaderboard'&&['certificates','rewards'].includes(new URLSearchParams(location.search).get('workspace')))return;
  reviewRevisionInFlight=true;
  const userId=state.user.id;
  try{
    const {revision}=await api('/review-revision');
    if(!state.user||state.user.id!==userId)return;
    const workspace=state.user.role==='student'?state.student:state.teacher;
    if(Number(revision)!==Number(workspace?.reviewRevision||0)){
      if(typeof refreshLeaderboard==='function')refreshLeaderboard();
      await refreshLiveData();
    }
  }catch(error){if(state.user&&navigator.onLine)console.warn('Review updates will retry:',error.message)}
  finally{reviewRevisionInFlight=false}
}
// One coordinator owns background refresh. All timings are milliseconds.
// Review changes remain timely; roster/configuration reads use a slower fallback.
let liveLastInteraction=Date.now(),liveLastRevision=Date.now(),liveLastMetadata=Date.now();
let liveWakeTimer;
function liveRefreshDelays(now=Date.now()){
  const idle=now-liveLastInteraction>120000;
  return {revision:idle?60000:10000,metadata:idle?180000:60000};
}
function tickLiveUpdates(){
  if(typeof state==='undefined'||!state.user||globalThis.isAdministrationRoute?.()||document.hidden||!navigator.onLine)return;
  const now=Date.now(),delays=liveRefreshDelays(now);
  if(now-liveLastMetadata>=delays.metadata){
    liveLastMetadata=now;liveLastRevision=now;
    if(typeof refreshLeaderboard==='function')refreshLeaderboard();
    void refreshLiveData({metadataOnly:true});
  }else if(now-liveLastRevision>=delays.revision){liveLastRevision=now;void refreshReviewRevision();}
}
function wakeLiveUpdates(){
  if(document.hidden)return;
  liveLastInteraction=Date.now();
  clearTimeout(liveWakeTimer);
  liveWakeTimer=setTimeout(()=>{
    if(Date.now()-liveLastMetadata<1000)return;
    liveLastMetadata=Date.now();liveLastRevision=Date.now();
    if(typeof refreshLeaderboard==='function')refreshLeaderboard();
    void refreshLiveData();
  },300);
}
if(typeof window!=='undefined'){
  for(const name of ['pointerdown','keydown','touchstart'])document.addEventListener(name,()=>{liveLastInteraction=Date.now();},{passive:true});
  document.addEventListener('visibilitychange',wakeLiveUpdates);
  window.addEventListener('focus',wakeLiveUpdates);
  window.addEventListener('online',wakeLiveUpdates);
}
setInterval(tickLiveUpdates,1000);
