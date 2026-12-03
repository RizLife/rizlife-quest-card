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
const viewports=[[320,568],[360,640],[375,667],[390,844],[393,852],[412,915],[430,932],[600,800],[768,1024],[820,1180],[1024,1366],[1280,720],[1366,650],[1366,768],[1440,900],[1536,864],[1920,1080],[2560,1440],[844,390],[720,480],[1024,768]];
try{
 const page=await browser.newPage({reducedMotion:'reduce'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 for(const role of ['student','teacher']){
  await page.goto(`${fixtureOrigin}/?portal=${role}#overview`);
  await page.locator(`.${role==='teacher'?'teacher':'student'}-shell`).waitFor();
  for(const [width,height] of viewports){
   await page.setViewportSize({width,height});
   for(const screen of role==='student'?['overview','quests','submissions','class']:['overview','reviews','class','shared','roster','tasks']){
    await page.evaluate(screen=>{
      const routes={shared:classFlowUrl({scope:'shared'}),roster:classFlowUrl({scope:'shared',faculty:'faculty-2',section:3})};
      appRoute.hash=routes[screen]||(['reviews','tasks'].includes(screen)?classFlowUrl({page:screen,section:1}):`#${screen}`);
    },screen);
    await page.locator('main.content').waitFor();
    if(role==='teacher'&&screen==='reviews')await page.locator('.student-review-table,.review-empty').first().waitFor();
    if(role==='teacher'&&screen==='tasks')await page.locator('.teacher-quest-card').waitFor();
    if(screen==='shared')await page.locator('.class-faculty-tile').first().waitFor();
    if(screen==='roster')await page.locator('.class-roster-table tbody tr').first().waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${role} ${screen} ${width}: document overflow`);
    for(const control of await page.locator('main.content button:visible,main.content input:visible,main.content select:visible').all()){
     if(await control.evaluate(el=>!!el.closest('.responsive-table')))continue;
     const box=await control.boundingBox();
     assert.ok(box.x>=-1&&box.x+box.width<=width+1,`${role} ${screen} ${width}: clipped ${await control.getAttribute('class')}`);
    }
    assert.equal(await page.locator('.assistant-launcher').count(),role==='student'?0:1);
    await page.evaluate(()=>window.scrollTo(0,0));
    if([320,390,768,1366,2560].includes(width)&&height!==768)await page.screenshot({path:resolve(output,`${role}-${screen}-${width}x${height}.png`)});
   }
   if(role==='student'){
    await page.evaluate(()=>{appRoute.hash='quests';state.selectedQuestId=state.student.quests[2].id;route()});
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
 await page.setViewportSize({width:390,height:844});
 await page.goto(`${fixtureOrigin}/?portal=teacher#overview`);
 await page.getByRole('button',{name:'Open Ask Rizal'}).click();
 const composer=page.locator('#assistant-input'),panel=page.locator('#rizal-assistant');
 assert.ok((await composer.boundingBox()).height<=56,'Single-line composer should fit its contents');
 await page.evaluate(()=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:350},offsetTop:{configurable:true,value:42}});
   visualViewport.dispatchEvent(new Event('resize'));
 });
 await composer.fill('A focused composer stays above the keyboard.');
 const chat=await panel.boundingBox(),input=await composer.boundingBox();
 assert.ok(chat.y>=42&&input.y+input.height<=393,'The composer must fit in the visible viewport');
 await page.screenshot({path:resolve(output,'assistant-keyboard-390.png')});
 await page.getByRole('button',{name:'Minimize Ask Rizal'}).click();
 await page.getByRole('button',{name:/Notifications/}).click();
 assert.ok(await page.locator('.dialog').evaluate(node=>node.getBoundingClientRect().bottom<=392),'Notifications must fit the visible viewport');
 await page.keyboard.press('Escape');
 assert.ok(await page.getByRole('button',{name:/Notifications/}).evaluate(el=>el===document.activeElement),'Escape restores notification focus');
 await page.evaluate(()=>{delete visualViewport.height;delete visualViewport.offsetTop;});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
 await page.waitForFunction(()=>visualViewport.scale>=1.9);
 await page.getByRole('button',{name:'Open Ask Rizal'}).evaluate(el=>el.click());
 assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--visible-height')),'');
 await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
 checks.push('Assistant and notification visual viewport, pinch zoom, and keyboard focus');
 assert.deepEqual(errors,[]);
 await writeFile(resolve(output,'results.json'),JSON.stringify({checks,errors},null,2));
 console.log(JSON.stringify({checks:checks.length,errors,output}));
}finally{await browser.close()}
