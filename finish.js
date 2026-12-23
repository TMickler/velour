// What happens at the line: the bikes roll on and slow down, the cameras flash, and the result comes up.
const $ = (id) => document.getElementById(id);
export const ROLL_S = 9; // how long the view keeps moving after the line
const EASE = 0.15; // share of speed lost each second, as in field.js

// Metres rolled `s` seconds after crossing the line at `v` m/s.
export const rolled = (v, s) => (v * (1 - Math.exp(-EASE * Math.max(0, s)))) / EASE;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let confetti = null;

export function show({ big, small, won }) {
  $('finishBig').textContent = big;
  $('finishSmall').textContent = small;
  $('finishBanner').dataset.won = won;
  $('finishBanner').hidden = false;
  if (calm()) return;
  $('finishFlash').classList.add('go');
  if (!won) return;
  const colours = ['#f0b429', '#3fb950', '#58a6ff', '#f778ba', '#f0f3f6'];
  confetti = Array.from({ length: 140 }, (_, i) => ({
    x: Math.random(), y: -Math.random() * 0.6, fall: 0.18 + Math.random() * 0.2, sway: Math.random() * 6, turn: 3 + Math.random() * 6, colour: colours[i % colours.length],
  }));
}

// Falling paper, `s` seconds after the line.
export function drawConfetti(s) {
  const canvas = $('confetti');
  const { clientWidth: w, clientHeight: h } = canvas;
  if (!confetti || !w || !h) return;
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  if (s >= ROLL_S) {
    confetti = null;
    return;
  }
  g.globalAlpha = Math.min(1, (ROLL_S - s) / 2);
  for (const c of confetti) {
    g.save();
    g.translate((c.x + 0.02 * Math.sin(s * 2 + c.sway)) * w, (c.y + c.fall * s) * h);
    g.rotate(c.sway + s * c.turn * 0.4);
    g.scale(1, Math.cos(s * c.turn));
    g.fillStyle = c.colour;
    g.fillRect(-6, -4, 12, 8);
    g.restore();
  }
  g.globalAlpha = 1;
}

export function clear() {
  $('finishBanner').hidden = true;
  $('finishFlash').classList.remove('go');
  confetti = null;
  const canvas = $('confetti');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}
