// Isolated fixture QA only. Start scripts/preview-workspace.mjs on loopback first.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const modulePath=process.env.RIZLIFE_PLAYWRIGHT_MODULE;
const {chromium}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:'playwright');
const output=resolve('.openai/faculty-qa');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.RIZLIFE_BROWSER_EXECUTABLE?{executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE}:{})});
const checks=[];
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  await page.request.post('http://127.0.0.1:8876/api/qa/reset');
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const check=async(name,fn)=>{await fn();checks.push(name);};
  await page.goto('http://127.0.0.1:8876/#overview');
  await page.getByRole('heading',{name:'Faculty overview',exact:true}).waitFor();
  await check('My and Shared workspaces expose the right hierarchy and synchronize metrics',async()=>{
    assert.equal(await page.evaluate(()=>state.teacher.summary.total),60);
    assert.equal(await page.getByRole('combobox',{name:'Assigned faculty',exact:true}).count(),0);
    await page.getByRole('button',{name:/^Shared sections/}).click();
    await page.waitForFunction(()=>state.facultyScope==='shared'&&state.teacher.summary.total===540);
    await page.getByRole('combobox',{name:'Assigned faculty',exact:true}).fill('Antonio');
    const option=page.getByRole('option',{name:/^Antonio Reyes/});
    await option.waitFor();assert.match(await option.textContent(),/2 sections · 60 student enrollments/);
    await page.screenshot({path:resolve(output,'faculty-picker-1440.png')});
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.assignedFacultyId==='faculty-2'&&state.teacher.summary.total===60);
    await page.getByRole('combobox',{name:'Section',exact:true}).fill('AB233');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.sectionId===3&&state.teacher.summary.total===30);
    assert.match(await page.locator('#teaching-workspace-summary').textContent(),/Shared sections · Antonio Reyes · AB233/);
    await page.locator('.sidebar a[href="#class"]').click();
    await page.locator('.class-list-panel .faculty-table tbody tr').first().waitFor();
    assert.equal(await page.locator('.faculty-class-directory .faculty-table tbody tr').count(),1);
    assert.equal(await page.evaluate(()=>state.assignedFacultyId),'faculty-2');
    assert.equal(await page.locator('#teaching-section-input').inputValue(),'AB233 · Rizal');
    await page.locator('.sidebar a[href="#overview"]').click();
    await page.getByLabel('Academic term',{exact:true}).selectOption('AY2025–2026 · Semester 2');
    await page.waitForFunction(()=>state.assignedFacultyId==='all'&&state.sectionId==='all'&&state.teacher.summary.total===300);
    assert.equal(await page.getByRole('combobox',{name:'Assigned faculty',exact:true}).inputValue(),'All shared faculty');
    await page.getByLabel('Academic term',{exact:true}).selectOption('all');
    await page.waitForFunction(()=>state.teacher.summary.total===540);
  });
  await check('searchable section control supports keyboard selection and aggregate reset',async()=>{
    const combo=page.getByRole('combobox',{name:'Section',exact:true});
    await combo.fill('AB233');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.sectionId===3&&state.teacher.summary.total===30);
    await page.getByRole('combobox',{name:'Section',exact:true}).fill('All shared sections');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.sectionId==='all'&&state.teacher.summary.total===540);
    await page.getByRole('combobox',{name:'Section',exact:true}).fill('No matching section');
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('combobox',{name:'Section',exact:true}).inputValue(),'All shared sections');
    await page.getByRole('button',{name:'Reset workspace',exact:true}).click();
    await page.waitForFunction(()=>state.facultyScope==='owned'&&state.sectionId==='all'&&state.teacher.summary.total===60);
    assert.equal(await page.getByRole('combobox',{name:'Assigned faculty',exact:true}).count(),0);
    await page.getByRole('button',{name:/^Shared sections/}).click();
    await page.waitForFunction(()=>state.facultyScope==='shared'&&state.teacher.summary.total===540);
  });
  await check('review results use bounded pages and preserve filters through details',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('assignedFacultyId','faculty-2');await changeFacultySection(3);});
    await page.locator('.sidebar a[href="#reviews"]').click();
    await page.locator('.student-review-table tbody tr').first().waitFor();
    await page.getByRole('button',{name:'By submission',exact:true}).click();
    await page.locator('.faculty-review-table tbody tr').first().waitFor();
    await page.getByRole('button',{name:'Search all authorized sections',exact:true}).click();
    await page.waitForFunction(()=>state.reviewGlobal&&Object.values(state.facultyPages).some(e=>e.data?.total===4800));
    assert.equal(await page.evaluate(()=>state.sectionId),3);
    assert.equal(await page.evaluate(()=>state.assignedFacultyId),'faculty-2');
    assert.match(await page.locator('.teaching-review-reach').textContent(),/all authorized sections/);
    assert.equal(await page.locator('.faculty-review-table tbody tr').count(),20);
    await page.getByRole('button',{name:'Next',exact:true}).click();
    await page.waitForFunction(()=>state.reviewPage===2&&Object.values(state.facultyPages).some(e=>e.data?.page===2));
    await page.locator('#review-search').fill('Ana');
    await page.waitForFunction(()=>state.reviewSearch==='Ana'&&Object.values(state.facultyPages).some(e=>e.data&&e.data.total===960));
    await page.getByRole('button',{name:'Review',exact:true}).first().click();
    await page.locator('.faculty-review-metadata').waitFor();
    assert.match(await page.locator('.faculty-review-metadata').textContent(),/Assigned faculty/);
    assert.match(await page.locator('.faculty-review-metadata').textContent(),/Submission attempt/);
    await page.locator('#modal').getByRole('button',{name:'Close',exact:true}).first().click();
    assert.equal(await page.locator('#review-search').inputValue(),'Ana');
    assert.equal(await page.evaluate(()=>state.reviewPage),1);
  });
  await check('review network failure offers retry without losing the selected search',async()=>{
    await page.route('**/api/teacher/reviews?**',route=>route.abort());
    await page.evaluate(()=>{invalidateFacultyPages();teacherReviews();});
    await page.getByRole('button',{name:'Retry results',exact:true}).waitFor();
    assert.equal(await page.locator('#review-search').inputValue(),'Ana');
    await page.unroute('**/api/teacher/reviews?**');
    await page.getByRole('button',{name:'Retry results',exact:true}).click();
    await page.locator('.faculty-review-table tbody tr').first().waitFor();
  });
  await check('read-only shared-class quests expose no management controls',async()=>{
    await page.evaluate(async()=>{await changeFacultySection(3);location.hash='tasks';});
    await page.locator('.teacher-quest-card').waitFor();
    assert.equal(await page.getByRole('button',{name:'Create task',exact:true}).count(),0);
    assert.equal(await page.locator('.teacher-quest-card .quest-slot').count(),24);
    await page.locator('.teacher-quest-card .quest-slot').first().click();
    await page.getByRole('heading',{name:'Rizal’s childhood in Calamba',exact:true}).waitFor();
    assert.match(await page.locator('#modal').textContent(),/Only the assigned faculty/);
    await page.locator('#modal').getByRole('button',{name:'Close',exact:true}).first().click();
  });
  await check('owned classes expose readable actions while shared classes hide administration',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','owned');await changeFacultySection(1);location.hash='class';});
    await page.getByRole('button',{name:'Add student',exact:true}).waitFor();
    assert.equal(await page.locator('.faculty-table tbody tr').count()>0,true);
    await page.getByText('Class settings',{exact:true}).click();
    await page.evaluate(()=>teacherSections());
    assert.equal(await page.locator('#class-settings-1').evaluate(el=>el.open),true,'Background renders must preserve an open class menu');
    await page.getByRole('button',{name:'Class invitation code',exact:true}).waitFor();
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','shared');await changeFacultySection(3);});
    await page.waitForFunction(()=>state.teacher.section.id===3);
    assert.equal(await page.getByRole('button',{name:'Add student',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Class invitation code',exact:true}).count(),0);
  });
  await check('navy, gold, secondary, destructive and disabled action pairs meet text contrast',async()=>{
    const ratios=await page.evaluate(()=>{
      const node=document.createElement('div');node.className='teacher-shell';node.innerHTML=['primary','gold','secondary','danger'].map(variant=>`<button class="button ${variant}">Action</button>`).join('')+'<button class="button primary" disabled>Disabled</button>';document.body.append(node);
      const lum=color=>{const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
      const values=[...node.querySelectorAll('button')].map(button=>{const s=getComputedStyle(button),a=lum(s.color),b=lum(s.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});node.remove();return values;
    });
    assert.ok(ratios.every(ratio=>ratio>=4.5),JSON.stringify(ratios));
    const teachingRatios=await page.evaluate(()=>{
      const lum=color=>{const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
      const root=document.querySelector('.teaching-workspace');
      return [...root.querySelectorAll('button,input,select,.teaching-control > label,.teaching-control > span,.teaching-choice small')].map(el=>{
        const foreground=lum(getComputedStyle(el).color);let background=el;
        while(background&&getComputedStyle(background).backgroundColor==='rgba(0, 0, 0, 0)')background=background.parentElement;
        const value=lum(getComputedStyle(background).backgroundColor);return (Math.max(foreground,value)+.05)/(Math.min(foreground,value)+.05);
      });
    });
    assert.ok(teachingRatios.every(ratio=>ratio>=4.5),`Teaching toolbar contrast: ${JSON.stringify(teachingRatios)}`);
  });
  await check('cross-section decision displays the assigned and actual faculty separately',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','owned');await changeFacultySection(1);state.reviewStatus='verified';location.hash='reviews';route();});
    await page.getByRole('button',{name:'View decision',exact:true}).first().waitFor();
    await page.getByRole('button',{name:'View decision',exact:true}).first().click();
    await page.locator('.faculty-review-metadata').waitFor();
    const detail=await page.locator('.faculty-review-metadata').textContent();
    assert.match(detail,/Dr. Maria Santos/);assert.match(detail,/Antonio Reyes/);assert.match(detail,/Cross-section review/);
    await page.locator('#modal').getByRole('button',{name:'Close',exact:true}).first().click();
    await page.evaluate(()=>{state.reviewStatus='pending';state.reviewSearch='';});
  });
  await check('loading actions preserve their dimensions and restore content',async()=>{
    const dimensions=await page.evaluate(()=>{
      const node=document.createElement('div');node.className='teacher-shell';node.innerHTML='<button class="button primary">Create class</button>';document.body.append(node);
      const button=node.firstChild,before=button.getBoundingClientRect(),restore=beginButtonAction(button),during=button.getBoundingClientRect();
      const busy=button.disabled&&button.getAttribute('aria-busy')==='true';restore();const restored=button.textContent;node.remove();
      return {before:{width:before.width,height:before.height},during:{width:during.width,height:during.height},busy,restored};
    });
    assert.deepEqual(dimensions.before,dimensions.during);assert.equal(dimensions.busy,true);assert.equal(dimensions.restored,'Create class');
  });
  await check('student grouping, page sizes, compact scope and sequential decisions work together',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','shared');await changeFacultyScope('assignedFacultyId','faculty-2');await changeFacultySection(3);});
    await page.evaluate(()=>{state.reviewSearch='';state.reviewStatus='pending';setReviewMode('students');setGlobalFacultySearch(true);});
    await page.waitForFunction(()=>Object.values(state.facultyPages).some(e=>e.data?.recordType==='students'&&e.data.total===600));
    assert.equal(await page.locator('.student-review-table tbody tr').count(),20);
    const studentIds=await page.locator('.student-review-table button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('onclick')));
    assert.equal(new Set(studentIds).size,20);
    await page.getByLabel('Review results per page',{exact:true}).selectOption('50');
    await page.waitForFunction(()=>Object.values(state.facultyPages).some(e=>e.data?.recordType==='students'&&e.data.items.length===50));
    await page.getByRole('button',{name:'Last',exact:true}).click();
    await page.waitForFunction(()=>state.reviewPage===12);
    await page.getByRole('button',{name:'First',exact:true}).click();
    await page.locator('#review-search').fill('2026-3-1');
    await page.waitForFunction(()=>state.reviewSearch==='2026-3-1'&&Object.values(state.facultyPages).some(e=>e.data?.items[0]?.id==='student-3-1'));
    const scope=await page.evaluate(()=>JSON.stringify([state.facultyScope,state.assignedFacultyId,state.sectionId,state.academicTerm]));
    await page.getByRole('button',{name:'Hide teaching workspace filters',exact:true}).click();
    assert.ok((await page.locator('.teaching-workspace').boundingBox()).height<=100);
    assert.equal(await page.locator('#teaching-workspace-body').isVisible(),false);
    assert.equal(await page.evaluate(()=>JSON.stringify([state.facultyScope,state.assignedFacultyId,state.sectionId,state.academicTerm])),scope);
    await page.screenshot({path:resolve(output,'student-reviews-1440.png'),fullPage:true});
    await page.setViewportSize({width:375,height:900});
    await page.screenshot({path:resolve(output,'student-reviews-375.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'View quests',exact:true}).first().click();
    await page.locator('.student-review-workspace').waitFor();
    assert.equal(await page.locator('.student-review-quest').count(),24);
    assert.equal(await page.locator('.student-review-quest.submitted').count(),8);
    await page.screenshot({path:resolve(output,'student-workspace-1440.png')});
    await page.setViewportSize({width:375,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:resolve(output,'student-workspace-375.png')});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'Review next pending (8)',exact:true}).click();
    await page.locator('.faculty-review-metadata').waitFor();
    assert.match(await page.locator('#modal').textContent(),/Quest instructions/);
    const id=await page.evaluate(()=>state.studentReview.quests.find(q=>q.submission?.status==='submitted').submission.id);
    await page.getByRole('button',{name:'Mark completed',exact:true}).click();
    await page.getByRole('button',{name:'Mark completed',exact:true}).click();
    await page.getByRole('button',{name:'Review next pending (7)',exact:true}).waitFor();
    assert.equal(await page.locator('.student-review-quest.verified').count(),9);
    await page.evaluate(id=>openReview(id),id);
    await page.locator('.faculty-review-metadata').waitFor();
    const accountability=await page.locator('.faculty-review-metadata').textContent();
    assert.match(accountability,/Dr. Maria Santos/);assert.match(accountability,/Antonio Reyes/);assert.match(accountability,/Cross-section review/);
    await page.getByRole('button',{name:'Next pending quest (7)',exact:true}).click();
    await page.getByRole('button',{name:'Return to student',exact:true}).click();
    await page.locator('#modal').getByRole('button',{name:'Close',exact:true}).first().click();
    assert.equal(await page.locator('#review-search').inputValue(),'2026-3-1');
    await page.getByRole('button',{name:'Show teaching workspace filters',exact:true}).click();
    await page.evaluate(()=>{state.reviewSearch='';state.reviewPageSize=20;state.studentReview=null;invalidateFacultyPages();});
  });
  await check('long faculty names, full section menus and empty shared states remain contained',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','shared');state.sections.find(s=>s.teacher_id==='faculty-3').teacher_name='Engr. Alexandria Mariella de los Santos Villanueva, Faculty';route();});
    const picker=page.getByRole('combobox',{name:'Assigned faculty',exact:true});await picker.fill('Alexandria');
    const long=page.getByRole('option',{name:/Engr. Alexandria/});await long.waitFor();
    const rect=await long.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=1440);
    await page.screenshot({path:resolve(output,'long-faculty-name-1440.png')});
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{globalThis.qaSections=state.sections;state.sections=state.sections.filter(s=>s.owned);state.assignedFacultyId='all';state.sectionId='all';state.teacher={...state.teacher,sections:[],queue:[],activity:[],summary:{total:0,completed:0,returned:0,verified:0,possible:0,percent:null,pending:0,approved:0,activeSections:0}};teacherOverview();});
    await page.getByText('No shared sections match this selection. A class owner can grant you review access.',{exact:true}).waitFor();
    await page.screenshot({path:resolve(output,'empty-shared-1440.png')});
    await page.evaluate(async()=>{state.sections=globalThis.qaSections;delete globalThis.qaSections;await changeFacultySection('all');});
  });
  for(const width of [320,375,390,768,1024,1280,1366,1440,1920]) {
    await page.setViewportSize({width,height:900});
    for(const screen of ['overview','reviews','class','tasks']) {
      await page.evaluate(async screen=>{const scope=screen==='tasks'?'owned':'shared';if(state.facultyScope!==scope)await changeFacultyScope('facultyScope',scope);if(state.assignedFacultyId!=='all')await changeFacultyScope('assignedFacultyId','all');const id=screen==='tasks'?1:'all';if(String(state.sectionId)!==String(id))await changeFacultySection(id);location.hash=screen;route();},screen);
      await page.locator('.phase2-page').waitFor();
      if(screen==='reviews')await page.locator('.student-review-table').waitFor();
      if(screen==='class')await page.locator('.class-list-panel .faculty-table').waitFor();
      if(screen==='tasks')await page.locator('.teacher-quest-card').waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px ${screen}: horizontal document overflow`);
      for(const control of await page.locator('main.content button:visible,main.content input:visible,main.content select:visible').all()) {
        const box=await control.boundingBox();
        if(await control.evaluate(el=>Boolean(el.closest('.responsive-table'))))continue;
        assert.ok(box.x>=0&&box.x+box.width<=width+1,`${width}px ${screen}: control outside viewport: ${await control.getAttribute('id')} ${await control.textContent()}`);
        assert.ok(box.height>=44,`${width}px ${screen}: short control ${await control.getAttribute('class')} ${await control.textContent()} (${box.height}px)`);
      }
      if(width===1440||width===375)await page.screenshot({path:resolve(output,`${screen}-${width}.png`),fullPage:true});
    }
    checks.push(`four faculty screens at ${width}px`);
  }
  await check('mobile navigation opens and closes with keyboard-accessible controls',async()=>{
    await page.setViewportSize({width:375,height:900});
    const logo=await page.locator('.workspace-header .mobile-logo').boundingBox(),launcher=await page.locator('.assistant-launcher').boundingBox();
    assert.ok(logo.x+logo.width<=launcher.x,'Assistant obstructs institutional branding');
    await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    assert.equal(await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')),true);
    await page.locator('.sidebar a[href="#overview"]').click();
    assert.equal(await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')),false);
  });
  await check('background refresh keeps the selected scope and summary consistent',async()=>{
    const before=await page.evaluate(()=>({section:state.sectionId,total:state.teacher.summary.total}));
    await page.evaluate(()=>refreshLiveData());
    const selected=await page.evaluate(()=>state.sectionId),total=await page.evaluate(()=>state.teacher.summary.total);
    assert.equal(selected,before.section);assert.equal(total,before.total);assert.equal(total,selected==='all'?540:30);
  });
  assert.deepEqual(errors,[]);
  await writeFile(resolve(output,'results.json'),JSON.stringify({checks:checks.length,results:checks,pageErrors:errors},null,2));
  console.log(JSON.stringify({checks:checks.length,results:checks,output},null,2));
} finally {await browser.close();}
