// The plan screen starts the right session, ticks it off when it is ridden, and keeps race sound working.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };

(async () => {
  const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0];
    const file = path.join(root, name === '/' ? 'index.html' : path.basename(name));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1370, height: 722 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.clock.install();
    await page.addInitScript(() => localStorage.setItem('velour.workout-track', 'off')); // see workouttrack.test.cjs
    await page.addInitScript(() => {
      window.requestAnimationFrame = (f) => setTimeout(f, 250);
      localStorage.setItem('velour.view', 'overhead');
      window.tones = 0;
      const Real = window.AudioContext;
      window.AudioContext = class extends Real {
        createOscillator() {
          window.tones += 1;
          return super.createOscillator();
        }
      };
    });
    await page.goto(`http://localhost:${server.address().port}/`);
    const text = (id) => page.textContent(`#${id}`);
    const feed = (watts) =>
      page.evaluate((w) => {
        clearInterval(window.feed);
        const tick = () => {
          window.dispatchEvent(new CustomEvent('trainer-state', { detail: true }));
          window.dispatchEvent(new CustomEvent('trainer-power', { detail: w }));
        };
        tick();
        window.feed = setInterval(tick, 1000);
      }, watts);

    await page.click('[data-page=planPage]');
    assert.equal(await text('todayName'), 'Endurance 30 min');
    assert.match(await text('planWeek'), /Week 1 of 4 · ride 1 of 3/);
    await page.click('#todayGo');
    assert.match(await text('todayNote'), /Connect the trainer/);
    assert.ok(await page.isVisible('#workoutSetup'));
    assert.equal(await page.inputValue('#workout'), 'endurance30');

    await feed(130);
    await page.click('[data-page=planPage]');
    await page.click('#todayGo');
    assert.ok(await page.isVisible('#workoutLive'), 'the workout started');
    await page.clock.runFor(31 * 60 * 1000);
    await page.click('[data-page=planPage]');
    assert.equal(await text('todayName'), '1-minute repeats');
    assert.match(await text('todayLabel'), /Done for today/);
    assert.equal(await page.getAttribute('#planList li:nth-child(2)', 'data-state'), 'done');

    await page.click('#todaySkip');
    assert.match(await text('todayName'), /steady \(95% FTP\)/);
    await feed(320);
    await page.click('#todayGo');
    assert.equal(await page.inputValue('#opponent'), 'steady');
    assert.equal(await page.inputValue('#rivalPct'), '95');
    await page.clock.runFor(400 * 1000);
    assert.match(await text('message'), /You beat the computer/);
    assert.ok(await page.evaluate(() => window.tones) > 30, 'start beeps and the last-lap bell were played');

    await page.reload();
    await page.click('[data-page=planPage]');
    assert.equal(await text('todayName'), 'Endurance 45 min');
    assert.match(await text('planWeek'), /Week 2 of 4/);
    const states = await page.$$eval('#planList li:not(.week)', (items) => items.slice(0, 4).map((li) => li.dataset.state));
    assert.deepEqual(states, ['done', 'skipped', 'done', 'next']);
    await page.click('#planRestart');
    assert.equal(await text('todayName'), 'Endurance 30 min');
    assert.deepEqual(errors, []);
    console.log('plan test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
