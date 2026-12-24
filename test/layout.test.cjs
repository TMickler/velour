// The landscape race screen must fit a tablet without scrolling, in every phase.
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
    await Promise.all([[1370, 722], [1280, 660]].map(async ([width, height]) => {
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.clock.install();
      await page.addInitScript(() => {
        window.requestAnimationFrame = (f) => setTimeout(f, 250);
        Object.defineProperty(navigator, 'bluetooth', { value: {} });
      });
      await page.goto(`http://localhost:${server.address().port}/`);
      await page.evaluate(() => {
        const send = () => {
          window.dispatchEvent(new CustomEvent('trainer-state', { detail: true }));
          window.dispatchEvent(new CustomEvent('trainer-power', { detail: 260 }));
        };
        send();
        setInterval(send, 1000);
      });
      const check = async (phase, button) => {
        const box = await page.locator(button).boundingBox();
        assert.ok(box && box.y + box.height <= height, `${phase}: ${button} is off screen`);
        const overflow = await page.evaluate(() =>
          [document.documentElement, document.querySelector('#racePage'), document.querySelector('.lap-box')]
            .map((e) => e.scrollHeight - e.clientHeight));
        assert.ok(overflow.every((extra) => extra <= 1), `${phase} scrolls at ${width}x${height}: ${overflow}`);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${phase}-${width}.png` });
      };
      await page.selectOption('#opponent', 'field'); // the tallest set of options
      await check('setup-field', '#start');
      await page.selectOption('#opponent', 'steady');
      await check('setup', '#start');
      await page.click('#start');
      await page.clock.runFor(150000);
      await check('riding', '#stop');
      // Riding, the view fills the window. The numbers on top of it can be put away, by button or by tapping the view.
      await page.evaluate(() => { document.querySelector('#status').dataset.state = 'ok'; });
      const shown = async () => [await page.isVisible('#stop'), await page.isVisible('.stats'), await page.isVisible('#splits')];
      const view = await page.locator('#track').boundingBox();
      assert.deepEqual([view.x, view.y, view.width, view.height].map(Math.round), [0, 0, width, height], 'the view fills the window');
      assert.ok(!(await page.isVisible('header')), 'no bar at the top');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/numbers-on-${width}.png` });
      await page.click('#numbers');
      assert.deepEqual(await shown(), [false, false, false]);
      assert.ok(await page.isVisible('#watts') && await page.isVisible('#clock'), 'power and clock stay');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/numbers-off-${width}.png` });
      await page.mouse.click(width / 2, height / 2);
      assert.deepEqual(await shown(), [true, true, true]);
      await page.click('#view');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/above-${width}.png` });
      await page.click('#view');
      await page.evaluate(() => { document.querySelector('#status').dataset.state = 'busy'; });
      assert.ok(await page.isVisible('#connect') || await page.isVisible('#status'), 'trouble with the trainer still shows');
      await page.clock.runFor(100000);
      await check('done', '#start');
      await page.click('[data-page=intervalsPage]');
      await check('intervals', '#startWorkout');
      await page.click('#startWorkout');
      await page.clock.runFor(200000);
      await check('workout', '#endWorkout');
      await page.click('#endWorkout');
      await page.click('[data-page=cardioPage]');
      assert.ok(await page.isVisible('#connectHeart'));
      assert.deepEqual(errors, []);
      await page.close();
    }));
    console.log('layout test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
