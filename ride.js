// The race screen: controls the ride, draws the track, stores the best ride.
import * as sim from './sim.js?v=40';
import * as trainer from './control.js?v=40';
import { getFtp } from './ftp.js?v=40';
import * as mark from './markings.js?v=40';
import { drawRiderView, onCockpit } from './view3d.js?v=40';
import { say, spokenTime, speechOn, setSpeech } from './speech.js?v=40';
import { addEntry, adoptRides, keepRide, seedHistory } from './history.js?v=40';
import * as pack from './field.js?v=40';
import * as sound from './sound.js?v=40';
import { stats as picture } from './surface.js?v=40';
import * as ending from './finish.js?v=40';

const BOARD_EARLY_M = 50; // how far before the line the coach's lap board changes

// A best and a last ride for each distance.
const bestKey = (m) => `velour.best.${m}`;
const lastKey = (m) => `velour.last.${m}`;
const ADVICE_SETTLES_MS = 1500;
const PLACE_SETTLES_MS = 1500; // a place is shown once it has held this long, so passing does not flicker
const RACE_KEY = 'velour.race';
const SETTINGS_KEY = 'velour.settings';
const NUMBERS_KEY = 'velour.numbers';
const VIEW_KEY = 'velour.view';
const LIGHTS_KEY = 'velour.lights';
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
let best = null; // at the chosen distance
let last = null;
let chased = null; // an older ride picked on the Rides screen to race against, instead of the best
let rival = null; // ghost or computer; fixed for the length of a ride, even if the ride beats it
let overhead = false; // false: rider's-eye view
let counted = null; // last countdown number spoken
let field = null; // the scratch race, when racing a field
let draftSentAt = 0;
let place = { shown: 0, next: 0, since: 0 };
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
const raceM = () => ride?.raceM ?? Number($('distance').value);
const lapCount = () => raceM() / sim.LAP_M;
// Seconds until the race itself starts, and until the bikes first move: a field rides an easy lap before the gun.
const gunIn = () => (startAt - performance.now()) / 1000;
const rollIn = () => gunIn() - (field ? field.easyS : 0);

function loadRecords() {
  best = load(bestKey(raceM()));
  last = load(lastKey(raceM()));
}

function loadRace() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(RACE_KEY)) || {};
  } catch {
    // keep the defaults
  }
  if (['ghost', 'field'].includes(stored.opponent) || Object.hasOwn(sim.STYLES, stored.opponent)) $('opponent').value = stored.opponent;
  if (stored.pct) $('rivalPct').value = stored.pct;
  if (sim.DISTANCES.includes(stored.metres)) $('distance').value = stored.metres;
  loadRecords();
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
    $('fieldHint').textContent = `Sit behind someone and rest: the others share the work at the front, and you never have to. To lead or attack, push over ${Math.round(watts * pack.PASS_AT)} W. Ease off and someone takes over again. Everyone sprints for the last 300 m.`;
    if (racingField()) {
      rival = null;
    } else {
      rival = sim.computerRide(watts, $('opponent').value, readSettings(), raceM());
      $('rivalTime').textContent = sim.formatTime(rival.time);
    }
  } else {
    rival = chased ?? best;
  }
  $('chase').hidden = !chased;
  if (chased) $('chaseText').textContent = `Racing your ${sim.formatTime(chased.time)} from ${new Date(chased.date).toLocaleDateString()}`;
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
  chased = null;
  save(SETTINGS_KEY, readSettings());
  ride = null;
  field = null;
  setPhase('setup');
  $('splits').replaceChildren();
  loadRecords();
  renderRecords();
  chooseRival();
  save(RACE_KEY, { opponent: $('opponent').value, pct: Number($('rivalPct').value), metres: raceM() });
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
  $('start').textContent = phase === 'done' ? 'Race again' : `Start ${sim.distanceName(raceM())}`;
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
  for (const id of ['riderKg', 'bikeKg', 'cda', 'distance', 'opponent', 'rivalPct', 'import']) $(id).disabled = value;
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
    field = pack.createField({ watts, settings: readSettings(), count: FIELD_SIZE, raceM: Number($('distance').value) });
    pack.rollUp(field, field.easyS);
    ride = field.you.ride;
    place = { shown: 0, next: 0, since: 0 };
    advised = { shown: null, next: null, since: 0 };
  } else {
    field = null;
    ride = sim.createRide(readSettings(), Number($('distance').value));
  }
  startAt = performance.now() + (Number($('countdown').value) + (field ? field.easyS : 0)) * 1000;
  setRunning(true);
  message(field ? 'Get ready. An easy lap together, then the race starts at the line.' : 'Get ready. Standing start.');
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
    if (field && rollIn() <= 0) {
      if (counted === null) {
        counted = 'easy';
        say('Easy lap. The race starts at the line.');
      }
      pack.rollUp(field, -elapsed);
    }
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
  if (i === lapCount() - 2) sound.bell();
  if (field) {
    text += ` ${pack.ordinal(pack.position(field))}.`;
  } else if (rival) {
    const gap = total - rival.splits[i];
    text += ` ${Math.abs(gap).toFixed(1)} ${gap > 0 ? 'behind' : 'ahead'}.`;
  }
  if (i === lapCount() - 2) text += ' Last lap.';
  say(text);
}

let frameAt = null; // when this frame is for: steadier than the clock, so movement is even
function frame(at) {
  frameAt = at ?? null;
  tick();
  render();
  frameAt = null;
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
  if (picture.plain) $('pictureStats').textContent = `plain view (${picture.plain})`;
  else if (picture.fps) $('pictureStats').textContent = `${picture.fps} a second at ${Math.round(picture.quality * 100)}% sharpness`;
  setRunning(false);
  setPhase('done');
  sound.cheer();
  setTimeout(() => !running && sound.stop(3), 6000);
  rolling = { at: performance.now(), v: ride.v, fieldT: field?.t };
  requestAnimationFrame(roll);
  trainer.setTrack();
  const record = sim.toRecord(ride, new Date().toISOString());
  last = record;
  save(lastKey(raceM()), record);
  noteWheel(record);
  keepRide(record);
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
    if (!save(bestKey(raceM()), record)) text += ' It could not be stored on this phone, so export it now.';
  } else {
    text += ` ${(record.time - best.time).toFixed(2)} s off your best.`;
  }
  if (racingComputer()) {
    const margin = record.time - rival.time;
    const by = `${Math.abs(margin).toFixed(2)} s`;
    text += margin < 0 ? ` You beat the computer by ${by}.` : ` The computer beat you by ${by}.`;
  }
  if (chased && !racingComputer()) {
    const margin = record.time - chased.time;
    text += ` ${Math.abs(margin).toFixed(2)} s ${margin < 0 ? 'faster' : 'slower'} than the ride you raced.`;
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

const historyEntry = (r, name) => ({ type: 'race', date: r.date, metres: sim.recordDistance(r), name: `${sim.distanceName(sim.recordDistance(r))} ${name}`.trim(), seconds: r.time, avgWatts: r.avgWatts, maxWatts: Math.max(...r.trace.map((p) => p[2])) });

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
  const v = raceM() - sim.distanceAtTime(rival.trace, rival.time - 1);
  return raceM() + ending.rolled(v, t - rival.time);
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
  const raceT = rolling ? rolling.fieldT + after : ((frameAt ?? performance.now()) - startAt) / 1000;
  const youShown = field ? pack.shownAt(field, field.you, raceT) : null;
  // The simulation moves in steps; what is drawn moves between them.
  const between = ride && !field && running && !ride.finished ? ride.v * Math.min(sim.STEP_S, Math.max(0, raceT - ride.t)) : 0;
  const youD = line + (field ? youShown.pos : between + shown.d + (rolling ? ending.rolled(rolling.v, after) : 0));
  const rivalD = rival ? rivalAt(shown.t + after + (between ? between / ride.v : 0)) : null;
  const rivalColour = racingComputer() ? '#f0b429' : '#c9d4e0';
  const others = field ? field.riders.filter((r) => !r.you) : [];
  if (!overhead) {
    // The coach's board shows the laps left at the line you are coming to, from the last bend on.
    const lapsToGo = Math.max(0, lapCount() - Math.max(0, Math.floor((shown.d + BOARD_EARLY_M) / sim.LAP_M)));
    const riders = field
      ? others.map((r) => {
        const at = pack.shownAt(field, r, raceT);
        return { d: line + at.pos, offset: 0.4 + at.lane * pack.LANE_M, colour: r.colour, effort: at.effort };
      })
      : rival ? [{ d: rivalD, offset: 1.3, colour: rivalColour }] : [];
    const watts = $('watts').textContent;
    const live = {
      watts,
      kmh: ((field?.you.ride.v ?? shown.v ?? 0) * 3.6).toFixed(1),
      share: (Number(watts) || 0) / getFtp(),
    };
    drawRiderView(g, width, height, youD, { night: $('lights').value === 'night', live, riders, label: rolling ? null : viewLabel(shown.d, rivalD, rivalColour), lapsToGo, offset: field ? 0.4 + youShown.lane * pack.LANE_M : 0.4 });
    return;
  }

  const margin = Math.max(14, height * 0.05);
  // Seen from above, the track keeps clear of the numbers lying over the right of the view.
  const column = document.querySelector('.numbers-col').getBoundingClientRect();
  const over = column.width ? Math.max(0, canvas.getBoundingClientRect().right - column.left) : 0;
  const open = width - over;
  const trackW = sim.STRAIGHT_M + 2 * sim.BEND_R;
  const k = Math.min((open - 2 * margin) / trackW, (height - 2 * margin) / (2 * sim.BEND_R));
  const at = (d) => {
    const p = sim.trackPoint(d);
    return [open / 2 + p.x * k, height / 2 + p.y * k];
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
    g.arc(...beside(line + r.pos, up(0.4 + r.laneShown * pack.LANE_M)), 6 * bold, 0, 2 * Math.PI);
    g.fillStyle = r.colour;
    g.fill();
  }
  if (field) {
    g.beginPath();
    g.arc(...beside(youD, up(0.4 + field.you.laneShown * pack.LANE_M)), 7 * bold, 0, 2 * Math.PI);
    g.fillStyle = '#f85149';
    g.fill();
  } else {
    dot(youD, '#f85149');
  }
}

const metres = (m) => (Math.abs(m) < 10 ? Math.abs(m).toFixed(1) : Math.round(Math.abs(m)));

// Your place, once it has settled.
function steadyPlace() {
  const now = pack.position(field);
  if (now !== place.next) place = { ...place, next: now, since: performance.now() };
  if (!place.shown || ride.finished || performance.now() - place.since >= PLACE_SETTLES_MS) place.shown = now;
  return place.shown;
}

// What to do now. A new kind of advice waits until it has held for a moment, so the banner can be read.
const ADVICE_COLOURS = { lead: '#3fb950', hand: '#3fb950', away: '#3fb950', pass: '#3fb950', through: '#58a6ff', gap: '#f0b429', sprint: '#f0b429' };
let advised = { shown: null, next: null, since: 0 };
function steadyAdvice() {
  const now = pack.advice(field);
  if (now?.kind !== advised.next) advised = { ...advised, next: now?.kind, since: performance.now() };
  if (!advised.shown || now?.kind === advised.shown.kind || performance.now() - advised.since >= ADVICE_SETTLES_MS) advised.shown = now;
  return advised.shown;
}

// The banner across the top of the rider's view.
function viewLabel(d, rivalD, colour) {
  if (field && ride.t === 0 && d < 0) {
    return { text: `Easy lap · race starts in ${metres(-d - field.you.behind)} m`, colour: '#f0b429' };
  }
  if (field) {
    const now = steadyAdvice();
    return now && { text: `${pack.ordinal(steadyPlace())} of ${field.riders.length} · ${now.text}`, colour: ADVICE_COLOURS[now.kind] ?? '#e6edf3' };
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
  // Counting down to the first pedal stroke, and in a field race also the last seconds of the easy lap.
  const toGun = gunIn();
  const easy = running && field && rollIn() <= 0 && toGun > 0;
  const countdown = !running ? 0 : easy ? (toGun <= 5 ? Math.ceil(toGun) : 0) : Math.ceil(rollIn());
  const t = ride?.t ?? 0;
  const d = Math.max(0, ride?.d ?? 0);
  $('clock').textContent = easy ? `−${Math.ceil(toGun)}` : countdown > 0 ? countdown : sim.formatTime(t);
  $('countdownBig').hidden = !(countdown > 0);
  $('countdownBig').textContent = countdown > 0 ? countdown : '';
  $('speed').textContent = ((ride?.v ?? 0) * 3.6).toFixed(1);
  $('lap').textContent = easy ? 'easy' : `${Math.min(lapCount(), Math.floor(d / sim.LAP_M) + 1)}/${lapCount()}`;
  $('toGo').textContent = Math.ceil(raceM() - d);

  if (field) {
    const shown = steadyPlace();
    $('gap').textContent = t > 0 ? pack.ordinal(shown) : '--';
    $('gap').dataset.state = t > 0 && shown === 1 ? 'ahead' : '';
  } else {
    const gap = rival && d > 0 ? t - sim.timeAtDistance(rival.trace, d) : null;
    $('gap').textContent = gap === null ? '--' : sim.formatGap(gap);
    $('gap').dataset.state = gap === null ? '' : gap > 0 ? 'behind' : 'ahead';
  }
  const toLine = Math.ceil(raceM() - d);
  $('toLine').hidden = !(running && toLine <= 200 && toLine > 0);
  if (toLine <= 200) $('toLine').innerHTML = `${toLine}<small> m</small>`;
  const draft = field && running ? Math.round((1 - field.you.draft) * 100) : 0;
  $('draftChip').hidden = !(field && running && t > 0);
  $('draft').textContent = `${draft}%`;
  $('draftChip').dataset.on = draft >= 5;
  if (running && ride && rollIn() <= 0) {
    const rivalD = rival ? sim.distanceAtTime(rival.trace, t) : null;
    const lapsToGo = lapCount() - Math.floor(d / sim.LAP_M);
    sound.update({ speed: ride.v, level: sound.crowdLevel({ closeM: closeness(d, rivalD), lapsToGo, toGo: raceM() - d }) });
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
  if (!record) return message('That file is not a Velour race.');
  $('distance').value = sim.recordDistance(record);
  ride = null;
  loadRecords();
  if (best && record.time >= best.time && !confirm('This ride is not faster than your best. Replace it anyway?')) return;
  best = record;
  save(bestKey(raceM()), record);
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
for (const id of ['riderKg', 'bikeKg', 'cda', 'distance', 'opponent', 'rivalPct']) {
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

// The numbers over the view can be put away while riding, with the button or a tap on the view itself.
function setNumbers(on) {
  document.body.dataset.numbers = on ? 'on' : 'off';
  $('numbers').textContent = on ? 'Hide numbers' : 'Show numbers';
  $('numbers').setAttribute('aria-pressed', on);
  save(NUMBERS_KEY, on);
  drawTrack();
}
const numbersShown = () => document.body.dataset.numbers !== 'off';
$('numbers').addEventListener('click', () => setNumbers(!numbersShown()));
$('track').addEventListener('click', () => {
  if (running && getComputedStyle($('numbers')).display !== 'none') setNumbers(!numbersShown());
});
$('sound').checked = sound.soundOn();
$('sound').addEventListener('change', () => sound.setSound($('sound').checked));
$('speech').checked = speechOn();
$('speech').addEventListener('change', () => {
  setSpeech($('speech').checked);
  say('Spoken cues on');
});
onCockpit(drawTrack);
new ResizeObserver(drawTrack).observe($('trackBox'));
$('change').addEventListener('click', changeRace);
$('chaseBest').addEventListener('click', changeRace);
window.addEventListener('export-ride', ({ detail }) => exportRecord(detail, 'csv'));
// A ride picked on the Rides screen becomes the ghost.
window.addEventListener('chase-ride', ({ detail }) => {
  if (running) return;
  $('distance').value = sim.recordDistance(detail);
  $('opponent').value = 'ghost';
  changeRace();
  chased = detail;
  chooseRival();
  render();
  showPage('racePage');
});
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

try {
  adoptRides();
} catch {
  // storage blocked
}
seedHistory([load(bestKey(2000)), load(lastKey(2000))].filter((r, i, all) => r && all.findIndex((o) => o?.date === r.date) === i).map((r) => historyEntry(r, '')));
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
  if (localStorage.getItem(LIGHTS_KEY) === 'day') $('lights').value = 'day';
} catch {
  // keep the default
}
$('lights').addEventListener('change', () => {
  drawTrack();
  try {
    localStorage.setItem(LIGHTS_KEY, $('lights').value);
  } catch {
    // not remembered
  }
});
try {
  if (localStorage.getItem(NUMBERS_KEY) === 'false') setNumbers(false);
  setView(localStorage.getItem(VIEW_KEY) === 'overhead');
} catch {
  setView(false);
}
loadRace();
chooseRival();
renderRecords();
render();
