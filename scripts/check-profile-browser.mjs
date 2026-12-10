// Isolated profile upload regression. Start preview-workspace.mjs first.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const origin = 'http://127.0.0.1:8876';
const browser = await chromium.launch({ executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE });
try {
  const page = await browser.newPage({ viewport:{width:320,height:568}, reducedMotion:'reduce' });
  const errors = [];
  const requests = [];
  let avatarUrl = null;
  let uploads = 0;
  let removals = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/profile') {
      assert.equal(route.request().method(),'GET');
      return route.fulfill({json:{profile:{role:'student',name:'QA Student',email:'student@example.test',studentNumber:'TEST-001',avatarUrl}}});
    }
    if (url.pathname === '/api/profile/avatar') {
      if (route.request().method() === 'DELETE') {
        removals++;
        avatarUrl = null;
        return route.fulfill({json:{avatarUrl}});
      }
      assert.equal(route.request().method(),'POST');
      const { image } = route.request().postDataJSON();
      assert.equal(image.type,'image/jpeg');
      assert.match(image.data,/^data:image\/jpeg;base64,\/9j\//);
      if (++uploads === 1) return route.fulfill({status:500,json:{error:'Photo upload temporarily unavailable.'}});
      avatarUrl = image.data;
      return route.fulfill({json:{avatarUrl}});
    }
    return route.continue();
  });
  await page.goto(`${origin}/overview?portal=student`);
  await page.locator('.student-shell').waitFor();
  const openEditor = async () => {
    await page.getByRole('button',{name:/Open profile menu/}).filter({visible:true}).click();
    await page.getByRole('menuitem',{name:'Edit Profile'}).click();
    await page.getByRole('dialog',{name:'Edit profile picture'}).waitFor();
  };
  await openEditor();
  const editor = page.getByRole('dialog',{name:'Edit profile picture'});
  assert.doesNotMatch(await editor.innerText(),/Full name|Account email|Student ID|TEST-001|student@example\.test/);
  const output = process.env.RIZLIFE_UI_QA_DIR;
  if (output) await mkdir(output,{recursive:true});
  for (const width of [320,768,1440]) {
    await page.setViewportSize({width,height:width===320?568:850});
    const box = await editor.boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=width+1,`Profile editor fits at ${width}px`);
    if (output) await page.screenshot({path:join(output,`student-photo-editor-${width}.png`)});
  }
  await page.setViewportSize({width:320,height:568});
  const save = editor.getByRole('button',{name:'Save photo'});
  assert.equal(await save.isDisabled(),true);
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#40598a';
    ctx.fillRect(0,0,80,80);
    return canvas.toDataURL().split(',')[1];
  });
  const file = {name:'photo.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')};
  await page.locator('#profile-avatar-file').setInputFiles(file);
  const crop = page.getByRole('dialog',{name:'Position your photo'});
  await crop.getByRole('button',{name:'Cancel'}).click();
  assert.equal(await save.isDisabled(),true);
  await page.locator('#profile-avatar-file').setInputFiles(file);
  await crop.getByRole('button',{name:'Use this photo'}).click();
  assert.equal(await save.isEnabled(),true);
  await save.click();
  await editor.getByRole('alert').getByText('Photo upload temporarily unavailable.').waitFor();
  assert.equal(await save.isEnabled(),true);
  await save.click();
  await editor.waitFor({state:'detached'});
  await page.getByText('Profile picture saved.',{exact:true}).waitFor();
  assert.equal(uploads,2);
  assert.ok(await page.locator('.profile-avatar-button img[src^="data:image/jpeg"]').count());
  assert.ok(!requests.includes('/faculty-pages.js'));
  await openEditor();
  await editor.getByRole('button',{name:'Remove photo'}).click();
  await editor.waitFor({state:'detached'});
  assert.equal(removals,1);
  assert.deepEqual(errors,[]);
  console.log('Passed student profile layouts at 320/768/1440px, crop/cancel, upload failure and retry, avatar refresh, and removal.');
} finally {
  await browser.close();
}
