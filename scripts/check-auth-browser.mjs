// Optional browser QA: use an installed Playwright module and Chromium browser.
// No Supabase connection, account creation, or successful authentication is simulated.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath=process.env.RIZLIFE_PLAYWRIGHT_MODULE;
const {chromium}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:'playwright');
const output=resolve(process.env.RIZLIFE_AUTH_QA_DIR||'.openai/auth-qa');
await mkdir(output,{recursive:true});
const client=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const css=await Promise.all(['styles','student','teacher','enterprise','workspace','components','faculty-pages','teaching-workspace','student-reviews','auth'].map(name=>readFile(new URL(`../public/${name}.css`,import.meta.url),'utf8')));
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
  for (const [width,height] of [[1920,1080],[1536,864],[1440,900],[1366,768],[1366,650],[1280,720],[1024,768],[768,1024],[430,932],[390,844],[360,640],[375,667],[320,568],[1280,640],[1024,600],[640,360]]) {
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
      if(screen==='identity' && width>540){const first=await page.locator('#register-first-name').boundingBox(),last=await page.locator('#register-last-name').boundingBox();assert.ok(Math.abs(first.y-last.y)<1,'Name fields share a row');assert.ok(Math.abs(first.width-last.width)<1,'Name fields have balanced widths');}
      if(screen==='login' && width>=1024 && height>=640) assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),JSON.stringify(await page.evaluate(()=>({height:innerHeight,scroll:document.documentElement.scrollHeight,boxes:[...document.querySelectorAll('.auth-layout,.auth-brand,.auth-brand-inner,.auth-brand-bottom,.auth-rizal-visual,.auth-content,.auth-form-wrap')].map(el=>[el.className,el.getBoundingClientRect().y,el.getBoundingClientRect().height])}))));
      const groupBox=await page.locator('.auth-content').boundingBox(),panelBox=await page.locator('.auth-form-wrap').boundingBox();
      assert.ok(Math.abs(groupBox.x+groupBox.width/2-panelBox.x-panelBox.width/2)<2,`${width}px ${screen}: content is horizontally centered`);
      if (width>900) {
        const text=await page.locator('.auth-story').boundingBox(), image=await page.locator('.auth-rizal-visual').boundingBox();
        assert.ok(image.y>=text.y+text.height,`${width}px: illustration overlaps branding text`);
        const brand=await page.locator('.auth-brand').boundingBox();
        assert.ok(Math.abs(image.y+image.height-brand.y-brand.height)<2,`${width}px: artwork floats above panel bottom`);
        const course=await page.locator('.auth-brand-bottom > div').first().boundingBox();
        assert.ok(course.x+course.width<=image.x+1,`${width}px: artwork overlaps course details`);
        if(screen==='login'&&height>=640){
          const group=await page.locator('.auth-content').boundingBox(),panel=await page.locator('.auth-form-wrap').boundingBox();
          assert.ok(Math.abs(group.x+group.width/2-panel.x-panel.width/2)<2,'Form horizontally centered');
          assert.ok(Math.abs(group.y+group.height/2-height/2)<=24,'Whole form group optically centered');
        }
        assert.ok((await page.locator('.auth-headline').evaluate(el=>getComputedStyle(el).fontSize)).replace('px','')>=32);
      }
      if (([1920,1440,1366,1280,768,390,360].includes(width) && ['login','identity','security'].includes(screen))) await page.screenshot({path:resolve(output,`${screen}-${width}x${height}.png`),fullPage:true});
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
  await writeFile(resolve(output,'results.json'),JSON.stringify({checks:results.length,results,pageErrors},null,2));
  console.log(JSON.stringify({checks:results.length,results,output},null,2));
} finally {
  await browser.close();
}
