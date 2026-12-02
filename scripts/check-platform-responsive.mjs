// Synthetic local UI fixtures only; no real records or AI-provider requests.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(process.env.RIZLIFE_PLAYWRIGHT_MODULE||'.openai/auth-test/node_modules/playwright/index.mjs')).href);
const fixtureOrigin=process.env.RIZLIFE_FIXTURE_ORIGIN||'http://127.0.0.1:8876';
const output=resolve(process.env.RIZLIFE_UI_QA_DIR||'.openai/platform-qa');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const checks=[],errors=[];
try{
 const page=await browser.newPage({reducedMotion:'reduce'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 for(const role of ['student','teacher']){
  await page.goto(`${fixtureOrigin}/?portal=${role}#overview`);
  await page.locator(`.${role==='teacher'?'teacher':'student'}-shell`).waitFor();
  for(const [width,height] of [[1920,1080],[1536,864],[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[375,667],[360,640],[320,568],[844,390]]){
   await page.setViewportSize({width,height});
   for(const screen of role==='student'?['overview','quests','submissions','class']:['overview','reviews','class','tasks']){
    await page.evaluate(async screen=>{if(screen==='tasks')await changeFacultySection(1);location.hash=screen==='reviews'?classFlowUrl({page:'reviews',section:1}):screen;route()},screen);
    await page.locator('main.content').waitFor();
    if(role==='teacher'&&screen==='reviews')await page.locator('.student-review-table,.review-empty').first().waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${role} ${screen} ${width}: document overflow`);
    for(const control of await page.locator('main.content button:visible,main.content input:visible,main.content select:visible').all()){
     if(await control.evaluate(el=>!!el.closest('.responsive-table')))continue;
     const box=await control.boundingBox();
     assert.ok(box.x>=-1&&box.x+box.width<=width+1,`${role} ${screen} ${width}: clipped ${await control.getAttribute('class')}`);
    }
    assert.equal(await page.locator('.assistant-launcher').count(),role==='student'?0:1);
    await page.evaluate(()=>window.scrollTo(0,0));
    if(width===390||width===1366)await page.screenshot({path:resolve(output,`${role}-${screen}-${width}.png`),fullPage:true});
   }
   if(role==='student'){
    await page.evaluate(()=>{location.hash='quests';state.selectedQuestId=state.student.quests[2].id;route()});
    await page.locator('.quest-detail-page').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),JSON.stringify(await page.evaluate(()=>({width:innerWidth,overflow:[...document.querySelectorAll('main.content *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(el=>[el.tagName,el.outerHTML.slice(0,180),el.getBoundingClientRect().width])}))));
    await page.locator('.quest-submit-form').waitFor();
    await page.locator('.segmented label').filter({hasText:'Upload image'}).click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Image evidence must stay contained');
    await page.evaluate(()=>{state.student.quests[2].description='A very long reflection requirement '.repeat(40);route()});
    await page.evaluate(()=>{state.selectedQuestId=null});
   }
   await page.evaluate(()=>{openModal('');renderProfileModal({name:'Alexandria Mariella de los Santos Villanueva',email:'long.student.address@student.apc.edu.ph',role:state.user.role,studentNumber:'2026-123456',avatarUrl:null},'edit')});
   const dialog=await page.locator('.dialog').boundingBox();
   assert.ok(dialog.x>=0&&dialog.x+dialog.width<=width+1,'Profile dialog stays in viewport');
   await page.locator('.dialog .button').last().scrollIntoViewIfNeeded();
   await page.evaluate(()=>closeModal());
   checks.push(`${role} ${width}x${height}`);
  }
 }
 assert.deepEqual(errors,[]);
 await writeFile(resolve(output,'results.json'),JSON.stringify({checks,errors},null,2));
 console.log(JSON.stringify({checks:checks.length,errors,output}));
}finally{await browser.close()}
