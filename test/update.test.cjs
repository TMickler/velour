// When a newer version is published, the app reloads into it on return, but never mid-ride.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
let published = 0; // how far the served index.html is ahead of the files on disk

(async () => {
  const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0];
    const file = path.join(root, name === '/' ? 'index.html' : path.basename(name));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    let body = fs.readFileSync(file);
    if (name === '/') body = String(body).replace(/\?v=(\d+)/g, (_, v) => `?v=${Number(v) + published}`);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1370, height: 722 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${server.address().port}/`);
    const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const stillHere = () => page.evaluate(() => window.marker === true);

    await page.evaluate(() => { window.marker = true; });
    await comeBack();
    await page.waitForTimeout(1500);
    assert.ok(await stillHere(), 'no reload without a new version');

    published = 1;
    await page.evaluate(() => { document.body.dataset.phase = 'riding'; });
    await page.waitForTimeout(5200); // past the guard against checking too often
    await comeBack();
    await page.waitForTimeout(6000);
    assert.ok(await stillHere(), 'never reloads during a ride');

    const reloaded = page.waitForEvent('load');
    await page.evaluate(() => { document.body.dataset.phase = 'done'; });
    await reloaded;
    assert.ok(!(await stillHere()), 'reloaded once the ride was over');
    assert.ok((await page.getAttribute('script[src^="ride.js"]', 'src')).endsWith(String(Number(/v=(\d+)/.exec(fs.readFileSync(path.join(root, 'index.html'), 'utf8'))[1]) + 1)));
    assert.deepEqual(errors, []);
    console.log('update test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
