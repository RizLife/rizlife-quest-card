// Run with the isolated preview server on port 8876. All content below is synthetic.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base='http://127.0.0.1:8876';
const longInstructions=[
  '### Part A: Visit the APC Library',
  'Read the catalogue.\nKeep this second line.',
  '- Books and biographies\n- **E-books**\n- Journals or theses',
  '### Part B: Community Library Visit',
  '3. Talk to the librarian.\n4. Record *one* finding.',
  'Sample output: <img src=x onerror="alert(1)">',
  ...Array.from({length:18},(_,index)=>`Example ${index+1}: Describe a source from the collection and explain what it adds.`),
  'Final line: keep your original notes.',
].join('\n\n').replaceAll('\n','\r\n');
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.goto(base+'/quests?portal=student');
  const tile=page.locator('.quest-ball-tile:not(:disabled)').first();
  await tile.waitFor();
  const dialog=page.locator('.quest-details-drawer');
  for(const [width,description,types,mode] of [
    [1440,'Read the passage.\nBring your own notes.',['link'],'either'],
    [768,longInstructions,['image'],'either'],
    [375,longInstructions,['link','image'],'both'],
    [320,longInstructions,['link','image'],'either'],
  ]){
    await page.setViewportSize({width,height:800});
    const id=await tile.getAttribute('data-quest-id');
    await page.evaluate(({id,description,types,mode})=>{
      const quest=state.student.quests.find(item=>String(item.id)===id);
      Object.assign(quest,{description,submission:null,evidence_policy:{types,mode,instructions:'Use your original work.'}});
    },{id,description,types,mode});
    await tile.click();await dialog.waitFor();
    assert.deepEqual(await dialog.locator(':scope > section > h3').allTextContents().then(items=>items.map(label=>label.trim())),['Instructions','Evidence Requirements']);
    assert.equal(await dialog.getByText('Use your original work.',{exact:true}).count(),1);
    if(mode==='both'){
      assert.ok(await dialog.locator('#policy-proof-link[required]').isVisible());
      assert.equal(await dialog.locator('#evidence-image').getAttribute('required'),'');
    }else if(types.length===1){
      assert.equal(await dialog.locator('.segmented').count(),0);
      assert.equal(await dialog.locator('#evidence-image').count(),Number(types[0]==='image'));
    }else{
      await dialog.getByText('Image upload',{exact:true}).click();
      assert.equal(await dialog.locator('#evidence-value').isVisible(),false);
      assert.equal(await dialog.locator('#evidence-image').getAttribute('required'),'');
    }
    const prose=dialog.locator('.quest-instructions');
    if(description===longInstructions){
      assert.equal(await prose.locator('ul li').count(),3);
      assert.equal(await prose.locator('ol li').first().getAttribute('value'),'3');
      assert.equal(await prose.locator('strong').textContent(),'E-books');
      assert.equal(await prose.locator('img').count(),0);
      assert.match(await prose.textContent(),/<img src=x/);
      await dialog.evaluate(element=>{assertScroll(element);function assertScroll(target){if(target.scrollHeight<=target.clientHeight)throw Error('Expected long content to scroll');target.scrollTop=target.scrollHeight;}});
      const close=await dialog.getByRole('button',{name:'Close',exact:true}).boundingBox();
      assert.ok(close.y>=0&&close.y+close.height<=800);
    }else assert.equal(await prose.innerText(),description);
    assert.ok(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth));
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
  }
  await page.goto(base+'/tasks/my-classes/1?portal=teacher');
  await page.locator('.course-slot.published').first().click();
  const field=page.locator('#task-description');
  await field.fill('Title\nOriginal line');
  await field.evaluate(input=>input.setSelectionRange(6,19));
  await page.getByRole('button',{name:'Bold',exact:true}).click();
  assert.equal(await field.inputValue(),'Title\n**Original line**');
  assert.deepEqual(errors,[]);
  console.log('Passed short and long content, unsafe markup escaping, four viewport widths, sticky close, all evidence policies, and faculty formatting.');
}finally{await browser.close();}
