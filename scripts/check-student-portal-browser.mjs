import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ executablePath: process.env.RIZLIFE_BROWSER_EXECUTABLE });
const origin = `http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT || 8909}`;
const before = process.argv.includes('--before');
const output = process.env.RIZLIFE_UI_QA_DIR || `.openai/student-portal/${before ? 'before' : 'after'}`;
const date = '2026-12-01T02:00:00Z';
const section = { id: 1, name: 'IT242', teacherName: 'Dr. Maria Santos', classmateCount: 8,
  questCount: 5, myProgress: { verified: 1, total: 5, percent: 20 }, classmates: [
    { name: 'Andrea Cruz', isCurrentUser: true }, { name: 'Emilia Jacinto' }, { name: 'Gabriel Reyes' },
    { name: 'Lorenzo Bautista' }, { name: 'Maria Santos' }, { name: 'Mina Delgado' },
    { name: 'Nicolas de la Cruz' }, { name: 'Sofia Ramos' },
  ] };
const titles = ['Rizal’s childhood in Calamba', 'Reading the Noli', 'The reform movement', 'Life in Dapitan', 'Citizenship in practice'];
const quests = titles.map((title, index) => {
  const status = ['verified', 'submitted', 'rejected'][index];
  return { id: index + 1, section_id: 1, quest_slot: index + 1, active: true, title,
    description: 'Connect the historical context with a contemporary example.', requirement: 'Write a short reflection.',
    submission: status ? { id: index + 1, status, submitted_at: date, evidence_type: 'text',
      evidence: 'Rizal connected historical learning with citizenship.',
      feedback: status === 'rejected' ? 'Use a specific passage from the reading.' : null } : null };
});

async function fixture(empty) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.route('**/api/me', route => route.fulfill({ json: { portal: 'student', user: { id: 'student-1-1', name: 'Andrea Cruz', role: 'student' } } }));
  await page.route('**/api/student/card', route => route.fulfill({ json: { quests: empty ? [] : quests } }));
  await page.route('**/api/student/classes', route => route.fulfill({ json: { classes: empty ? [] : [section], requests: [] } }));
  await page.route('**/api/leaderboard?*', route => route.fulfill({ json: { section,
    personal: { name: 'You', verified: empty ? 0 : 1, assigned: empty ? 0 : 5 }, rows: [], podium: [], total: 0, page: 1, pageSize: 20 } }));
  await page.route('**/api/student/rewards', route => route.fulfill({ json: { equipped: null, progress: [], certificates: [], frames: [] } }));
  return { page, errors };
}

await mkdir(output, { recursive: true });
try {
  for (const empty of [false, true]) {
    const { page, errors } = await fixture(empty);
    const routes = ['/overview', '/quests', '/submissions', '/classes', '/leaderboard', '/leaderboard?workspace=certificates', '/leaderboard?workspace=frames'];
    for (const path of routes) {
      await page.goto(`${origin}${path}`);
      await page.locator('.student-shell main h1').first().waitFor();
      if (path.startsWith('/leaderboard')) await page.getByRole('navigation', { name: 'Hall of Scholars views' }).waitFor();
      for (const width of before ? [375, 1440] : [320, 375, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
        if (!before) assert.equal(fits, true, `${path} overflow at ${width}px (empty=${empty})`);
        if ([375, 1440].includes(width) && (!empty || ['/overview', '/submissions', '/classes'].includes(path))) {
          const slug = path.slice(1).replace('?workspace=', '-');
          await page.screenshot({ path: `${output}/${slug}${empty ? '-empty' : ''}-${width}.png` });
        }
      }
      if (before) continue;
      if (path === '/overview') {
        await page.getByRole('heading', { name: 'My Journey' }).waitFor();
        await page.getByText(/Welcome, Andrea/).waitFor();
        await page.getByRole('heading', { name: /Discover the past.*Carry it forward/ }).waitFor();
        const portrait = page.getByRole('img', { name: 'José Rizal holding a book' });
        assert.match(await portrait.getAttribute('src'), /rizal-journey\.webp$/);
        assert.equal(await portrait.evaluate(async img => { await img.decode(); return img.naturalWidth; }), 768);
        const course = page.getByRole('progressbar', { name: 'Course completion', exact: true });
        assert.equal(await course.getAttribute('max'), '24');
        assert.equal(await course.getAttribute('value'), empty ? '0' : '1');
        assert.deepEqual(await page.locator('.student-journey-stat dt').allTextContents(), ['Verified quests', 'Published quests', 'Awaiting review', 'Returned quests']);
        assert.deepEqual(await page.locator('.student-journey-stat dd').allTextContents(), empty ? ['0', '0', '0', '0'] : ['1', '5', '1', '1']);
        await page.getByRole('link', { name: /Hall of Scholars/ }).waitFor();
        if (empty) {
          await page.getByRole('heading', { name: 'No published quests yet' }).waitFor();
          assert.equal(await page.getByRole('progressbar', { name: 'Published quest completion' }).count(), 0);
          await page.getByRole('link', { name: 'View Quest Card', exact: true }).click();
          await page.waitForURL(`${origin}/quests`);
        } else {
          const published = page.getByRole('progressbar', { name: 'Published quest completion' });
          assert.equal(await published.getAttribute('max'), '5');
          assert.equal(await published.getAttribute('value'), '1');
          await page.getByRole('button', { name: 'View feedback' }).click();
          await page.getByRole('heading', { name: 'The reform movement', exact: true }).waitFor();
        }
      }
      if (path === '/quests') {
        assert.equal(await page.locator('.quest-ball-tile').count(), 24);
        await page.getByRole('button', { name: 'List', exact: true }).click();
        await page.getByLabel('Search quests').waitFor();
      }
      if (path === '/submissions' && !empty) await page.getByText('Use a specific passage from the reading.').waitFor();
      if (path === '/classes') {
        await page.getByRole('heading', { name: 'My Class', exact: true }).waitFor();
        assert.equal(await page.getByText('Join another class', { exact: false }).count(), 0);
        if (!empty) {
          await page.getByRole('button', { name: 'View all members' }).click();
          await page.getByRole('dialog').getByText('Emilia Jacinto').waitFor();
        }
      }
    }
    if (!before) assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(before ? 'Baseline screenshots captured.' : 'Student Portal checks passed at 320–1920 px with empty and populated accounts.');
} finally {
  await browser.close();
}
