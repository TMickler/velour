// Back up, wipe the browser, restore: everything comes back.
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
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.click('[data-page=settingsPage]');
    await page.fill('#riderKg', '82');
    await page.dispatchEvent('#riderKg', 'change');
    await page.selectOption('#countdown', '20');
    await page.evaluate(() => localStorage.setItem('velour.ftp', '215'));

    const download = page.waitForEvent('download');
    await page.click('#backupAll');
    const file = fs.readFileSync(await (await download).path());

    await page.evaluate(() => localStorage.clear());
    await page.reload();
    assert.equal(await page.inputValue('#ftp'), '150');
    await page.click('[data-page=settingsPage]');
    const reloaded = page.waitForEvent('load');
    await page.setInputFiles('#restoreAll', { name: 'backup.json', mimeType: 'application/json', buffer: file });
    await reloaded;
    await page.waitForFunction(() => document.querySelector('#ftp').value === '215');
    assert.equal(await page.inputValue('#riderKg'), '82');
    assert.equal(await page.inputValue('#countdown'), '20');
    assert.deepEqual(errors, []);
    console.log('backup test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
