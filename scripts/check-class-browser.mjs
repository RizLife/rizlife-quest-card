// Isolated loopback fixture only; no Supabase credentials or academic writes.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base=`http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT||8876}`;
const output=resolve('.openai/classes-refinement');await mkdir(output,{recursive:true});
try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto(`${base}/classes`);
 await page.locator('.class-tile').first().waitFor();
 assert.equal(await page.getByRole('heading',{name:'Classes',level:1,exact:true}).count(),1);
 assert.equal(await page.getByRole('navigation',{name:'Breadcrumb'}).count(),0);
 for(const scope of ['owned','shared']){
  await page.goto(`${base}/classes/${scope==='shared'?'shared-classes/faculty-2/3':'my-classes/1'}`);
  await page.getByRole('table',{name:'Class List'}).waitFor();
  assert.equal(await page.locator('.class-summary,.class-roster-chips').count(),0);
  assert.deepEqual(await page.locator('.class-roster-table thead th').allTextContents(),['Student name','Student ID','Last activity','Actions']);
  assert.equal(await page.locator('.student-actions').count()>0,scope==='owned');
  await page.getByRole('searchbox',{name:'Search students'}).fill(scope==='owned'?'2026-1-30':'2026-3-30');
  await page.waitForFunction(()=>document.querySelectorAll('.class-roster-table tbody tr').length===1);
  await page.getByRole('link',{name:'View reviews',exact:true}).click();
  await page.locator('.quest-board').waitFor();assert.match(new URL(page.url()).pathname,/^\/reviews\/.+\/student\//);
  assert.equal(await page.locator('.sidebar a[href="/reviews"]').getAttribute('aria-current'),'page');
  await page.reload();await page.locator('.quest-board').waitFor();
  await page.getByRole('link',{name:'Back to Class',exact:true}).click();await page.getByRole('table',{name:'Class List'}).waitFor();
 }
 for(const width of [375,768,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:resolve(output,`roster-${width}.png`),fullPage:true});}
 let archived=false;
 await page.route('**/api/teacher/lifecycle**',async route=>{
  if(route.request().method()==='POST'){
   assert.deepEqual(route.request().postDataJSON(),{action:'archive',section:1});
   archived=true;
   return route.fulfill({json:{archived:true}});
  }
  return route.fulfill({json:{state:archived?'archived':'completed',term:'Term 1',graceEndsAt:'2026-11-30T00:00:00Z',retentionReady:false}});
 });
 await page.setViewportSize({width:1440,height:900});
 await page.goto(`${base}/classes/my-classes/1`);
 await page.getByLabel('Class settings',{exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Delete class',exact:true}).count(),0);
 await page.getByRole('button',{name:'Academic lifecycle',exact:true}).click();
 const lifecycle=page.getByRole('dialog');
 await lifecycle.getByText('Completed',{exact:true}).waitFor();
 assert.equal(await lifecycle.evaluate(dialog=>dialog.contains(document.activeElement)),true);
 await page.screenshot({path:resolve(output,'academic-lifecycle-1440.png')});
 await page.keyboard.press('Escape');
 assert.equal(await page.getByLabel('Class settings',{exact:true}).evaluate(el=>el===document.activeElement),true);
 await page.setViewportSize({width:375,height:800});
 await page.goto(`${base}/classes/my-classes/1`);
 await page.getByLabel('Class settings',{exact:true}).click();
 await page.getByRole('button',{name:'Academic lifecycle',exact:true}).click();
 await lifecycle.getByRole('button',{name:'Archive section',exact:true}).click();
 await lifecycle.getByText('Archived',{exact:true}).waitFor();
 assert.equal(await lifecycle.evaluate(dialog=>dialog.contains(document.activeElement)),true);
 assert.equal(await lifecycle.getByText(/awaiting an approved policy/).isVisible(),true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:resolve(output,'academic-lifecycle-375.png')});
 await page.route('**/api/teacher/directory?**',route=>route.fulfill({json:{items:[],total:0,page:1,pageSize:25}}));
 await page.goto(`${base}/classes/my-classes/2`);
 await page.getByRole('heading',{name:'No students enrolled yet',exact:true}).waitFor();
 assert.equal(await page.locator('.class-roster-filters').isVisible(),false);
 await page.goto(`${base}/reviews/shared-classes/faculty-2/999/student/student-3-30`);await page.getByRole('heading',{name:'Class unavailable',exact:true,level:1}).waitFor();
 assert.deepEqual(errors,[]);console.log('Passed owned/shared rosters, review deep links, mobile archive flow, refresh, breadcrumbs, role-specific controls, unavailable class, and 3 viewport checks.');
}finally{await browser.close();}
