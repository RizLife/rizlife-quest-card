// Run against scripts/preview-workspace.mjs. This test uses synthetic records only.
import assert from 'node:assert/strict';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isValidElement } from 'react';
import * as components from '../src/ui/scholar-decorations.mjs';

const artwork = ['bronze','silver','gold','emerald','royal','conqueror'];
const names = ['Bronze Scholar','Silver Explorer','Golden Reformist','Emerald Patriot','Royal Scholar','RizLife Conqueror'];
const exports = ['BronzeScholar','SilverExplorer','GoldenReformist','EmeraldPatriot','RoyalScholar','RizLifeConqueror'];
for (const [index, name] of exports.entries()) {
  const frame = components[name]({motion:false});
  assert.ok(isValidElement(frame));
  const element = frame.type(frame.props);
  assert.equal(element.type,'scholar-decoration');
  assert.equal(element.props.artwork,artwork[index]);
  assert.equal(element.props.motion,undefined);
}

const { chromium } = await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base = `http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT || 8876}`;
const output = '.openai/scholar-motion';
const directory = 'public/assets/scholar-frames/legacy';
const bytes = (await Promise.all((await readdir(directory)).map(async file => (await stat(`${directory}/${file}`)).size))).reduce((a,b) => a+b,0);
const students = Array.from({length:240}, (_,index) => ({
  name:`Example Scholar ${index+1}`, rank:index+1, verified:24-(index%24), assigned:24,
  frameId:artwork[index%6], frameArtwork:artwork[index%6],
}));
const frames = artwork.map((id,index) => ({ id, artwork:id, name:names[index], milestone:index===5?24:index*5, unlocked:index<2, available:true }));
const section = {id:1,name:'IT242'};
const pageSize = 20;
const page = await browser.newPage({viewport:{width:1440,height:950}});
const errors = [];
const requests = new Set();
const responseTimes = [];
const portrait = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#233b65"/><circle cx="60" cy="44" r="20" fill="#a3b7ce"/><path d="M20 111a40 38 0 0 1 80 0Z" fill="#a3b7ce"/></svg>`;
page.on('pageerror',error => errors.push(error.message));
page.on('request',request => { if (request.url().includes('/scholar-frames/legacy/')) requests.add(request.url()); });
await page.route('**/*',route => new URL(route.request().url()).origin===base?route.continue():route.abort());
await page.route('**/api/me',route => route.fulfill({json:{user:{id:'student-1-1',name:'Example Scholar',role:'student',avatarUrl:'/synthetic-avatar.svg'}}}));
await page.route('**/synthetic-avatar.svg',route => route.fulfill({body:portrait,contentType:'image/svg+xml'}));
await page.route('**/api/student/rewards', route => route.fulfill({json:{equipped:'bronze',frames,certificates:[],progress:[{sectionId:1,section:'IT242',framesEnabled:true,verified:7}]}}));
await page.route('**/api/leaderboard?*', route => {
  const number = Number(new URL(route.request().url()).searchParams.get('page') || 1);
  return route.fulfill({json:{section,personal:{rank:1,verified:7,assigned:24},podium:students.slice(0,3),rows:students.slice((number-1)*pageSize,number*pageSize),page:number,pageSize,total:students.length}});
});

try {
  await mkdir(output,{recursive:true});
  await page.goto(`${base}/leaderboard?workspace=frames&portal=student`);
  await page.getByRole('heading',{name:'Frame collection'}).waitFor();
  const cards = page.locator('.avatar-scholar-card');
  assert.equal(await cards.count(),6);
  for (const [index,id] of artwork.entries()) {
    const card = cards.nth(index);
    await card.scrollIntoViewIfNeeded();
    await page.getByRole('button',{name:new RegExp(names[index])}).click();
    const target = cards.nth(index).locator('scholar-decoration');
    await target.locator('svg[part=artwork]').waitFor();
    const portrait = card.locator(':scope > img');
    assert.equal(await portrait.getAttribute('src'),'/synthetic-avatar.svg');
    const started = await target.evaluate(el => el.shadowRoot.querySelector('svg').getCurrentTime());
    await page.waitForFunction(({id,started}) => {
      const svg = document.querySelector(`.avatar-scholar-card scholar-decoration[artwork=${id}]`)?.shadowRoot.querySelector('svg');
      return svg?.getCurrentTime() > started+.12;
    }, {id,started});
    if (id==='gold' || id==='conqueror') {
      const path = target.locator('path:has(animate[attributeName=d])').first();
      const shape = await path.evaluate(el => getComputedStyle(el).getPropertyValue('d'));
      await page.waitForFunction(({id,shape}) => {
        const frame = document.querySelector(`.avatar-scholar-card scholar-decoration[artwork=${id}]`);
        const flame = frame?.shadowRoot.querySelector('path:has(animate[attributeName=d])');
        return flame && getComputedStyle(flame).getPropertyValue('d')!==shape;
      },{id,shape});
    }
    assert.equal(await target.evaluate(async el => {
      const image = el.shadowRoot.querySelector('img');
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width=canvas.height=216;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0,216,216);
      return ctx.getImageData(108,108,1,1).data[3];
    }),0,`${id} has a transparent portrait center`);
    assert.ok(await page.locator('scholar-decoration svg[part=artwork]').count()<=3);
  }

  for (const width of [320,375,768,1440,1920]) {
    await page.setViewportSize({width,height:950});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth), `overflow at ${width}px`);
    const limit = width <= 620 ? 2 : 3;
    await page.waitForFunction(limit => [...document.querySelectorAll('scholar-decoration')].filter(el=>el.shadowRoot.querySelector('svg')).length<=limit,limit);
    if (width===375 || width===1440) {
      await page.evaluate(() => window.scrollTo(0,0));
      await page.screenshot({path:`${output}/frames-${width}.png`,fullPage:true,animations:'disabled'});
    }
  }

  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('scholar-decoration svg[part=artwork]').first().waitFor({state:'detached'});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await cards.first().scrollIntoViewIfNeeded();
  await page.locator('scholar-decoration svg[part=artwork]').first().waitFor();
  await page.evaluate(() => {
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.locator('scholar-decoration svg[part=artwork]').first().waitFor({state:'detached'});
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await cards.first().locator('scholar-decoration svg[part=artwork]').waitFor();
  await page.setViewportSize({width:375,height:420});
  await cards.last().scrollIntoViewIfNeeded();
  await cards.first().locator('scholar-decoration svg[part=artwork]').waitFor({state:'detached'});

  await page.setViewportSize({width:1440,height:950});
  let start = performance.now();
  await page.goto(`${base}/leaderboard?portal=student`);
  for (let number=1;number<=students.length/pageSize;number++) {
    await page.getByRole('navigation',{name:'Rankings pages'}).getByText(`Page ${number}`,{exact:true}).waitFor();
    const rowFrames = page.locator('.hall-list tbody scholar-decoration');
    assert.equal(await rowFrames.count(),pageSize);
    assert.equal(await rowFrames.locator('svg[part=artwork]').count(),0);
    responseTimes.push(performance.now()-start);
    if (number<students.length/pageSize) {
      start = performance.now();
      await page.getByRole('link',{name:'Next',exact:true}).click();
    }
  }
  assert.equal(requests.size,6);
  assert.deepEqual(errors,[]);
  console.log(`${bytes} bytes across ${requests.size} URLs. ${students.length} synthetic students across ${responseTimes.length} pages, ${pageSize} static row decorations per page.`);
  console.log(`Rendered page wait, local headless browser with mocked responses: median ${Math.round(responseTimes.sort((a,b)=>a-b)[Math.floor(responseTimes.length/2)])} ms.`);
} finally {
  await browser.close();
}
