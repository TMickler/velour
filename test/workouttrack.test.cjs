// A workout ridden with the track behind the numbers: it fills a tablet, nothing overlaps, and it can be switched off.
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
      await page.click('[data-page=intervalsPage]');
      await page.click('#startWorkout');
      await page.evaluate(() => { document.querySelector('#status').dataset.state = 'ok'; });
      await page.clock.runFor(20000);
      const box = (id) => page.locator(id).boundingBox();
      const view = await box('#workoutTrack');
      assert.deepEqual([view.x, view.y, view.width, view.height].map(Math.round), [0, 0, width, height], 'the view fills the window');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/workout-${width}.png` });
      const parts = ['.step-box', '.big', '#profile', '.controls', '#workoutHide'];
      const boxes = await Promise.all(parts.map(box));
      boxes.forEach((a, i) => {
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height, `${parts[i]} is off screen`);
        boxes.slice(i + 1).forEach((b, k) => assert.ok(a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5, `${parts[i]} lies over ${parts[i + 1 + k]}`));
      });
      const picture = () => page.evaluate(() => document.querySelector('#workoutTrack').toDataURL());
      const before = await picture();
      await page.clock.runFor(2000);
      assert.notEqual(await picture(), before, 'it moves');

      await page.mouse.click(width / 2, height / 2);
      assert.ok(await page.isHidden('.controls') && await page.isVisible('#stepLeft'), 'a tap hides the buttons, not the step');
      await page.mouse.click(width / 2, height / 2);
      await page.click('#trackToggle');
      assert.ok(await page.isHidden('#workoutTrack') && await page.isVisible('#target'));
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/workout-numbers-${width}.png` });
      await page.click('#trackToggle');
      assert.ok(await page.isVisible('#workoutTrack'));
      await page.click('#endWorkout');
      assert.ok(await page.isHidden('#workoutTrack') && await page.isVisible('header nav'));

      // The choice is one and the same on the Plan and Intervals screens, and remembered.
      await page.click('[data-page=planPage]');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/workout-plan-${width}.png` });
      await page.uncheck('#planPage .on-track');
      assert.equal(await page.isChecked('#workoutSetup .on-track'), false);
      await page.reload();
      assert.equal(await page.isChecked('#planPage .on-track'), false);
      assert.deepEqual(errors, []);
      await page.close();
    }));
    console.log('workout track test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
