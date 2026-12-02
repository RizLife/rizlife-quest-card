// Loopback UI fixture only. Backend helper and PostgreSQL permissions are tested separately.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 let code=null,revoked=false,serial=0,posts=0,fail=false,hold;
 let release;const initial=new Promise(resolve=>release=resolve);hold=initial;
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 await page.route('**/api/teacher/sections/*/join-code',async route=>{
  const request=route.request();if(hold)await hold;
  if(fail)return route.fulfill({status:503,json:{error:'Invitation code service unavailable.'}});
  if(request.method()==='POST'){posts++;const body=request.postDataJSON();if(body.replace||!code)code=`RZ-${String(++serial).padStart(6,'0')}-ABCDEF`;revoked=false;}
  if(request.method()==='DELETE'){code=null;revoked=true;}
  await route.fulfill({json:request.method()==='GET'?{active:Boolean(code),revoked,code,recoverable:Boolean(code)}:{code}});
 });
 await page.goto('http://127.0.0.1:8876/classes/my-classes/1?portal=teacher');
 const panel=page.locator('.class-enrollment');
 await panel.getByRole('button',{name:'Loading code',exact:true}).waitFor();assert.ok(await panel.getByRole('button').isDisabled());assert.equal(await panel.getByText('Create code',{exact:true}).count(),0);
 hold=null;release();await panel.getByRole('button',{name:'Create code',exact:true}).click();
 const dialog=page.locator('.dialog');await dialog.getByRole('button',{name:'Create code',exact:true}).click();
 await panel.getByRole('button',{name:'View code',exact:true}).waitFor();assert.equal(posts,1);const first=code;
 await dialog.getByRole('button',{name:'Copy invitation code',exact:true}).click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),first);
 await dialog.getByRole('button',{name:'Close',exact:true}).click();await page.reload();await panel.getByRole('button',{name:'View code',exact:true}).click();
 assert.equal(await page.locator('#teacher-join-code').textContent(),first);assert.equal(posts,1,'Viewing and refreshing must not generate a code');
 await dialog.getByRole('button',{name:'Replace code',exact:true}).click();await page.locator('.confirmation-dialog').getByRole('button',{name:'Replace code',exact:true}).click();
 await page.waitForFunction(first=>document.querySelector('#teacher-join-code')?.textContent!==first,first);assert.notEqual(code,first);assert.equal(posts,2);
 await dialog.getByRole('button',{name:'Revoke code',exact:true}).click();await page.locator('.confirmation-dialog').getByRole('button',{name:'Revoke code',exact:true}).click();await panel.getByRole('button',{name:'Generate new code',exact:true}).waitFor();
 await dialog.getByRole('button',{name:'Generate new code',exact:true}).click();await panel.getByRole('button',{name:'View code',exact:true}).waitFor();assert.equal(posts,3);
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 await mkdir('.openai/invitation-code',{recursive:true});
 for(const width of [375,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:`.openai/invitation-code/active-${width}.png`,fullPage:true});}
 fail=true;await page.reload();await panel.getByRole('button',{name:'Retry code status',exact:true}).waitFor();assert.equal(await panel.getByRole('button',{name:'Create code',exact:true}).count(),0);
 fail=false;await panel.getByRole('button',{name:'Retry code status',exact:true}).click();await panel.getByRole('button',{name:'View code',exact:true}).waitFor();
 await page.goto('http://127.0.0.1:8876/classes/shared-classes/faculty-2/3?portal=teacher');await page.getByRole('table',{name:'Class List'}).waitFor();assert.equal(await panel.count(),0);assert.equal(await page.getByRole('button',{name:'View code',exact:true}).count(),0);
 assert.deepEqual(errors,[]);console.log('Passed loading/error states, create, immediate status update, copy, view, reload persistence, regeneration, revocation, shared UI and 3 widths (isolated fixtures).');
}finally{await browser.close();}
