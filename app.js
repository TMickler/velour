import { parsePowerMeasurement, parseCrank, createCrankMeter, parseBikeCadence, toHex, rollingAverage } from './power.js?v=30';
import * as trainer from './control.js?v=30';

const CYCLING_POWER = 0x1818;
const POWER_MEASUREMENT = 0x2a63;
const FITNESS_MACHINE = 0x1826; // FTMS, used to set resistance
const INDOOR_BIKE_DATA = 0x2ad2;
const STALE_MS = 3000;
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 8000];

const $ = (id) => document.getElementById(id);

let device = null;
let characteristic = null;
let wakeLock = null;
let wanted = false; // true while the rider wants to stay connected
let session = 0; // bumped on every connect or disconnect, to drop superseded attempts
let samples = [];
let maxWatts = 0;
let packets = 0;
let lastPacketAt = 0;
let bikeData = null; // FTMS characteristic, if the trainer has one
let crank = createCrankMeter();
let cadence = { rpm: null, at: -Infinity, source: null };

function log(message) {
  const time = new Date().toLocaleTimeString([], { hour12: false });
  $('log').textContent += `${time}  ${message}\n`;
}

function setStatus(text, state) {
  window.dispatchEvent(new CustomEvent('trainer-state', { detail: state === 'ok' }));
  $('status').textContent = text;
  $('status').dataset.state = state;
}

function setButtons() {
  $('connect').hidden = wanted;
  $('disconnect').hidden = !wanted;
}

async function keepScreenOn() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch (err) {
    log(`Screen wake lock unavailable: ${err.message}`);
  }
}

function releaseScreen() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

// The trainer's own cadence figure wins over one worked out from crank turns.
function setCadence(rpm, source) {
  if (rpm === null || (source === 'crank' && cadence.source === 'bike' && performance.now() - cadence.at <= STALE_MS)) return;
  cadence = { rpm, at: performance.now(), source };
  render();
}

function onBikeData(event) {
  const view = event.target.value;
  // Bit 0 clear means the packet starts with the trainer's own wheel speed, in 0.01 km/h.
  if (view.byteLength >= 4 && !(view.getUint16(0, true) & 1)) {
    const kph = view.getUint16(2, true) / 100;
    $('wheelSpeed').textContent = `${kph.toFixed(1)} km/h`;
    window.dispatchEvent(new CustomEvent('trainer-wheel', { detail: kph }));
  }
  setCadence(parseBikeCadence(event.target.value), 'bike');
}

function onPower(event) {
  const view = event.target.value;
  const reading = parsePowerMeasurement(view);
  $('raw').textContent = toHex(view);
  if (!reading) return;
  const turn = parseCrank(view);
  if (turn) setCadence(crank(turn, performance.now()), 'crank');

  const now = performance.now();
  lastPacketAt = now;
  packets += 1;
  samples.push({ t: now, watts: reading.watts });
  samples = samples.filter((s) => now - s.t <= 10000);
  maxWatts = Math.max(maxWatts, reading.watts);
  setStatus(`Connected to ${device.name || 'trainer'}`, 'ok');
  render(now);
  window.dispatchEvent(new CustomEvent('trainer-power', { detail: reading.watts }));
}

function render(now = performance.now()) {
  const live = packets > 0 && now - lastPacketAt <= STALE_MS;
  $('watts').textContent = live ? samples.at(-1).watts : '--';
  $('avg3').textContent = rollingAverage(samples, now, 3000) ?? '--';
  $('max').textContent = packets ? maxWatts : '--';
  $('packets').textContent = packets;
  const rpm = now - cadence.at <= STALE_MS ? cadence.rpm : '--';
  for (const element of document.querySelectorAll('.rpm')) element.textContent = rpm;
}

async function openConnection(mySession) {
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(CYCLING_POWER);
  const next = await service.getCharacteristic(POWER_MEASUREMENT);
  if (mySession !== session) return;

  characteristic?.removeEventListener('characteristicvaluechanged', onPower);
  characteristic = next;
  characteristic.addEventListener('characteristicvaluechanged', onPower);
  await characteristic.startNotifications();
  if (mySession !== session) return;

  setStatus('Connected. Waiting for data, turn the pedals.', 'ok');
  log('Subscribed to Cycling Power Measurement');

  try {
    const machine = await server.getPrimaryService(FITNESS_MACHINE);
    log('Fitness Machine service (FTMS): present');
    await trainer.attach(machine, log);
    log('Resistance control ready');
  } catch (err) {
    log(`Resistance control unavailable: ${err.message}`);
  }

  try {
    const machine = await server.getPrimaryService(FITNESS_MACHINE);
    const data = await machine.getCharacteristic(INDOOR_BIKE_DATA);
    if (mySession !== session) return;
    bikeData?.removeEventListener('characteristicvaluechanged', onBikeData);
    bikeData = data;
    bikeData.addEventListener('characteristicvaluechanged', onBikeData);
    await bikeData.startNotifications();
  } catch (err) {
    log(`Trainer bike data unavailable: ${err.message}`);
  }
}

async function connect() {
  if (!navigator.bluetooth) return;
  const mySession = ++session;
  try {
    setStatus('Choose your KICKR in the list…', 'busy');
    device?.removeEventListener('gattserverdisconnected', onDisconnected);
    device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [CYCLING_POWER] }, { namePrefix: 'KICKR' }, { namePrefix: 'Wahoo' }],
      optionalServices: [CYCLING_POWER, FITNESS_MACHINE],
    });
    device.addEventListener('gattserverdisconnected', onDisconnected);
    wanted = true;
    setButtons();
    samples = [];
    maxWatts = 0;
    packets = 0;
    crank = createCrankMeter();
    cadence = { rpm: null, at: -Infinity, source: null };
    render();
    log(`Selected ${device.name || '(unnamed device)'}`);
    setStatus('Connecting…', 'busy');
    await openConnection(mySession);
    await keepScreenOn();
  } catch (err) {
    if (mySession !== session) return;
    // NotFoundError with no device chosen means the picker was closed.
    log(`${err.name}: ${err.message}`);
    stop(err.name === 'NotFoundError' && !wanted ? 'Not connected' : `Could not connect: ${err.message}`);
  }
}

async function onDisconnected() {
  if (!wanted) return;
  const mySession = ++session;
  trainer.detach();
  samples = [];
  lastPacketAt = -Infinity;
  render();
  log('Connection lost');

  for (const delay of RETRY_DELAYS_MS) {
    setStatus('Connection lost. Reconnecting…', 'busy');
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (mySession !== session) return;
    try {
      await openConnection(mySession);
      return;
    } catch (err) {
      log(`Reconnect failed: ${err.message}`);
    }
  }
  if (mySession === session) stop('Lost the trainer. Tap Connect to try again.');
}

function stop(message = 'Not connected') {
  wanted = false;
  session += 1;
  characteristic?.removeEventListener('characteristicvaluechanged', onPower);
  characteristic = null;
  bikeData?.removeEventListener('characteristicvaluechanged', onBikeData);
  bikeData = null;
  cadence = { rpm: null, at: -Infinity, source: null };
  trainer.detach();
  if (device?.gatt.connected) device.gatt.disconnect();
  samples = [];
  lastPacketAt = -Infinity;
  releaseScreen();
  setButtons();
  setStatus(message, 'idle');
  render();
}

$('connect').addEventListener('click', connect);
$('disconnect').addEventListener('click', async () => {
  log('Disconnected by you');
  await trainer.release(); // do not leave the trainer holding a workout target
  stop();
});
document.addEventListener('visibilitychange', () => {
  if (wanted) keepScreenOn(); // the browser drops the lock when the tab is hidden
});
// The app is being closed, not just switched away from: let go of the trainer cleanly,
// so nothing is left holding the Bluetooth link when the app is opened again.
addEventListener('pagehide', (event) => {
  if (!event.persisted && (wanted || device?.gatt.connected)) stop();
});
setInterval(render, 500);

if (!navigator.bluetooth) {
  $('connect').disabled = true;
  setStatus('This browser has no Web Bluetooth. Use Bluefy on iPhone, or Chrome on Android.', 'idle');
}
