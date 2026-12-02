// Compare an unchanged HEAD fixture on 8875 with the working fixture on 8876.
import {pathToFileURL} from 'node:url';import {writeFile} from 'node:fs/promises';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
try{
 const results=[];
 for(const before of [true,false]){
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),requests=[];
  await page.addInitScript(()=>localStorage.setItem('rizlife-section','1'));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  page.on('request',request=>{if(request.url().includes('/api/'))requests.push(request.url().split('/api/')[1]);});
  await page.goto(before?'http://127.0.0.1:8875/#tasks':'http://127.0.0.1:8876/tasks/my-classes/1');
  await page.locator('#course-quest-results').waitFor();const index=requests.length,start=performance.now();
  if(before)await page.evaluate(()=>selectCourseTaskSection('2'));else await page.evaluate(()=>appRoute.hash='tasks?scope=owned&section=2');
  await page.waitForFunction(()=>state.tasks?.quests.length&&state.tasks.quests.every(q=>q.section_id===2));
  results.push({version:before?'committed baseline':'working refinement',milliseconds:Math.round(performance.now()-start),requests:requests.slice(index)});await page.close();
 }
 await writeFile('.openai/task-refinement/navigation-comparison.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}finally{await browser.close();}
