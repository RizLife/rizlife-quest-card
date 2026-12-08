// Loopback UI fixtures only. SQL authorization is tested separately in enrollment.test.mjs.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {parseMasterlist} from '../src/server/masterlist.mjs';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base=`http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT||8903}`,output=resolve('.openai/enrollment');await mkdir(output,{recursive:true});
const pending=[{id:1,name:'Juana María Dela Cruz Santos — long name handling',email:'juana@student.apc.edu.ph',student_number:'2026-001',eligibility:'eligible'},
 {id:2,name:'José Rizal Santos',email:'jose@student.apc.edu.ph',student_number:'2026-002',eligibility:'eligible'},
 {id:3,name:'Andrea Garcia',email:'andrea@student.apc.edu.ph',student_number:'2026-003',eligibility:'not_in_masterlist'}];
let revision=1,records=[],saved=[],decisionGate,failDecision=false;
try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.route('**/api/teacher/sections/1/enrollment**',async route=>{
   if(route.request().method()==='POST'){
     if(failDecision)return route.fulfill({status:503,json:{error:'Enrollment service temporarily unavailable. Try again.'}});
     const b=route.request().postDataJSON();saved.push(b);if(decisionGate)await decisionGate;
     for(const id of b.ids){const i=pending.findIndex(r=>r.id===id);if(i>=0)pending.splice(i,1);}
     return route.fulfill({json:{ok:true,status:b.decision,count:b.ids.length}});
   }
   const q=new URL(route.request().url()).searchParams.get('search')||'',rows=pending.filter(r=>(r.name+' '+r.email).toLowerCase().includes(q.toLowerCase()));
   await route.fulfill({json:{revision,rows,total:rows.length,counts:{pending:pending.length,masterlist:records.length,approved:saved.length},page:1,size:50}});
 });
 await page.route('**/api/teacher/sections/1/masterlist**',async route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{revision,rows:records,total:records.length,counts:{pending:pending.length,masterlist:records.length,approved:saved.length}}});
   const b=route.request().postDataJSON(),p=await parseMasterlist(b.file,b.options);
   if(route.request().url().endsWith('/confirm')){records=p.records;revision++;return route.fulfill({json:{ok:true,count:records.length,revision}});}
   const {records:r,...preview}=p;await route.fulfill({json:{...preview,previewTotal:p.rows.length,page:1,revision,existing:0,newRecords:r.length}});
 });
 await page.goto(`${base}/classes/my-classes/1?panel=requests`);
 await page.getByRole('heading',{name:'Enrollment requests',exact:true}).waitFor();
 await page.getByRole('button',{name:'Approve All Eligible',exact:true}).click();
 await page.getByRole('heading',{name:'Review Bulk Approval',exact:true}).waitFor();
 assert.equal(await page.locator('[name=enrollment-selected]:checked').count(),2);
 assert.equal(await page.locator('.enrollment-unmatched li').count(),1);
 await page.locator('[name=enrollment-selected]').last().uncheck();
 await page.screenshot({path:resolve(output,'faculty-bulk-desktop.png'),fullPage:true});
 let releaseDecision;decisionGate=new Promise(resolve=>releaseDecision=resolve);
 await page.getByRole('button',{name:'Confirm enrollment (1)',exact:true}).click();
 assert.equal(await page.locator('.enrollment-dialog').getAttribute('aria-busy'),'true');
 assert.equal(await page.getByRole('button',{name:'Cancel',exact:true}).isDisabled(),true);
 await page.keyboard.press('Escape');assert.equal(await page.locator('#modal').count(),1);
 releaseDecision();decisionGate=null;
 await page.waitForFunction(()=>!document.getElementById('modal'));
 assert.deepEqual(saved[0].ids,[1]);assert.equal(pending.length,2);
 await page.getByRole('link',{name:'Masterlist',exact:true}).click();
 await page.getByRole('button',{name:'Import masterlist',exact:true}).click();
 await page.locator('#masterlist-file').setInputFiles({name:'Existing APC list.csv',mimeType:'text/csv',buffer:Buffer.from('Official APC roster\nStudent Name,School email,Section\nJosé Rizal Santos,jose@student.apc.edu.ph,IT242\nDuplicate,jose@student.apc.edu.ph,IT242\nJuana Santos,juana@student.apc.edu.ph,IT242\nWrong email,wrong@gmail.com,IT242\n')});
 await page.getByRole('button',{name:'Preview import',exact:true}).click();
 await page.getByRole('heading',{name:'Review detected students',exact:true}).waitFor();
 assert.equal(await page.locator('.masterlist-preview article').count(),4);
 assert.equal(await page.getByRole('button',{name:'Confirm import (1)',exact:true}).isEnabled(),true);
 await page.screenshot({path:resolve(output,'faculty-import-desktop.png'),fullPage:true});
 await page.getByRole('button',{name:'Confirm import (1)',exact:true}).click();
 await page.waitForFunction(()=>!document.getElementById('modal'));assert.equal(records.length,1);
 await page.reload();await page.getByRole('heading',{name:'Official masterlist',exact:true}).waitFor();
 for(const width of [375,768,1366,1920]){
   await page.setViewportSize({width,height:width===1366?768:900});
   await page.goto(`${base}/classes/my-classes/1?panel=requests`);await page.getByRole('button',{name:'Approve All Eligible',exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`overflow ${width}`);
   await page.screenshot({path:resolve(output,`faculty-requests-${width}.png`),fullPage:true});
   if(width===375){await page.getByRole('button',{name:'Approve All Eligible',exact:true}).click();await page.locator('.enrollment-choice').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:resolve(output,'faculty-bulk-mobile.png'),fullPage:true});await page.keyboard.press('Escape');
     await page.getByRole('link',{name:'Masterlist',exact:true}).click();await page.getByRole('button',{name:'Import masterlist',exact:true}).click();
     await page.locator('#masterlist-file').setInputFiles({name:'Sections.csv',mimeType:'text/csv',buffer:Buffer.from('Email,Section\njose@student.apc.edu.ph,IT242\nana@student.apc.edu.ph,IT243')});
     await page.getByRole('button',{name:'Preview import',exact:true}).click();await page.getByRole('heading',{name:'Review detected students',exact:true}).waitFor();
     assert.equal(await page.locator('#masterlist-confirm').isDisabled(),true);
     await page.getByLabel('Import section',{exact:true}).selectOption('IT242');await page.waitForFunction(()=>!document.querySelector('#masterlist-confirm').disabled);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:resolve(output,'faculty-import-mobile.png'),fullPage:true});
     await page.locator('#masterlist-confirm').scrollIntoViewIfNeeded();const bounds=await page.locator('#masterlist-confirm').boundingBox();assert.ok(bounds.y>=0&&bounds.y+bounds.height<=900);
     await page.screenshot({path:resolve(output,'faculty-import-mobile-confirm.png'),fullPage:true});await page.keyboard.press('Escape');
   }
 }
 await page.goto(`${base}/classes/my-classes/1?panel=requests`);await page.locator('.enrollment-record').first().waitFor();
 await page.locator('.enrollment-record').filter({hasText:'Andrea Garcia'}).getByRole('button',{name:'Review request'}).click();
 await page.getByRole('button',{name:'Confirm enrollment',exact:true}).click();await page.getByText('Enter a verification note of at least 8 characters.',{exact:true}).waitFor();
 await page.locator('#enrollment-reason').fill('Confirmed against the official registrar list.');
 failDecision=true;await page.getByRole('button',{name:'Confirm enrollment',exact:true}).click();await page.locator('#enrollment-error').filter({hasText:'temporarily unavailable'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Cancel',exact:true}).isEnabled(),true);failDecision=false;
 await page.getByRole('button',{name:'Confirm enrollment',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('modal'));
 assert.equal(saved.at(-1).reason,'Confirmed against the official registrar list.');
 await page.goto(`${base}/classes/shared-classes/faculty-2/3`);await page.getByRole('table',{name:'Class List'}).waitFor();assert.equal(await page.locator('.enrollment-tabs').count(),0);
 await page.setViewportSize({width:375,height:812});
 await page.route('**/api/me',r=>r.fulfill({json:{user:{id:'student-1-1',name:'Ana Santos',role:'student',student_number:'2026-1-1'}}}));
 await page.route('**/api/student/classes',r=>r.fulfill({json:{classes:[],requests:[{id:8,status:'pending',sections:{name:'IT242'}}]}}));
 await page.goto(`${base}/classes`);await page.getByText('Awaiting teacher approval',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:resolve(output,'student-pending-mobile.png'),fullPage:true});
 let joins=0;await page.route('**/api/join-codes/redeem',r=>{joins++;return r.fulfill({json:{status:'pending',section:{id:1,name:'IT242'}}});});
 await page.locator('#student-join-code').fill('RZ-ABC123-DEF456');await page.getByRole('button',{name:'Request to join',exact:true}).click();await page.getByText('Awaiting teacher approval',{exact:true}).waitFor();assert.equal(joins,1);
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'browser-results.json'),JSON.stringify({passed:true,widths:[375,768,1366,1920],savedDecisions:saved.length,consoleErrors:errors},null,2));
 console.log('Passed import preview/confirmation, bulk selection/deselection, refresh URL, owner-only navigation, four responsive widths and student pending status.');
}finally{await browser.close();}
