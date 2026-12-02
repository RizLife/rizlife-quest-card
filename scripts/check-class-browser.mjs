// Isolated loopback fixture only; no Supabase credentials or academic writes.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const output=resolve('.openai/classes-refinement');await mkdir(output,{recursive:true});
try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('http://127.0.0.1:8876/#class');
 await page.locator('.class-tile').first().waitFor();
 assert.equal((await page.locator('.class-crumbs').innerText()).trim(),'Classes');
 for(const scope of ['owned','shared']){
  await page.goto(`http://127.0.0.1:8876/#class?scope=${scope}&${scope==='shared'?'faculty=faculty-2&section=3':'section=1'}`);
  await page.getByRole('table',{name:'Class List'}).waitFor();
  assert.equal(await page.locator('.class-summary,.class-roster-chips').count(),0);
  assert.deepEqual(await page.locator('.class-roster-table thead th').allTextContents(),['Student name','Student ID','Last activity','Actions']);
  assert.equal(await page.locator('.student-actions').count()>0,scope==='owned');
  await page.getByRole('searchbox',{name:'Search students'}).fill(scope==='owned'?'2026-1-30':'2026-3-30');
  await page.waitForFunction(()=>document.querySelectorAll('.class-roster-table tbody tr').length===1);
  await page.getByRole('link',{name:'View reviews',exact:true}).click();
  await page.locator('.quest-board').waitFor();assert.match(page.url(),/#reviews\?.*student=/);
  assert.equal(await page.locator('.sidebar a[href="#reviews"]').getAttribute('aria-current'),'page');
  await page.reload();await page.locator('.quest-board').waitFor();
  await page.getByRole('link',{name:'Back to Class',exact:true}).click();await page.getByRole('table',{name:'Class List'}).waitFor();
 }
 for(const width of [375,768,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:resolve(output,`roster-${width}.png`),fullPage:true});}
 await page.route('**/api/teacher/directory?**',route=>route.fulfill({json:{items:[],total:0,page:1,pageSize:25}}));
 await page.goto('http://127.0.0.1:8876/#class?scope=owned&section=2');
 await page.getByRole('heading',{name:'No students enrolled yet',exact:true}).waitFor();
 assert.equal(await page.locator('.class-roster-filters').isVisible(),false);
 await page.goto('http://127.0.0.1:8876/#reviews?scope=shared&section=999&student=student-3-30');await page.getByRole('heading',{name:'Class unavailable',exact:true,level:1}).waitFor();
 assert.deepEqual(errors,[]);console.log('Passed owned/shared rosters, review deep links, refresh, breadcrumbs, role-specific controls, unavailable class, and 3 viewport checks.');
}finally{await browser.close();}
