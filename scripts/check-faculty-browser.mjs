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
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const check=async(name,fn)=>{await fn();checks.push(name);};
  await page.goto('http://127.0.0.1:8876/#overview');
  await page.getByRole('heading',{name:'Faculty overview',exact:true}).waitFor();
  await check('scope controls, metrics and section descriptions stay synchronized',async()=>{
    assert.equal(await page.evaluate(()=>state.teacher.summary.total),600);
    await page.getByLabel('Faculty access scope').selectOption('owned');
    await page.waitForFunction(()=>state.teacher.section.name==='My sections');
    assert.equal(await page.evaluate(()=>state.teacher.summary.total),60);
    await page.getByLabel('Academic term',{exact:true}).selectOption('AY2025–2026 · Semester 2');
    await page.waitForFunction(()=>state.teacher.summary.activeSections===0);
    assert.match(await page.locator('.faculty-completion').textContent(),/No published quests/);
    await page.getByLabel('Academic term',{exact:true}).selectOption('all');
    await page.waitForFunction(()=>state.teacher.summary.total===60);
    await page.getByLabel('Faculty access scope').selectOption('all');
    await page.waitForFunction(()=>state.teacher.summary.total===600);
  });
  await check('large section selector supports search, arrow keys and selection',async()=>{
    const combo=page.getByRole('combobox',{name:'Section',exact:true});
    await combo.fill('AB233');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.sectionId===3&&state.teacher.section.id===3);
    assert.match(await page.locator('.teacher-page-header p').textContent(),/AB233/);
    assert.equal(await page.evaluate(()=>state.teacher.summary.total),30);
    await page.getByRole('combobox',{name:'Section',exact:true}).fill('All in this scope');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.sectionId==='all'&&state.teacher.summary.total===600);
  });
  await check('review results use bounded pages and preserve filters through details',async()=>{
    await page.locator('.sidebar a[href="#reviews"]').click();
    await page.locator('.faculty-review-table tbody tr').first().waitFor();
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
    await page.evaluate(async()=>{await changeFacultySection(1);location.hash='class';});
    await page.getByRole('button',{name:'Add student',exact:true}).waitFor();
    assert.equal(await page.locator('.faculty-table tbody tr').count()>0,true);
    await page.getByText('Class settings',{exact:true}).click();
    await page.getByRole('button',{name:'Class invitation code',exact:true}).waitFor();
    await page.evaluate(()=>changeFacultySection(3));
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
  });
  await check('cross-section decision displays the assigned and actual faculty separately',async()=>{
    await page.evaluate(async()=>{await changeFacultySection(1);state.reviewStatus='verified';location.hash='reviews';route();});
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
  for(const width of [320,375,390,768,1024,1280,1366,1440,1920]) {
    await page.setViewportSize({width,height:900});
    for(const screen of ['overview','reviews','class','tasks']) {
      await page.evaluate(async screen=>{const id=screen==='tasks'?1:'all';if(String(state.sectionId)!==String(id))await changeFacultySection(id);location.hash=screen;route();},screen);
      await page.locator('.phase2-page').waitFor();
      if(screen==='reviews')await page.locator('.faculty-review-table').waitFor();
      if(screen==='class')await page.locator('.class-list-panel .faculty-table').waitFor();
      if(screen==='tasks')await page.locator('.teacher-quest-card').waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px ${screen}: horizontal document overflow`);
      for(const control of await page.locator('main.content button:visible,main.content input:visible,main.content select:visible').all()) {
        const box=await control.boundingBox();
        if(await control.evaluate(el=>Boolean(el.closest('.responsive-table'))))continue;
        assert.ok(box.x>=0&&box.x+box.width<=width+1,`${width}px ${screen}: control outside viewport`);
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
    assert.equal(selected,before.section);assert.equal(total,before.total);assert.equal(total,selected==='all'?600:30);
  });
  assert.deepEqual(errors,[]);
  await writeFile(resolve(output,'results.json'),JSON.stringify({checks:checks.length,results:checks,pageErrors:errors},null,2));
  console.log(JSON.stringify({checks:checks.length,results:checks,output},null,2));
} finally {await browser.close();}
