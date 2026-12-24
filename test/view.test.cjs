// The rider's view: the detailed track where WebGL works, and the plain one where it does not.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };

(async () => {
  const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0];
    if (name === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<canvas id="c" width="800" height="520"></canvas>');
    const file = path.join(root, path.basename(name));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    for (const webgl of [true, false]) {
      const page = await browser.newPage({ viewport: { width: 800, height: 520 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => /shader/i.test(m.text()) && errors.push(m.text()));
      // Test machines have no graphics chip, which the app turns down unless told otherwise.
      if (webgl) await page.addInitScript(() => { window.velourSoftwareTrack = true; });
      await page.goto(`http://localhost:${server.address().port}/`);
      // A rider close ahead shows up in their own colour, whichever way the view is drawn.
      const kit = await page.evaluate(async () => {
        const { drawRiderView } = await import('./view3d.js');
        const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 520 });
        const g = canvas.getContext('2d');
        const strong = (riders) => {
          drawRiderView(g, 800, 520, 10, { riders });
          const { data } = g.getImageData(300, 180, 200, 170);
          let count = 0;
          for (let i = 0; i < data.length; i += 4) if (data[i] > 90 && data[i + 2] > 90 && data[i + 1] < 0.6 * Math.min(data[i], data[i + 2])) count += 1;
          return count;
        };
        return [strong([]), strong([{ d: 14, offset: 0.4, colour: '#ff00ff' }])];
      });
      assert.ok(kit[1] > kit[0] + 300, `the rider ahead is drawn: ${kit}`);
      const seen = await page.evaluate(async () => {
        const { drawRiderView } = await import('./view3d.js');
        const canvas = document.getElementById('c');
        const g = canvas.getContext('2d');
        // Mid-bend, on a stretch of open boards to the right of the bars, and the infield to the left.
        drawRiderView(g, 800, 520, 60, { riders: [{ d: 66, offset: 0.4, colour: '#3fb950' }] });
        const area = (x, y) => {
          const { data } = g.getImageData(x, y, 60, 24);
          const values = [0, 1, 2].map((c) => data.filter((_, i) => i % 4 === c));
          const mean = values.map((v) => v.reduce((a, b) => a + b, 0) / v.length);
          return { mean, spread: Math.sqrt(values[0].reduce((a, b) => a + (b - mean[0]) ** 2, 0) / values[0].length) };
        };
        return { boards: area(600, 290), infield: area(20, 300) };
      });
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/view-${webgl ? 'detailed' : 'plain'}.png` });
      const detailed = await page.evaluate(async () => {
        const { stats } = await import(performance.getEntriesByType('resource').find((e) => e.name.includes('/surface.js')).name); // the copy in use
        return stats.ready;
      });
      assert.equal(detailed, webgl, 'the detailed track is used only with a graphics chip');
      const [r, , b] = seen.boards.mean;
      assert.ok(r > b + 40, `boards look like wood: ${seen.boards.mean}`);
      const [ir, , ib] = seen.infield.mean;
      assert.ok(Math.abs(ir - ib) < 60, `infield looks like concrete: ${seen.infield.mean}`);
      // The app itself: the landscape and the crowd arrive, and the waiting view is drawn again with them.
      await page.goto(`http://localhost:${server.address().port}/index.html`);
      if (webgl) {
        await page.waitForFunction(async () => {
          const used = performance.getEntriesByType('resource').find((e) => e.name.includes('/surface.js'));
          return used && (await import(used.name)).stats.pictures === 3;
        }, null, { timeout: 20000 });
      }
      await page.waitForTimeout(1000);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-${webgl ? 'detailed' : 'plain'}.png` });
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('view test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
