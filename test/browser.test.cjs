// Drives the page in Chromium with a fake trainer in place of Web Bluetooth.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };

const fakeTrainer = () => {
  const characteristic = new EventTarget();
  characteristic.startNotifications = async () => {};
  const device = new EventTarget();
  device.name = 'KICKR TEST';
  device.gatt = {
    connected: false,
    async connect() {
      this.connected = true;
      return {
        async getPrimaryService(uuid) {
          if (uuid !== 0x1818) throw new Error('not found');
          return { getCharacteristic: async () => characteristic };
        },
      };
    },
    disconnect() {
      this.connected = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
  };
  Object.defineProperty(navigator, 'bluetooth', {
    value: { requestDevice: async () => device },
  });
  window.sendPower = (watts) => {
    const v = new DataView(new ArrayBuffer(4));
    v.setInt16(2, watts, true);
    characteristic.value = v;
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
  };
  window.dropLink = () => device.gatt.disconnect();
};

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(root, req.url.split('?')[0] === '/' ? 'index.html' : path.basename(req.url.split('?')[0]));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ ...devices['Pixel 7'] });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(fakeTrainer);
    await page.goto(`http://localhost:${server.address().port}/`);
    const text = (id) => page.textContent(`#${id}`);

    await page.click('#connect');
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Waiting'));
    await page.evaluate(() => { sendPower(200); sendPower(250); });
    assert.equal(await text('watts'), '250');
    assert.equal(await text('avg3'), '225');
    assert.equal(await text('max'), '250');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

    await page.waitForTimeout(3700);
    assert.equal(await text('watts'), '--', 'stale reading is cleared');

    await page.evaluate(() => dropLink());
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Waiting'));
    await page.evaluate(() => sendPower(180));
    assert.equal(await text('watts'), '180', 'reconnects and resumes');
    assert.equal(await text('packets'), '3', 'no duplicate listeners after reconnect');

    await page.click('#disconnect');
    assert.equal(await text('status'), 'Not connected');
    assert.equal(await text('watts'), '--');
    assert.ok(await page.isVisible('#connect'));
    assert.deepEqual(errors, []);
    console.log('browser test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
