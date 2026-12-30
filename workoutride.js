// A workout ridden on the track: your power moves you round it, and a training group rides the target in front of you.
// The sums at the top are pure, so they run in Node tests; the view below draws them.
import * as sim from './sim.js?v=40';
import { drawRiderView } from './view3d.js?v=40';

const ON_WHEEL_M = 3.6; // from you to the last rider of the group when you hold the target
const CLOSEST_M = 3;
const AWAY_M = 16;
const DRIFT_S = 4; // how long the gap takes to follow a change
const LINE_M = 2.5; // between the riders of the group

const TURN_S = 15; // the group's leader changes this often
const SWING_S = 5.5; // of which this long is the old leader swinging up and dropping to the back
const SWING_OUT_M = 1.15;

export const createSolo = () => ({ d: 0, v: 0, gap: ON_WHEEL_M, effort: 0.6, turn: 0 });

// How far ahead the group settles when you are `short` of what is asked, as a share of it: 0.1 is about three metres.
export const gapFor = (short) => Math.min(AWAY_M, Math.max(CLOSEST_M, ON_WHEEL_M + short * 30));

// One moment of riding on `watts`. `effort`: how hard the group is working, 1 being as hard as it can hold.
export function ridden(solo, watts, short, effort, settings, dt) {
  const v = sim.nextSpeed(solo.v, watts, settings, dt);
  const ease = 1 - Math.exp(-dt / DRIFT_S);
  return {
    d: solo.d + ((solo.v + v) / 2) * dt,
    v,
    gap: solo.gap + (gapFor(short) - solo.gap) * ease,
    effort: solo.effort + (effort - solo.effort) * Math.min(1, ease * 2),
    turn: solo.turn + (v > 3 ? dt : 0), // nobody changes places at a crawl
  };
}

const GROUP = ['#f0b429', '#58a6ff', '#3fb950'];
const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

// The group in one line, taking turns: the leader swings up the track, drops back past the others and joins on behind.
export function group(solo) {
  const turns = Math.floor(solo.turn / TURN_S);
  const swing = (solo.turn - turns * TURN_S - (TURN_S - SWING_S)) / SWING_S; // over 0 while one is swinging
  const back = smooth((swing - 0.22) / 0.56);
  const out = smooth(swing / 0.22) * (1 - smooth((swing - 0.78) / 0.22));
  const last = GROUP.length - 1;
  return GROUP.map((colour, i) => {
    const place = (i + turns) % GROUP.length; // 0 is nearest to you
    const leading = place === last;
    const along = leading ? last * (1 - back) : place + back;
    return { d: solo.d + solo.gap + along * LINE_M, offset: 0.4 + (leading ? out * SWING_OUT_M : 0), colour, effort: solo.effort + (leading && swing <= 0 ? 0.15 : 0) };
  });
}

// Draws on `canvas` for as long as `ask()` returns { watts, shown, short, effort, ftp, board }, or null to stop.
// `watts` moves you, `short` and `effort` are as in ridden, `shown` is what the computer on the stem reads and `board` the number on the coach's board.
export function showRide(canvas, ask) {
  const settings = Object.fromEntries(Object.entries(sim.DEFAULT_SETTINGS).map(([key, usual]) => [key, Number(document.getElementById(key).value) || usual]));
  let solo = createSolo();
  let before = performance.now();
  const frame = () => {
    const now = performance.now();
    const dt = Math.min(0.3, (now - before) / 1000);
    before = now;
    const live = ask();
    if (!live) return;
    solo = ridden(solo, live.watts, live.short, live.effort, settings, dt);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width && height) {
      const scale = window.devicePixelRatio || 1;
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      const g = canvas.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      drawRiderView(g, width, height, solo.d, {
        riders: group(solo),
        lapsToGo: live.board,
        night: document.getElementById('lights').value === 'night',
        live: { watts: live.shown, kmh: (solo.v * 3.6).toFixed(1), share: live.watts / live.ftp },
      });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
