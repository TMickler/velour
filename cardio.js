// The cardio screen: a Bluetooth heart-rate sensor, a target zone and a timer for time spent in it.
import { parseHeartRate, zoneRange, zoneOf, createSession, trackSession, ZONES } from './heart.js?v=40';
import * as trainer from './control.js?v=40';
import { say } from './speech.js?v=40';
import { addEntry } from './history.js?v=40';
import { getFtp } from './ftp.js?v=40';
import { showRide } from './workoutride.js?v=40';
import { setTrackOn, trackOn } from './trackpref.js?v=40';

const HEART_RATE = 'heart_rate';
const KEY = 'velour.cardio';
const STALE_MS = 5000;
const POWER_STALE_MS = 3000;
const EASY = 0.6; // of FTP: how fast you go round without a trainer to tell
const CUE_AFTER_S = 6; // do not nag over a beat or two either side of the line

const $ = (id) => document.getElementById(id);

let device = null;
let characteristic = null;
let bpm = 0;
let bpmAt = -Infinity;
let session = null;
let lastTick = 0;
let timer = null;
let spoken = null; // the last 'below' | 'in' | 'above' read out
let drift = 0; // seconds spent somewhere other than what was last read out
let wakeLock = null;
let trainerOn = false;
let power = 0;
let powerAt = -Infinity;
let drawing = null; // the session being drawn on the track

const clock = (seconds) => {
  const whole = Math.ceil(seconds - 1e-6);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
const live = () => performance.now() - bpmAt <= STALE_MS;

function maxBpm() {
  const input = $('maxHr');
  const value = Number(input.value);
  if (!(value >= Number(input.min) && value <= Number(input.max))) input.value = input.defaultValue;
  return Number(input.value);
}

function status(text) {
  $('heartStatus').textContent = text;
}

function onBeat(event) {
  const reading = parseHeartRate(event.target.value);
  if (reading === null) return;
  bpm = reading;
  bpmAt = performance.now();
  show();
}

// Updates the heart rate wherever it is on screen.
function show() {
  for (const element of document.querySelectorAll('.bpm')) element.textContent = live() ? bpm : '--';
  const zone = live() ? zoneOf(bpm, maxBpm()) : 0;
  document.body.dataset.zone = zone;
  $('heartZone').textContent = zone ? `Zone ${zone} · ${ZONES[zone - 1].name}` : live() ? 'Below zone 1' : '';
  $('startCardio').disabled = !live();
}

async function subscribe() {
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(HEART_RATE);
  const next = await service.getCharacteristic('heart_rate_measurement');
  characteristic?.removeEventListener('characteristicvaluechanged', onBeat);
  characteristic = next;
  characteristic.addEventListener('characteristicvaluechanged', onBeat);
  await characteristic.startNotifications();
  document.body.dataset.heart = 'on';
  status(`Connected to ${device.name || 'heart-rate sensor'}`);
}

async function onLost() {
  bpmAt = -Infinity;
  status('Heart-rate sensor lost. Reconnecting…');
  for (const wait of [1000, 3000, 6000, 10000]) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await subscribe();
    } catch {
      // try again
    }
  }
  status('Heart-rate sensor lost. Tap Connect to try again.');
}

async function connect() {
  if (!navigator.bluetooth?.requestDevice) return status('This browser has no Web Bluetooth.');
  try {
    const chosen = await navigator.bluetooth.requestDevice({ filters: [{ services: [HEART_RATE] }] });
    device?.removeEventListener('gattserverdisconnected', onLost);
    device = chosen;
    device.addEventListener('gattserverdisconnected', onLost);
    status('Connecting…');
    await subscribe();
  } catch (err) {
    status(err.name === 'NotFoundError' ? 'No sensor chosen.' : `Could not connect: ${err.message}`);
  }
}

function renderChoice() {
  const [low, high] = zoneRange(Number($('zone').value), maxBpm());
  $('zoneInfo').textContent = `Target ${low}–${high} bpm`;
}

function render(where) {
  const [low, high] = zoneRange(session.zone, maxBpm());
  $('cardioLeft').textContent = clock(session.targetSeconds - session.inZone);
  $('cardioTotal').textContent = clock(session.total);
  $('cardioTarget').textContent = `Zone ${session.zone}: ${low}–${high} bpm`;
  $('cardioCue').textContent = { below: 'Push a little', in: 'In the zone', above: 'Ease off', null: 'Waiting for heart rate…' }[where];
  $('cardioCue').dataset.where = where;
  $('cardioBar').value = session.inZone / session.targetSeconds;
}

function tick() {
  const now = performance.now();
  const dt = Math.min(1, (now - lastTick) / 1000);
  lastTick = now;
  show();
  if (!live()) return render(null);
  const where = trackSession(session, dt, bpm, maxBpm());
  drift = where === spoken ? 0 : drift + dt;
  if (drift >= CUE_AFTER_S) {
    spoken = where;
    drift = 0;
    say({ below: 'Push a little', in: 'In the zone', above: 'Ease off' }[where]);
  }
  if (session.done) return finish(true);
  render(where);
}

// The track behind the numbers. The group rides at the bottom of your zone: below it they pull away, in it you are on
// their wheel. The trainer's power moves you if it is connected; with only a heart-rate sensor you roll round steadily.
function showTrack() {
  const on = Boolean(session) && trackOn();
  document.body.dataset.cardioTrack = on ? 'on' : 'off';
  $('cardioView').hidden = !on;
  $('cardioToggle').textContent = trackOn() ? 'Numbers only' : 'Track view';
  if (!on) {
    drawing = null;
    return;
  }
  if (drawing === session) return;
  const mine = session;
  drawing = session;
  showRide($('cardioTrack'), () => {
    if (drawing !== mine || session !== mine) return null;
    const fresh = trainerOn && performance.now() - powerAt <= POWER_STALE_MS;
    const [low] = zoneRange(mine.zone, maxBpm());
    return {
      watts: trainerOn ? (fresh ? Math.max(0, power) : 0) : live() ? EASY * getFtp() : 0,
      shown: fresh ? power : '--',
      short: live() ? Math.max(0, 1 - bpm / low) * 2 : 0,
      effort: 0.35 + 0.13 * mine.zone,
      ftp: getFtp(),
      board: Math.ceil((mine.targetSeconds - mine.inZone) / 60), // minutes still to do in the zone
    };
  });
}

async function start() {
  session = createSession(Number($('zone').value), Number($('minutes').value) * 60);
  spoken = null;
  drift = CUE_AFTER_S; // say where you are straight away
  trainer.setTrack(); // never leave a workout's fixed target on
  document.body.dataset.workout = 'on';
  $('cardioSetup').hidden = true;
  $('cardioLive').hidden = false;
  $('cardioDone').textContent = '';
  if (matchMedia('(pointer: coarse)').matches && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
  showTrack();
  lastTick = performance.now();
  timer = setInterval(tick, 200);
  tick();
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    // the screen may dim
  }
}

function finish(completed) {
  clearInterval(timer);
  const { total, inZone, zone } = session;
  session = null;
  showTrack();
  wakeLock?.release().catch(() => {});
  if (total >= 180) {
    addEntry({ type: 'workout', date: new Date().toISOString(), name: `Zone ${zone} cardio`, seconds: Math.round(total) });
  }
  document.body.dataset.workout = 'off';
  $('cardioSetup').hidden = false;
  $('cardioLive').hidden = true;
  $('cardioDone').textContent = `${completed ? 'Target reached.' : 'Stopped.'} ${clock(inZone)} in zone ${zone}, ${clock(total)} total.`;
  if (completed) say('Target reached. Nice work.');
}

try {
  const stored = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const id of ['maxHr', 'zone', 'minutes']) if (stored[id]) $(id).value = stored[id];
} catch {
  // keep the defaults
}
for (const id of ['maxHr', 'zone', 'minutes']) {
  $(id).addEventListener('change', () => {
    maxBpm();
    try {
      localStorage.setItem(KEY, JSON.stringify({ maxHr: $('maxHr').value, zone: $('zone').value, minutes: $('minutes').value }));
    } catch {
      // not remembered
    }
    renderChoice();
  });
}
$('connectHeart').addEventListener('click', connect);
addEventListener('pagehide', (event) => {
  if (event.persisted || !device) return;
  device.removeEventListener('gattserverdisconnected', onLost);
  if (device.gatt.connected) device.gatt.disconnect();
});
window.addEventListener('trainer-power', (event) => {
  power = event.detail;
  powerAt = performance.now();
});
window.addEventListener('trainer-state', (event) => (trainerOn = event.detail));
window.addEventListener('track-choice', showTrack);
$('cardioToggle').addEventListener('click', () => setTrackOn(!trackOn()));
$('startCardio').addEventListener('click', start);
$('endCardio').addEventListener('click', () => finish(false));
setInterval(show, 1000);
showTrack();
renderChoice();
