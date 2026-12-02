// Visual fixtures only. Existing production event handlers are exercised unchanged.
import assert from 'node:assert/strict';import {mkdir} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {execFileSync} from 'node:child_process';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href),browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
await mkdir('.openai/quest-journey',{recursive:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.goto('http://127.0.0.1:8876/?portal=student#quests');await page.locator('.quest-ball-tile').first().waitFor();
 const original=execFileSync('git',['show',`${process.env.RIZLIFE_QUEST_BASELINE_REF||'fa0ff73'}:public/quest-card.js`],{encoding:'utf8'});
 const same=await page.evaluate(original=>{
  const options={mode:'student',source:'student',classroom:state.studentClasses.classes[0],student:state.user,quests:state.student.quests};
  const old=new Function('options',original+';return QuestCard(options);')(options),current=QuestCard(options);
  const semantics=html=>{const div=document.createElement('div');div.innerHTML=html;return [...div.querySelectorAll('.quest-ball-tile')].map(el=>['onclick','data-quest-id','data-quest-mode','data-quest-source','disabled'].map(name=>el.getAttribute(name)));};
  return JSON.stringify(semantics(old))===JSON.stringify(semantics(current));
 },original);assert.equal(same,true,'All 24 slot IDs, disabled states and event handlers must match the committed renderer');
 await page.evaluate(()=>{state.student.quests=state.student.quests.slice(0,14);studentQuests(state.student.quests);});
 assert.equal(await page.locator('.quest-ball-tile').count(),24);assert.equal(await page.locator('.quest-ball-tile:disabled').count(),10);
 for(const status of ['pending','submitted','rejected','verified']){
  if(status==='pending')await page.evaluate(()=>{state.student.quests[0].submission=null;studentQuests(state.student.quests);});
  const tile=page.locator('.quest-ball-tile.'+status+':not(:disabled)').first();
  await tile.click();await page.locator('.quest-evidence-dialog').waitFor();
  if(status==='pending'){await page.getByText('Text response',{exact:true}).click();assert.equal(await page.locator('#evidence-value-label').textContent(),'Text response');await page.getByText('Link',{exact:true}).click();}
  await page.getByRole('button',{name:'Close',exact:true}).click();
 }
 for(const width of [320,375,540,768,1024,1440,1920]){
  await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await page.locator('.quest-ball-tile').count(),24);
  if([375,1440].includes(width))await page.screenshot({path:'.openai/quest-journey/student-'+width+'.png',fullPage:true});
 }
 const ratios=await page.evaluate(()=>{const lum=color=>{const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};return [...document.querySelectorAll('.quest-ball-label,.quest-medallion-number,.quest-medallion-status')].map(el=>{let bg=el;while(getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;const a=lum(getComputedStyle(el).color),b=lum(getComputedStyle(bg).backgroundColor);return(Math.max(a,b)+.05)/(Math.min(a,b)+.05);});});assert.ok(ratios.every(r=>r>=4.5),'Quest text must meet AA contrast');
 await page.setViewportSize({width:1440,height:1000});await page.locator('.quest-ball-tile:not(:disabled)').first().click();await page.screenshot({path:'.openai/quest-journey/briefing-desktop.png'});await page.keyboard.press('Escape');
 await page.goto('http://127.0.0.1:8876/reviews/my-classes/1/student/student-1-1?portal=teacher');await page.locator('.quest-board-reviewer').waitFor();
 assert.equal(await page.locator('.quest-ball-tile').count(),24);assert.ok(await page.getByRole('button',{name:'Verify all submitted',exact:true}).isVisible());
 await page.getByLabel('Show only submitted',{exact:true}).check();assert.equal(await page.locator('.quest-ball-tile').count(),8);await page.getByLabel('Show only submitted',{exact:true}).uncheck();assert.equal(await page.locator('.quest-ball-tile').count(),24);
 await page.getByRole('button',{name:'Next pending',exact:true}).click();await page.locator('.quest-review-actions').waitFor();await page.keyboard.press('Escape');
 await page.screenshot({path:'.openai/quest-journey/faculty-desktop.png',fullPage:true});
 assert.equal(await page.locator('.quest-ball-tile').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
 await page.goto('http://127.0.0.1:8876/tasks/my-classes/1?portal=teacher');await page.locator('#course-quest-results').waitFor();assert.equal(await page.locator('.course-slot').count(),24);await page.locator('.course-slot.published').first().click();await page.getByRole('heading',{name:'Edit task',exact:true}).waitFor();await page.getByRole('button',{name:'Close quest editor',exact:true}).click();
 await page.evaluate(()=>{state.tasks.quests=state.tasks.quests.slice(0,14);state.tasks.quests[1].draft=true;state.tasks.quests[2].active=false;renderSelectedCourseTasks();});
 for(const width of [320,375,768,1440]){
  await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Teacher grid must not overflow');
  assert.equal(await page.locator('.course-slot').count(),24);assert.equal(await page.locator('.course-task-medallion').count(),24);
  const columns=await page.locator('.course-quest-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);assert.ok(columns>=2,'Grid must render compact columns');
  if([375,1440].includes(width))await page.screenshot({path:'.openai/quest-journey/teacher-tasks-'+width+'.png',fullPage:true});
 }
 await page.getByRole('button',{name:'List',exact:true}).click();assert.equal(await page.locator('.course-task-medallion').count(),0);assert.equal(await page.locator('.course-slot-progress').count(),14);
 await page.getByRole('button',{name:'Grid',exact:true}).click();
 await page.locator('.course-slot.empty').first().click();await page.getByRole('heading',{name:'Create task',exact:true}).waitFor();await page.getByRole('button',{name:'Close quest editor',exact:true}).click();
 await page.goto('http://127.0.0.1:8876/tasks/shared-classes/faculty-2/3?portal=teacher');await page.locator('.course-slot').first().waitFor();
 await page.evaluate(()=>{state.tasks.quests=[];renderSelectedCourseTasks();});assert.equal(await page.locator('div.course-slot.empty').count(),24);assert.equal(await page.locator('button.course-slot').count(),0);
 await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'.openai/quest-journey/teacher-shared-empty.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('Passed: unchanged student slot actions/IDs, actual statuses, empty slots, existing panels, reviewer controls, teacher Grid/List, owner create/edit, shared read-only slots, responsive columns and reduced motion.');
}finally{await browser.close();}
