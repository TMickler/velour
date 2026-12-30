// The intervals screen: choose a workout, then follow it while the trainer holds the target.
import * as trainer from './control.js?v=38';
import * as plan from './workouts.js?v=38';
import { getFtp, setFtp, validFtp } from './ftp.js?v=38';
import { say } from './speech.js?v=38';
import { addEntry } from './history.js?v=38';
import { drawRiderView } from './view3d.js?v=38';
import { showRide } from './workoutride.js?v=38';
import { DEFAULT_SETTINGS } from './sim.js?v=38';

const STALE_MS = 3000;
const TRACK_KEY = 'velour.workout-track';

const $ = (id) => document.getElementById(id);

let connected = false;
let controlState = 'off';
let watts = 0;
let wattsAt = -Infinity;
let run = null;
let paused = false; // by the Pause button; stopping pedalling also holds the clock
let intensity = 100;
let lastTick = 0;
let timer = null;
let beeped = null;
let audio = null;
let test = null; // while a ramp test runs: { meter, seconds, weak }
let ridden = 0; // seconds pedalled in this session
let announced = -1; // step index last read out
let onTrack = true; // the rider's view of the track behind the numbers
let drawing = null; // the workout being drawn on it

const choices = [...plan.WORKOUTS, plan.RAMP_TEST];

const clock = (seconds) => {
  const whole = Math.ceil(seconds - 1e-6);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

const chosen = () => choices.find((w) => w.id === $('workout').value);

function beep(frequency) {
  if (!audio) return;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = frequency;
  volume.gain.value = 0.2;
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + 0.15);
}

// Bars whose width is time and height is power.
function drawProfile() {
  const steps = run ? run.steps : chosen().steps;
  const watts = steps.map((s) => plan.stepWatts(s, getFtp(), 100));
  const top = Math.max(...watts);
  $('profile').replaceChildren(
    ...steps.map((s, i) => {
      const bar = document.createElement('i');
      bar.style.flexGrow = s.seconds;
      bar.style.height = `${(100 * watts[i]) / top}%`;
      if (run && i < run.index) bar.className = 'past';
      if (run && i === run.index && !run.done) bar.className = 'now';
      return bar;
    }),
  );
}

function renderChoice() {
  const w = chosen();
  const hardest = Math.max(...w.steps.map((s) => plan.stepWatts(s, getFtp(), 100)));
  $('workoutInfo').textContent = w.ramp
    ? '5 min warm-up, then 20 W harder every minute until you cannot hold it. Usually 15–20 min. Saves your FTP.'
    : `${clock(plan.totalSeconds(w.steps))} long · hardest target ${hardest} W`;
  drawProfile();
}

function render(pedalling) {
  const current = run.steps[run.index];
  const next = run.steps[run.index + 1];
  const target = plan.stepWatts(current, getFtp(), intensity);
  $('stepName').textContent = current.label;
  $('stepLeft').textContent = clock(run.left);
  $('target').textContent = target;
  $('actual').textContent = performance.now() - wattsAt <= STALE_MS ? watts : '--';
  $('nextStep').textContent = next
    ? `Next: ${next.label}, ${plan.stepWatts(next, getFtp(), intensity)} W for ${clock(next.seconds)}`
    : 'Last step';
  $('timeNote').textContent = test
    ? `Best minute so far ${test.meter.best ? Math.round(test.meter.best) : '--'} W`
    : `Time left ${clock(plan.secondsRemaining(run))} · intensity ${intensity}%`;
  $('pause').textContent = paused ? 'Resume' : 'Pause';

  let note = '';
  if (paused) note = 'Paused. Resistance is released.';
  else if (!connected) note = 'Waiting for the trainer…';
  else if (!pedalling) note = 'Start pedalling and the clock will run.';
  else if (controlState !== 'ready') note = 'No automatic resistance: use your gears to hit the target.';
  $('workoutNote').textContent = note;
}

function tick() {
  const now = performance.now();
  const dt = Math.min(1, (now - lastTick) / 1000); // a hidden tab does not skip the workout
  lastTick = now;
  const pedalling = connected && watts > 0 && now - wattsAt <= STALE_MS;
  const before = run.index;

  if (test && run.index > 0) {
    // Past the warm-up the clock never waits: stopping, or falling well short, ends the test.
    if (!connected) return finish('Lost the trainer, so the test was not scored. Your FTP is unchanged.');
    test.weak = watts < 0.8 * run.steps[run.index].watts ? test.weak + dt : 0;
    if (!pedalling || test.weak >= 10) return finishTest();
    test.meter.add(watts, dt);
    test.seconds += dt;
  }
  if (!paused && pedalling) {
    plan.advanceRun(run, dt);
    ridden += dt;
  }
  if (run.done) return test ? finishTest() : finish('Workout complete. Nice work.');

  // Hold the target only while riding, so restarting after a stop is not a wall.
  if (!paused && pedalling) trainer.setPower(plan.stepWatts(run.steps[run.index], getFtp(), intensity));
  else trainer.setTrack();

  if (run.index !== before) {
    beep(880);
    drawProfile();
    showControls();
  }
  if (run.index !== announced) {
    announced = run.index;
    const s = run.steps[run.index];
    const length = s.seconds < 90 ? `${s.seconds} seconds` : `${Math.round(s.seconds / 60)} minutes`;
    say(`${s.label.replace('/', ' of ')}. ${plan.stepWatts(s, getFtp(), intensity)} watts, ${length}.`);
  }
  const second = Math.ceil(run.left);
  const key = `${run.index}:${second}`;
  if (!paused && pedalling && second <= 3 && key !== beeped) {
    beeped = key;
    beep(440);
  }
  render(pedalling);
}

// A ramp test is only fair if it is not paused, skipped or made easier part-way.
function showControls() {
  const ramping = Boolean(test) && run.index > 0;
  for (const id of ['easier', 'harder']) $(id).hidden = Boolean(test);
  $('pause').hidden = Boolean(test);
  $('skip').hidden = ramping;
  $('skip').textContent = test ? 'Skip warm-up' : 'Skip step';
  $('endWorkout').textContent = ramping ? "I'm done" : 'End workout';
}

function finishTest() {
  if (test.seconds < plan.MIN_RAMP_S || !test.meter.best) {
    return finish('The test was too short to score. Your FTP is unchanged.');
  }
  const before = getFtp();
  const next = plan.ftpFromRamp(test.meter.best);
  if (!validFtp(next)) return finish('The result was out of range. Your FTP is unchanged.');
  const best = Math.round(test.meter.best);
  setFtp(next);
  addEntry({ type: 'ftp', date: new Date().toISOString(), ftp: next, bestMinute: best });
  say(`Test done. Your F T P is ${next} watts.`);
  return finish(`Test done. Best minute ${best} W, so your FTP is now ${next} W (was ${before} W). Spin easy to cool down.`);
}

function show(running) {
  document.body.dataset.workout = running ? 'on' : 'off';
  $('workoutSetup').hidden = running;
  $('workoutLive').hidden = !running;
}

// The track during a workout. It can be switched on and off part-way.
function showTrack() {
  const on = Boolean(run) && onTrack;
  document.body.dataset.workoutTrack = on ? 'on' : 'off';
  $('workoutView').hidden = !on;
  $('trackToggle').textContent = onTrack ? 'Numbers only' : 'Track view';
  for (const box of document.querySelectorAll('.on-track')) box.checked = onTrack;
  if (!on) {
    drawing = null;
    return;
  }
  if (drawing === run) return;
  const mine = run;
  drawing = run;
  const settings = Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([key, usual]) => [key, Number($(key).value) || usual]));
  showRide($('workoutTrack'), drawRiderView, settings, () => {
    if (drawing !== mine || run !== mine) return null;
    const fresh = connected && performance.now() - wattsAt <= STALE_MS;
    const push = fresh ? Math.max(0, watts) : 0;
    return {
      watts: push,
      shown: fresh ? watts : '--',
      target: !paused && push > 0 ? plan.stepWatts(run.steps[run.index], getFtp(), intensity) : 0,
      ftp: getFtp(),
      board: test ? run.index : run.steps.length - run.index - 1, // steps still to come, or the minute of a ramp test
      night: $('lights').value === 'night',
    };
  });
}

function setTrackView(on) {
  onTrack = on;
  try {
    localStorage.setItem(TRACK_KEY, on ? 'on' : 'off');
  } catch {
    // not remembered
  }
  showTrack();
}

function showButtons(on) {
  document.body.dataset.workoutButtons = on ? 'on' : 'off';
  $('workoutHide').textContent = on ? 'Hide buttons' : 'Show buttons';
}

function start() {
  run = plan.createRun(chosen());
  paused = false;
  intensity = 100;
  beeped = null;
  ridden = 0;
  announced = -1;
  test = chosen().ramp ? { meter: plan.createMeter(), seconds: 0, weak: 0 } : null;
  showControls();
  try {
    audio ??= new AudioContext();
    audio.resume();
  } catch {
    audio = null; // no sound, the screen still counts down
  }
  if (matchMedia('(pointer: coarse)').matches && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
  show(true);
  showButtons(true);
  showTrack();
  $('workoutDone').textContent = '';
  drawProfile();
  lastTick = performance.now();
  timer = setInterval(tick, 200);
  tick();
}

function finish(message) {
  clearInterval(timer);
  // A workout ridden for a few minutes counts, whether or not it was completed.
  if (!test && ridden >= 180) {
    addEntry({ type: 'workout', date: new Date().toISOString(), name: chosen().name, seconds: Math.round(ridden) });
  }
  if (message.startsWith('Workout complete')) say(message);
  run = null;
  test = null;
  trainer.setTrack();
  show(false);
  showTrack();
  $('workoutDone').textContent = message;
  drawProfile();
}

window.addEventListener('trainer-power', (event) => {
  watts = event.detail;
  wattsAt = performance.now();
});
window.addEventListener('trainer-state', (event) => {
  connected = event.detail;
  $('startWorkout').disabled = !connected;
});
window.addEventListener('control-state', (event) => {
  controlState = event.detail;
  $('controlNote').textContent =
    controlState === 'ready'
      ? 'The trainer sets the resistance for you.'
      : 'No automatic resistance right now: you would use your gears to hit the targets.';
});

$('workout').replaceChildren(...choices.map((w) => new Option(w.name, w.id)));
$('ftp').value = getFtp();
$('workout').addEventListener('change', renderChoice);
$('ftp').addEventListener('change', () => {
  setFtp(Number($('ftp').value));
  $('ftp').value = getFtp(); // puts the old value back if the new one was out of range
});
window.addEventListener('ftp-changed', () => {
  $('ftp').value = getFtp();
  renderChoice();
});
$('startWorkout').addEventListener('click', start);
$('pause').addEventListener('click', () => {
  paused = !paused;
  tick();
});
$('skip').addEventListener('click', () => {
  plan.skipStep(run);
  if (run.done) return finish('Workout complete. Nice work.');
  drawProfile();
  showControls();
  tick();
});
$('easier').addEventListener('click', () => {
  intensity = Math.max(50, intensity - 5);
  tick();
});
$('harder').addEventListener('click', () => {
  intensity = Math.min(130, intensity + 5);
  tick();
});
$('endWorkout').addEventListener('click', () => {
  if (test && run.index > 0) finishTest();
  else finish('Workout stopped.');
});
$('trackToggle').addEventListener('click', () => setTrackView(!onTrack));
for (const box of document.querySelectorAll('.on-track')) box.addEventListener('change', () => setTrackView(box.checked));
for (const id of ['workoutHide', 'workoutTrack']) $(id).addEventListener('click', () => showButtons(document.body.dataset.workoutButtons === 'off'));
try {
  onTrack = localStorage.getItem(TRACK_KEY) !== 'off';
} catch {
  // keep the default
}
showTrack();
renderChoice();
// Closing the app: give the sound device back.
addEventListener('pagehide', (event) => {
  if (event.persisted || !audio) return;
  audio.close().catch(() => {});
  audio = null;
});
