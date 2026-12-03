// Isolated fixture QA only. Start scripts/preview-workspace.mjs on loopback first.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const modulePath=process.env.RIZLIFE_PLAYWRIGHT_MODULE;
const {chromium}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:'playwright');
const fixtureOrigin=process.env.RIZLIFE_FIXTURE_ORIGIN||'http://127.0.0.1:8876';
const output=resolve(process.env.RIZLIFE_UI_QA_DIR||'.openai/faculty-qa');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.RIZLIFE_BROWSER_EXECUTABLE?{executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE}:{})});
const checks=[];
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  await page.request.post(`${fixtureOrigin}/api/qa/reset`);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const check=async(name,fn)=>{await fn();checks.push(name);};
  await page.goto(`${fixtureOrigin}/#overview`);
  await page.getByRole('heading',{name:'Faculty overview',exact:true}).waitFor();
  if(!process.argv.includes('--assistant-only')){
  const overview=page.locator('.faculty-overview');
  const tabs=overview.getByRole('navigation',{name:'Class access'});
  const stats=overview.locator('.overview-metrics dd');
  const expectStats=async values=>{
    await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('.overview-metrics dd')].map(node=>node.textContent.trim()))===JSON.stringify(expected),values);
  };
  await check('Overview opens assigned classes directly and follows the shared faculty hierarchy',async()=>{
    await expectStats(['2','60','480','480']);
    assert.equal(await overview.locator('.teaching-workspace,select').count(),0);
    await overview.getByRole('searchbox',{name:'Search classes'}).fill('AB232');
    await overview.getByRole('link',{name:/AB231/}).waitFor({state:'hidden'});
    await overview.getByRole('link',{name:/AB232/}).click();
    await page.getByRole('heading',{name:'AB232 · Rizal',exact:true}).waitFor();
    assert.match(page.url(),/#class\?scope=owned&section=2$/);
    await page.goBack();
    await overview.getByRole('heading',{name:'Classes',exact:true}).waitFor();
    assert.equal(await overview.getByRole('searchbox',{name:'Search classes'}).inputValue(),'AB232');
    await overview.getByRole('searchbox',{name:'Search classes'}).fill('');
    await tabs.getByRole('link',{name:'Shared classes'}).click();
    await expectStats(['18','540','4,320','4,320']);
    await overview.getByRole('searchbox',{name:'Search teacher name'}).fill('Antonio');
    const faculty=overview.getByRole('link',{name:/Antonio Reyes.*2 shared classes/});
    await faculty.waitFor();
    await page.waitForFunction(()=>document.querySelectorAll('.faculty-overview .class-faculty-tile').length===1);
    await page.screenshot({path:resolve(output,'overview-shared-search-1440.png')});
    await faculty.click();
    await expectStats(['2','60','480','480']);
    const crumb=overview.getByRole('navigation',{name:'Breadcrumb'});
    assert.match(await crumb.textContent(),/Shared classes\s*Antonio Reyes/);
    assert.equal(await overview.locator('.class-section-row').count(),2);
    await overview.getByRole('link',{name:/AB233/}).click();
    await page.locator('.class-list-panel .faculty-table tbody tr').first().waitFor();
    assert.match(page.url(),/#class\?scope=shared&faculty=faculty-2&section=3$/);
    assert.equal(await page.getByRole('button',{name:'Settings',exact:true}).count(),0);
    await page.goBack();
    await expectStats(['2','60','480','480']);
    await page.goBack();
    await overview.getByRole('searchbox',{name:'Search teacher name'}).waitFor();
    assert.equal(await overview.getByRole('searchbox',{name:'Search teacher name'}).inputValue(),'Antonio');
    await page.goForward();
    await crumb.getByText('Antonio Reyes',{exact:true}).waitFor();
    await page.reload();
    await expectStats(['2','60','480','480']);
    await crumb.getByText('Antonio Reyes',{exact:true}).waitFor();
  });
  await check('Overview resets metrics while changing scopes and recovers from failed statistics',async()=>{
    const pattern='**/api/teacher/dashboard?*';
    let release,entered;
    const pending=new Promise(resolve=>{release=resolve;}),intercepted=new Promise(resolve=>{entered=resolve;});
    await page.route(pattern,async route=>{
      const params=new URL(route.request().url()).searchParams;
      if(params.get('access')!=='shared'||params.get('facultyId')!=='all')return route.fallback();
      entered();await pending;
      await route.fulfill({status:503,json:{error:'Temporary statistics error'}});
    });
    await tabs.getByRole('link',{name:'Shared classes'}).click();
    await intercepted;
    assert.equal(await overview.locator('.overview-metrics .skeleton').count(),4);
    assert.deepEqual(await stats.allTextContents(),['','','','']);
    release();
    await overview.getByText(/Class statistics couldn’t load/).waitFor();
    assert.equal(await overview.getByRole('link',{name:/Antonio Reyes/}).count(),1);
    await page.unroute(pattern);
    await overview.getByRole('button',{name:'Retry statistics'}).click();
    await expectStats(['18','540','4,320','4,320']);
    await tabs.getByRole('link',{name:'My classes'}).click();
    await expectStats(['2','60','480','480']);
  });
  await check('review results use bounded pages and preserve filters through details',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','shared');await changeFacultyScope('assignedFacultyId','faculty-2');await changeFacultySection(3);});
    await page.locator('.sidebar a[href="#reviews"]').click();
    await page.getByRole('link',{name:'Shared classes',exact:true}).last().click();
    await page.getByRole('link',{name:/Antonio Reyes/}).click();
    await page.getByRole('link',{name:/AB233/}).click();
    await page.locator('.student-review-table tbody tr').first().waitFor();
    await page.getByRole('button',{name:'By submission',exact:true}).click();
    await page.locator('.faculty-review-table tbody tr').first().waitFor();
    await page.getByRole('link',{name:'Search all authorized classes',exact:true}).click();
    await page.waitForFunction(()=>classFlowLocation().global&&Object.values(state.facultyPages).some(e=>e.data?.total===4800));
    assert.equal(await page.evaluate(()=>state.sectionId),3);
    assert.equal(await page.evaluate(()=>state.assignedFacultyId),'faculty-2');
    await page.getByRole('heading',{name:'Search all authorized classes',exact:true}).waitFor();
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
    assert.equal(await page.getByRole('button',{name:'Create quest',exact:true}).count(),0);
    assert.equal(await page.locator('.teacher-quest-card .quest-slot').count(),24);
    await page.locator('.teacher-quest-card .quest-slot').first().click();
    await page.getByRole('heading',{name:'Rizal’s childhood in Calamba',exact:true}).waitFor();
    assert.match(await page.locator('#modal').textContent(),/Only the assigned faculty/);
    await page.locator('#modal').getByRole('button',{name:'Close',exact:true}).first().click();
  });
  await check('owned classes expose readable actions while shared classes hide administration',async()=>{
    await page.evaluate(()=>{location.hash=classFlowUrl({section:1});});
    await page.locator('.class-roster-table tbody tr').first().waitFor();
    await page.getByLabel('Class settings',{exact:true}).click();
    await page.evaluate(()=>teacherSections());
    assert.equal(await page.locator('#class-settings-1').evaluate(el=>el.open),true,'Background renders must preserve an open class menu');
    await page.getByRole('button',{name:'Manage invitation code',exact:true}).waitFor();
    await page.getByRole('button',{name:'Enroll student',exact:true}).waitFor();
    await page.evaluate(()=>{location.hash=classFlowUrl({scope:'shared',faculty:'faculty-2',section:3});});
    await page.getByRole('heading',{name:'AB233 · Rizal',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Enroll student',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'View code',exact:true}).count(),0);
  });
  await check('navy, gold, secondary, destructive and disabled action pairs meet text contrast',async()=>{
    const ratios=await page.evaluate(()=>{
      const node=document.createElement('div');node.className='teacher-shell';node.innerHTML=['primary','gold','secondary','danger'].map(variant=>`<button class="button ${variant}">Action</button>`).join('')+'<button class="button primary" disabled>Disabled</button>';document.body.append(node);
      const lum=color=>{const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
      const values=[...node.querySelectorAll('button')].map(button=>{const s=getComputedStyle(button),a=lum(s.color),b=lum(s.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});node.remove();return values;
    });
    assert.ok(ratios.every(ratio=>ratio>=4.5),JSON.stringify(ratios));
    await page.locator('.sidebar a[href="#overview"]').click();
    await overview.waitFor();
    const teachingRatios=await page.evaluate(()=>{
      const lum=color=>{const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
      const root=document.querySelector('.faculty-overview');
      return [...root.querySelectorAll('.overview-metrics dt,.overview-metrics dd,.class-browser-tabs a,.class-tile h3,.class-tile p')].map(el=>{
        const foreground=lum(getComputedStyle(el).color);let background=el;
        while(background&&getComputedStyle(background).backgroundColor==='rgba(0, 0, 0, 0)')background=background.parentElement;
        const value=lum(getComputedStyle(background).backgroundColor);return (Math.max(foreground,value)+.05)/(Math.min(foreground,value)+.05);
      });
    });
    assert.ok(teachingRatios.every(ratio=>ratio>=4.5),`Overview contrast: ${JSON.stringify(teachingRatios)}`);
  });
  await check('cross-section decision displays the assigned and actual faculty separately',async()=>{
    await page.evaluate(async()=>{await changeFacultyScope('facultyScope','owned');await changeFacultySection(1);state.reviewStatus='verified';location.hash=classFlowUrl({page:'reviews',section:1});route();});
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
    await page.evaluate(()=>{state.reviewSearch='';state.reviewStatus='pending';location.hash=classFlowUrl({page:'reviews',scope:'shared',global:true});setReviewMode('students');});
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
    assert.equal(await page.locator('.teaching-workspace').count(),0);
    assert.equal(await page.evaluate(()=>JSON.stringify([state.facultyScope,state.assignedFacultyId,state.sectionId,state.academicTerm])),scope);
    await page.screenshot({path:resolve(output,'student-reviews-1440.png'),fullPage:true});
    await page.setViewportSize({width:375,height:900});
    await page.screenshot({path:resolve(output,'student-reviews-375.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'View quests',exact:true}).first().click();
    await page.locator('.student-review-workspace').waitFor();
    assert.equal(await page.locator('.student-review-workspace .quest-ball-tile').count(),24);
    assert.equal(await page.locator('.student-review-workspace .quest-ball-tile.submitted').count(),8);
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
    assert.equal(await page.locator('.student-review-workspace .quest-ball-tile.verified').count(),9);
    await page.evaluate(id=>openReview(id),id);
    await page.locator('.faculty-review-metadata').waitFor();
    const accountability=await page.locator('.faculty-review-metadata').textContent();
    assert.match(accountability,/Dr. Maria Santos/);assert.match(accountability,/Antonio Reyes/);assert.match(accountability,/Cross-section review/);
    await page.getByRole('button',{name:'Next pending quest (7)',exact:true}).click();
    await page.getByRole('button',{name:'Return to student',exact:true}).click();
    await page.locator('#modal').getByRole('button',{name:'Close',exact:true}).first().click();
    assert.equal(await page.locator('#review-search').inputValue(),'2026-3-1');
    await page.evaluate(()=>{state.reviewSearch='';state.reviewPageSize=20;state.studentReview=null;invalidateFacultyPages();});
  });
  await check('Overview handles a paged faculty list, long names, empty classes and directory retries',async()=>{
    const pattern='**/api/teacher/faculty';
    await page.route(pattern,route=>route.fulfill({status:503,json:{error:'Faculty directory temporarily unavailable.'}}));
    await page.goto(`${fixtureOrigin}/#overview?scope=shared`);
    await overview.getByText('Faculty directory temporarily unavailable.').waitFor();
    await page.unroute(pattern);
    await page.route(pattern,async route=>{
      const response=await route.fetch(),{faculty}=await response.json();
      faculty.push(...Array.from({length:12},(_,i)=>({id:`extra-${i}`,name:`ZZ Test Faculty ${i}`})));
      faculty.find(person=>person.id==='faculty-3').name='Engr. Alexandria Mariella de los Santos Villanueva';
      await route.fulfill({response,json:{faculty}});
    });
    await overview.getByRole('button',{name:'Try again',exact:true}).click();
    await overview.getByRole('button',{name:'Show more',exact:true}).click();
    assert.ok(await overview.locator('.class-faculty-tile').count()>12);
    const search=overview.getByRole('searchbox',{name:'Search teacher name'});
    await search.fill('Alexandria');
    const long=overview.getByRole('link',{name:/Engr. Alexandria/});
    await long.waitFor();
    await page.setViewportSize({width:360,height:640});
    const rect=await long.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=360);
    await page.screenshot({path:resolve(output,'overview-long-faculty-360x640.png')});
    await search.fill('Jordan');
    await overview.getByRole('link',{name:/Jordan Cruz.*0 shared classes/}).click();
    await overview.getByRole('heading',{name:'No classes available'}).waitFor();
    await expectStats(['0','0','0','0']);
    await page.unroute(pattern);
    await page.setViewportSize({width:1440,height:1000});
  });
  for(const width of [320,375,390,768,1024,1280,1366,1440,1920]) {
    await page.setViewportSize({width,height:900});
    for(const screen of ['overview','reviews','class','tasks']) {
      await page.evaluate(async screen=>{const scope=screen==='tasks'?'owned':'shared';if(state.facultyScope!==scope)await changeFacultyScope('facultyScope',scope);if(state.assignedFacultyId!=='all')await changeFacultyScope('assignedFacultyId','all');const id=screen==='tasks'?1:'all';if(String(state.sectionId)!==String(id))await changeFacultySection(id);location.hash=screen==='reviews'?classFlowUrl({page:'reviews',section:1}):screen;route();},screen);
      await page.locator(screen==='tasks'?'.course-tasks':'.phase2-page').waitFor();
      if(screen==='reviews')await page.locator('.student-review-table').waitFor();
      if(screen==='class')await page.locator('.faculty-class-directory .class-tile').first().waitFor();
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
    assert.equal(selected,before.section);assert.equal(total,before.total);
  });
  await check('shared class links, roster filters, and student views survive Back and refresh',async()=>{
    await page.setViewportSize({width:375,height:815});
    await page.goto(`${fixtureOrigin}/#class?scope=shared`);
    await page.getByRole('searchbox',{name:'Search teacher name'}).fill('no matching teacher');
    await page.getByRole('heading',{name:'No teachers found'}).waitFor();
    await page.getByRole('button',{name:'Clear search'}).click();
    await page.getByRole('link',{name:/Antonio Reyes/}).click();
    await page.getByRole('link',{name:/AB233/}).click();
    await page.getByRole('table',{name:'Class List'}).waitFor();
    assert.equal(await page.locator('.class-roster-table tbody tr').count(),30);
    assert.equal(await page.getByLabel('Sort students').inputValue(),'name');
    assert.equal(await page.locator('.class-roster-table tbody tr').first().evaluate(node=>getComputedStyle(node).display),'grid');
    await page.getByRole('searchbox',{name:'Search students'}).fill('2026-3-30');
    await page.waitForFunction(()=>document.querySelectorAll('.class-roster-table tbody tr').length===1);
    await page.locator('.class-roster-table tbody a').first().click();
    const studentUrl=page.url();
    await page.locator('.quest-board').waitFor();
    assert.equal(await page.locator('.quest-ball-tile').count(),24);
    assert.equal(await page.locator('.quest-ball-grid').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length),3);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.reload();
    await page.locator('.quest-board').waitFor();
    assert.match(await page.locator('.quest-board-head').textContent(),/2026-3-30/);
    await page.goBack();
    await page.getByRole('table',{name:'Class List'}).waitFor();
    await page.goto(studentUrl);
    await page.locator('.quest-board').waitFor();
  });
  await check('review status rolls back offline, persists on success, and matches the student card',async()=>{
    const dialog=page.locator('.quest-evidence-dialog');
    const openSlot=async(slot,status)=>page.getByRole('button',{name:new RegExp(`^Quest ${String(slot).padStart(2,'0')} .*${status}`,'i')}).click();
    await openSlot(2,'submitted');
    await dialog.getByRole('button',{name:'Mark verified'}).waitFor();
    const scroll=await page.evaluate(()=>scrollY);
    const box=await dialog.boundingBox();
    assert.ok(box.width===375&&box.y+box.height===815);
    await page.route('**/api/teacher/submissions/*',route=>route.request().method()==='PATCH'?route.abort('internetdisconnected'):route.continue());
    await dialog.getByRole('button',{name:'Mark verified'}).click();
    await dialog.getByRole('alert').filter({hasText:/failed to fetch/i}).waitFor();
    assert.match(await page.locator('.quest-board-progress').textContent(),/8\/24 verified/);
    await page.unroute('**/api/teacher/submissions/*');
    await dialog.getByRole('button',{name:'Mark verified'}).click();
    await dialog.getByText(/Verified by Dr. Maria Santos on/).waitFor();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await page.evaluate(()=>scrollY),scroll);
    await openSlot(5,'submitted');
    await dialog.getByRole('button',{name:'Return for revision'}).click();
    await dialog.getByText('Add a note before returning this quest.').waitFor();
    const note='Add a specific example from the chapter and explain it.';
    await dialog.getByLabel(/Review note/).fill(note);
    await dialog.getByRole('button',{name:'Return for revision'}).click();
    await dialog.getByText(note,{exact:true}).waitFor();
    await page.reload();
    await page.getByRole('button',{name:/^Quest 02 .*verified$/i}).waitFor();
    await page.getByRole('button',{name:/^Quest 05 .*needs revision$/i}).waitFor();
    await page.getByLabel('Show only submitted').check();
    assert.equal(await page.locator('.quest-ball-tile').count(),6);
    await page.getByRole('button',{name:'Verify all submitted'}).click();
    await dialog.getByText('Verify 6 submissions for Sofia Lim 30?').waitFor();
    await dialog.getByRole('button',{name:'Verify 6',exact:true}).click();
    await page.locator('#toast').getByText('6 quests verified.').waitFor();
    await page.getByRole('button',{name:'Next pending',exact:true}).click();
    await dialog.getByRole('button',{name:'Mark verified'}).waitFor();
    assert.doesNotMatch(page.url(),/student-3-30/);

    const student=await browser.newPage({viewport:{width:375,height:815},reducedMotion:'reduce'});
    student.on('pageerror',error=>errors.push(error.message));
    try{
      await student.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
      await student.goto(`${fixtureOrigin}/?portal=student&learner=student-3-30#quests`);
      await student.getByText('2026-3-30',{exact:true}).waitFor();
      assert.equal(await student.locator('.quest-ball-tile').count(),24);
      await student.getByRole('button',{name:/^Quest 02 .*verified$/i}).click();
      await student.getByText(/Verified by Dr. Maria Santos on/).waitFor();
      assert.equal(await student.getByRole('button',{name:'Submit for review'}).count(),0);
      await student.getByRole('button',{name:'Close',exact:true}).click();
      await student.getByRole('button',{name:/^Quest 05 .*needs revision$/i}).click();
      await student.getByText(note,{exact:true}).waitFor();
      await student.getByRole('button',{name:'Submit for review'}).waitFor();
      assert.equal(await student.getByRole('button',{name:'Mark verified'}).count(),0);
      const denied=await student.request.patch(`${fixtureOrigin}/api/teacher/submissions/2138`,{data:{sectionId:3,status:'verified'}});
      assert.equal(denied.status(),403);
      await student.route('**/api/quests/*/submit',async request=>{
        assert.equal(request.request().method(),'POST');
        assert.equal(request.request().postDataJSON().type,'text');
        return request.fulfill({json:{submission:{id:99999,status:'submitted',evidence_type:'text',submitted_at:new Date().toISOString()}}});
      });
      await student.getByText('Text response',{exact:true}).click();
      await student.locator('#evidence-value').fill('I added a specific example and explained how it relates to the chapter.');
      await student.getByRole('button',{name:'Submit for review'}).click();
      await student.getByRole('button',{name:/^Quest 05 .*submitted, awaiting review$/i}).waitFor();
      await student.locator('.quest-evidence-dialog').waitFor({state:'detached'});
    }finally{await student.close();}
    await page.goto(`${fixtureOrigin}/#class?scope=shared&section=999999`);
    await page.getByRole('heading',{name:'Class unavailable',exact:true,level:1}).waitFor();
    assert.equal(await page.locator('.quest-board').count(),0);
  });
  await check('faculty directories share navigation, and invitation management is owner-only',async()=>{
    const origin=fixtureOrigin;
    const capture=async name=>{
      await page.evaluate(()=>dismissToast());
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('#toast')).opacity==='0');
      await page.screenshot({path:resolve(output,`${name}.png`)});
    };
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(origin+'/#class');
    await page.getByRole('link',{name:/AB231/}).waitFor();
    await capture('my-classes-desktop');
    await page.getByRole('link',{name:'Shared classes',exact:true}).click();
    const unshared=page.getByRole('link',{name:/Jordan Cruz.*0 shared classes/});
    await unshared.click();
    await page.getByRole('heading',{name:'No classes available',exact:true}).waitFor();
    assert.equal(await page.locator('.faculty-class-directory .class-tile').count(),0);
    await page.getByRole('navigation',{name:'Breadcrumb'}).getByRole('link',{name:'Shared classes',exact:true}).click();
    await page.getByRole('link',{name:/Antonio Reyes/}).waitFor();
    await capture('shared-faculty-desktop');
    await page.getByRole('link',{name:/Antonio Reyes/}).click();
    await page.locator('.faculty-class-directory .class-tile').first().waitFor();
    assert.equal(await page.locator('.faculty-class-directory .class-tile').count(),2);
    assert.equal(await page.getByRole('link',{name:/AB231/}).count(),0);
    await capture('shared-class-cards-desktop');
    await page.getByRole('link',{name:/AB233/}).click();
    await page.getByRole('table',{name:'Class List'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'View code'}).count(),0);
    await page.getByRole('navigation',{name:'Breadcrumb'}).getByRole('link',{name:'Antonio Reyes',exact:true}).click();
    await page.getByRole('heading',{name:'Antonio Reyes',exact:true}).waitFor();

    await page.goto(origin+'/#reviews');
    await page.getByRole('link',{name:/AB231.*Open reviews/}).waitFor();
    await capture('reviews-landing-desktop');
    await page.getByRole('link',{name:/AB231.*Open reviews/}).click();
    await page.locator('.review-desk').waitFor();
    assert.match(await page.evaluate(()=>facultyPagePath('reviews')),/sectionId=1/);
    await page.locator('.review-desk tbody tr').first().waitFor();
    await capture('class-reviews-desktop');
    await page.setViewportSize({width:375,height:900});
    await capture('class-reviews-mobile');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.goBack();
    await page.getByRole('heading',{name:'Submission reviews',exact:true}).waitFor();
    await page.getByRole('link',{name:'Shared classes',exact:true}).click();
    await page.getByRole('searchbox',{name:'Search teacher name'}).fill('Jordan');
    await page.getByRole('link',{name:/Jordan Cruz.*0 shared classes/}).click();
    await page.getByRole('heading',{name:'No classes available',exact:true}).waitFor();
    assert.equal(await page.locator('#review-search').count(),0);
    await page.goto(origin+'/#reviews?scope=shared&faculty=faculty-2&section=5');
    await page.getByRole('heading',{name:'Class unavailable',exact:true,level:1}).waitFor();
    assert.equal(await page.locator('#review-search').count(),0);

    await page.setViewportSize({width:1440,height:1000});
    await page.goto(origin+'/#class?scope=owned&section=1');
    await page.getByRole('table',{name:'Class List'}).waitFor();
    const crumbs=page.getByRole('navigation',{name:'Breadcrumb'});
    assert.equal(await crumbs.getByRole('link',{name:'My classes',exact:true}).count(),1);
    assert.equal(await page.getByRole('link',{name:/^Back to /}).count(),0);
    const listFilters=page.getByRole('group',{name:'Filter Class List'});
    await listFilters.getByRole('button',{name:'All students 30',exact:true,pressed:true}).waitFor();
    await listFilters.getByRole('button',{name:'Pending review 30',exact:true}).waitFor();
    const bell=page.getByRole('button',{name:/^Notifications, \d+ unread$/});
    assert.match(await bell.getAttribute('title'),/unread/);
    await capture('class-roster-desktop');
    for(const [width,height] of [[1366,620],[768,1024],[375,667],[320,568]]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>window.scrollTo(0,0));
      const search=await page.getByRole('searchbox',{name:'Search students'}).boundingBox();
      if(width>=375)assert.ok(search.y+search.height<=height,`Class List search below the fold at ${width} × ${height}`);
      else await page.getByRole('searchbox',{name:'Search students'}).scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width!==320)await capture(`class-list-${width}x${height}`);
    }
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.getByLabel('Class settings',{exact:true}).click();
    const menu=await page.locator('.class-management-menu > div').boundingBox();
    assert.ok(menu.x>=0&&menu.x+menu.width<=320);
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1440,height:1000});
    await page.getByLabel('Class settings',{exact:true}).click();
    await capture('class-settings-desktop');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.class-management-menu').evaluate(menu=>menu.open),false);
    const testCode='RZ-ABC123-DEF456';
    let requests=0,active=false,revoked=false,copied='';
    await page.exposeFunction('checkCopiedInvite',code=>{copied=code;});
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:window.checkCopiedInvite}}));
    await page.route('**/api/teacher/sections/1/join-code',route=>{
      requests++;
      if(route.request().method()==='POST'){active=true;revoked=false;return route.fulfill({json:{code:testCode,sectionName:'AB231 · Rizal'}});}
      if(route.request().method()==='DELETE'){active=false;revoked=true;return route.fulfill({json:{ok:true}});}
      return route.fulfill({json:{active,revoked,recoverable:active,code:active?testCode:null}});
    });
    await page.getByRole('button',{name:'View code'}).click();
    await page.getByRole('button',{name:'Create code',exact:true}).click();
    await page.getByText(testCode,{exact:true}).waitFor();
    await capture('invitation-code-desktop');
    await page.getByRole('button',{name:'Copy invitation code',exact:true}).click();
    await page.getByRole('status').getByText('Invitation code copied.').waitFor();
    assert.equal(copied,testCode);
    assert.equal(requests,2);
    await page.getByRole('button',{name:'Replace code',exact:true}).click();
    await page.getByRole('dialog',{name:'Replace invitation code?'}).getByRole('button',{name:'Cancel'}).click();
    assert.equal(requests,2);
    await page.getByRole('button',{name:'Replace code',exact:true}).click();
    await page.getByRole('dialog',{name:'Replace invitation code?'}).getByRole('button',{name:'Replace code'}).click();
    await page.waitForFunction(()=>!document.querySelector('.class-editor-dialog[aria-busy]'));
    await page.getByRole('button',{name:'Revoke code',exact:true}).click();
    await page.getByRole('dialog',{name:'Revoke invitation code?'}).getByRole('button',{name:'Revoke code'}).click();
    await page.getByText(/Invitation code revoked. Create a new code/).waitFor();
    assert.equal(requests,4);
    await page.getByRole('button',{name:'Close',exact:true}).click();

    let createdClass, failRoster=true;
    await page.route('**/api/teacher/sections',async route=>{
      if(route.request().method()==='POST'){
        const {name,academicTerm}=route.request().postDataJSON();
        createdClass={id:21,name,academic_term:academicTerm,teacher_id:'faculty-1',teacher_name:'Dr. Maria Santos',owned:true,studentCount:0,pendingReviews:0};
        return route.fulfill({status:201,json:createdClass});
      }
      const response=await route.fetch(),data=await response.json();
      return route.fulfill({response,json:{sections:createdClass?[...data.sections,createdClass]:data.sections}});
    });
    await page.route(url=>url.pathname==='/api/teacher/directory'&&url.searchParams.get('sectionId')==='21',route=>
      failRoster?route.fulfill({status:503,json:{error:'Roster temporarily unavailable.'}}):route.fulfill({json:{items:[],page:1,pageSize:25,total:0}}));
    await page.goto(origin+'/#class');
    await page.getByRole('button',{name:'Create class',exact:true}).click();
    const editor=page.locator('.class-editor-dialog');
    await editor.getByLabel('Class name').fill('IT243 · Fixture class');
    await editor.getByRole('button',{name:'Create class',exact:true}).click();
    await page.getByRole('heading',{name:'IT243 · Fixture class',exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('.teacher-page-header').textContent(),/Term not specified/);
    await page.getByRole('alert').getByText('Roster temporarily unavailable.').waitFor();
    failRoster=false;
    await page.getByRole('button',{name:'Try again',exact:true}).click();
    await page.getByRole('heading',{name:'No students enrolled yet',exact:true}).waitFor();
    await listFilters.getByRole('button',{name:'All students 0',exact:true,pressed:true}).waitFor();
    await capture('class-empty-desktop');
    await page.setViewportSize({width:375,height:900});
    await capture('class-empty-mobile');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

    const settings=page.getByLabel('Class settings',{exact:true});
    for(const [width,height] of [[1920,1080],[1440,900],[1366,768],[1366,650],[1280,720],[768,1024],[430,932],[390,844],[360,640]]){
      await page.setViewportSize({width,height});
      await settings.click();
      const menu=page.locator('.class-management-menu > div');
      await menu.getByRole('button',{name:'Enroll student',exact:true}).waitFor();
      const box=await menu.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=height+1,`Settings outside ${width} × ${height}`);
      if(width>=768)assert.equal(await menu.evaluate(node=>node.scrollHeight<=node.clientHeight+1),true);
      assert.equal(await menu.getByRole('button',{name:/Import roster|Manage review access/}).count(),0);
      if(width===1366&&height===650)await capture('class-actions-settings-1366x650');
      await page.keyboard.press('Escape');
    }
    await settings.click();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Edit class information');
    await page.getByRole('heading',{name:'IT243 · Fixture class',exact:true}).click();
    assert.equal(await page.locator('.class-management-menu').evaluate(menu=>menu.open),false);

    let enrollmentRequests=0;
    await page.route('**/api/teacher/sections/21/students',route=>{
      enrollmentRequests++;
      const payload=route.request().postDataJSON();
      assert.equal(payload.firstName,'María José');
      assert.equal(payload.lastName,'O’Neil-Santos');
      assert.equal(payload.studentNumber,'QA-12345');
      if(enrollmentRequests===1)return route.fulfill({status:409,json:{error:'This student ID is already assigned to another account.'}});
      return route.fulfill({status:201,json:{existing:true}});
    });
    await settings.click();
    await page.getByRole('button',{name:'Enroll student',exact:true}).click();
    const enrollment=page.getByRole('dialog',{name:'Enroll student',exact:true});
    await enrollment.waitFor();
    assert.equal(await page.locator('.class-management-menu').evaluate(menu=>menu.open),false);
    assert.equal(await enrollment.getByLabel('Student ID').getAttribute('placeholder'),null);
    assert.equal(await enrollment.getByLabel('Student ID').getAttribute('required'),'');
    assert.equal(await enrollment.getByLabel('Middle name').getAttribute('required'),null);
    await capture('class-actions-enroll-360x640');
    await enrollment.getByLabel('First name').fill('María José');
    await enrollment.getByLabel('Last name').fill('O’Neil-Santos');
    await enrollment.getByLabel('Student ID').fill('QA-12345');
    await enrollment.getByLabel('School email').fill('learner@example.com');
    await enrollment.getByRole('button',{name:'Enroll student'}).click();
    await enrollment.getByRole('alert').filter({hasText:/official @student.apc.edu.ph/}).waitFor();
    assert.equal(enrollmentRequests,0);
    await enrollment.getByLabel('School email').fill('learner@student.apc.edu.ph');
    await enrollment.getByRole('button',{name:'Enroll student'}).click();
    await enrollment.getByRole('alert').filter({hasText:/already assigned/}).waitFor();
    await enrollment.getByRole('button',{name:'Enroll student'}).click();
    await enrollment.waitFor({state:'detached'});
    assert.equal(enrollmentRequests,2);

    let deletionRequests=0;
    await page.route('**/api/teacher/sections/21',route=>{
      deletionRequests++;
      assert.equal(route.request().method(),'DELETE');
      assert.equal(route.request().postDataJSON().confirmation,'CONFIRM');
      if(deletionRequests===1)return route.fulfill({status:409,json:{error:'Resolve pending registrations before deleting this class.'}});
      createdClass=null;
      return route.fulfill({json:{ok:true}});
    });
    await settings.click();
    await page.getByRole('button',{name:'Delete class',exact:true}).click();
    const deletion=page.getByRole('dialog',{name:'Delete IT243 · Fixture class?',exact:true});
    await deletion.waitFor();
    await capture('class-actions-delete-360x640');
    const deleteButton=deletion.getByRole('button',{name:'Delete class',exact:true});
    assert.ok(await deleteButton.isDisabled());
    await deletion.getByLabel('Type CONFIRM to continue').fill('confirm');
    assert.ok(await deleteButton.isDisabled());
    await deletion.getByLabel('Type CONFIRM to continue').fill('CONFIRM');
    await deleteButton.click();
    await deletion.getByRole('alert').filter({hasText:/Resolve pending registrations/}).waitFor();
    await deleteButton.click();
    await deletion.waitFor({state:'detached'});
    await page.getByRole('heading',{name:'Classes',exact:true}).waitFor();
    assert.equal(deletionRequests,2);
  });

  }

  await check('Ask Rizal handles pending replies, structured cards, fresh code copy, retry and mobile layout',async()=>{
    await page.setViewportSize({width:1366,height:650});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(fixtureOrigin+'/#overview');
    let requests=0,release;
    const pending=new Promise(resolve=>release=resolve);
    await page.route('**/api/assistant',async route=>{
      requests++;
      const body=route.request().postDataJSON();
      assert.equal('history' in body,false);
      if(requests===13){
        assert.equal(body.question,'Who is José Rizal?');
        return route.fulfill({json:{answer:'I can help with RizLife classes, student progress, submissions, and portal navigation. What would you like to check?',context:null,cards:[]}});
      }
      if(requests===12){
        assert.equal(body.studentFollowUp,'missing');
        assert.equal(body.context,'student-context');
        return route.fulfill({json:{answer:'Test Learner has 1 missing activity.',context:'missing-activity-context',cards:[]}});
      }
      if(requests===11){
        assert.equal(body.question,'Find Test Learner');
        return route.fulfill({json:{answer:'Test Learner has 2 of 4 published activities verified.',context:'student-context',cards:[
          {kind:'student_profile',student:{id:'10101010-1010-4010-8010-101010101010',name:'Test Learner',number:'APC-0042',email:null},
            sections:[{id:1,name:'IT242',owned:true}],stats:{completed:2,pending:1,missing:1,returned:0},total:4}
        ]}});
      }
      if(requests===8){
        assert.match(body.question,/Task 2/);
        return route.fulfill({json:{answer:'Which class would you like me to check for Task 2?',context:'pick-context',cards:[
          {kind:'choices',entity:'class',options:[{id:1,label:'IT242'},{id:2,label:'IT243'}]}
        ]}});
      }
      if(requests===9||requests===10){
        const rows=Array.from({length:20},(_,index)=>({name:`Learner ${index+1}`,status:'Not submitted'}));
        if(requests===10){
          assert.equal(body.resultPage,'fixture-roster-page');
          return route.fulfill({json:{rows:rows.slice(5),total:20,nextPage:null}});
        }
        assert.equal(body.choice,1);
        assert.equal(body.context,'pick-context');
        const section={id:1,name:'IT242',owned:true};
        return route.fulfill({json:{answer:'20 of 20 students have not submitted Task 2.',context:'roster-context',cards:[
          {kind:'academic_students',section,title:'Task 2 · Reflection',status:'Not submitted',total:20,enrolled:20,submitted:0,rows:rows.slice(0,5),nextPage:'fixture-roster-page'}
        ]}});
      }
      if(requests===7){
        assert.equal(body.question,'ok nc');
        assert.equal(body.context,'fresh-context');
        return route.fulfill({json:{answer:'Glad to hear it!',context:'fresh-context',cards:[]}});
      }
      if(requests===6){
        assert.equal(body.question,'List IT242 quests and progress.');
        assert.equal(body.context,null);
        const section={id:1,name:'Illustrative IT242',facultyName:'Faculty fixture',owned:true};
        return route.fulfill({json:{answer:'Verified class and quest progress.',context:'fresh-context',cards:[
          {kind:'quest_progress',rows:[{section,title:'Reflection',approved:1,students:4,progress:25}]},
          {kind:'summary',rows:[{section,students:4,notStarted:1,completed:1,pending:2,approved:3,progress:25}]},
          {kind:'students',section,heading:'Student quest progress',questCount:2,students:[{name:'Synthetic learner',approved:0,missing:1,pending:0,returned:1}]},
          {kind:'shortcut',destination:'reviews'}
        ]}});
      }
      if(requests===4){
        assert.equal(body.question,'How about for IT241?');
        return route.fulfill({json:{answer:'I couldn’t find IT241 among your accessible classes. Please double-check the section name.',context:'missing-target',cards:[]}});
      }
      if(requests===5){
        assert.equal(body.question,'What classes do I have then?');
        assert.equal(body.context,'missing-target');
        return route.fulfill({json:{answer:'Here’s the active class in this scope.',cards:[{kind:'classes',sections:[{id:2,name:'Illustrative IT243',owned:true,facultyName:'Faculty fixture'}]}]}});
      }
      if(requests===1){
        assert.equal(body.question,'Summarize my classes.');
        await pending;
        const section={id:1,name:'Illustrative IT242',facultyName:'Faculty fixture',owned:true};
        return route.fulfill({json:{answer:'**Class progress**\n- 12 verified\n- 4 pending\n<script>raw text</script>',context:'synthetic-context',cards:[
          {kind:'invitation',section,status:'Active',code:'RZ-ABC123-DEF456'},
          {kind:'comparison',rows:[{section,students:7,pending:4,completed:2,approved:12,progress:50},{section:{...section,id:2,name:'Illustrative IT243'},students:5,pending:0,completed:1,approved:5,progress:40}]}
        ]}});
      }
      assert.equal(body.question,'First line\nSecond line');
      assert.equal(body.context,'synthetic-context');
      if(requests===3)return route.fulfill({json:{answer:'Retry completed.',cards:[]}});
      return route.fulfill({status:503,json:{error:'Ask Rizal is temporarily unavailable.'}});
    });
    await page.getByRole('button',{name:'Open Ask Rizal'}).click();
    const panel=page.locator('#rizal-assistant');
    const composer=panel.getByRole('textbox',{name:'Ask Rizal a question'});
    const main=await page.locator('#workspace-content').boundingBox(),dock=await panel.boundingBox();
    assert.ok(main.x+main.width<=dock.x+1,'The dock overlaps the desktop workspace');
    await page.screenshot({path:resolve(output,'ask-rizal-desktop.png')});
    assert.ok(await panel.getByRole('button',{name:'Send message'}).isDisabled());
    await panel.getByRole('button',{name:'Summarize my classes'}).click();
    await panel.getByText('Rizal is preparing a response…').waitFor();
    assert.notEqual(await panel.locator('.assistant-typing i').first().evaluate(node=>getComputedStyle(node).animationName),'none');
    assert.ok(await panel.getByRole('button',{name:'Send message'}).isDisabled());
    assert.ok(await panel.getByRole('button',{name:'Start a new conversation'}).isDisabled());
    release();
    await panel.getByText('Class progress',{exact:true}).waitFor();
    assert.equal(await panel.locator('.assistant-bubble ul li').count(),2);
    assert.equal(await panel.locator('.assistant-bubble script').count(),0);
    assert.equal(await panel.locator('.assistant-typing').count(),0);
    assert.equal(await panel.locator('.assistant-card').count(),2);
    assert.match(await panel.getByRole('link',{name:'Open class settings'}).getAttribute('href'),/\/classes\/my-classes\/1$/);
    await page.route('**/api/teacher/sections/1/join-code',route=>route.fulfill({json:{active:true,code:'RZ-ABC123-123DEF',section:{id:1,name:'Illustrative IT242'}}}));
    await page.evaluate(()=>{navigator.clipboard.writeText=async value=>{window.copiedAssistantCode=value;};});
    await panel.getByRole('button',{name:'Copy code'}).click();
    await panel.getByText('Current code copied.').waitFor();
    assert.equal(await page.evaluate(()=>window.copiedAssistantCode),'RZ-ABC123-123DEF');
    await panel.locator('.assistant-card').first().scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,'ask-rizal-invitation-desktop.png')});
    await page.unroute('**/api/teacher/sections/1/join-code');
    await page.route('**/api/teacher/sections/1/join-code',route=>route.fulfill({json:{active:true,code:'RZ-654321-123DEF',section:{id:2,name:'Wrong class'}}}));
    await panel.getByRole('button',{name:'Copy code'}).click();
    await panel.getByText('The class no longer matches this card. Request a new code.').waitFor();
    assert.equal(await page.evaluate(()=>window.copiedAssistantCode),'RZ-ABC123-123DEF');
    await page.unroute('**/api/teacher/sections/1/join-code');
    await composer.fill('First line');
    await composer.press('Shift+Enter');
    assert.equal(await composer.inputValue(),'First line\n');
    await composer.fill('First line\nSecond line');
    await composer.press('Enter');
    await panel.getByRole('alert').filter({hasText:/temporarily unavailable/}).waitFor();
    assert.equal(requests,2);
    assert.equal(await composer.inputValue(),'');
    assert.equal(await panel.locator('.assistant-message.user').count(),2);
    await panel.getByRole('button',{name:'Retry message'}).click();
    await panel.getByText('Retry completed.').waitFor();
    assert.equal(requests,3);
    assert.equal(await panel.locator('.assistant-message.user').count(),2);
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const [width,height] of [[1920,1080],[768,1024],[360,640]]){
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>{
        const chat=document.querySelector('#rizal-assistant').getBoundingClientRect();
        const composer=document.querySelector('#assistant-input').getBoundingClientRect();
        return chat.right<=innerWidth+1&&composer.bottom<=innerHeight+1;
      });
      assert.equal(await panel.locator('.assistant-messages').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    }
    await page.setViewportSize({width:390,height:844});
    await panel.locator('.assistant-card').last().scrollIntoViewIfNeeded();
    assert.equal(await panel.locator('.assistant-messages').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await page.screenshot({path:resolve(output,'ask-rizal-mobile.png')});
    await page.setViewportSize({width:390,height:420});
    await page.waitForFunction(()=>document.querySelector('#rizal-assistant').getBoundingClientRect().height<=420);
    assert.ok((await composer.boundingBox()).y+(await composer.boundingBox()).height<=420);
    await composer.fill('How about for IT241?');
    await panel.getByRole('button',{name:'Send message'}).click();
    const answer=panel.locator('.assistant-message.assistant').last();
    await answer.getByText(/find IT241/).waitFor();
    assert.equal(await answer.locator('.assistant-card').count(),0);
    assert.equal(await panel.locator('.assistant-card').count(),2);
    assert.equal(requests,4);
    await composer.fill('What classes do I have then?');
    await panel.getByRole('button',{name:'Send message'}).click();
    await answer.getByRole('link',{name:'Illustrative IT243'}).waitFor();
    assert.match(await answer.getByRole('link',{name:'Illustrative IT243'}).getAttribute('href'),/\/classes\/my-classes\/2$/);
    assert.equal(await answer.getByRole('button',{name:'Copy code'}).count(),0);
    await page.setViewportSize({width:390,height:700});
    await answer.scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,'ask-rizal-missing-class.png')});
    await panel.getByRole('button',{name:'Start a new conversation'}).click();
    assert.equal(await panel.locator('.assistant-message').count(),0);
    assert.equal(await panel.locator('.assistant-card').count(),0);
    assert.equal(requests,5);
    await composer.fill('List IT242 quests and progress.');
    await panel.getByRole('button',{name:'Send message'}).click();
    await panel.getByText('Verified class and quest progress.').waitFor();
    assert.equal(await panel.locator('.assistant-card').count(),3);
    assert.equal(await panel.locator('progress').count(),2);
    assert.equal(await panel.getByText('1 missing · 0 pending review · 1 returned').count(),1);
    assert.equal(await panel.getByRole('link',{name:'Open Reviews',exact:true}).count(),1);
    assert.equal(await panel.locator('.assistant-messages').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await panel.getByRole('heading',{name:'Quest completion'}).scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,'ask-rizal-progress-mobile.png')});
    await composer.fill('ok nc');
    await panel.getByRole('button',{name:'Send message'}).click();
    await answer.getByText('Glad to hear it!').waitFor();
    assert.equal(await answer.locator('.assistant-card').count(),0);
    assert.equal(await panel.locator('.assistant-card').count(),3);
    await composer.fill('Who has not submitted Task 2?');
    await panel.getByRole('button',{name:'Send message'}).click();
    const choices=panel.getByRole('group',{name:'Choose class'});
    await choices.getByRole('button',{name:'IT242',exact:true}).click();
    await panel.getByText('Showing 5 of 20 students').waitFor();
    assert.ok(await choices.getByRole('button',{name:'IT242',exact:true}).isDisabled());
    assert.equal(await panel.locator('.assistant-roster li').count(),5);
    await panel.locator('.assistant-academic-roster').scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,'ask-rizal-activity-roster-mobile.png')});
    await panel.getByRole('button',{name:'View all 20 students (+15 more)'}).click();
    await panel.getByText('Showing 20 of 20 students').waitFor();
    assert.equal(await panel.locator('.assistant-roster li').count(),20);
    assert.equal(await panel.locator('.assistant-messages').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await panel.getByRole('button',{name:'Show less',exact:true}).click();
    assert.equal(await panel.locator('.assistant-roster li').count(),5);
    assert.equal(requests,10);
    await composer.fill('Find Test Learner');
    await panel.getByRole('button',{name:'Send message'}).click();
    const profile=panel.getByRole('region',{name:'Test Learner'});
    await profile.getByText('APC-0042').waitFor();
    assert.equal(await profile.getByText('Unavailable').count(),1);
    assert.match(await profile.getByRole('link',{name:'View student profile'}).getAttribute('href'),/10101010-1010-4010-8010-101010101010/);
    assert.equal(await panel.locator('.assistant-messages').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await profile.scrollIntoViewIfNeeded();
    await page.screenshot({path:resolve(output,'ask-rizal-student-profile-mobile.png')});
    await profile.getByRole('button',{name:'Show missing activities'}).click();
    await panel.getByText('Test Learner has 1 missing activity.').waitFor();
    assert.ok(await profile.getByRole('button',{name:'Show missing activities'}).isDisabled());
    await composer.fill('Who is José Rizal?');
    await panel.getByRole('button',{name:'Send message'}).click();
    await answer.getByText(/I can help with RizLife classes/).waitFor();
    assert.equal(await answer.locator('.assistant-card').count(),0);
    assert.equal(await panel.locator('.assistant-messages').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await panel.getByRole('button',{name:'Minimize Ask Rizal'}).click();
    await panel.waitFor({state:'hidden'});
  });
  assert.deepEqual(errors,[]);
  await writeFile(resolve(output,'results.json'),JSON.stringify({checks:checks.length,results:checks,pageErrors:errors},null,2));
  console.log(JSON.stringify({checks:checks.length,results:checks,output},null,2));
} finally {await browser.close();}
