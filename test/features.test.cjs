// Rider view, spoken splits, and history.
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
    // Each race opens with its laps and power, and an older one can be raced again.
    assert.equal(await page.locator('#rideDetail tbody tr').count(), 8);
    assert.equal(await page.locator('#rideDetail .series').count(), 1);
    assert.equal(await page.locator('#weekTiles .tile b').first().textContent(), '2');
    await page.click('#rideFilter [data-type=ftp]');
    assert.equal(await page.locator('#historyList .ride').count(), 0);
    await page.click('#rideFilter [data-type=race]');
    await page.click('#historyList li:last-child .ride');
    await page.click('#rideDetail button:has-text("Race this ride")');
    assert.ok(await page.isVisible('#racePage'));
    assert.match(await page.textContent('#chaseText'), /^Racing your 3:\d\d/);
    assert.equal(await page.inputValue('#opponent'), 'ghost');
    await page.click('#chaseBest');
    assert.ok(await page.isHidden('#chase'));
    await page.selectOption('#opponent', 'steady');
    await page.click('[data-page=ridesPage]');
    await page.click('#rideDetail button:has-text("Delete")');
    assert.equal(await page.locator('#historyList .ride').count(), 2, 'asks first');
    await page.click('#rideDetail button:has-text("Tap again")');
    assert.equal(await page.locator('#historyList .ride').count(), 1);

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

    console.log('features test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
