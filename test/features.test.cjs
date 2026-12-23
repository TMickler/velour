// Rider view, spoken splits, history and offline use.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

(async () => {
  const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0];
    const file = path.join(root, name === '/' ? 'index.html' : path.basename(name));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const shots = process.env.SHOTS;
  try {
    const context = await browser.newContext({ viewport: { width: 1370, height: 722 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install();
    await page.addInitScript(() => {
      window.requestAnimationFrame = (f) => setTimeout(f, 250);
      window.spoken = [];
      Object.defineProperty(window, 'speechSynthesis', {
        value: { cancel() {}, speak: (u) => window.spoken.push(u.text) },
      });
      Object.defineProperty(navigator, 'bluetooth', { value: {} });
    });
    await page.goto(url);
    await page.evaluate(() => {
      const send = () => {
        window.dispatchEvent(new CustomEvent('trainer-state', { detail: true }));
        window.dispatchEvent(new CustomEvent('trainer-power', { detail: 175 }));
      };
      send();
      setInterval(send, 1000);
    });
    const run = (s) => page.clock.runFor(s * 1000);
    await page.selectOption('#opponent', 'steady');
    assert.equal(await page.textContent('#view'), 'Track view', 'rider view is the default');
    await page.click('#start');
    await run(12);
    if (shots) await page.screenshot({ path: `${shots}/view-straight.png` });
    await run(8);
    if (shots) await page.screenshot({ path: `${shots}/view-bend.png` });
    await run(250);
    const spoken = await page.evaluate(() => window.spoken);
    assert.deepEqual(spoken.slice(0, 5), ['Get ready', '3', '2', '1', 'Go']);
    assert.ok(spoken.some((s) => /^Lap 1\. \d+\.\d\. \d+\.\d (ahead|behind)\.$/.test(s)), spoken.join('|'));
    assert.match(spoken.at(-1), /^Finished\. 3 minutes .* New best\./);

    // A second race so the chart has a line, against a stronger rider to see them ahead.
    await page.click('#change');
    await page.fill('#rivalPct', '130');
    await page.dispatchEvent('#rivalPct', 'change');
    await page.click('#start');
    await run(40);
    if (shots) await page.screenshot({ path: `${shots}/view-chasing.png` });
    await run(240);
    await page.click('[data-page=ridesPage]');
    assert.equal(await page.locator('#raceChart .dot').count(), 2);
    assert.equal(await page.locator('#historyList li').count(), 2);
    if (shots) await page.screenshot({ path: `${shots}/rides.png`, fullPage: true });

    await page.click('[data-page=settingsPage]');
    await page.uncheck('#speech');
    const count = await page.evaluate(() => window.spoken.length);
    await page.click('[data-page=racePage]');
    await page.click('#view');
    await page.click('#start');
    await run(8);
    assert.equal(await page.evaluate(() => window.spoken.length), count, 'speech can be switched off');
    if (shots) await page.screenshot({ path: `${shots}/overhead.png` });
    assert.deepEqual(errors, []);
    await context.close();

    // Offline: once visited, the app loads with no network at all.
    const offline = await browser.newContext();
    const second = await offline.newPage();
    second.on('pageerror', (e) => errors.push(e.message));
    await second.goto(url);
    await second.evaluate(() => navigator.serviceWorker.ready);
    await second.waitForFunction(() => navigator.serviceWorker.controller);
    await offline.setOffline(true);
    await second.reload();
    await second.waitForFunction(() => document.querySelectorAll('#workout option').length > 0);
    assert.deepEqual(errors, []);
    console.log('features test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
