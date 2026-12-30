// Connects a fake FTMS trainer through the real connection code and checks what it is told to do.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };

const fakeTrainer = () => {
  window.writes = [];
  const power = new EventTarget();
  power.startNotifications = async () => {};
  const control = new EventTarget();
  control.startNotifications = async () => {};
  control.writeValueWithResponse = async (bytes) => {
    window.writes.push(Array.from(bytes));
    control.value = new DataView(Uint8Array.of(0x80, bytes[0], 1).buffer);
    setTimeout(() => control.dispatchEvent(new Event('characteristicvaluechanged')), 10);
  };
  const device = new EventTarget();
  device.name = 'KICKR TEST';
  device.gatt = {
    connected: false,
    async connect() {
      this.connected = true;
      return {
        getPrimaryService: async (uuid) => ({
          getCharacteristic: async () => (uuid === 0x1818 ? power : control),
        }),
      };
    },
    disconnect() {
      this.connected = false;
    },
  };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
  window.watts = 120;
  let ticks = 0;
  setInterval(() => {
    const v = new DataView(new ArrayBuffer(8));
    v.setUint16(0, 0x20, true); // crank revolution data present
    v.setInt16(2, window.watts, true);
    ticks += 1;
    v.setUint16(4, (ticks * 3) & 0xffff, true); // three turns every two seconds of crank time
    v.setUint16(6, (ticks * 2048) & 0xffff, true);
    power.value = v;
    power.dispatchEvent(new Event('characteristicvaluechanged'));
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
  try {
    const page = await browser.newPage({ viewport: { width: 1370, height: 722 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install();
    await page.addInitScript(() => localStorage.setItem('velour.workout-track', 'off')); // see workouttrack.test.cjs
    await page.addInitScript(fakeTrainer);
    await page.goto(`http://localhost:${server.address().port}/`);
    const text = (id) => page.textContent(`#${id}`);
    const run = (s) => page.clock.runFor(s * 1000);
    const last = () => page.evaluate(() => window.writes.at(-1));
    const erg = (watts) => [0x05, watts & 0xff, watts >> 8];
    const flat = [0x11, 0, 0, 200, 0, 22, 14];

    await page.click('#connect');
    await run(3);
    assert.deepEqual(await page.evaluate(() => window.writes), [], 'connecting changes nothing on the trainer');

    await page.click('[data-page=intervalsPage]');
    await page.fill('#ftp', '200');
    await page.dispatchEvent('#ftp', 'change');
    await page.click('#startWorkout');
    await run(10);
    assert.deepEqual(await page.evaluate(() => window.writes[0]), [0x00], 'asks for control first');
    assert.deepEqual(await last(), erg(110), 'warm-up is 55% of FTP');
    assert.equal(await page.textContent('#workoutLive .rpm'), '90');

    await run(175);
    assert.equal(await text('stepName'), 'Hard 1/8');
    assert.deepEqual(await last(), erg(260));
    await page.click('#harder');
    await run(1);
    assert.deepEqual(await last(), erg(273));

    await page.evaluate(() => { window.watts = 0; });
    await run(5);
    assert.deepEqual(await last(), flat, 'stopping pedalling releases the target');
    const held = await text('stepLeft');
    await run(20);
    assert.equal(await text('stepLeft'), held, 'and holds the clock');
    await page.evaluate(() => { window.watts = 250; });
    await run(3);
    assert.equal((await last())[0], 0x05);

    await page.click('#pause');
    await run(1);
    assert.deepEqual(await last(), flat);
    await page.click('#pause');
    await run(1);
    await page.click('#endWorkout');
    await run(1);
    assert.deepEqual(await last(), flat, 'ending releases the target');
    assert.equal(await text('workoutDone'), 'Workout stopped.');

    // Ramp test: ride each step on target, then fade.
    await page.evaluate(() => { window.watts = 80; });
    await page.selectOption('#workout', 'ramp');
    await page.click('#startWorkout');
    await run(302);
    assert.equal(await text('stepName'), 'Ramp minute 1');
    assert.deepEqual(await last(), erg(100));
    assert.ok(await page.isHidden('#harder'), 'the test cannot be adjusted');
    for (const watts of [100, 120, 140, 160, 180, 200, 220]) {
      await page.evaluate((w) => { window.watts = w; }, watts);
      await run(60);
    }
    await page.evaluate(() => { window.watts = 130; });
    await run(20);
    assert.match(await text('workoutDone'), /your FTP is now 16[45] W \(was 200 W\)/);
    assert.deepEqual(await last(), flat);
    assert.match(await page.inputValue('#ftp'), /^16[45]$/);

    // Giving up early leaves FTP alone.
    await page.evaluate(() => { window.watts = 100; });
    await page.click('#startWorkout');
    await run(2);
    await page.click('#skip');
    await run(30);
    await page.click('#endWorkout');
    assert.match(await text('workoutDone'), /too short/);
    assert.match(await page.inputValue('#ftp'), /^16[45]$/);
    await page.click('#disconnect');
    await run(2);
    assert.deepEqual(await last(), flat);
    assert.deepEqual(errors, []);
    console.log('workout test passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
