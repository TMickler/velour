// A network that stalls must not leave the app stuck on its splash screen: the saved copy opens instead.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let stall = false;

(async () => {
  const server = http.createServer((req, res) => {
    if (stall) return; // never answers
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
    const url = `http://localhost:${server.address().port}/`;
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(async () => {
      await page.reload({ waitUntil: 'networkidle' });
    });
    await page.waitForTimeout(1000); // let the saved copy fill

    stall = true;
    const started = Date.now();
    await page.goto(url, { waitUntil: 'load', timeout: 20000 });
    const took = Date.now() - started;
    assert.ok(await page.isVisible('#watts'), 'the app opened');
    assert.ok(took < 12000, `opened in ${took} ms`);
    await page.click('[data-page=settingsPage]');
    await page.waitForFunction(() => /ASKED answered from saved copy in 3/.test(document.querySelector('#launches').textContent));
    const log = await page.textContent('#launches');
    assert.match(log, /PAGE  browser, visible, with worker: page started 0\.0s.*drawn.*loaded|PAGE  browser, visible, with worker: page started 0\.0s.*loaded.*drawn/);
    
    assert.deepEqual(errors, []);
    console.log(`stall test passed (opened in ${(took / 1000).toFixed(1)} s with the network hung)`);
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
