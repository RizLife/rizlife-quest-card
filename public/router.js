// Keep the existing view dispatch while exposing bookmarkable History API URLs.
function routePath(hash){
 const [name,query='']=hash.replace(/^#/,'').split('?'),p=new URLSearchParams(query);
 const module=name==='class'?'classes':name||'overview';
 let path='/'+module;
 if(['classes','tasks','reviews'].includes(module)&&p.has('scope')){
  path+='/'+(p.get('scope')==='shared'?'shared-classes':'my-classes');
  if(p.get('faculty')){path+='/'+encodeURIComponent(p.get('faculty'));p.delete('faculty');}
  if(p.get('section')){path+='/'+encodeURIComponent(p.get('section'));p.delete('section');}
  if(p.get('student')){path+='/student/'+encodeURIComponent(p.get('student'));p.delete('student');}
  p.delete('scope');
 }
 return path+(p.size?'?'+p:'');
}
function routeHash(){
 if(location.hash&&!/^#(?:overview|class|tasks|reviews|quests|submissions|leaderboard)(?:\?|$)/.test(location.hash))return location.hash;
 const bits=location.pathname.split('/').filter(Boolean).map(decodeURIComponent),module=bits.shift()||'overview';
 const p=new URLSearchParams(location.search);let name=module==='classes'?'class':module;
 if(['my-classes','shared-classes'].includes(bits[0])){
  const shared=bits.shift()==='shared-classes';p.set('scope',shared?'shared':'owned');
  if(shared&&bits[0]&&bits[0]!=='student')p.set('faculty',bits.shift());
  if(bits[0]&&bits[0]!=='student')p.set('section',bits.shift());
  if(bits.shift()==='student'&&bits[0])p.set('student',bits[0]);
 }
 return '#'+name+(p.size?'?'+p:'');
}
const appRoute={get hash(){return routeHash();},set hash(value){history.pushState(null,'',routePath(value));window.dispatchEvent(new Event('hashchange'));},replace(value){history.replaceState(null,'',routePath(value));window.dispatchEvent(new Event('hashchange'));}};
function upgradeRouteLinks(root=document){for(const a of root.querySelectorAll('a[href^="#"]')){const href=a.getAttribute('href');if(/^#(?:overview|class|tasks|reviews|quests|submissions|leaderboard)(?:\?|$)/.test(href)){a.dataset.appRoute=href;a.setAttribute('href',routePath(href));}}}
document.addEventListener('click',event=>{const a=event.target.closest('a[data-app-route]');if(!a||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();appRoute.hash=a.dataset.appRoute;});
window.addEventListener('popstate',()=>window.dispatchEvent(new Event('hashchange')));
window.addEventListener('hashchange',()=>{if(/^#(?:overview|class|tasks|reviews|quests|submissions|leaderboard)(?:\?|$)/.test(location.hash)){history.replaceState(null,'',routePath(location.hash));}upgradeRouteLinks();});
if(/^#(?:overview|class|tasks|reviews|quests|submissions|leaderboard)(?:\?|$)/.test(location.hash))history.replaceState(null,'',routePath(location.hash));
new MutationObserver(()=>upgradeRouteLinks()).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
