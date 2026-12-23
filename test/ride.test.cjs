// Rides two full pursuits in Chromium on a fake clock with a fake trainer.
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
    await page.clock.install();
    // Four frames a second is plenty here and keeps the fake-clock runs quick.
    await page.addInitScript(() => { window.requestAnimationFrame = (f) => setTimeout(f, 250); });
    // Race logic only: the overhead view draws far faster than the rider's view, which has its own test.
    await page.addInitScript(() => localStorage.setItem('velour.view', 'overhead'));
    await page.goto(`http://localhost:${server.address().port}/`);
    const text = (id) => page.textContent(`#${id}`);
    assert.ok(await page.isDisabled('#start'), 'cannot start without a trainer');

    const pursuit = async (watts, seconds, shot) => {
      await page.evaluate((w) => {
        clearInterval(window.feed);
        const state = () => window.dispatchEvent(new CustomEvent('trainer-state', { detail: true }));
        const power = () => window.dispatchEvent(new CustomEvent('trainer-power', { detail: w }));
        state();
        power();
        window.feed = setInterval(() => { state(); power(); }, 1000);
      }, watts);
      await page.click('#start');
      await page.clock.runFor(seconds * 1000);
      const stop = await page.locator('#stop').boundingBox();
      assert.ok(stop.y + stop.height <= 722, `ride screen needs scrolling: ${stop.y + stop.height}`);
      if (shot) await page.screenshot({ path: shot });
      await page.clock.runFor((400 - seconds) * 1000);
    };

    await pursuit(280, 100);
    assert.match(await text('message'), /first best/);
    assert.equal(await page.locator('#splits tr').count(), 8);
    const first = await page.evaluate(() => JSON.parse(localStorage.getItem('velour.best.2000')));

    await pursuit(320, 100, process.env.SHOT);
    assert.match(await text('message'), /New best by/);
    assert.match(await text('gap'), /^−/);
    const second = await page.evaluate(() => JSON.parse(localStorage.getItem('velour.best.2000')));
    assert.ok(second.time < first.time);

    await pursuit(250, 100);
    assert.match(await text('message'), /off your best/);
    assert.match(await text('gap'), /^\+/);

    await page.click('#change');
    await page.selectOption('#opponent', 'steady');
    await page.fill('#rivalPct', '135');
    await page.dispatchEvent('#rivalPct', 'change');
    assert.equal(await text('rivalPower'), '203 W');
    await pursuit(300, 60);
    assert.match(await text('message'), /You beat the computer by/);
    assert.equal(await text('gapLabel'), 's to computer');
    await pursuit(150, 60);
    assert.match(await text('message'), /The computer beat you by/);

    // A scratch race against a field: placings instead of a best time.
    const bestBefore = await page.evaluate(() => localStorage.getItem('velour.best.2000'));
    await page.click('#change');
    await page.selectOption('#opponent', 'field');
    await page.fill('#rivalPct', '100');
    await page.dispatchEvent('#rivalPct', 'change');
    assert.ok(await page.isHidden('#rivalTimeRow'));
    assert.match(await text('rivalPctLabel'), /Field strength/);
    await pursuit(330, 90, process.env.FIELD_SHOT);
    assert.match(await text('message'), /You finished 1st of 7/);
    assert.equal(await text('gapLabel'), 'of 7');
    assert.equal(await text('finishBig'), 'You win!');
    assert.ok(await page.isVisible('#finishBanner'));
    assert.equal(await page.locator('#splits tr').count(), 8);
    await pursuit(90, 90);
    assert.match(await text('message'), /You finished 7th of 7 .* won in/);
    assert.equal(await text('finishBig'), '7th of 7');
    assert.match(await text('finishSmall'), /s behind/);
    assert.equal(await page.evaluate(() => localStorage.getItem('velour.best.2000')), bestBefore, 'a bunch race is not a best');
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('velour.history')));
    assert.match(history.at(-1).name, /scratch race, 7th of 7/);
    await page.click('#change');
    assert.ok(await page.isHidden('#finishBanner'), 'cleared for the next race');
    await page.selectOption('#opponent', 'ghost');
    await page.click('[data-page=ridesPage]');

    const download = page.waitForEvent('download');
    await page.evaluate(() => { navigator.canShare = () => false; });
    await page.click('#exportJson');
    const backup = fs.readFileSync(await (await download).path(), 'utf8');
    assert.equal(JSON.parse(backup).time, second.time);

    await page.reload();
    assert.match(await text('best'), /320 W/);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.setInputFiles('#import', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
    await page.waitForFunction(() => document.querySelector('#best').textContent.includes('320 W'));
    assert.deepEqual(errors, []);
    console.log('ride test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
