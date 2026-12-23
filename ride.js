// The race screen: controls the ride, draws the track, stores the best ride.
import * as sim from './sim.js?v=27';
import * as trainer from './control.js?v=27';
import { getFtp } from './ftp.js?v=27';
import * as mark from './markings.js?v=27';
import { drawRiderView } from './view3d.js?v=27';
import { say, spokenTime, speechOn, setSpeech } from './speech.js?v=27';
import { addEntry, seedHistory } from './history.js?v=27';
import * as pack from './field.js?v=27';
import * as sound from './sound.js?v=27';
import * as ending from './finish.js?v=27';

const BOARD_EARLY_M = 50; // how far before the line the coach's lap board changes

// Keyed by distance, so earlier 4 km rides are left alone.
const BEST_KEY = 'velour.best.2000';
const LAST_KEY = 'velour.last.2000';
const RACE_KEY = 'velour.race';
const SETTINGS_KEY = 'velour.settings';
const VIEW_KEY = 'velour.view';
const COUNTDOWN_KEY = 'velour.countdown';
const STALE_MS = 3000;
const FEEL_KEY = 'velour.feel';
const WHEEL_KEY = 'velour-wheel'; // no dot: a diagnostic, left out of backups

const $ = (id) => document.getElementById(id);

let connected = false;
let readings = []; // { at: ms, watts }
let ride = null;
let startAt = 0; // performance.now() at the start gun
let running = false; // true during the countdown and the ride
let best = load(BEST_KEY);
let last = load(LAST_KEY);
let rival = null; // ghost or computer; fixed for the length of a ride, even if the ride beats it
let overhead = false; // false: rider's-eye view
let counted = null; // last countdown number spoken
let field = null; // the scratch race, when racing a field
let draftSentAt = 0;
let rolling = null; // just after the line: { at: performance.now(), v }
let wheel = []; // the trainer's own wheel speed through the race, km/h

function load(key) {
  try {
    return sim.parseRecord(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch {
    // keep the defaults
  }
  for (const [key, value] of Object.entries(sim.DEFAULT_SETTINGS)) {
    $(key).value = stored[key] ?? value;
  }
}

function readSettings() {
  const settings = {};
  for (const [key, fallback] of Object.entries(sim.DEFAULT_SETTINGS)) {
    const input = $(key);
    const value = Number(input.value);
    const valid = value >= Number(input.min) && value <= Number(input.max);
    settings[key] = valid ? value : fallback;
    input.value = settings[key];
  }
  return settings;
}

const racingComputer = () => $('opponent').value !== 'ghost';
const racingField = () => $('opponent').value === 'field';
const FIELD_SIZE = 6;

function loadRace() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(RACE_KEY)) || {};
  } catch {
    // keep the defaults
  }
  if (['ghost', 'field'].includes(stored.opponent) || Object.hasOwn(sim.STYLES, stored.opponent)) $('opponent').value = stored.opponent;
  if (stored.pct) $('rivalPct').value = stored.pct;
}

function chooseRival() {
  const computer = racingComputer();
  $('rivalOptions').hidden = !computer;
  if (computer) {
    const input = $('rivalPct');
    const value = Number(input.value);
    if (!(value >= Number(input.min) && value <= Number(input.max))) input.value = input.defaultValue;
    const watts = Math.round((Number(input.value) * getFtp()) / 100);
    $('rivalPower').textContent = `${watts} W`;
    $('rivalPctLabel').textContent = racingField() ? 'Field strength (% of your FTP)' : 'Computer effort (% of FTP)';
    $('rivalTimeRow').hidden = racingField();
    $('fieldHint').hidden = !racingField();
    $('fieldHint').textContent = `Ease off on a wheel and you stay on it. Go over ${Math.round(watts * pack.PASS_AT)} W to come past.`;
    if (racingField()) {
      rival = null;
    } else {
      rival = sim.computerRide(watts, $('opponent').value, readSettings());
      $('rivalTime').textContent = sim.formatTime(rival.time);
    }
  } else {
    rival = best;
  }
  if (racingField()) {
    $('gapLabel').textContent = `of ${FIELD_SIZE + 1}`;
    $('vsLabel').textContent = 'place';
    return;
  }
  const name = computer ? 'computer' : 'ghost';
  $('gapLabel').textContent = `s to ${name}`;
  $('vsLabel').textContent = `vs ${name}`;
}

// The opponent or the rider's figures changed: show the start line again with the new rival.
function changeRace() {
  endRolling();
  save(SETTINGS_KEY, readSettings());
  ride = null;
  field = null;
  setPhase('setup');
  $('splits').replaceChildren();
  chooseRival();
  save(RACE_KEY, { opponent: $('opponent').value, pct: Number($('rivalPct').value) });
  render();
}

// Latest reading at or before a moment; zero if the trainer has gone quiet.
function wattsAt(ms) {
  for (let i = readings.length - 1; i >= 0; i -= 1) {
    if (readings[i].at <= ms) return ms - readings[i].at <= STALE_MS ? readings[i].watts : 0;
  }
  return 0;
}

// Shown on both the race and rides screens, whichever is open.
function message(text) {
  $('message').textContent = text;
  $('ridesMessage').textContent = text;
}

// 'setup', 'riding' or 'done': the stylesheet shows the right controls for each.
function setPhase(phase) {
  document.body.dataset.phase = phase;
  $('start').textContent = phase === 'done' ? 'Race again' : 'Start 2 km';
}

function showPage(id) {
  for (const button of document.querySelectorAll('nav button')) {
    const selected = button.dataset.page === id;
    $(button.dataset.page).hidden = !selected;
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

// Hide the browser bars for the race, on touch screens that allow it.
function goFullScreen() {
  if (!matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.().catch(() => {});
}

function setRunning(value) {
  running = value;
  if (value) {
    setPhase('riding');
    window.scrollTo(0, 0);
  }
  $('start').hidden = value;
  $('stop').hidden = !value;
  for (const id of ['riderKg', 'bikeKg', 'cda', 'opponent', 'rivalPct', 'import']) $(id).disabled = value;
  $('start').disabled = !connected;
}

function start() {
  endRolling();
  wheel = [];
  goFullScreen();
  counted = null;
  say('Get ready');
  trainer.setTrack(); // races are ridden on a flat track, never on a workout's fixed target
  sound.start();
  chooseRival();
  if (racingField()) {
    const watts = (Number($('rivalPct').value) * getFtp()) / 100;
    field = pack.createField({ watts, settings: readSettings(), count: FIELD_SIZE });
    ride = field.you.ride;
  } else {
    field = null;
    ride = sim.createRide(readSettings());
  }
  startAt = performance.now() + Number($('countdown').value) * 1000;
  setRunning(true);
  message('Get ready. Standing start.');
  $('splits').replaceChildren();
  requestAnimationFrame(frame);
}

function abort() {
  setRunning(false);
  setPhase('setup');
  ride = null;
  field = null;
  trainer.setTrack();
  sound.stop(0.3);
  say('Race stopped');
  $('splits').replaceChildren();
  message('Ride stopped. Nothing was saved.');
  render();
}

// Simulate up to now. Driven by both animation frames and a timer.
function tick() {
  if (!running) return;
  const elapsed = (performance.now() - startAt) / 1000;
  if (elapsed < 0) {
    const count = Math.ceil(-elapsed);
    if (count <= 5 && count !== counted) {
      counted = count;
      sound.beep();
      if (count <= 3) say(String(count));
    }
    return;
  }
  if (counted !== 'go') {
    counted = 'go';
    sound.beep(true);
    say('Go');
  }
  const laps = ride.splits.length;
  const powerAt = (t) => wattsAt(startAt + t * 1000);
  if (field) {
    pack.advanceField(field, elapsed, powerAt);
    // Feel the shelter in your legs: lighter pedals on a wheel. At most once a second.
    if (performance.now() - draftSentAt > 1000) {
      draftSentAt = performance.now();
      trainer.setTrack(field.you.draft);
    }
  } else {
    sim.advance(ride, elapsed, powerAt);
  }
  if (laps === 0 && ride.t > 0) message('Go!');
  for (let i = laps; i < ride.splits.length; i += 1) addSplit(i);
  if (ride.finished) finish();
  else if (ride.splits.length > laps) sayLap(ride.splits.length - 1);
}

function sayLap(i) {
  const total = ride.splits[i];
  let text = `Lap ${i + 1}. ${(total - (ride.splits[i - 1] ?? 0)).toFixed(1)}.`;
  if (i === sim.LAPS - 2) sound.bell();
  if (field) {
    text += ` ${pack.ordinal(pack.position(field))}.`;
  } else if (rival) {
    const gap = total - rival.splits[i];
    text += ` ${Math.abs(gap).toFixed(1)} ${gap > 0 ? 'behind' : 'ahead'}.`;
  }
  if (i === sim.LAPS - 2) text += ' Last lap.';
  say(text);
}

function frame() {
  tick();
  render();
  if (running) requestAnimationFrame(frame);
}

function addSplit(i) {
  const total = ride.splits[i];
  const cells = [
    i + 1,
    (total - (ride.splits[i - 1] ?? 0)).toFixed(2),
    sim.formatTime(total),
    field ? pack.ordinal(pack.position(field)) : rival ? sim.formatGap(total - rival.splits[i]) : '',
  ];
  const row = document.createElement('tr');
  row.append(
    ...cells.map((value) => {
      const cell = document.createElement('td');
      cell.textContent = value;
      return cell;
    }),
  );
  $('splits').prepend(row); // newest on top
}

// Seconds since crossing the line, up to when everyone has slowed down; 0 before it.
const sinceLine = () => (rolling ? Math.min(ending.ROLL_S, (performance.now() - rolling.at) / 1000) : 0);

// After the line: keep the bikes moving until they have slowed right down.
function roll() {
  if (!rolling) return;
  const s = sinceLine();
  if (field) pack.advanceField(field, rolling.fieldT + s, () => 0);
  render();
  ending.drawConfetti(s);
  if (s < ending.ROLL_S) requestAnimationFrame(roll);
}

function endRolling() {
  rolling = null;
  ending.clear();
}

// How fast the trainer's wheel really turned, to tell whether it follows the resistance it is sent.
function noteWheel(record) {
  if (!wheel.length) return;
  const average = wheel.reduce((sum, kph) => sum + kph, 0) / wheel.length;
  const text = `${record.avgWatts} W average, trainer wheel ${average.toFixed(1)} km/h average, ${Math.max(...wheel).toFixed(1)} top, feel ${$('feel').value}`;
  $('wheelRace').textContent = text;
  try {
    localStorage.setItem(WHEEL_KEY, text);
  } catch {
    // not remembered
  }
}

function finish() {
  setRunning(false);
  setPhase('done');
  sound.cheer();
  setTimeout(() => !running && sound.stop(3), 6000);
  rolling = { at: performance.now(), v: ride.v, fieldT: field?.t };
  requestAnimationFrame(roll);
  trainer.setTrack();
  const record = sim.toRecord(ride, new Date().toISOString());
  last = record;
  save(LAST_KEY, record);
  noteWheel(record);
  if (field) return finishField(record);

  const newBest = !best || record.time < best.time;
  const beaten = racingComputer() && record.time < rival.time;
  ending.show({
    big: beaten ? 'You win!' : newBest ? 'New best!' : 'Finished',
    small: `${sim.formatTime(record.time)} · ${record.avgWatts} W`,
    won: beaten || newBest,
  });
  let text = `Finished in ${sim.formatTime(record.time)} at ${record.avgWatts} W average.`;
  if (newBest) {
    if (best) text += ` New best by ${(best.time - record.time).toFixed(2)} s.`;
    else text += ' Saved as your first best.';
    best = record;
    if (!save(BEST_KEY, record)) text += ' It could not be stored on this phone, so export it now.';
  } else {
    text += ` ${(record.time - best.time).toFixed(2)} s off your best.`;
  }
  if (racingComputer()) {
    const margin = record.time - rival.time;
    const by = `${Math.abs(margin).toFixed(2)} s`;
    text += margin < 0 ? ` You beat the computer by ${by}.` : ` The computer beat you by ${by}.`;
  }
  message(text);
  let spoken = `Finished. ${spokenTime(record.time)}.`;
  if (best === record) spoken += ' New best.';
  if (racingComputer()) spoken += record.time < rival.time ? ' You won.' : ' The computer won.';
  say(spoken);
  addEntry(historyEntry(record, racingComputer() ? 'vs computer' : 'vs ghost'));
  renderRecords();
}

// A bunch race: placings, not a best time, since riding in the draft is not comparable.
function finishField(record) {
  // Everyone ahead has already finished, so your place is settled; those behind are still coming in.
  const place = pack.position(field);
  const count = field.riders.length;
  let text = `You finished ${pack.ordinal(place)} of ${count} in ${sim.formatTime(record.time)} at ${record.avgWatts} W average.`;
  let margin = '';
  if (place > 1) {
    const winner = field.riders.reduce((a, r) => (r.ride.finished && r.ride.t < a.ride.t ? r : a), field.you);
    text += ` ${winner.name} won in ${sim.formatTime(winner.ride.t)}.`;
    margin = ` · ${(record.time - winner.ride.t).toFixed(2)} s behind ${winner.name}`;
  }
  ending.show({
    big: place === 1 ? 'You win!' : `${pack.ordinal(place)} of ${count}`,
    small: `${sim.formatTime(record.time)} · ${record.avgWatts} W${margin}`,
    won: place === 1,
  });
  message(text);
  say(`Finished ${pack.ordinal(place)} of ${count}.${place === 1 ? ' You won!' : ''}`);
  addEntry(historyEntry(record, `scratch race, ${pack.ordinal(place)} of ${count}`));
  renderRecords();
}

const historyEntry = (r, name) => ({ type: 'race', date: r.date, name: `2 km ${name}`.trim(), seconds: r.time, avgWatts: r.avgWatts });

function renderRecords() {
  const describe = (r) =>
    r ? `${sim.formatTime(r.time)} · ${r.avgWatts} W · ${new Date(r.date).toLocaleDateString()}` : 'none yet';
  $('best').textContent = describe(best);
  $('last').textContent = describe(last);
  for (const id of ['exportJson', 'exportCsv', 'copyBest']) $(id).disabled = !best;
  $('exportLast').disabled = !last;
}

// The rival's distance at a moment, rolling on past the line like you do.
function rivalAt(t) {
  const d = sim.distanceAtTime(rival.trace, t);
  if (t <= rival.time) return d;
  const v = (sim.RACE_M - sim.distanceAtTime(rival.trace, rival.time - 1));
  return sim.RACE_M + ending.rolled(v, t - rival.time);
}

function drawTrack() {
  const canvas = $('track');
  const scale = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return; // another screen is open
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const g = canvas.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, width, height);

  const shown = ride ?? { t: 0, d: 0 };
  // Where things are drawn. The field races to the black finish line; against the clock it is the red one.
  const line = racingField() ? mark.FINISH_AT_M : 0;
  const after = sinceLine();
  const youD = line + (field ? field.you.pos : shown.d + (rolling ? ending.rolled(rolling.v, after) : 0));
  const rivalD = rival ? rivalAt(shown.t + after) : null;
  const rivalColour = racingComputer() ? '#f0b429' : '#c9d4e0';
  const others = field ? field.riders.filter((r) => !r.you) : [];
  if (!overhead) {
    // The coach's board shows the laps left at the line you are coming to, from the last bend on.
    const lapsToGo = Math.max(0, sim.LAPS - Math.floor((shown.d + BOARD_EARLY_M) / sim.LAP_M));
    const riders = field
      ? others.map((r) => ({ d: line + r.pos, offset: 0.4 + r.laneNow * pack.LANE_M, colour: r.colour }))
      : rival ? [{ d: rivalD, offset: 1.3, colour: rivalColour }] : [];
    drawRiderView(g, width, height, youD, { riders, label: rolling ? null : viewLabel(shown.d, rivalD, rivalColour), lapsToGo, offset: field ? 0.4 + field.you.laneNow * pack.LANE_M : 0.4 });
    return;
  }

  const margin = Math.max(14, height * 0.05);
  const trackW = sim.STRAIGHT_M + 2 * sim.BEND_R;
  const k = Math.min((width - 2 * margin) / trackW, (height - 2 * margin) / (2 * sim.BEND_R));
  const at = (d) => {
    const p = sim.trackPoint(d);
    return [width / 2 + p.x * k, height / 2 + p.y * k];
  };

  const bold = Math.min(2, Math.max(1, k / 4.5)); // thicker lines and bigger riders on a tablet
  // A point pushed `out` pixels towards the outside of the track.
  const beside = (d, out) => {
    const [x, y] = at(d);
    const [ax, ay] = at(d - 0.5);
    const [bx, by] = at(d + 0.5);
    const length = Math.hypot(bx - ax, by - ay);
    return [x - ((by - ay) / length) * out, y + ((bx - ax) / length) * out];
  };
  const wide = 22 * bold; // the track is drawn wider than scale so the lines can be told apart
  const up = (metres) => (metres / mark.TRACK_WIDTH - 0.3) * wide;
  const loop = (metres, thickness, colour) => {
    g.beginPath();
    for (let d = 0; d <= sim.LAP_M; d += 2) g.lineTo(...beside(d, up(metres)));
    g.closePath();
    g.lineJoin = 'round';
    g.strokeStyle = colour;
    g.lineWidth = thickness;
    g.stroke();
  };
  const across = (d, metres, thickness, colour) => {
    g.beginPath();
    g.moveTo(...beside(d, up(0)));
    g.lineTo(...beside(d, up(metres)));
    g.strokeStyle = colour;
    g.lineWidth = thickness;
    g.stroke();
  };
  loop(mark.TRACK_WIDTH / 2, wide, mark.COLOURS.timber);
  loop(-mark.BAND_WIDTH / 2, (mark.BAND_WIDTH / mark.TRACK_WIDTH) * wide + 1, mark.COLOURS.band);
  for (const line of mark.LINES) loop(line.at, 1.2 * bold, line.colour);
  for (const d of mark.PURSUIT_AT_M) across(d, mark.TRACK_WIDTH / 2, 2 * bold, mark.COLOURS.red);
  across(mark.TWO_HUNDRED_AT_M, mark.TRACK_WIDTH, 1.5 * bold, mark.COLOURS.white);
  across(mark.FINISH_AT_M, mark.TRACK_WIDTH, 4 * bold, mark.COLOURS.white);
  across(mark.FINISH_AT_M, mark.TRACK_WIDTH, 1 * bold, mark.COLOURS.black);

  const dot = (d, colour) => {
    g.beginPath();
    g.arc(...at(d), 7 * bold, 0, 2 * Math.PI);
    g.fillStyle = colour;
    g.fill();
  };
  if (rival) dot(rivalD, racingComputer() ? '#d29922' : 'rgba(230, 237, 243, 0.45)');
  for (const r of others) {
    g.beginPath();
    g.arc(...beside(line + r.pos, up(0.4 + r.laneNow * pack.LANE_M)), 6 * bold, 0, 2 * Math.PI);
    g.fillStyle = r.colour;
    g.fill();
  }
  if (field) {
    g.beginPath();
    g.arc(...beside(youD, up(0.4 + field.you.laneNow * pack.LANE_M)), 7 * bold, 0, 2 * Math.PI);
    g.fillStyle = '#f85149';
    g.fill();
  } else {
    dot(youD, '#f85149');
  }
}

const metres = (m) => (Math.abs(m) < 10 ? Math.abs(m).toFixed(1) : Math.round(Math.abs(m)));

// The banner across the top of the rider's view.
function viewLabel(d, rivalD, colour) {
  if (field) {
    const place = pack.position(field);
    const order = [...field.riders].sort((a, b) => b.pos - a.pos);
    const you = field.you;
    if (place === 1) {
      const next = order.find((r) => r !== you);
      return { text: `Leading · ${next.name} ${metres(you.pos - next.pos)} m back`, colour: '#3fb950' };
    }
    const leader = order[0];
    return { text: `${pack.ordinal(place)} of ${field.riders.length} · ${leader.name} leads by ${metres(leader.pos - you.pos)} m`, colour: '#e6edf3' };
  }
  if (rivalD === null) return null;
  const gap = rivalD - d;
  const name = racingComputer() ? 'Computer' : 'Ghost';
  return { text: `${name} ${metres(gap)} m ${gap >= 0 ? 'ahead' : 'behind'}`, colour };
}

// The distance that makes a race close, for the crowd.
function closeness(d, rivalD) {
  if (field) {
    const order = [...field.riders].sort((a, b) => b.pos - a.pos);
    const other = order[0] === field.you ? order[1] : order[0];
    return other.pos - d;
  }
  return rivalD === null ? Infinity : rivalD - d;
}

function render() {
  const countdown = running ? Math.ceil((startAt - performance.now()) / 1000) : 0;
  const t = ride?.t ?? 0;
  const d = ride?.d ?? 0;
  $('clock').textContent = countdown > 0 ? countdown : sim.formatTime(t);
  $('countdownBig').hidden = !(countdown > 0);
  $('countdownBig').textContent = countdown > 0 ? countdown : '';
  $('speed').textContent = ((ride?.v ?? 0) * 3.6).toFixed(1);
  $('lap').textContent = `${Math.min(sim.LAPS, Math.floor(d / sim.LAP_M) + 1)}/${sim.LAPS}`;
  $('toGo').textContent = Math.ceil(sim.RACE_M - d);

  if (field) {
    const place = pack.position(field);
    $('gap').textContent = pack.ordinal(place);
    $('gap').dataset.state = place === 1 ? 'ahead' : '';
  } else {
    const gap = rival && d > 0 ? t - sim.timeAtDistance(rival.trace, d) : null;
    $('gap').textContent = gap === null ? '--' : sim.formatGap(gap);
    $('gap').dataset.state = gap === null ? '' : gap > 0 ? 'behind' : 'ahead';
  }
  const toLine = Math.ceil(sim.RACE_M - d);
  $('toLine').hidden = !(running && toLine <= 200 && toLine > 0);
  if (toLine <= 200) $('toLine').innerHTML = `${toLine}<small> m</small>`;
  const draft = field && running ? Math.round((1 - field.you.draft) * 100) : 0;
  $('draftChip').hidden = !(field && running);
  $('draft').textContent = `${draft}%`;
  $('draftChip').dataset.on = draft >= 5;
  if (running && ride && countdown <= 0) {
    const rivalD = rival ? sim.distanceAtTime(rival.trace, t) : null;
    const lapsToGo = sim.LAPS - Math.floor(d / sim.LAP_M);
    sound.update({ speed: ride.v, level: sound.crowdLevel({ closeM: closeness(d, rivalD), lapsToGo, toGo: sim.RACE_M - d }) });
  }
  drawTrack();
}

async function exportRecord(record, type) {
  const csv = type === 'csv';
  const name = `velour-${record.date.slice(0, 10)}-${Math.round(record.time)}s.${type}`;
  const text = csv ? sim.toCsv(record) : JSON.stringify(record);
  const file = new File([text], name, { type: csv ? 'text/csv' : 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // share sheet closed
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  message(`Saved ${name}. If no file appeared, use Copy best instead.`);
}

async function copyBest() {
  try {
    await navigator.clipboard.writeText(JSON.stringify(best));
    message('Best ride copied. Paste it into Notes to keep a backup.');
  } catch (err) {
    message(`Could not copy: ${err.message}`);
  }
}

async function importRecord(event) {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  const record = sim.parseRecord(await file.text());
  if (!record) return message('That file is not a Velour 2 km ride.');
  if (best && record.time >= best.time && !confirm('This ride is not faster than your best. Replace it anyway?')) return;
  best = record;
  save(BEST_KEY, record);
  $('opponent').value = 'ghost';
  renderRecords();
  changeRace();
  message('Imported. This ride is now your ghost.');
}

window.addEventListener('trainer-power', (event) => {
  const now = performance.now();
  readings.push({ at: now, watts: event.detail });
  // Keep enough history to replay a pause in timers without inventing power.
  while (readings.length && now - readings[0].at > 60000) readings.shift();
});

window.addEventListener('trainer-wheel', (event) => {
  if (running && ride?.t > 0) wheel.push(event.detail);
});

window.addEventListener('trainer-state', (event) => {
  const was = connected;
  connected = event.detail; // sent with every power reading, so only announce changes
  $('start').disabled = !connected;
  if (connected && !was && !running) message('Ready when you are.');
});

$('start').addEventListener('click', start);
$('stop').addEventListener('click', abort);
$('exportJson').addEventListener('click', () => exportRecord(best, 'json'));
$('exportCsv').addEventListener('click', () => exportRecord(best, 'csv'));
$('exportLast').addEventListener('click', () => exportRecord(last, 'csv'));
$('copyBest').addEventListener('click', copyBest);
$('import').addEventListener('change', importRecord);
for (const id of ['riderKg', 'bikeKg', 'cda', 'opponent', 'rivalPct']) {
  $(id).addEventListener('change', changeRace);
}
window.addEventListener('ftp-changed', () => {
  if (running || document.body.dataset.phase !== 'setup') return; // start() picks it up
  chooseRival();
  render();
});
function setView(value) {
  overhead = value;
  $('view').textContent = overhead ? 'Rider view' : 'Track view';
  try {
    localStorage.setItem(VIEW_KEY, overhead ? 'overhead' : 'rider');
  } catch {
    // not remembered
  }
  drawTrack();
}
$('view').addEventListener('click', () => setView(!overhead));
$('sound').checked = sound.soundOn();
$('sound').addEventListener('change', () => sound.setSound($('sound').checked));
$('speech').checked = speechOn();
$('speech').addEventListener('change', () => {
  setSpeech($('speech').checked);
  say('Spoken cues on');
});
new ResizeObserver(drawTrack).observe($('trackBox'));
$('change').addEventListener('click', changeRace);
for (const button of document.querySelectorAll('nav button')) {
  button.addEventListener('click', () => showPage(button.dataset.page));
}
try {
  const stored = localStorage.getItem(FEEL_KEY);
  if (Object.hasOwn(trainer.FEELS, stored ?? '')) $('feel').value = stored;
  $('wheelRace').textContent = localStorage.getItem(WHEEL_KEY) ?? 'none yet';
} catch {
  // keep the default
}
trainer.setFeel($('feel').value);
// Felt straight away when the trainer is connected, so it can be tried before a race.
$('feel').addEventListener('change', () => {
  trainer.setFeel($('feel').value);
  trainer.setTrack();
  try {
    localStorage.setItem(FEEL_KEY, $('feel').value);
  } catch {
    // not remembered
  }
});
setInterval(() => {
  tick();
  if (running) render();
}, 250);

seedHistory([best, last].filter((r, i, all) => r && all.findIndex((o) => o?.date === r.date) === i).map((r) => historyEntry(r, '')));
try {
  const stored = localStorage.getItem(COUNTDOWN_KEY);
  if (stored) $('countdown').value = stored;
} catch {
  // keep the default
}
$('countdown').addEventListener('change', () => {
  try {
    localStorage.setItem(COUNTDOWN_KEY, $('countdown').value);
  } catch {
    // not remembered
  }
});
loadSettings();
try {
  setView(localStorage.getItem(VIEW_KEY) === 'overhead');
} catch {
  setView(false);
}
loadRace();
chooseRival();
renderRecords();
render();
