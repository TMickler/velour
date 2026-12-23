// A device that still has the old offline worker: the app removes it, and launches then go without one.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const OLD_WORKER = `
  self.addEventListener('install', (e) => e.waitUntil(caches.open('velour-v24').then((c) => c.add('./style.css')).then(() => self.skipWaiting())));
  self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (e) => e.respondWith(fetch(e.request)));`;
const OLD_PAGE = "<!doctype html><script>navigator.serviceWorker.register('sw.js')</script>";
let old = true;

(async () => {
  const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0];
    const file = path.join(root, name === '/' ? 'index.html' : path.basename(name));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    if (old && name === '/') return res.end(OLD_PAGE);
    if (old && name === '/sw.js') return res.end(OLD_WORKER);
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const url = `http://localhost:${server.address().port}/`;
    const errors = [];
    const open = async () => {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(url);
      return page;
    };
    const before = await open();
    await before.waitForFunction(() => navigator.serviceWorker.controller);
    await before.evaluate(() => caches.open('someone-else'));
    await before.close();

    old = false;
    const first = await open();
    await first.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()));
    await first.waitForFunction(async () => (await caches.keys()).join() === 'someone-else');
    await first.close();

    const second = await open();
    await second.click('[data-page=settingsPage]');
    const [, newest, previous] = (await second.textContent('#launches')).split('\n');
    assert.match(newest, /no worker: page started/);
    assert.match(previous, /with worker: page started/);
    assert.deepEqual(errors, []);
    console.log('worker test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
