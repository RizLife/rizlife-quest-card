// Local synthetic performance QA. Run preview-workspace.mjs first.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const origin = new URL(process.env.RIZLIFE_FIXTURE_ORIGIN || 'http://127.0.0.1:8876').origin;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/,'Use an isolated loopback fixture');
const output = process.argv[2];
const browser = await chromium.launch({ executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE });
const samples = [];
try {
  for (const role of ['login','student','teacher']) {
    for (let trial = 0; trial < 3; trial++) {
      const page = await browser.newPage({ viewport:{width:390,height:844}, reducedMotion:'reduce' });
      const session = await page.context().newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', {offline:false,latency:120,downloadThroughput:200000,uploadThroughput:100000});
      await session.send('Emulation.setCPUThrottlingRate', {rate:4});
      await page.addInitScript(() => {
        window.measurement = {lcp:0, cls:0};
        new PerformanceObserver(list => {
          window.measurement.lcp = list.getEntries().at(-1)?.startTime || 0;
        }).observe({type:'largest-contentful-paint',buffered:true});
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.measurement.cls += entry.value;
        }).observe({type:'layout-shift',buffered:true});
      });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (role === 'login' && ['/api/me','/api/refresh'].includes(url.pathname)) {
          const hints = process.argv.includes('--session-hints') ? {microsoftStudentSignIn:true,sessionRefreshAvailable:false} : {};
          return route.fulfill({status:401,json:{error:'Please sign in.',...hints}});
        }
        if (role === 'login' && url.pathname === '/api/auth/options') return route.fulfill({json:{microsoftStudentSignIn:true}});
        return route.continue();
      });
      const requests = [];
      const errors = [];
      page.on('request', request => { if (request.url().startsWith(origin)) requests.push(new URL(request.url()).pathname); });
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${origin}/overview?portal=${role}`, {waitUntil:'commit'});
      const target = role === 'login' ? '#login-button' : role === 'teacher' ? '.faculty-overview' : '.journey-hero';
      await page.locator(target).first().waitFor();
      const ready = await page.evaluate(() => Math.round(performance.now()));
      await page.waitForTimeout(800);
      const sample = await page.evaluate(() => {
        const navigation = performance.getEntriesByType('navigation')[0];
        const resources = performance.getEntriesByType('resource');
        const bytes = extension => resources.filter(entry => new URL(entry.name).pathname.endsWith(extension)).reduce((sum, entry) => sum + entry.decodedBodySize, 0);
        return { ...measurement, ttfb:Math.round(navigation.responseStart), jsBytes:bytes('.js'), cssBytes:bytes('.css') };
      });
      assert.deepEqual(errors,[]);
      samples.push({role,trial,ready,...sample,requests:requests.length,api:requests.filter(path=>path.startsWith('/api/'))});
      await page.close();
    }
  }
  const summary = Object.fromEntries(['login','student','teacher'].map(role => {
    const group = samples.filter(sample=>sample.role===role);
    const fields = ['ready','lcp','cls','ttfb','jsBytes','cssBytes','requests'];
    return [role,Object.fromEntries(fields.map(field=>[field,group.map(sample=>sample[field]).sort((a,b)=>a-b)[1]]))];
  }));
  const result = JSON.stringify({summary,samples},null,2);
  if (output) await writeFile(output,result);
  console.log(JSON.stringify(summary));
} finally {
  await browser.close();
}
