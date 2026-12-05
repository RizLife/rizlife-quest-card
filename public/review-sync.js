// Poll a small authorized revision cursor; download workspace metadata only when
// a verification actually changes. Existing full refresh handles roster/quest edits.
let reviewRevisionInFlight=false;
async function refreshReviewRevision(){
  if(typeof state==='undefined')return;
  if(reviewRevisionInFlight||!state.user||document.hidden||document.querySelector('#modal, #profile-crop-layer'))return;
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
setInterval(refreshReviewRevision,5000);
