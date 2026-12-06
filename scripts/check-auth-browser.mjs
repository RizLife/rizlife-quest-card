// Optional browser QA: use an installed Playwright module and Chromium browser.
// Logout uses isolated browser fixtures with mocked API responses.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath=process.env.RIZLIFE_PLAYWRIGHT_MODULE;
const {chromium}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:'playwright');
const output=resolve(process.env.RIZLIFE_AUTH_QA_DIR||'.openai/auth-qa');
await mkdir(output,{recursive:true});
const client=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const index=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const styles=[...index.matchAll(/<link rel="stylesheet" href="([\w-]+\.css)"/g)].map(([,file])=>file);
const css=await Promise.all(styles.map(file=>readFile(new URL(`../public/${file}`,import.meta.url),'utf8')));
const auth=client.slice(client.indexOf('const registrationSteps ='),client.indexOf('function trustedInvitationUrl('));
const signin=client.slice(client.indexOf('async function signIn('),client.indexOf('async function signOut('));
const shared=client.slice(client.indexOf('const icons ='),client.indexOf('const formatDate'));
const browser=await chromium.launch({headless:true,...(process.env.RIZLIFE_BROWSER_EXECUTABLE?{executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE}:{})});
const results=[];
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.route('https://rizlife.test/assets/**',async route=>{
    const asset=new URL(route.request().url()).pathname.split('/').pop();
    await route.fulfill({body:await readFile(new URL(`../public/assets/${asset}`,import.meta.url)),contentType:extname(asset)==='.webp'?'image/webp':'image/png'});
  });
  await page.setContent('<!doctype html><html lang="en"><head><base href="https://rizlife.test/"></head><body><div id="app"></div></body></html>');
  await page.addStyleTag({content:css.join('\n')});
  await page.addScriptTag({content:`const app=document.querySelector('#app'); const state={user:null}; ${shared}\n${auth}\n${signin}`});
  const check=async(name,fn)=>{await fn();results.push(name);};
  const assertEyeCentered=async id=>{
    const input=await page.locator(`#${id}`).boundingBox(),button=await page.locator(`button[aria-controls="${id}"]`).boundingBox();
    assert.ok(Math.abs(input.y+input.height/2-button.y-button.height/2)<1,`${id}: visibility control moved`);
    assert.ok(button.x>=input.x+input.width-56 && button.x+button.width<=input.x+input.width+1);
  };
  const fillIdentity=async()=>{
    await page.locator('#register-first-name').fill('María-José');
    await page.locator('#register-last-name').fill("Dela Cruz O'Neil");
    await page.locator('#register-middle-initial').fill('Ñ');
    await page.locator('#register-student-number').fill('APC 123 / A');
  };
  const fillEnrollment=async()=>{
    await page.locator('#register-email').fill('qa.student@student.apc.edu.ph');
    await page.locator('#register-code').fill('RZ-ABC123-DEF456');
  };
  await check('empty identity fields block advancement and focus the first error',async()=>{
    await page.evaluate(()=>registrationPage());
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    assert.equal(await page.locator('#registration-form').getAttribute('data-step'),'0');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'register-first-name');
    assert.equal(await page.locator('#register-first-name').getAttribute('aria-invalid'),'true');
    assert.ok(await page.locator('#register-error').textContent());
  });
  await check('step navigation preserves values and excludes hidden fields from keyboard navigation',async()=>{
    await fillIdentity();
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    assert.equal(await page.locator('#registration-form').getAttribute('data-step'),'1');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'enrollment-title');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'register-email');
    await fillEnrollment();
    await page.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await page.locator('#register-first-name').inputValue(),'María-José');
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    assert.equal(await page.locator('#register-email').inputValue(),'qa.student@student.apc.edu.ph');
  });
  await check('invalid institutional email and code produce associated inline errors',async()=>{
    await page.locator('#register-email').fill('qa@example.com');
    await page.locator('#register-code').fill('bad-code');
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    assert.equal(await page.locator('#registration-form').getAttribute('data-step'),'1');
    assert.equal(await page.locator('#register-email').getAttribute('aria-invalid'),'true');
    assert.match(await page.locator('#register-code-error').textContent(),/join code/);
    await fillEnrollment();
    await page.getByRole('button',{name:'Continue',exact:true}).click();
  });
  await check('password checklist, visibility, mismatch, and review edit links work',async()=>{
    await page.locator('#register-password').fill('StrongPass1');
    assert.equal(await page.locator('.password-requirements .met').count(),4);
    const toggle=page.getByRole('button',{name:'Show password',exact:true});
    await toggle.click();
    assert.equal(await page.locator('#register-password').getAttribute('type'),'text');
    await page.getByRole('button',{name:'Hide password',exact:true}).click();
    await page.locator('#register-confirm').fill('different');
    assert.match(await page.locator('#password-match').textContent(),/do not match/);
    await page.getByRole('button',{name:'Submit registration',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'register-confirm');
    await page.locator('#register-confirm').fill('StrongPass1');
    assert.equal(await page.locator('#password-match').textContent(),'Passwords match.');
    assert.match(await page.locator('#registration-review-details').textContent(),/María-José Ñ. Dela Cruz O'Neil/);
    assert.doesNotMatch(await page.locator('#registration-review-details').textContent(),/StrongPass1/);
    await page.getByRole('button',{name:'Edit identity',exact:true}).click();
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    assert.equal(await page.locator('#register-password').inputValue(),'StrongPass1');
  });
  await check('final submission revalidates earlier steps',async()=>{
    await page.evaluate(()=>document.querySelector('#register-email').value='invalid');
    await page.getByRole('button',{name:'Submit registration',exact:true}).click();
    assert.equal(await page.locator('#registration-form').getAttribute('data-step'),'1');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'register-email');
    await fillEnrollment();
    await page.getByRole('button',{name:'Continue',exact:true}).click();
  });
  await check('network failure preserves registration and restores editable controls',async()=>{
    await page.evaluate(()=>{window.api=async()=>{throw new TypeError('PRIVATE network failure');};});
    await page.getByRole('button',{name:'Submit registration',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#registration-form').dataset.submitting==='false');
    assert.equal(await page.locator('#register-password').inputValue(),'StrongPass1');
    assert.equal(await page.locator('#register-submit').isEnabled(),true);
    assert.equal(await page.getByRole('button',{name:'Edit enrollment'}).isEnabled(),true);
    assert.match(await page.locator('#register-error').textContent(),/Check your connection/);
    assert.doesNotMatch(await page.locator('#register-error').textContent(),/PRIVATE/);
  });
  await check('repeated registration submits make one request while pending',async()=>{
    await page.evaluate(()=>{window.authCalls=0;window.api=()=>{window.authCalls++;return new Promise(()=>{});};});
    await page.getByRole('button',{name:'Submit registration',exact:true}).click();
    await page.evaluate(()=>registerStudent({preventDefault(){}}));
    await assertEyeCentered('register-password');
    await assertEyeCentered('register-confirm');
    assert.equal(await page.evaluate(()=>window.authCalls),1);
    assert.equal(await page.locator('#register-submit').isDisabled(),true);
    assert.match(await page.locator('#register-submit').textContent(),/Submitting registration/);
    assert.equal(await page.getByRole('button',{name:'Sign in',exact:true}).isDisabled(),true);
  });
  await check('login validates empty fields, has accessible toggles, and handles network failure',async()=>{
    await page.evaluate(()=>loginPage());
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'login-email');
    await page.locator('#login-email').fill('qa@student.apc.edu.ph');
    await page.locator('#login-password').fill('StrongPass1');
    await page.getByRole('button',{name:'Show password',exact:true}).click();
    assert.equal(await page.locator('#login-password').getAttribute('type'),'text');
    await page.evaluate(()=>{window.api=async()=>{throw new TypeError('offline');};});
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    assert.match(await page.locator('#login-error').textContent(),/Check your connection/);
    assert.equal(await page.getByRole('button',{name:'Sign in',exact:true}).isEnabled(),true);
  });
  await check('repeated login submits make one bounded request and announce processing',async()=>{
    await page.evaluate(()=>{window.authCalls=0;window.api=(path,options)=>{window.authCalls++;window.hasAuthDeadline=Boolean(options.signal);return new Promise(()=>{});};});
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.evaluate(()=>signIn({preventDefault(){}}));
    await assertEyeCentered('login-password');
    assert.equal(await page.evaluate(()=>window.authCalls),1);
    assert.equal(await page.evaluate(()=>window.hasAuthDeadline),true);
    assert.equal(await page.locator('#auth-request-status').textContent(),'Signing in...');
    assert.equal(await page.getByRole('button',{name:'Create student account'}).isDisabled(),true);
  });
  await check('pending-approval component escapes returned class names and returns to sign in',async()=>{
    await page.evaluate(()=>registrationPendingPage('<img onerror="alert(1)">'));
    assert.equal(await page.locator('.submitted-class img').count(),0);
    assert.match(await page.locator('.approval-status').textContent(),/Pending teacher approval/);
    await page.getByRole('button',{name:'Return to sign in'}).click();
    assert.equal(await page.locator('#login-email').count(),1);
    assert.equal(await page.locator('#register-password').count(),0);
  });
  await check('keyboard-only registration reaches final submission in logical order',async()=>{
    await page.evaluate(()=>registrationPage());
    const next=async(id,text)=>{
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.activeElement.id),id);
      if(text) await page.keyboard.type(text);
    };
    await next('register-first-name','Ana');
    await next('register-last-name','Dela Cruz');
    await next('register-middle-initial','M');
    await next('register-student-number','APC-123');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Continue');
    await page.keyboard.press('Enter');
    await next('register-email','qa.student@student.apc.edu.ph');
    await next('register-code','RZ-ABC123-DEF456');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await next('register-password','StrongPass1');
    await page.keyboard.press('Tab'); // Password visibility control.
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Show password');
    await next('register-confirm','StrongPass1');
    for(let index=0;index<5;index++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'register-submit');
    assert.notEqual(await page.locator('#register-submit').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  });
  await check('input boundaries, labels, and primary button text have sufficient contrast',async()=>{
    const contrast=await page.evaluate(()=>{
      const luminance=color=>{
        const channels=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
        return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
      };
      const ratio=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
      const input=getComputedStyle(document.querySelector('#register-password'));
      const label=getComputedStyle(document.querySelector('label[for="register-password"]'));
      const button=getComputedStyle(document.querySelector('#register-submit'));
      return {boundary:ratio(input.borderColor,input.backgroundColor),label:ratio(label.color,'rgb(250,250,252)'),button:ratio(button.color,button.backgroundColor)};
    });
    assert.ok(contrast.boundary>=3,JSON.stringify(contrast));
    assert.ok(contrast.label>=4.5,JSON.stringify(contrast));
    assert.ok(contrast.button>=4.5,JSON.stringify(contrast));
  });
  await check('identity keeps the footer close and centers the compact form',async()=>{
    await page.setViewportSize({width:1366,height:768});
    await page.evaluate(()=>registrationPage());
    const title=await page.locator('#identity-title').boundingBox();
    const intro=await page.locator('#registration-step-0 .form-intro').boundingBox();
    const rows=await page.locator('.registration-identity-fields').boundingBox();
    const action=await page.getByRole('button',{name:'Continue',exact:true}).boundingBox();
    const footer=await page.locator('#registration-form .auth-switch').boundingBox();
    const content=await page.locator('.auth-content').boundingBox();
    assert.ok(Math.abs(intro.y-title.y-title.height-6)<1,'Heading and subtext are 6px apart');
    assert.ok(Math.abs(rows.y-intro.y-intro.height-20)<1,'Subtext and fields are 20px apart');
    assert.ok(Math.abs(footer.y-action.y-action.height-20)<1,'Footer is 20px below Continue');
    assert.ok(Math.abs(content.y+content.height/2-384)<1,'The whole identity form is vertically centered');
    await page.evaluate(()=>goToRegistrationStep(1));
    const enrollment=await page.locator('#registration-stepper').boundingBox();
    await page.evaluate(()=>goToRegistrationStep(2));
    const security=await page.locator('#registration-stepper').boundingBox();
    assert.ok(Math.abs(enrollment.y-security.y)<=12,'The enrollment and security stepper positions still align');
  });
  for (const [width,height] of [[2560,1440],[1920,1080],[1536,864],[1440,900],[1366,768],[1366,650],[1280,720],[1024,1366],[1024,768],[1023,768],[820,1180],[768,1024],[600,800],[430,932],[412,915],[393,852],[390,844],[360,640],[375,667],[320,568],[1280,640],[1024,600],[1366,380],[720,480],[844,390],[640,360]]) {
    await page.setViewportSize({width,height});
    for (const screen of ['login','identity','enrollment','security','pending']) {
      await page.evaluate(screen=>{
        if(screen==='login') return loginPage();
        if(screen==='pending') return registrationPendingPage('Life and Works of Rizal');
        registrationPage();
        if(screen==='enrollment') goToRegistrationStep(1);
        if(screen==='security') {
          const details={'first-name':'Juan','last-name':'Dela Cruz','student-number':'APC-123',email:'qa.student@student.apc.edu.ph'};
          for(const [key,value] of Object.entries(details)) document.getElementById(`register-${key}`).value=value;
          goToRegistrationStep(2);
        }
      },screen);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px ${screen}: horizontal overflow`);
      for (const control of await page.locator('.auth-form-wrap input:visible, .auth-form-wrap button:visible').all()) {
        const box=await control.boundingBox();
        assert.ok(box.height>=44,`${width}px ${screen}: small target`);
        assert.ok(box.x>=0 && box.x+box.width<=width+1,`${width}px ${screen}: control clipped`);
      }
      for (const input of await page.locator('.auth-form-wrap input:visible').all()) {
        const id=await input.getAttribute('id');
        assert.equal(await page.locator(`label[for="${id}"]`).count(),1);
        assert.ok(await input.getAttribute('autocomplete'));
      }
      if(screen==='identity'){
        const boxes=await Promise.all(['first-name','last-name','middle-initial','student-number'].map(key=>page.locator(`#register-${key}`).boundingBox()));
        const [first,last,middle,id]=boxes;
        if(width>540){
          assert.ok(Math.abs(first.y-last.y)<1 && Math.abs(first.width-last.width)<1,'Names share an equal-width row');
          assert.ok(Math.abs(middle.y-id.y)<1 && middle.width===120,'Middle initial and Student ID share the second row');
          const middleLabel=await page.locator('label[for="register-middle-initial"]').boundingBox();
          assert.ok(Math.abs(middleLabel.y-first.y-first.height-16)<1,'Rows are 16px apart');
          assert.ok(Math.abs(middle.y-middleLabel.y-middleLabel.height-6)<1 && middleLabel.height<20,'Middle initial label is one line with a 6px gap');
          assert.ok(Math.abs(last.x-first.x-first.width-12)<1 && Math.abs(id.x-middle.x-middle.width-12)<1,'Columns are 12px apart');
        }else{
          assert.ok(boxes.every(box=>Math.abs(box.x-first.x)<1 && Math.abs(box.width-first.width)<1),'Identity fields stack at full width');
          assert.ok(boxes.every((box,index)=>index===0||box.y>boxes[index-1].y+boxes[index-1].height),'Stacked fields remain in reading order');
        }
      }
      if(screen==='enrollment'||screen==='security'){
        const [back,next]=await page.locator('.registration-actions:visible button').all();
        const backBox=await back.boundingBox(),nextBox=await next.boundingBox();
        assert.ok(Math.abs(backBox.width-nextBox.width)<1 && backBox.height===44 && nextBox.height===44,`${width}x${height} ${screen}: step action sizes ${JSON.stringify([backBox,nextBox])}`);
      }
      const groupBox=await page.locator('.auth-content').boundingBox(),panelBox=await page.locator('.auth-form-wrap').boundingBox();
      assert.ok(Math.abs(groupBox.x+groupBox.width/2-panelBox.x-panelBox.width/2)<2,`${width}px ${screen}: content is horizontally centered`);
      if (width>=1024) {
        const dimensions=await page.locator('.auth-form-wrap').evaluate(el=>({page:document.documentElement.scrollHeight,panel:el.clientHeight,content:el.scrollHeight}));
        assert.ok(dimensions.page<=height+1,`${width}x${height} ${screen}: desktop page scrolls (${dimensions.page}px)`);
        if(height>=640 && ['login','identity'].includes(screen)) assert.ok(dimensions.content<=dimensions.panel+1,`${width}x${height} ${screen}: the form panel scrolls (${dimensions.content}px)`);
        if(height>=768) assert.ok(dimensions.content<=dimensions.panel+1,`${width}x${height} ${screen}: the form panel scrolls (${dimensions.content}px)`);
        if(height===380 && screen==='security'){
          assert.ok(dimensions.content>dimensions.panel,'Very short desktop allows internal form scrolling');
          await page.locator('#register-submit').scrollIntoViewIfNeeded();
          assert.ok(await page.locator('.auth-form-wrap').evaluate(el=>el.scrollTop>0 && window.scrollY===0),'Submit is reachable through the form panel');
        }
        const brand=await page.locator('.auth-brand').boundingBox();
        assert.ok(Math.abs(brand.width-width*5/11)<1,`${width}px: branding is five elevenths of the viewport`);
        const course=await page.locator('.auth-brand-bottom > div').first().boundingBox();
        assert.ok(course.y>=0 && course.y+course.height<=height,`${width}x${height}: course and checklist fit`);
        if(height>380){
          const story=await page.locator('.auth-story').boundingBox();
          const image=await page.locator('.auth-rizal-visual').boundingBox();
          assert.ok(image.y>=story.y+story.height,`${width}px: illustration overlaps branding text`);
          const bottomClearance=brand.y+brand.height-image.y-image.height;
          const textClearance=image.x-course.x-course.width;
          if(screen==='identity'){
            assert.ok(bottomClearance>=23.5 && textClearance>=23.5,`${width}px: identity illustration needs 24px clearance`);
            assert.ok(image.height<=height*.36+1,`${width}px: identity illustration exceeds 36vh`);
          }else{
            assert.ok(Math.abs(bottomClearance)<2,`${width}px: artwork floats above panel bottom`);
            assert.ok(textClearance>=-1,`${width}px: artwork overlaps course details`);
          }
        }
        if(screen==='login'&&height>=640){
          const group=await page.locator('.auth-content').boundingBox(),panel=await page.locator('.auth-form-wrap').boundingBox();
          assert.ok(Math.abs(group.x+group.width/2-panel.x-panel.width/2)<2,'Form horizontally centered');
          assert.ok(Math.abs(group.y+group.height/2-height/2)<=24,'Whole form group optically centered');
        }
      }else{
        assert.equal(await page.locator('.auth-brand').isVisible(),false);
        assert.ok(await page.locator('.mobile-brand').isVisible());
      }
      if (([1920,1440,1366,1280,768,390,375,360].includes(width) && ['login','identity','security'].includes(screen))) await page.screenshot({path:resolve(output,`${screen}-${width}x${height}.png`),fullPage:true});
    }
    results.push(`responsive layout and accessible controls: ${width}x${height} (five screens)`);
  }
  await check('200 percent text scaling preserves content and scrolling access',async()=>{
    await page.setViewportSize({width:1024,height:600});
    await page.evaluate(()=>{document.documentElement.style.fontSize='32px';loginPage()});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('#login-button').scrollIntoViewIfNeeded();
    assert.ok(await page.locator('#login-button').isVisible());
    await page.evaluate(()=>document.documentElement.style.fontSize='');
  });
  await check('keyboard-sized mobile viewport keeps focused fields and submit reachable',async()=>{
    await page.setViewportSize({width:390,height:400});
    await page.evaluate(()=>loginPage());
    await page.locator('#login-password').focus();
    await page.locator('#login-password').scrollIntoViewIfNeeded();
    const box=await page.locator('#login-password').boundingBox();
    assert.ok(box.y>=0 && box.y+box.height<=400);
    await page.locator('#login-button').scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
  assert.deepEqual(pageErrors,[]);
  const logoutPage=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const logoutErrors=[];
  const fixtureOrigin='https://rizlife.test';
  let signedIn=false, logoutRequests=0, failLogout=null;
  logoutPage.on('pageerror',error=>logoutErrors.push(error.message));
  await logoutPage.addInitScript(()=>{
    const replace=history.replaceState.bind(history);
    history.replaceState=(value,...args)=>{
      if(value?.loggedOut)window.modalWasClosedBeforeNavigation=!document.querySelector('#modal');
      return replace(value,...args);
    };
  });
  await logoutPage.route('**/*',async route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!==fixtureOrigin)return route.abort();
    if(pathname==='/api/auth/options')return route.fulfill({json:{portal:'combined',microsoftStudentSignIn:false}});
    if(pathname==='/api/logout'){
      assert.equal(route.request().method(),'POST');
      logoutRequests++;
      if(logoutRequests===1){
        await failLogout;
        return route.abort('internetdisconnected');
      }
      signedIn=false;
      return route.fulfill({json:{ok:true}});
    }
    if(pathname==='/api/me'&&signedIn){
      return route.fulfill({json:{user:{id:'student-qa',name:'QA Student',email:'qa@student.apc.edu.ph',role:'student'}}});
    }
    if(pathname==='/api/student/card')return route.fulfill({json:{quests:[]}});
    if(pathname==='/api/student/classes')return route.fulfill({json:{classes:[]}});
    if(pathname==='/api/student/rewards')return route.fulfill({json:{frames:[],certificates:[],progress:[]}});
    if(pathname==='/api/profile')return route.fulfill({json:{profile:{name:'QA Student',email:'qa@student.apc.edu.ph',role:'student'}}});
    if(pathname.startsWith('/api/'))return route.fulfill({status:401,json:{error:'Sign in required.'}});
    const file=pathname==='/'||/^\/(?:overview|tasks|reviews|classes|quests|submissions)(?:\/|$)/.test(pathname)?'/index.html':pathname;
    const contentTypes={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png'};
    const contentType=contentTypes[extname(file)];
    if(!contentType)return route.abort();
    return route.fulfill({body:await readFile(new URL(`../public${file}`,import.meta.url)),contentType});
  });
  const logoutDialog=logoutPage.getByRole('dialog',{name:'Log out',exact:true});
  const loginHeading=logoutPage.getByRole('heading',{name:'Welcome back.'});
  const logoutToast=logoutPage.locator('#toast.logout-toast.show');
  const trigger=logoutPage.getByRole('button',{name:/^Open profile menu/}).filter({visible:true});
  const openLogout=async()=>{
    await trigger.click();
    await logoutPage.getByRole('menuitem',{name:'Log Out'}).click();
    await logoutDialog.waitFor();
  };
  await check('normal login loads with no logout notification',async()=>{
    await logoutPage.goto(fixtureOrigin);
    await loginHeading.waitFor();
    assert.equal(await logoutToast.count(),0);
    signedIn=true;
    await logoutPage.goto(`${fixtureOrigin}/#overview`);
    await logoutPage.reload();
    await trigger.waitFor({timeout:8000}).catch(async error=>{
      throw new Error(`Logout fixture workspace did not load: ${await logoutPage.locator('#app').innerText()}`,{cause:error});
    });
  });
  await check('logout dialog traps focus, closes when idle, and restores the profile trigger',async()=>{
    await openLogout();
    const cancel=logoutDialog.getByRole('button',{name:'Cancel'});
    assert.equal(await cancel.evaluate(node=>node===document.activeElement),true);
    await logoutPage.keyboard.press('Shift+Tab');
    assert.equal(await logoutDialog.getByRole('button',{name:'Close',exact:true}).evaluate(node=>node===document.activeElement),true);
    await logoutPage.keyboard.press('Shift+Tab');
    assert.equal(await logoutDialog.getByRole('button',{name:'Log out',exact:true}).evaluate(node=>node===document.activeElement),true);
    await logoutPage.keyboard.press('Tab');
    assert.equal(await logoutDialog.getByRole('button',{name:'Close',exact:true}).evaluate(node=>node===document.activeElement),true);
    assert.equal(Math.round((await logoutDialog.boundingBox()).width),400);
    assert.equal(await logoutDialog.evaluate(node=>getComputedStyle(node).animationName),'none');
    await logoutPage.keyboard.press('Escape');
    await logoutDialog.waitFor({state:'detached'});
    assert.equal(await trigger.evaluate(node=>node===document.activeElement),true);
    await trigger.click();
    await logoutPage.getByRole('menuitem',{name:'View Profile'}).click();
    await logoutPage.getByRole('button',{name:'Log out',exact:true}).click();
    await logoutDialog.waitFor();
    await logoutPage.mouse.click(4,4);
    await logoutDialog.waitFor({state:'detached'});
    assert.equal(await trigger.evaluate(node=>node===document.activeElement),true);
  });
  await check('pending logout locks every exit and double submit; offline failure restores controls',async()=>{
    let completeFailure;
    failLogout=new Promise(resolve=>{completeFailure=resolve;});
    try{
      await openLogout();
      const submit=logoutDialog.locator('.logout-submit');
      const box=()=>submit.evaluate(node=>{
        const {width,height}=node.getBoundingClientRect();
        return {width,height};
      });
      const idle=await box();
      await submit.click();
      await logoutDialog.getByRole('button',{name:'Logging out...'}).waitFor();
      const pending=await box();
      assert.deepEqual(pending,idle);
      assert.equal(await logoutDialog.getAttribute('aria-busy'),'true');
      assert.equal(await logoutDialog.locator('button:disabled').count(),3);
      assert.equal(await submit.evaluate(node=>getComputedStyle(node).opacity),'0.85');
      await logoutPage.keyboard.press('Escape');
      await logoutPage.keyboard.press('Tab');
      await logoutPage.mouse.click(4,4);
      assert.equal(await logoutDialog.evaluate(node=>node===document.activeElement),true);
      await submit.evaluate(node=>performLogout(node));
    }finally{
      completeFailure();
    }
    await logoutDialog.getByRole('alert').getByText("Couldn't log out. Please try again.").waitFor();
    assert.equal(logoutRequests,1);
    assert.equal(await logoutDialog.getAttribute('aria-busy'),null);
    assert.equal(await logoutDialog.locator('button:enabled').count(),3);
    assert.equal(await logoutToast.count(),0);
  });
  await check('retry closes the dialog before route replacement and announces logout for four seconds',async()=>{
    await logoutPage.clock.install();
    await logoutDialog.getByRole('button',{name:'Log out',exact:true}).click();
    await loginHeading.waitFor();
    await logoutToast.getByRole('status').getByText("You've been logged out successfully.").waitFor();
    assert.equal(await logoutPage.evaluate(()=>window.modalWasClosedBeforeNavigation),true);
    assert.equal(await logoutPage.evaluate(()=>history.state),null);
    assert.equal(new URL(logoutPage.url()).hash,'');
    assert.equal(logoutRequests,2);
    await logoutPage.clock.fastForward(4000);
    await logoutToast.waitFor({state:'detached'});
  });
  await check('375px logout stacks full-width actions and a dismissed toast stays gone after refresh',async()=>{
    await logoutPage.setViewportSize({width:430,height:667});
    signedIn=true;
    await logoutPage.reload();
    await openLogout();
    assert.equal(await logoutDialog.locator('.dialog-actions').evaluate(node=>getComputedStyle(node).display),'flex');
    await logoutPage.setViewportSize({width:375,height:667});
    await logoutPage.waitForFunction(()=>innerWidth===375);
    const box=await logoutDialog.boundingBox(), cancel=await logoutDialog.getByRole('button',{name:'Cancel'}).boundingBox();
    const submit=logoutDialog.getByRole('button',{name:'Log out',exact:true});
    const action=await submit.boundingBox();
    assert.equal(Math.round(box.x),16);
    assert.equal(Math.round(box.width),343);
    assert.equal(cancel.width,action.width);
    assert.equal(cancel.x,action.x);
    assert.equal(action.y-cancel.y-cancel.height,12);
    assert.equal(action.height,40);
    await submit.click();
    await logoutToast.waitFor();
    const toastBox=await logoutToast.boundingBox();
    assert.ok(Math.abs(toastBox.x+toastBox.width/2-375/2)<1 && toastBox.y===16);
    await logoutToast.getByRole('button',{name:'Dismiss notification'}).click();
    await logoutToast.waitFor({state:'detached'});
    assert.equal(await loginHeading.evaluate(node=>node===document.activeElement),true);
    await logoutPage.reload();
    await loginHeading.waitFor();
    assert.equal(await logoutToast.count(),0);
  });
  assert.deepEqual(logoutErrors,[]);
  await writeFile(resolve(output,'results.json'),JSON.stringify({checks:results.length,results,pageErrors},null,2));
  console.log(JSON.stringify({checks:results.length,results,output},null,2));
} finally {
  await browser.close();
}
