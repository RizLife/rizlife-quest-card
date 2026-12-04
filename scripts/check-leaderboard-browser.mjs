// Run against scripts/preview-workspace.mjs. This browser test uses synthetic rankings.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base=`http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT||8876}`;
const output='.openai/leaderboard';
const term='AY 2026–2027 · Semester 1';
const classes=[
  {id:1,name:'AB231 · Rizal',owned:true,teacher_id:'faculty-1',teacher_name:'Dr. Maria Santos',term,eligible:30,verified:365,completion:51,overall:true},
  {id:2,name:'AB232 · Rizal',owned:true,teacher_id:'faculty-1',teacher_name:'Dr. Maria Santos',term,eligible:30,verified:348,completion:48,overall:true},
  {id:3,name:'AB233 · Rizal',owned:false,teacher_id:'faculty-2',teacher_name:'Antonio Reyes',term,eligible:30,verified:330,completion:45,overall:false},
];
let verified=17,hidden=false;
const errors=[];
async function makePage(role){
  const context=await browser.newContext({viewport:{width:1440,height:980},reducedMotion:'reduce'});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.route('**/api/leaderboard?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    const scope=params.get('scope'),id=Number(params.get('section')||1),section=classes.find(item=>item.id===id);
    if(scope==='catalog')return route.fulfill({json:{sections:classes}});
    if(!section||(role==='student'&&id!==1))return route.fulfill({status:403,json:{error:'This leaderboard is unavailable for your account.'}});
    const aliases=role==='student';
    const names=aliases?['Andrea C.','Daniel R.','Maria S.','Gabriel M.','Sofia L.']:['Andrea Cruz','Daniel Reyes','Maria Santos','Gabriel Mendoza','Sofia Lim'];
    const rows=names.map((name,index)=>({name,rank:index===1?1:index+1,verified:22-Math.max(0,index-1),assigned:24,self:false,
      ...(aliases?{}:{student_id:`student-${id}-${index+1}`,student_number:`APC-${index+1}`,section_id:id})}));
    const personal={name:'You',verified,assigned:24,self:true,...(hidden?{}:{rank:6})};
    if(role==='teacher'&&scope==='overall'){
      const facultyRows=rows.map(({student_id,student_number,section_id,...row},index)=>({...row,verified:22-index,rank:index+1,completion:Math.trunc((22-index)*10000/row.assigned)/100,section_name:classes[index%3].name}));
      facultyRows.push({name:'New Student',rank:6,verified:0,assigned:24,completion:0,section_name:classes[0].name},
        {name:'No Assignments',rank:null,verified:0,assigned:0,completion:null,section_name:classes[1].name});
      assert.equal(params.has('section'),false);
      const page=Number(params.get('page')||1);
      return route.fulfill({json:{section:null,summary:{verified:100,completion:69.4},podium:facultyRows.slice(0,3),rows:facultyRows.slice((page-1)*4,page*4),total:facultyRows.length,page,pageSize:4}});
    }
    if(role==='student')rows.push(personal);
    const matches=rows.filter(row=>row.name.toLowerCase().includes((params.get('search')||'').toLowerCase()));
    return route.fulfill({json:{section,sections:['overall','combined'].includes(scope)?2:1,excluded:0,reason:hidden&&role==='student'?'hidden':null,
      personal:role==='student'?personal:null,podium:hidden?[]:rows.slice(0,3),podiumTotal:3,rows:hidden?[]:matches,total:hidden?0:matches.length,page:1,pageSize:20}});
  });
  return page;
}

try{
  await mkdir(output,{recursive:true});
  const student=await makePage('student');
  await student.goto(`${base}/leaderboard?portal=student`);
  await student.getByRole('heading',{name:'The Reformist',exact:true}).waitFor();
  assert.equal(await student.locator('.hall-podium .hall-place-1').count(),2);
  assert.equal(await student.locator('.hall-self').count(),1);
  assert.equal(await student.getByText('APC-1',{exact:true}).count(),0);
  await student.screenshot({path:`${output}/student-desktop.png`,fullPage:true});
  await student.getByLabel('Find a scholar').fill('Andrea');
  await student.getByRole('button',{name:'Search',exact:true}).click();
  await student.waitForFunction(()=>document.querySelectorAll('.hall-list tbody tr').length===1);
  await student.getByRole('link',{name:'Overall RizLife',exact:true}).click();
  await student.getByText(/2 comparable sections/).waitFor();
  await student.reload();await student.getByText(/2 comparable sections/).waitFor();
  await student.goBack();await student.getByRole('heading',{name:'Scholar rankings',exact:true}).waitFor();
  await student.getByText('Ask Rizal about the Hall').click();
  await student.getByRole('button',{name:'My standing',exact:true}).click();
  await student.getByText(/Your standing is #6/).waitFor();
  verified=20;
  await student.evaluate(()=>onLiveMessage({kind:'change'}));
  await student.getByRole('heading',{name:'The Nationalist',exact:true}).waitFor();
  assert.equal(await student.locator('.hall-personal').evaluate(node=>getComputedStyle(node.querySelector('.hall-medal')).animationName),'none');
  for(const width of [768,375,320]){
    await student.setViewportSize({width,height:840});
    assert.ok(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const columns=await student.locator('.student-bottom-nav').evaluate(nav=>getComputedStyle(nav).gridTemplateColumns.split(' ').length);
    assert.equal(columns,5);
    assert.ok(await student.locator('.hall-table-wrap').evaluate(table=>table.scrollWidth<=table.clientWidth));
    if(width===375){
      await student.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0);});
      await student.screenshot({path:`${output}/student-mobile.png`});
    }
  }
  hidden=true;await student.evaluate(()=>refreshLeaderboard());
  await student.getByRole('heading',{name:'Section rankings are private'}).waitFor();
  await student.getByRole('heading',{name:'The Nationalist',exact:true}).waitFor();
  assert.equal(await student.locator('.hall-list table').count(),0);
  hidden=false;
  await student.goto(`${base}/leaderboard?scope=section&section=3&portal=student`);
  await student.getByRole('alert').filter({hasText:'This leaderboard is unavailable'}).waitFor();

  const teacher=await makePage('teacher');
  await teacher.goto(`${base}/leaderboard?portal=teacher`);
  await teacher.getByRole('link',{name:/AB231.*30 students/}).click();
  const reviewLink=teacher.getByRole('link',{name:'Andrea Cruz',exact:true});
  assert.match(await reviewLink.getAttribute('href'),/reviews(?:\/my-classes\/1\/student\/student-1-1|\?scope=owned&section=1&student=student-1-1)$/);
  await teacher.screenshot({path:`${output}/faculty-desktop.png`,fullPage:true});
  await reviewLink.click();await teacher.locator('.quest-board').waitFor();
  await teacher.goBack();await teacher.getByRole('heading',{name:'Scholar rankings',exact:true}).waitFor();
  await teacher.getByRole('link',{name:'Shared classes',exact:true}).click();
  await teacher.getByRole('link',{name:/Antonio Reyes.*1 shared section/}).click();
  await teacher.getByRole('link',{name:/AB233.*30 students/}).click();
  await teacher.getByRole('heading',{name:'Scholar rankings',exact:true}).waitFor();
  await teacher.getByRole('link',{name:'Overall',exact:true}).click();
  await teacher.getByRole('heading',{name:'Overall rankings',exact:true}).waitFor();
  assert.equal(await teacher.getByRole('navigation',{name:'Leaderboard scope'}).getByRole('link').count(),3);
  assert.equal(await teacher.getByRole('searchbox').count(),0);
  assert.equal(await teacher.locator('.hall-faculty-podium article').count(),3);
  await teacher.getByRole('link',{name:'Next',exact:true}).click();
  await teacher.getByRole('row',{name:/No Assignments/}).getByText('No published quests').waitFor();
  await teacher.getByRole('row',{name:/New Student/}).locator('.hall-completion > span').filter({hasText:/^0%$/}).waitFor();
  await teacher.goBack();
  for(const [width,height] of [[1440,900],[1366,650],[768,1024],[375,667],[320,640]]){
    await teacher.setViewportSize({width,height});
    await teacher.getByRole('heading',{name:'Overall rankings',exact:true}).waitFor();
    const overflow=await teacher.locator('.hall-faculty .hall-content').evaluate(node=>{
      const bounds=node.getBoundingClientRect();
      return node.scrollWidth<=node.clientWidth?[]:[...node.querySelectorAll('*')].filter(child=>child.getBoundingClientRect().right>bounds.right+1).map(child=>`${child.tagName}.${child.className}`).slice(0,12);
    });
    assert.deepEqual(overflow,[],`Faculty rankings overflow at ${width}×${height}`);
    if(width===1366){
      const sidebar=teacher.locator('.sidebar');
      assert.ok(await sidebar.evaluate(node=>node.scrollHeight<=node.clientHeight));
      await sidebar.locator('.sidebar-collapse-button').click();
      await teacher.locator('.teacher-shell.sidebar-collapsed').waitFor();
      assert.ok(await sidebar.locator('.sidebar-profile-trigger').isVisible());
      await sidebar.locator('.sidebar-collapse-button').click();
      await teacher.locator('.teacher-shell:not(.sidebar-collapsed)').waitFor();
    }
    if(width===1440||width===375){
      await teacher.evaluate(()=>window.scrollTo(0,0));
      await teacher.screenshot({path:`${output}/faculty-overall-${width}.png`,fullPage:true});
    }
  }

  let saved;
  await teacher.route('**/api/teacher/sections/1/leaderboard-settings',route=>{
    if(route.request().method()==='PATCH')saved=route.request().postDataJSON();
    return route.fulfill({json:{visible:true,optIn:false,approved:true}});
  });
  await teacher.goto(`${base}/classes/my-classes/1?portal=teacher`);
  await teacher.getByLabel('Class settings').click();
  await teacher.getByRole('button',{name:'Leaderboard settings'}).click();
  await teacher.getByLabel('Participate in Overall RizLife').check();
  await teacher.getByRole('button',{name:'Save settings'}).click();
  await teacher.getByText('Leaderboard settings saved.',{exact:true}).waitFor();
  assert.deepEqual(saved,{visible:true,optIn:true});
  assert.deepEqual(errors,[]);
  console.log('Hall browser checks passed for separate sessions, faculty directory, direct Overall, pagination, sidebar collapse, student search, review links, settings, and five faculty viewport sizes.');
}finally{await browser.close();}
