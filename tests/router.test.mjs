import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
function router(path='/',hash=''){
 const location={pathname:path,search:'',hash};
 const history={replaceState(_state,_title,path){if(path){const url=new URL(path,'https://rizlife.test');Object.assign(location,{pathname:url.pathname,search:url.search,hash:url.hash});}},pushState(...args){history.replaceState(...args);}};
 const c=vm.createContext({location,history,URLSearchParams,URL,Event:class{},window:{addEventListener(){},dispatchEvent(){}},document:{querySelectorAll:()=>[],addEventListener(){},documentElement:{}},MutationObserver:class{observe(){}}});
 vm.runInContext(readFileSync(new URL('../public/router.js',import.meta.url),'utf8'),c);return {c,location};
}
test('clean routes round-trip scope, class and student and preserve query filters',()=>{
 const {c,location}=router();
 for(const hash of ['#overview','#tasks','#class?scope=owned&section=12','#reviews?scope=owned&section=12&student=abc','#class?scope=shared&faculty=def&section=13','#reviews?scope=owned&search=all','#leaderboard?scope=overall&section=13&page=2']){
  c.value=hash;vm.runInContext('appRoute.hash=value',c);assert.equal(location.hash,'');assert.equal(vm.runInContext('routePath(appRoute.hash)',c),vm.runInContext('routePath(value)',c));
 }
});
test('legacy view links upgrade while invitation tokens remain available for session exchange',()=>{
 const legacy=router('/','#class?scope=owned&section=1');assert.equal(legacy.location.pathname,'/classes/my-classes/1');assert.equal(legacy.location.hash,'');
 const invite=router('/','#access_token=secret&type=invite');assert.equal(vm.runInContext('appRoute.hash',invite.c),'#access_token=secret&type=invite');
});
test('Vercel declares refresh rewrites for every clean view without replacing API routes',()=>{
 const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
 for(const view of ['overview','tasks','reviews','classes','quests','submissions','leaderboard'])assert.ok(config.rewrites.some(r=>r.source===`/${view}/:path*`&&r.destination==='/index.html'));
 assert.ok(config.rewrites.some(r=>r.source==='/api/:path*'&&r.destination==='/api'));
 assert.ok(config.rewrites.some(r=>r.source==='/create-account'&&r.destination==='/index.html'));
});
