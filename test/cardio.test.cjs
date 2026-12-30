// A fake heart-rate strap drives the cardio screen, and the race countdown is checked too.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };

const fakeStrap = () => {
  window.requestAnimationFrame = (f) => setTimeout(f, 250);
  window.spoken = [];
  Object.defineProperty(window, 'speechSynthesis', { value: { cancel() {}, speak: (u) => window.spoken.push(u.text) } });
  const characteristic = new EventTarget();
  characteristic.startNotifications = async () => {};
  const device = new EventTarget();
  device.name = 'STRAP TEST';
  device.gatt = {
    connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }) }),
  };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
  window.bpm = 95;
  setInterval(() => {
    characteristic.value = new DataView(Uint8Array.of(0, window.bpm).buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
  }, 1000);
};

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
  const shots = process.env.SHOTS;
  try {
    const page = await browser.newPage({ viewport: { width: 1370, height: 722 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install();
    await page.addInitScript(fakeStrap);
    // The long session runs without the track, which is checked on its own below.
    await page.addInitScript(() => localStorage.setItem('velour.workout-track', 'off'));
    await page.goto(`http://localhost:${server.address().port}/`);
    const run = (s) => page.clock.runFor(s * 1000);
    const text = (id) => page.textContent(`#${id}`);

    await page.click('[data-page=cardioPage]');
    assert.ok(await page.isDisabled('#startCardio'));
    await page.click('#connectHeart');
    await run(3);
    assert.match(await text('heartZone'), /Zone 1/);
    await page.selectOption('#minutes', '10');
    await page.click('#startCardio');
    await run(30);
    assert.equal(await text('cardioCue'), 'Push a little');
    assert.equal(await text('cardioLeft'), '10:00', 'time below the zone does not count');
    await page.evaluate(() => { window.bpm = 118; });
    await run(120);
    assert.equal(await text('cardioCue'), 'In the zone');
    assert.match(await text('cardioLeft'), /^(7:5|8:0)/);
    if (shots) await page.screenshot({ path: `${shots}/cardio.png` });
    await page.evaluate(() => { window.bpm = 150; });
    await run(20);
    assert.equal(await text('cardioCue'), 'Ease off');
    await page.evaluate(() => { window.bpm = 118; });
    await run(500);
    assert.match(await text('cardioDone'), /Target reached\. 10:00 in zone 2/);
    const spoken = await page.evaluate(() => window.spoken);
    assert.ok(['Push a little', 'In the zone', 'Ease off', 'Target reached. Nice work.'].every((s) => spoken.includes(s)), spoken.join('|'));

    // On the track, with only a strap: it fills the screen, moves, and nothing lies over anything else.
    await page.check('#cardioPage .on-track');
    await page.evaluate(() => { window.requestAnimationFrame = (f) => setTimeout(f, 250); });
    await page.click('#startCardio');
    await run(10);
    const box = (id) => page.locator(id).boundingBox();
    const view = await box('#cardioTrack');
    assert.deepEqual([view.x, view.y, view.width, view.height].map(Math.round), [0, 0, 1370, 722]);
    if (shots) await page.screenshot({ path: `${shots}/cardio-track.png` });
    const parts = await Promise.all(['.heart-box', '.zone-box', '.cardio-buttons'].map(box));
    parts.forEach((a, i) => {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= 1370 && a.y + a.height <= 722);
      parts.slice(i + 1).forEach((b) => assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y));
    });
    const picture = () => page.evaluate(() => document.querySelector('#cardioTrack').toDataURL());
    const before = await picture();
    await run(2);
    assert.notEqual(await picture(), before);
    await page.click('#cardioToggle');
    assert.ok(await page.isHidden('#cardioTrack') && await page.isVisible('#cardioLeft'));
    await page.click('#cardioToggle');
    await page.click('#endCardio');
    assert.ok(await page.isHidden('#cardioTrack') && await page.isVisible('header nav'));

    // Race: heart rate overlays the track, after a ten second countdown by default.
    await page.click('[data-page=racePage]');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('trainer-state', { detail: true })));
    await page.click('#start');
    await run(1);
    assert.equal(await text('countdownBig'), '9');
    assert.equal(await page.textContent('.overlay .bpm'), '118');
    if (shots) await page.screenshot({ path: `${shots}/countdown.png` });
    await run(10);
    assert.ok(await page.isHidden('#countdownBig'));
    assert.deepEqual(errors, []);
    console.log('cardio test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
