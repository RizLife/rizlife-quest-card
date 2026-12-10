// Run with scripts/preview-workspace.mjs. All names and records are illustrative.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base=`http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT||8876}`;
const output='.openai/scholar-navigation';
const term='AY 2026–2027 · Semester 1';
const date='2026-12-01T02:00:00Z';
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'];
const names=['Andrea Cruz','Daniel Reyes'];
const frames=['bronze','silver','gold','emerald','royal','conqueror'].map((id,index)=>({
  id,artwork:id,milestone:index===5?24:index*5,visible:true,available:true,unlocked:true,
  name:['Bronze Scholar','Silver Explorer','Golden Reformist','Emerald Patriot','Royal Scholar','RizLife Conqueror'][index]
}));
const templates=[{version:1,heading:'Certificate of Completion',award_title:'RizLife Conqueror',course_title:'Life and Works of Rizal',
  achievement:'Completed all 24 required quests.',palette:'ivory',available:true}];
const badges=[{id:'first',name:'First Achievement',description:'Verify your first quest.',minimum_verified:1,
  minimum_percent:0,position:1,icon:'book',visible:true,available:true}];
const sections=[
  {id:1,name:'IT242',owned:true,finalized:true,framesEnabled:true,teacher:'Dr. Maria Santos',teacherId:'faculty-1'},
  {id:2,name:'IT245',owned:true,finalized:false,framesEnabled:true,teacher:'Dr. Maria Santos',teacherId:'faculty-1'},
  {id:3,name:'IT243',owned:false,finalized:true,framesEnabled:true,teacher:'Antonio Reyes',teacherId:'faculty-2'}
];
const errors=[];

async function makePage(){
  const page=await browser.newPage({viewport:{width:1440,height:950},reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.route('**/api/leaderboard?*',route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.get('scope')==='catalog')return route.fulfill({json:{sections:sections.map((section,index)=>({
      ...section,teacher_id:section.teacherId,teacher_name:section.teacher,eligible:index===0?2:1,
      verified:index===0?48:0,completion:index===0?100:null
    }))}});
    return route.fulfill({json:{section:sections[0],personal:{name:'You',verified:24,assigned:24,rank:1,self:true},
      rows:[],podium:[],total:0,page:1,pageSize:20,summary:{verified:48,completion:100}}});
  });
  return page;
}

async function capture(page,name){
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('toast')).opacity==='0');
  for(const width of [1440,768,375,320]){
    await page.setViewportSize({width,height:950});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${name} at ${width}px`);
    const dialog=page.locator('#modal .dialog');
    const modalOpen=Boolean(await dialog.count());
    if(modalOpen)assert.ok(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth),`${name} dialog at ${width}px`);
    if(width===1440||width===375){
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:`${output}/${name}-${width}.png`,fullPage:!modalOpen});
    }
  }
  await page.setViewportSize({width:1440,height:950});
}

const primary=(page,name)=>page.getByRole('navigation',{name:'Hall of Scholars views'}).getByRole('link',{name,exact:true});
const certificates=(page,name)=>page.getByRole('navigation',{name:'Certificate views'}).getByRole('link',{name,exact:true});
const selected=async locator=>assert.equal(await locator.getAttribute('aria-current'),'page');

try{
  await mkdir(output,{recursive:true});
  const owner=await makePage();
  const history=[];
  const actions=[];
  await owner.route('**/api/teacher/rewards-catalog',route=>route.fulfill({status:403,json:{error:'Catalog manager grant required'}}));
  await owner.route('**/api/teacher/certificates*',route=>{
    const params=new URL(route.request().url()).searchParams;
    if(route.request().method()==='POST'){
      const payload=route.request().postDataJSON();
      actions.push(payload);
      if(payload.action==='revoke'){
        Object.assign(history.find(row=>row.id===payload.id),{revoked_at:date,reason:payload.reason});
        return route.fulfill({json:{revoked:true}});
      }
      for(const {student} of payload.recipients){
        const prior=history.find(row=>row.student===student);
        history.unshift({id:`00000000-0000-4000-8001-00000000000${history.length+1}`,section_id:1,
          section_name:'IT242',student,recipient:names[ids.indexOf(student)],term,issued_at:date,replaces:prior?.id});
      }
      return route.fulfill({json:{issued:payload.recipients.length}});
    }
    const directory=params.get('access')==='shared'&&!params.has('section');
    const section=Number(params.get('section')||1);
    const rows=names.map((name,index)=>({name,student:ids[index],eligible:true,verified:24,section,
      active:history.some(item=>item.student===ids[index]&&!item.revoked_at)}));
    return route.fulfill({json:{sections,frames,templates,history,rows:directory?[]:rows.filter(row=>row.name.includes(params.get('search')||'')),
      publicVerificationEnabled:false,canManageRewards:false}});
  });
  await owner.goto(`${base}/leaderboard?portal=teacher`);
  await owner.getByRole('link',{name:/IT242.*2 students/}).waitFor();
  await selected(primary(owner,'Rankings'));
  await capture(owner,'faculty-rankings');
  await primary(owner,'Certificates').click();
  await owner.getByRole('link',{name:'IT242',exact:true}).click();
  await owner.getByRole('checkbox',{name:/Select Andrea/}).waitFor();
  await selected(primary(owner,'Certificates'));
  await capture(owner,'faculty-recipients');
  await certificates(owner,'Certificate templates').click();
  await owner.getByRole('link',{name:'Preview with a recipient'}).click();
  assert.equal(await owner.getByLabel('Preview template').inputValue(),'1');
  assert.match(await owner.getByRole('link',{name:'Preview',exact:true}).first().getAttribute('href'),/template=1$/);
  await owner.getByRole('button',{name:'Select eligible on this page'}).click();
  assert.equal(await owner.locator('#certificate-selection-count').textContent(),'2');
  await owner.getByRole('button',{name:/Issue selected/}).click();
  await owner.getByRole('button',{name:'Approve and issue'}).click();
  await owner.getByText('2 certificates issued.').waitFor();
  await certificates(owner,'Issuance history').click();
  await owner.getByRole('button',{name:'Revoke',exact:true}).first().click();
  await owner.getByRole('textbox',{name:'Reason for revocation'}).fill('Correct the recipient display name.');
  await owner.getByRole('dialog').getByRole('button',{name:'Revoke',exact:true}).click();
  await owner.getByRole('link',{name:'Find recipient to reissue'}).waitFor();
  await capture(owner,'faculty-history');
  await owner.getByRole('link',{name:'Find recipient to reissue'}).click();
  await owner.getByRole('checkbox',{name:/Select Daniel/}).check();
  assert.equal(await owner.locator('#certificate-selection-count').textContent(),'1');
  await owner.getByRole('button',{name:/Issue selected/}).click();
  await owner.getByRole('button',{name:'Approve and issue'}).click();
  await owner.getByText('1 certificate issued.').waitFor();
  assert.deepEqual(actions.map(action=>action.action),['issue','revoke','issue']);
  await owner.getByRole('link',{name:'Shared classes',exact:true}).click();
  await owner.getByRole('link',{name:'Antonio Reyes',exact:true}).click();
  await owner.getByRole('link',{name:'IT243',exact:true}).click();
  await owner.getByText('Andrea Cruz',{exact:true}).waitFor();
  assert.equal(await owner.getByRole('button',{name:/Issue selected/}).count(),0);
  assert.equal(await owner.getByRole('checkbox').count(),0);
  await primary(owner,'Rewards').click();
  await owner.getByRole('link',{name:/Scholar Profile Frames/}).click();
  await owner.getByText('RizLife Conqueror',{exact:true}).waitFor();
  assert.equal(await owner.getByRole('button',{name:'Edit',exact:true}).count(),0);
  await owner.goBack();
  await owner.getByRole('link',{name:/Achievement Badges/}).click();
  await owner.getByText(/require a rewards catalog manager grant/).waitFor();

  const manager=await makePage();
  await manager.route('**/api/teacher/rewards-catalog',route=>route.fulfill({json:{frames,badges,templates}}));
  await manager.goto(`${base}/leaderboard?portal=teacher&workspace=rewards`);
  await manager.getByRole('link',{name:/Scholar Profile Frames/}).waitFor();
  await selected(primary(manager,'Rewards'));
  await capture(manager,'faculty-rewards');
  await manager.getByRole('link',{name:/Scholar Profile Frames/}).click();
  await manager.getByRole('button',{name:'Edit',exact:true}).last().click();
  await manager.getByRole('heading',{name:'Edit profile frame'}).waitFor();
  await capture(manager,'faculty-frame-editor');
  await manager.keyboard.press('Escape');
  await manager.getByRole('navigation',{name:'Breadcrumb'}).getByRole('link',{name:'Rewards'}).click();
  await manager.getByRole('link',{name:/Achievement Badges/}).click();
  await manager.getByRole('button',{name:'Edit',exact:true}).click();
  await manager.getByRole('heading',{name:'Edit achievement badge'}).waitFor();
  await manager.keyboard.press('Escape');
  await manager.goto(`${base}/leaderboard?workspace=certificates&view=templates`);
  await selected(certificates(manager,'Certificate templates'));
  await manager.getByRole('button',{name:'Preview or duplicate'}).click();
  await manager.getByRole('textbox',{name:'Certificate heading'}).fill('RizLife Conqueror Award');
  await manager.locator('[data-reward-preview]').getByText('RizLife Conqueror Award').waitFor();
  await capture(manager,'faculty-template-editor');
  await manager.keyboard.press('Escape');
  await manager.reload();
  await manager.getByRole('button',{name:'Create template draft'}).waitFor();

  const student=await makePage();
  let equipped='bronze', complete=false;
  await student.route('**/api/me',route=>route.fulfill({json:{user:{id:'student-1-1',role:'student',name:names[0],email:'andrea@student.apc.edu.ph'}}}));
  await student.route('**/api/profile',route=>route.fulfill({json:{profile:{role:'student',name:names[0],email:'andrea@student.apc.edu.ph',studentNumber:'EXAMPLE-01'}}}));
  await student.route('**/api/student/rewards/help',route=>{
    assert.equal(route.request().postDataJSON().question,'How do I unlock the next frame?');
    return route.fulfill({json:{answer:'Verify 10 quests to unlock the Golden Reformist frame.'}});
  });
  await student.route('**/api/student/rewards',route=>{
    if(route.request().method()==='PATCH')equipped=route.request().postDataJSON().frame;
    return route.fulfill({json:{equipped,frames:complete?frames:frames.map((frame,index)=>({...frame,unlocked:index<2})),hasNotices:false,progress:[
      {section:'IT242',sectionId:1,term,verified:complete?24:7,framesEnabled:true,finalized:true},
      {section:'IT245',sectionId:2,term,verified:24,framesEnabled:complete,finalized:true}
    ],certificates:[{section:'IT242',sectionId:1,term,id:ids[0],issuedAt:date,issuer:'Dr. Maria Santos'}]}});
  });
  await student.goto(`${base}/leaderboard?portal=student`);
  await primary(student,'My Certificates').waitFor();
  await capture(student,'student-leaderboard');
  await student.getByRole('button',{name:/Open profile menu/}).filter({visible:true}).click();
  await student.getByRole('menuitem',{name:'View Profile'}).click();
  await student.getByRole('dialog').getByRole('button',{name:'Profile frames'}).click();
  const rewardDialog=student.getByRole('dialog');
  const progress=rewardDialog.getByRole('progressbar',{name:'Verified quest progress toward Golden Reformist'});
  assert.equal(await progress.getAttribute('value'),'7');
  assert.equal(await progress.getAttribute('max'),'10');
  assert.equal(await rewardDialog.locator('.scholar-frame-collection').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length),3);
  await rewardDialog.getByRole('button',{name:/Golden Reformist.*Locked/}).click();
  assert.equal(await rewardDialog.getByRole('button',{name:'Equip frame',exact:true}).isDisabled(),true);
  await rewardDialog.getByRole('heading',{name:'Bronze Scholar',exact:true}).waitFor();
  await capture(student,'student-frames-modal');
  await rewardDialog.getByText('Ask Rizal about rewards',{exact:true}).click();
  await rewardDialog.getByRole('textbox',{name:'Your question'}).fill('How do I unlock the next frame?');
  await rewardDialog.getByRole('button',{name:'Ask Rizal',exact:true}).click();
  await rewardDialog.getByText('Verify 10 quests to unlock the Golden Reformist frame.',{exact:true}).waitFor();
  await rewardDialog.getByRole('button',{name:'My certificates',exact:true}).click();
  await rewardDialog.getByRole('link',{name:'Download PDF'}).waitFor();
  await student.keyboard.press('Escape');
  complete=true;
  await student.getByRole('button',{name:/Open profile menu/}).filter({visible:true}).click();
  await student.getByRole('menuitem',{name:'View Profile'}).click();
  await student.getByRole('dialog').getByRole('button',{name:'Profile frames'}).click();
  await student.getByRole('button',{name:/RizLife Conqueror/}).click();
  assert.equal(await student.getByRole('dialog').count(),1);
  await student.getByRole('button',{name:'Equip frame',exact:true}).click();
  await student.getByRole('button',{name:/RizLife Conqueror.*Equipped/}).waitFor();
  await student.reload();
  await primary(student,'Profile Frames').click();
  await student.getByRole('button',{name:/RizLife Conqueror.*Equipped/}).waitFor();
  await capture(student,'student-frames');
  await student.getByRole('button',{name:'Unequip frame'}).click();
  await student.getByRole('heading',{name:'No frame'}).waitFor();
  await student.keyboard.press('Escape');
  await primary(student,'My Certificates').click();
  await selected(primary(student,'My Certificates'));
  await student.reload();
  await student.getByText(/Eligible · awaiting faculty issuance/).waitFor();
  assert.equal(await student.getByRole('link',{name:'Download PDF'}).getAttribute('href'),`/api/certificates/${ids[0]}?download=1`);
  await capture(student,'student-certificates');
  await student.goBack();
  await selected(primary(student,'Profile Frames'));
  assert.deepEqual(errors,[]);
  console.log('Scholar navigation browser checks passed at 320, 375, 768, and 1440 px.');
}finally{await browser.close();}
