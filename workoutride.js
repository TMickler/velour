// A workout ridden on the track: your power moves you round it, and a training group rides the target in front of you.
// The sums at the top are pure, so they run in Node tests; the view below draws them.
import * as sim from './sim.js?v=38';

const ON_WHEEL_M = 3.6; // from you to the last rider of the group when you hold the target
const CLOSEST_M = 3;
const AWAY_M = 16;
const DRIFT_S = 4; // how long the gap takes to follow a change
const LINE_M = 2.5; // between the riders of the group

export const createSolo = () => ({ d: 0, v: 0, gap: ON_WHEEL_M, effort: 0.6 });

// How far ahead the group settles for this power: each 10% short of the target is about three metres.
export function gapFor(watts, target) {
  if (!(target > 0)) return ON_WHEEL_M;
  return Math.min(AWAY_M, Math.max(CLOSEST_M, ON_WHEEL_M + (1 - watts / target) * 30));
}

// One moment of riding. `target`: watts, or 0 while the clock is held and the group waits for you.
export function ridden(solo, watts, target, ftp, settings, dt) {
  const v = sim.nextSpeed(solo.v, watts, settings, dt);
  const ease = 1 - Math.exp(-dt / DRIFT_S);
  return {
    d: solo.d + ((solo.v + v) / 2) * dt,
    v,
    gap: solo.gap + (gapFor(watts, target) - solo.gap) * ease,
    effort: solo.effort + ((target > 0 ? target / ftp : 0.5) - solo.effort) * ease * 2,
  };
}

const GROUP = ['#f0b429', '#58a6ff', '#3fb950'];
export const group = (solo) => GROUP.map((colour, i) => ({ d: solo.d + solo.gap + i * LINE_M, offset: 0.4, colour, effort: solo.effort }));

// Draws on `canvas` for as long as `ask()` returns { watts, shown, target, ftp, board, night }, or null to stop.
// `watts` moves you, `shown` is what the computer on the stem reads and `board` the number on the coach's board.
export function showRide(canvas, draw, settings, ask) {
  let solo = createSolo();
  let before = performance.now();
  const frame = () => {
    const now = performance.now();
    const dt = Math.min(0.3, (now - before) / 1000);
    before = now;
    const live = ask();
    if (!live) return;
    solo = ridden(solo, live.watts, live.target, live.ftp, settings, dt);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width && height) {
      const scale = window.devicePixelRatio || 1;
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      const g = canvas.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      draw(g, width, height, solo.d, {
        riders: group(solo),
        lapsToGo: live.board,
        night: live.night,
        live: { watts: live.shown, kmh: (solo.v * 3.6).toFixed(1), share: live.watts / live.ftp },
      });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
