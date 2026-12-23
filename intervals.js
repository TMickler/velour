// The intervals screen: choose a workout, then follow it while the trainer holds the target.
import * as trainer from './control.js?v=7';
import * as plan from './workouts.js?v=7';

const FTP_KEY = 'velour.ftp';
const STALE_MS = 3000;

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

const clock = (seconds) => {
  const whole = Math.ceil(seconds - 1e-6);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

function ftp() {
  const input = $('ftp');
  const value = Number(input.value);
  if (!(value >= Number(input.min) && value <= Number(input.max))) input.value = input.defaultValue;
  return Number(input.value);
}

const chosen = () => plan.WORKOUTS.find((w) => w.id === $('workout').value);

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
  const top = Math.max(...steps.map((s) => s.pct));
  $('profile').replaceChildren(
    ...steps.map((s, i) => {
      const bar = document.createElement('i');
      bar.style.flexGrow = s.seconds;
      bar.style.height = `${(100 * s.pct) / top}%`;
      if (run && i < run.index) bar.className = 'past';
      if (run && i === run.index && !run.done) bar.className = 'now';
      return bar;
    }),
  );
}

function renderChoice() {
  const w = chosen();
  const hard = Math.max(...w.steps.map((s) => s.pct));
  $('workoutInfo').textContent =
    `${clock(plan.totalSeconds(w.steps))} long · hardest target ${plan.targetWatts(hard, ftp(), 100)} W`;
  drawProfile();
}

function render(pedalling) {
  const current = run.steps[run.index];
  const next = run.steps[run.index + 1];
  const target = plan.targetWatts(current.pct, ftp(), intensity);
  $('stepName').textContent = current.label;
  $('stepLeft').textContent = clock(run.left);
  $('target').textContent = target;
  $('actual').textContent = performance.now() - wattsAt <= STALE_MS ? watts : '--';
  $('nextStep').textContent = next
    ? `Next: ${next.label}, ${plan.targetWatts(next.pct, ftp(), intensity)} W for ${clock(next.seconds)}`
    : 'Last step';
  $('totalLeft').textContent = clock(plan.secondsRemaining(run));
  $('intensity').textContent = `${intensity}%`;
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

  if (!paused && pedalling) plan.advanceRun(run, dt);
  if (run.done) return finish('Workout complete. Nice work.');

  // Hold the target only while riding, so restarting after a stop is not a wall.
  if (!paused && pedalling) trainer.setPower(plan.targetWatts(run.steps[run.index].pct, ftp(), intensity));
  else trainer.setFlat();

  if (run.index !== before) {
    beep(880);
    drawProfile();
  }
  const second = Math.ceil(run.left);
  const key = `${run.index}:${second}`;
  if (!paused && pedalling && second <= 3 && key !== beeped) {
    beeped = key;
    beep(440);
  }
  render(pedalling);
}

function show(running) {
  document.body.dataset.workout = running ? 'on' : 'off';
  $('workoutSetup').hidden = running;
  $('workoutLive').hidden = !running;
}

function start() {
  run = plan.createRun(chosen());
  paused = false;
  intensity = 100;
  beeped = null;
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
  $('workoutDone').textContent = '';
  drawProfile();
  lastTick = performance.now();
  timer = setInterval(tick, 200);
  tick();
}

function finish(message) {
  clearInterval(timer);
  run = null;
  trainer.setFlat();
  show(false);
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

$('workout').replaceChildren(...plan.WORKOUTS.map((w) => new Option(w.name, w.id)));
try {
  $('ftp').value = localStorage.getItem(FTP_KEY) || $('ftp').defaultValue;
} catch {
  // storage blocked: keep the default
}
$('workout').addEventListener('change', renderChoice);
$('ftp').addEventListener('change', () => {
  try {
    localStorage.setItem(FTP_KEY, String(ftp()));
  } catch {
    // not remembered, but still used now
  }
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
$('endWorkout').addEventListener('click', () => finish('Workout stopped.'));
renderChoice();
