// Run against two preview-workspace.mjs instances, one with the original public directory.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const engines=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const engine=engines[process.env.RIZLIFE_PLAYWRIGHT_BROWSER||'chromium'];
const browser=await engine.launch({executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const output=process.env.RIZLIFE_UI_QA_DIR||'.openai/sidebar-redesign/screenshots';
const name='Alexandria Beatriz de los Reyes Santos-Villanueva';
const widths=[320,360,375,390,414,430,768,1024,1440];
const sizes=[375,768,1440];
const paths={
  teacher:['/overview','/tasks','/reviews','/classes','/classes/my-classes/1','/leaderboard','/leaderboard?workspace=certificates','/leaderboard?workspace=rewards'],
  student:['/overview','/quests','/submissions','/classes','/leaderboard']
};

async function noOverflow(page,label){
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),label);
}

async function fixture(role,port){
  const origin='http://127.0.0.1:'+port;
  const page=await browser.newPage({viewport:{width:1440,height:850},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(7000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.route('**/api/me',route=>route.fulfill({json:{user:{id:role==='student'?'student-1-1':'faculty-1',name,role,email:'preview@example.test'}}}));
  const section={id:1,name:'AB231 · Rizal',owned:true,finalized:true,teacher:'Faculty',teacher_id:'faculty-1',eligible:1,verified:10,completion:41};
  await page.route('**/api/leaderboard?*',route=>route.fulfill({json:role==='teacher'?{sections:[section]}:
    {section,personal:{name:'You',assigned:24,verified:10},podium:[],rows:[],page:1,pageSize:20,total:0}}));
  const frames=[{id:'gold',name:'Golden Reformist',artwork:'gold',milestone:10,unlocked:true,available:true,visible:true}];
  await page.route('**/api/student/rewards',route=>route.fulfill({json:{frames,equipped:'gold',progress:[{section:section.name,verified:10,framesEnabled:true}],certificates:[]}}));
  await page.route('**/api/teacher/rewards-catalog',route=>route.fulfill({json:{frames,badges:[],templates:[]}}));
  await page.route('**/api/teacher/certificates?*',route=>route.fulfill({json:{sections:[section],templates:[],history:[],rows:[]}}));
  const open=async url=>{
    await page.goto(origin+url+(url.includes('?')?'&':'?')+'portal='+role);
    await page.locator('.app-shell').waitFor({state:'attached'});
    await page.locator('.content [aria-busy=true]').first().waitFor({state:'hidden'});
  };
  return {page,open,errors};
}

try{
  await mkdir(output,{recursive:true});
  for(const role of ['teacher','student']){
    for(const phase of ['before','after']){
      const {page,open,errors}=await fixture(role,phase==='before'?8899:8900);
      const sidebar=page.locator('.sidebar');
      await open('/overview');
      if(role==='student')await sidebar.locator('.scholar-frame-art').waitFor();
      const shot=key=>page.screenshot({path:`${output}/${role}-${key}-${phase}.png`});
      await shot('desktop');
      await sidebar.locator('.sidebar-collapse-button').click();
      await shot('collapsed');
      await page.reload();
      await page.locator('.app-shell.sidebar-collapsed').waitFor();
      await sidebar.locator('.sidebar-collapse-button').click();
      if(phase==='after'){
        const label=sidebar.locator('.sidebar-user-copy b');
        assert.equal(await label.textContent(),name);
        assert.ok(await label.evaluate(node=>node.clientHeight>=2*parseFloat(getComputedStyle(node).lineHeight)-1));
        await sidebar.getByRole('button',{name:/Open profile menu for/}).focus();
        await page.keyboard.press('Enter');
        await page.getByRole('menu').getByText(name,{exact:true}).waitFor();
        await page.keyboard.press('Escape');
        await page.setViewportSize({width:1024,height:390});
        assert.ok(await sidebar.locator('nav').evaluate(nav=>nav.scrollHeight>nav.clientHeight));
        await page.setViewportSize({width:1440,height:850});
      }
      for(const width of sizes.slice(0,2)){
        await page.setViewportSize({width,height:820});
        await shot(String(width));
      }
      await page.setViewportSize({width:375,height:820});
      const menu=page.getByRole('button',{name:role==='student'?'More':'Open navigation',exact:true});
      if(phase==='after'||role==='teacher'){
        await menu.click();
        await shot('drawer');
        if(phase==='after'){
          await sidebar.getByRole('button',{name:/Open profile menu for/}).focus();
          await page.keyboard.press('Enter');
          await sidebar.getByRole('menu').getByText(name,{exact:true}).waitFor();
          await page.keyboard.press('Escape');
          assert.equal(await sidebar.getAttribute('aria-modal'),'true');
          await page.keyboard.press('Escape');
          assert.equal(await menu.getAttribute('aria-expanded'),'false');
          assert.ok(await menu.evaluate(button=>document.activeElement===button));
        }
      }else await shot('drawer');
      for(const url of role==='student'?['/quests','/leaderboard']:['/reviews','/leaderboard']){
        await open(url);
        for(const width of sizes){
          await page.setViewportSize({width,height:820});
          await shot(url.slice(1)+'-'+width);
        }
      }
      if(phase==='after'){
        for(const url of paths[role]){
          await page.setViewportSize({width:1440,height:850});
          await open(url);
          for(const width of widths){
            await page.setViewportSize({width,height:820});
            await noOverflow(page,role+' '+url+' at '+width);
          }
        }
        await page.setViewportSize({width:390,height:760});
        if(role==='student'){
          await open('/quests');
          assert.equal(await page.locator('.quest-ball-tile').count(),24);
          await page.locator('.quest-ball-tile').first().click();
          const dialog=page.getByRole('dialog');
          await dialog.getByRole('heading',{name:'Evidence Requirements'}).waitFor();
          assert.equal(await dialog.getByRole('heading',{name:'Instructions',exact:true}).count(),1);
          await shot('quest-details');
          await page.keyboard.press('Escape');
          await page.getByRole('button',{name:'More',exact:true}).click();
          await sidebar.getByRole('link',{name:'My Classes',exact:true}).click();
          assert.match(page.url(),/\/classes/);
        }else{
          await page.getByRole('button',{name:'Open Ask Rizal',exact:true}).click();
          const input=page.getByRole('textbox',{name:'Ask Rizal a question'});
          await input.fill('Which submissions need review?');
          await page.setViewportSize({width:390,height:420});
          const composer=await input.boundingBox();
          assert.ok(composer.y+composer.height<=421,'The composer stays within a shortened viewport');
          await page.keyboard.press('Escape');
        }
        await page.setViewportSize({width:740,height:390});
        await noOverflow(page,role+' landscape');
        assert.deepEqual(errors,[]);
      }
      await page.close();
    }
  }
  console.log('Both portals passed the sidebar and viewport checks. Before-and-after screenshots saved to '+output);
}finally{await browser.close();}
