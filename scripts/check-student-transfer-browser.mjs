// Isolated browser fixture; database semantics are covered by student-transfer.test.mjs.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const output=resolve('.openai/student-transfer');await mkdir(output,{recursive:true});
try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('http://localhost/**',route=>route.fulfill({contentType:'text/html',body:'<main class="class-flow" id="roster"></main><p id="toast" role="status"></p>'}));
  await page.goto('http://localhost/transfer-fixture');
  for(const file of ['tokens.css','styles.css','teacher.css','class-flow.css'])await page.addStyleTag({path:resolve('public',file)});
  await page.evaluate(()=>{
    window.state={user:{id:'faculty-fixture',role:'teacher'},sections:[{id:242,owned:true},{id:245,owned:true},{id:252,owned:true}]};
    window.fixtureStudent={id:'student-fixture',name:'Transfer Test Student',student_number:'FIXTURE-1'};
    window.escapeHtml=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
    window.dialogHeader=(category,title)=>`<h2 id="dialog-title">${escapeHtml(title)}</h2>`;
    window.modalSkeleton=()=>'<p>Loading</p>';
    window.closeModal=()=>{document.querySelector('.modal-layer')?.remove();return true;};
    window.openModal=content=>{const layer=document.createElement('div');layer.className='modal-layer';layer.innerHTML=`<section class="dialog" role="dialog" aria-labelledby="dialog-title">${content}</section>`;document.body.append(layer);return layer;};
    window.fixtureSection=242;window.saved=[];window.refreshed=0;
    window.api=async(path,request)=>{
      if(request){const body=JSON.parse(request.body);saved.push(body);fixtureSection=body.sectionId;return {sectionId:body.sectionId,sectionName:'IT'+body.sectionId};}
      return {student:fixtureStudent,current:{id:242,name:'IT242'},history:[],targets:[
        {id:245,name:'IT245',reason:null,cardVersion:'a'.repeat(32),warning:'These sections have different quests. Existing submissions remain with their original quests. Earned points and completion times carry forward; destination rules apply to future work.'},
        {id:252,name:'IT252',reason:null,cardVersion:'b'.repeat(32)},
        {id:999,name:'Other term',reason:'Choose a section in the same academic term.'}]};
    };
    window.enrollmentBusy=(form,busy)=>{for(const control of form.querySelectorAll('button,input,select,textarea'))control.disabled=busy;};
    window.invalidateFacultyPages=()=>{};window.resetLeaderboard=()=>{};window.resetEnrollmentWorkspace=()=>{};
    window.publishLiveChange=()=>{};window.showToast=text=>document.querySelector('#toast').textContent=text;
    window.loadData=async()=>{refreshed++;};window.appRoute={hash:''};
  });
  await page.addScriptTag({path:resolve('public/class-flow.js')});
  await page.addScriptTag({path:resolve('public/student-transfer.js')});
  await page.evaluate(()=>{
    filteredClassRoster=students=>students;classFlowSettings=()=>({});classStudentReviewUrl=()=>'/reviews/fixture';classFlowLocation=()=>({});
    document.querySelector('#roster').innerHTML=classRosterResults({section:{id:242,owned:true}},[fixtureStudent]);
  });
  for(const width of [375,768,1366,1920]){
    await page.setViewportSize({width,height:900});
    const review=page.getByRole('link',{name:'View reviews',exact:true}),edit=page.getByRole('button',{name:'Edit section for Transfer Test Student'});
    assert.ok(await review.isVisible());assert.ok(await edit.isVisible());
    const a=await review.boundingBox(),b=await edit.boundingBox();
    assert.ok(a.height>=44&&b.height>=44);assert.ok(a.x+a.width<=b.x||a.y+a.height<=b.y||b.y+b.height<=a.y);
    await edit.focus();assert.equal(await edit.evaluate(e=>e.matches(':focus-visible')),true);
    await page.screenshot({path:resolve(output,`roster-${width}.png`),fullPage:true});
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>[e.tagName,e.className,Math.round(e.getBoundingClientRect().right)])),[]);
  }
  await page.getByRole('button',{name:'Edit section for Transfer Test Student'}).click();
  await page.getByLabel('New section').selectOption('245');
  await page.getByText('These sections have different quests.',{exact:false}).waitFor();
  const save=page.getByRole('button',{name:'Save section'});assert.equal(await save.isDisabled(),true);
  assert.equal(await page.getByLabel('New section').locator('option[value="252"]').isDisabled(),false);
  assert.equal(await page.getByLabel('New section').locator('option[value="999"]').evaluate(option=>option.disabled),true);
  await page.getByText('Why some sections are unavailable').click();
  await page.locator('details li').filter({hasText:'Choose a section in the same academic term.'}).waitFor();
  await page.getByRole('checkbox').check();assert.equal(await save.isEnabled(),true);
  await page.screenshot({path:resolve(output,'confirmation.png'),fullPage:true});
  await save.click();await page.getByText('Section changed to IT245.',{exact:false}).waitFor();
  assert.deepEqual(await page.evaluate(()=>({section:fixtureSection,saves:saved.length,refreshed})),{section:245,saves:1,refreshed:1});
  assert.deepEqual(errors,[]);console.log('Roster actions verified at 375, 768, 1366, 1920px; destination reasons, acknowledgement and save refresh passed.');
}finally{await browser.close();}
