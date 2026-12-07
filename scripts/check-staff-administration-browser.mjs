// Run with the synthetic loopback server in scripts/preview-workspace.mjs.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const origin=`http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT||8876}`;
const output='.openai/staff-administration/screenshots';
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const time='2026-12-01T16:00:00Z';
await mkdir(output,{recursive:true});

async function fixture({access=true,role='teacher',width=1440}={}) {
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  const errors=[], requests=[];
  let sessionStatus=200;
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(new URL(request.url()).pathname);});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if (url.origin!==origin) return route.abort();
    if (url.pathname==='/api/me') return route.fulfill({json:{
      portal:role==='teacher'?'faculty':'student', user:{id:'fixture-account',name:'Alexandra Maria Dela Cruz Villanueva',
        email:'staff@example.test',role,...(access&&role==='teacher'&&{staffAdministration:true})},
    }});
    if (/^\/admin(?:\/|$)/.test(url.pathname)) return route.fulfill({status:access?200:403,contentType:'text/html',body:html});
    if (url.pathname.startsWith('/api/admin/')) {
      if (!access||role!=='teacher') return route.fulfill({status:403,json:{error:'Administration access is required.'}});
      const view=url.pathname.split('/').at(-1), pageNumber=Number(url.searchParams.get('page')||1);
      if(view==='session')return route.fulfill({status:sessionStatus,json:sessionStatus===200?{authorized:true}:{error:'Unavailable'}});
      const directory={
        faculty:[{name:'Fixture lecturer',status:'Active'}],
        students:[{name:`Fixture learner page ${pageNumber}`,status:'Active'}],
        classes:[{name:'Fixture section',faculty:'Fixture lecturer',term:'Term 1',status:'archived'}],
        terms:[{name:'Term 1',endsAt:time,sections:2}],
        audit:[{area:'Lifecycle',action:'archive',at:time}],
      };
      if(view==='overview')return route.fulfill({json:{students:230,faculty:12,activeSections:15,archivedSections:0,
        pendingRequests:3,verifiedQuests:19,issuedCertificates:null}});
      if(view==='storage')return route.fulfill({json:{storage:{bytes:183200,objects:3,unknownSizes:1},
        policy:{enabled:false},cleanup:{queued:0,removed:0,unresolved:0}}});
      return route.fulfill({json:{rows:directory[view],page:pageNumber,hasMore:view==='students'&&pageNumber===1}});
    }
    return route.continue();
  });
  return {page,errors,requests,revoke(){access=false;},interrupt(){sessionStatus=503;}};
}

try {
  const {page,errors,requests,revoke}=await fixture();
  await page.goto(origin+'/overview');
  await page.getByRole('heading',{name:'Faculty Overview',exact:false}).waitFor();
  await page.screenshot({path:`${output}/faculty-desktop.png`});
  const switcher=page.getByRole('group',{name:'Choose workspace'});
  const adminLink=switcher.getByRole('link',{name:'Administration workspace'});
  await adminLink.focus();
  await page.keyboard.press('Enter');
  await page.getByText('230',{exact:true}).waitFor();
  assert.equal(await switcher.getByRole('link',{name:'Administration workspace'}).getAttribute('aria-current'),'true');
  assert.equal(await page.getByRole('navigation',{name:'Administration workspace'}).getByText('Classes').count(),1);
  assert.equal(await page.getByText('Unavailable',{exact:true}).count(),1);
  await page.screenshot({path:`${output}/overview-desktop.png`});
  const nav=page.getByRole('navigation',{name:'Administration workspace'});
  await nav.getByRole('link',{name:'Students',exact:true}).click();
  await page.getByText('Fixture learner page 1').waitFor();
  await page.getByRole('link',{name:'Next'}).click();
  await page.getByText('Fixture learner page 2').waitFor();
  await page.goBack();
  await page.getByText('Fixture learner page 1').waitFor();
  for(const [link,marker] of [['Faculty','Fixture lecturer'],['Classes','Fixture section'],
    ['Academic Terms','Term 1'],['Storage & Retention','Disabled'],['Audit Logs','Archive']]){
    await nav.getByRole('link',{name:link,exact:true}).click();
    await page.getByText(marker,{exact:true}).waitFor();
  }
  await page.reload();
  await page.getByText('Archive',{exact:true}).waitFor();
  await page.goto(origin+'/');
  await page.getByText('230',{exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/admin');
  await switcher.getByRole('link',{name:'Faculty workspace'}).click();
  await page.getByRole('navigation',{name:'Teacher workspace'}).getByRole('link',{name:/^Reviews/}).waitFor();
  assert.equal(requests.includes('/api/login'),false);
  await adminLink.click();
  await page.getByText('230',{exact:true}).waitFor();
  revoke();
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  assert.equal(await page.getByText('230',{exact:true}).count(),0);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.getByRole('heading',{name:'Administration access unavailable'}).waitFor();
  assert.equal(await switcher.count(),0);
  assert.deepEqual(errors,[]);
  await page.close();

  const regular=await fixture({access:false});
  await regular.page.goto(origin+'/overview');
  await regular.page.getByRole('navigation',{name:'Teacher workspace'}).getByRole('link',{name:/^Reviews/}).waitFor();
  assert.equal(await regular.page.getByRole('group',{name:'Choose workspace'}).count(),0);
  await regular.page.goto(origin+'/admin/students');
  await regular.page.getByRole('heading',{name:'Administration access unavailable'}).waitFor();
  assert.equal(regular.requests.some(path=>path.startsWith('/api/admin/')),false);
  assert.deepEqual(regular.errors,[]);
  await regular.page.close();

  const timed=await fixture();
  await timed.page.clock.install();
  await timed.page.goto(origin+'/admin/students?page=2');
  const row=timed.page.getByText('Fixture learner page 2');
  await row.waitFor();
  const table=await timed.page.getByRole('table').elementHandle();
  const before=timed.requests.length;
  for(let i=1;i<=3;i++) {
    const ping=timed.page.waitForResponse(response=>new URL(response.url()).pathname==='/api/admin/session');
    await timed.page.clock.runFor(55000);
    await ping;
    await timed.page.waitForFunction(()=>typeof staffAdminValidUntil==='number'&&staffAdminValidUntil-Date.now()>50000);
    assert.equal(await table.evaluate(node=>node.isConnected),true);
    assert.equal(await row.count(),1);
    assert.equal(timed.requests.length,before+i);
  }
  assert.deepEqual(timed.requests.slice(before),Array(3).fill('/api/admin/session'));
  console.log('Measured 3 permission checks, 0 data refetches, and 0 other API requests over 165 simulated seconds on one open Administration page.');
  const revocationStarted=await timed.page.evaluate(()=>Date.now());
  timed.revoke();
  await timed.page.clock.runFor(55000);
  await timed.page.getByRole('heading',{name:'Administration access unavailable'}).waitFor();
  assert.equal(await row.count(),0);
  assert.ok(await timed.page.evaluate(started=>Date.now()-started<=60000,revocationStarted));
  await timed.page.close();

  const offline=await fixture();
  await offline.page.clock.install();
  await offline.page.goto(origin+'/admin/students?page=2');
  await offline.page.getByText('Fixture learner page 2').waitFor();
  offline.interrupt();
  const failed=offline.page.waitForResponse(response=>new URL(response.url()).pathname==='/api/admin/session');
  await offline.page.clock.runFor(55000);
  assert.equal((await failed).status(),503);
  assert.equal(await offline.page.getByText('Fixture learner page 2').count(),1);
  await offline.page.clock.runFor(5000);
  await offline.page.getByText('Administration access could not be confirmed.',{exact:false}).waitFor();
  assert.equal(await offline.page.getByText('Fixture learner page 2').count(),0);
  assert.equal(new URL(offline.page.url()).search,'?page=2');
  await offline.page.close();

  const mobile=await fixture({width:375});
  await mobile.page.goto(origin+'/overview');
  await mobile.page.getByRole('heading',{name:'Faculty Overview',exact:false}).waitFor();
  await mobile.page.screenshot({path:`${output}/faculty-mobile.png`});
  await mobile.page.getByRole('button',{name:'Open navigation'}).click();
  await mobile.page.getByRole('link',{name:'Administration workspace'}).click();
  await mobile.page.getByText('230',{exact:true}).waitFor();
  assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await mobile.page.screenshot({path:`${output}/overview-mobile.png`});
  await mobile.page.getByRole('button',{name:'Open navigation'}).click();
  await mobile.page.getByRole('link',{name:'Classes',exact:true}).click();
  await mobile.page.getByText('Fixture section').waitFor();
  assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await mobile.page.screenshot({path:`${output}/classes-mobile.png`});
  await mobile.page.getByRole('button',{name:'Open navigation'}).click();
  await mobile.page.screenshot({path:`${output}/switcher-mobile.png`});
  assert.deepEqual(mobile.errors,[]);
  for(const width of [320,768,1024,1440]){
    const responsive=await fixture({width});
    await responsive.page.goto(origin+'/overview');
    await responsive.page.getByRole('heading',{name:'Faculty Overview',exact:false}).waitFor();
    assert.equal(await responsive.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Faculty overflow at ${width}px`);
    await responsive.page.goto(origin+'/admin/classes');
    await responsive.page.getByText('Fixture section',{exact:true}).waitFor();
    assert.equal(await responsive.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Administration overflow at ${width}px`);
    assert.deepEqual(responsive.errors,[]);
    await responsive.page.close();
  }
  console.log('Staff workspace browser checks passed for authorization, switching, session continuity, all seven views, paging, revocation, and 320–1440px layouts.');
}finally{
  await browser.close();
}
