// Two isolated preview-workspace.mjs instances, with baseline public files on port 8901.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const engines=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await engines[process.env.RIZLIFE_PLAYWRIGHT_BROWSER||'chromium'].launch({executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const output=process.env.RIZLIFE_UI_QA_DIR||'.openai/hall-consistency/screenshots';
const geometry=new Map();
const widths=[320,360,375,390,430,768,1024,1280,1440,1920];
try{
  await mkdir(output,{recursive:true});
  for(const phase of ['before','after']){
    for(const role of ['teacher','student']){
      const base='http://127.0.0.1:'+(phase==='before'?8901:8902);
      const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
      page.setDefaultTimeout(8000);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
      let assigned=24,verified=10;
      await page.route('**/api/leaderboard?*',route=>route.fulfill({json:role==='teacher'?{sections:[
        {id:1,name:'IT242',owned:true,teacher_id:'faculty-1',eligible:2,verified:10,completion:21},
        {id:2,name:'IT245',owned:true,teacher_id:'faculty-1',eligible:1,verified:0,completion:null}
      ]}:{section:{id:1,name:'IT242',term:'2026–2027'},personal:{name:'You',assigned,verified,rank:verified?2:null},
        podium:[],rows:[],total:0,page:1,pageSize:20}}));
      await page.route('**/api/student/rewards',route=>route.fulfill({json:{frames:[],equipped:null,progress:[],certificates:[]}}));
      await page.goto(base+'/leaderboard?portal='+role);
      await page.locator(role==='teacher'?'.class-faculty-list':'.hall-personal').waitFor();
      for(const width of widths){
        await page.setViewportSize({width,height:900});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),role+' '+width);
        if([375,768,1440].includes(width))await page.screenshot({path:`${output}/${role}-${width}-${phase}.png`,fullPage:true});
        if(phase==='after'&&width>900){
          const measure=await page.evaluate(()=>{
            const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return selector.endsWith('h1')?[r.x,r.y,r.height]:[r.x,r.y,r.width,r.height];};
            return ['.sidebar','.sidebar-brand','.nav-context','.sidebar .nav-link','.sidebar-profile-trigger','.hall-page-header h1','.hall-workspace-nav'].map(rect);
          });
          if(role==='teacher')geometry.set(width,measure);
          else assert.deepEqual(measure,geometry.get(width),'Shared layout geometry at '+width);
        }
      }
      if(phase==='after'){
        await page.setViewportSize({width:1440,height:900});
        await page.evaluate(()=>document.documentElement.style.zoom='200%');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'200% CSS zoom overflow');
        await page.evaluate(()=>document.documentElement.style.zoom='');
      }
      if(phase==='after'&&role==='student'){
        await page.setViewportSize({width:375,height:820});
        const primary=page.getByRole('navigation',{name:'Hall of Scholars views'});
        await page.getByRole('link',{name:'Overall RizLife',exact:true}).click();
        await primary.getByRole('link',{name:'Profile Frames',exact:true}).click();
        await page.locator('.hall-awards').getByRole('heading',{name:'Profile Frames'}).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('scope'),'overall');
        await page.reload();
        await page.locator('.hall-awards').getByRole('heading',{name:'Profile Frames'}).waitFor();
        await primary.getByRole('link',{name:'Rankings',exact:true}).click();
        await page.getByRole('link',{name:'Overall RizLife',exact:true}).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('scope'),'overall');
        assigned=0;verified=0;
        await page.reload();
        await page.locator('.hall-personal').getByText('0/24',{exact:true}).waitFor();
        await page.getByText('No quests have been published for your section yet.',{exact:true}).waitFor();
        assert.ok(!(await page.locator('.hall-personal').innerText()).includes('0/0'));
        await page.screenshot({path:`${output}/student-unpublished-375.png`,fullPage:true});
        assigned=4;verified=4;
        await page.reload();
        await page.locator('.hall-personal').getByText('4/24',{exact:true}).waitFor();
        await page.getByText('4 of 24 quests published · 100% of published quests verified.',{exact:true}).waitFor();
        await page.getByRole('heading',{name:'The RizLife Laureate',exact:true}).waitFor();
        await page.screenshot({path:`${output}/student-partial-375.png`,fullPage:true});
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }
  console.log('Hall audit passed at ten widths, with identical desktop shell geometry, URL views, and 0/24 and partial-publishing cases.');
}finally{await browser.close();}
