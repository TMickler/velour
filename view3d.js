// Rider's-eye view of the 250 m track, drawn in perspective on a 2D canvas.
import { trackPoint, LAP_M, STRAIGHT_M, BEND_R } from './sim.js?v=22';
import * as mark from './markings.js?v=22';
import { drawSky, drawStand, drawItem, infieldItems, SUN } from './scenery.js?v=22';

const INNER = -0.5; // metres right of the rider's line: the inner edge of the track
const OUTER = INNER + mark.TRACK_WIDTH; // the top of the banking
// A typical 250 m timber track.
const STRAIGHT_BANK = 12;
const BEND_BANK = 42;
const CORE_INSET_M = 10; // full banking starts this far into a bend
const EASE_M = STRAIGHT_M / 2 + CORE_INSET_M; // and eases away until the middle of the straight

// Banking angle in radians at distance d round the lap (measured like trackPoint).
export function bankAt(d) {
  const bend = Math.PI * BEND_R;
  const half = STRAIGHT_M / 2;
  const s = ((d % LAP_M) + LAP_M) % LAP_M;
  let outside = Infinity; // metres to the nearest fully banked stretch
  for (const start of [half + CORE_INSET_M, half + bend + STRAIGHT_M + CORE_INSET_M]) {
    const length = bend - 2 * CORE_INSET_M;
    for (const x of [s - LAP_M, s, s + LAP_M]) outside = Math.min(outside, Math.max(start - x, x - start - length, 0));
  }
  const k = 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, outside / EASE_M)); // no kink at either end
  return ((STRAIGHT_BANK + (BEND_BANK - STRAIGHT_BANK) * k) * Math.PI) / 180;
}

// The racing line with each bend eased in over several metres, instead of starting abruptly.
function easedPoint(d) {
  let x = 0;
  let y = 0;
  let total = 0;
  for (let k = -14; k <= 14; k += 2) {
    const weight = 15 - Math.abs(k);
    const p = trackPoint(d + k);
    x += p.x * weight;
    y += p.y * weight;
    total += weight;
  }
  return { x: x / total, y: y / total };
}

// A point `offset` metres up the track from the racing line, `lift` metres above the boards.
export function surfacePoint(d, offset, lift = 0) {
  const p = easedPoint(d);
  const q = easedPoint(d + 0.5);
  const b = easedPoint(d - 0.5);
  const length = Math.hypot(q.x - b.x, q.y - b.y);
  const fx = (q.x - b.x) / length;
  const fy = (q.y - b.y) / length;
  const bank = bankAt(d);
  const up = offset - INNER;
  // Riding anticlockwise, the outside of the track is on the right: (-fy, fx) with y pointing down.
  return { x: p.x - fy * offset, y: p.y + fx * offset, z: up * Math.sin(bank) + lift };
}

function camera(d, width, height, offset) {
  const eye = surfacePoint(d - 2, offset, 2.2); // just behind the handlebars
  const look = surfacePoint(d + 9, offset + 0.1, 0.5);
  const dx = look.x - eye.x;
  const dy = look.y - eye.y;
  const flat = Math.hypot(dx, dy);
  const fx = dx / flat;
  const fy = dy / flat;
  const focal = Math.max(height, width * 0.55);
  const horizon = height * 0.42 - (focal * (look.z - eye.z)) / flat / 3;
  const project = (p) => {
    const rx = p.x - eye.x;
    const ry = p.y - eye.y;
    const depth = rx * fx + ry * fy;
    if (depth < 0.8) return null; // behind the camera
    const side = -rx * fy + ry * fx;
    return { x: width / 2 + (focal * side) / depth, y: horizon - (focal * (p.z - eye.z)) / depth, scale: focal / depth, depth };
  };
  return { project, eye, horizon, focal, heading: Math.atan2(fy, fx) };
}

function quad(g, points, colour) {
  if (points.some((p) => !p)) return;
  g.beginPath();
  for (const p of points) g.lineTo(p.x, p.y);
  g.closePath();
  g.fillStyle = colour;
  g.fill();
  g.strokeStyle = colour; // covers the hairline seam between neighbours
  g.lineWidth = 1;
  g.stroke();
}

// How far into a turn the track is at d: 0 on the straight, 1 in the middle of a bend.
export const turning = (d) => (bankAt(d) * 180 / Math.PI - STRAIGHT_BANK) / (BEND_BANK - STRAIGHT_BANK);

const RIVAL_LEAN = (28 * Math.PI) / 180; // how far a rider tips into a bend, as seen on screen
const BIKE_LEAN = (11 * Math.PI) / 180; // less for your own bars, to keep them readable

// Sunlight on the boards: the banking facing the sun is brighter than the banking facing away.
const SUN_DIR = { x: Math.cos(SUN.elevation) * Math.cos(SUN.bearing), y: Math.cos(SUN.elevation) * Math.sin(SUN.bearing), z: Math.sin(SUN.elevation) };
function light(s) {
  const a = surfacePoint(s, 0);
  const b = surfacePoint(s + 1, 0);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const bank = bankAt(s);
  // The surface tips towards the infield, which is on the rider's left: (fy, -fx).
  const nx = ((b.y - a.y) / length) * Math.sin(bank);
  const ny = (-(b.x - a.x) / length) * Math.sin(bank);
  const facing = nx * SUN_DIR.x + ny * SUN_DIR.y + Math.cos(bank) * SUN_DIR.z;
  return Math.round((0.7 + 0.45 * facing) * 20) / 20; // in steps, so colours can be cached
}
const shades = new Map();
function shade(hex, k) {
  const key = hex + k;
  if (!shades.has(key)) {
    const [r, g, b] = [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)));
    shades.set(key, `rgb(${r}, ${g}, ${b})`);
  }
  return shades.get(key);
}

// Advertising boards along the bottom of the safety fence, painted once and mapped onto it.
const BOARD_M = 6;
const BOARDS = [
  ['#1f4f99', '#ffffff', 'VELOUR'],
  ['#f0b429', '#111111', 'RIO 250'],
  ['#c62f2f', '#ffffff', 'KICK IT'],
  ['#2f7d4f', '#ffffff', 'VELOUR'],
  ['#e8ecf2', '#1f4f99', '2 KM PURSUIT'],
];
let boardStrip = null;
function boards() {
  if (boardStrip || typeof document === 'undefined') return boardStrip;
  const px = 64; // per metre
  const canvas = document.createElement('canvas');
  canvas.width = BOARDS.length * BOARD_M * px;
  canvas.height = 0.45 * px;
  const g = canvas.getContext('2d');
  BOARDS.forEach(([back, ink, text], i) => {
    g.fillStyle = back;
    g.fillRect(i * BOARD_M * px, 0, BOARD_M * px, canvas.height);
    g.fillStyle = ink;
    g.font = `800 ${canvas.height * 0.72}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Read from the track, the boards run right to left as the lap goes on, so paint them mirrored.
    g.save();
    g.translate((i + 0.5) * BOARD_M * px, canvas.height * 0.54);
    g.scale(-1, 1);
    g.fillText(text, 0, 0, BOARD_M * px * 0.9);
    g.restore();
  });
  boardStrip = { canvas, px };
  return boardStrip;
}
// One metre of the boards, from s to s + 1, stretched over the four corners it covers on screen.
function drawBoard(g, s, corners) {
  const strip = boards();
  if (!strip || corners.some((p) => !p)) return false;
  const [topLeft, topRight, bottomLeft] = corners;
  const lap = ((s % LAP_M) + LAP_M) % LAP_M;
  const sx = (lap * strip.px) % strip.canvas.width;
  const w = strip.px * 1.03; // a sliver of overlap hides the seams
  const h = strip.canvas.height;
  g.save();
  g.transform((topRight.x - topLeft.x) / strip.px, (topRight.y - topLeft.y) / strip.px, (bottomLeft.x - topLeft.x) / h, (bottomLeft.y - topLeft.y) / h, topLeft.x, topLeft.y);
  g.drawImage(strip.canvas, sx, 0, Math.min(w, strip.canvas.width - sx), h, 0, 0, Math.min(w, strip.canvas.width - sx), h);
  g.restore();
  return true;
}

// A line through points, round at the joints, used for limbs and tubing.
function stroke(g, points, width, colour) {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.stroke();
}

// The other rider seen from behind, `at` being where the tyre meets the boards.
// `tilt` is in radians, negative leaning left. `crank` turns the pedals.
function drawRival(g, at, colour, tilt, crank) {
  const m = at.scale;
  g.save();
  g.translate(at.x, at.y);
  g.rotate(tilt);
  const p = (x, y) => [x * m, -y * m];
  g.fillStyle = '#0b0e12'; // tyre
  g.beginPath();
  g.ellipse(0, -0.34 * m, 0.035 * m, 0.34 * m, 0, 0, 2 * Math.PI);
  g.fill();
  for (const side of [-1, 1]) {
    const lift = 0.09 * Math.sin(crank + (side > 0 ? Math.PI : 0));
    const foot = p(side * 0.11, 0.3 + lift);
    const knee = p(side * 0.17, 0.62 + lift * 0.8);
    stroke(g, [p(side * 0.11, 0.98), knee], 0.14 * m, '#141922'); // thigh in shorts
    stroke(g, [knee, foot], 0.09 * m, '#c8ced8'); // shin in sock
    stroke(g, [foot, p(side * 0.11, 0.25 + lift)], 0.08 * m, '#0b0e12'); // shoe
  }
  stroke(g, [p(0, 0.66), p(0, 0.98)], 0.05 * m, '#2b313c'); // seat post
  g.fillStyle = colour; // back
  g.beginPath();
  g.moveTo(...p(-0.13, 0.95));
  g.quadraticCurveTo(...p(-0.3, 1.25), ...p(-0.22, 1.42));
  g.quadraticCurveTo(...p(0, 1.56), ...p(0.22, 1.42));
  g.quadraticCurveTo(...p(0.3, 1.25), ...p(0.13, 0.95));
  g.closePath();
  g.fill();
  g.save(); // the side away from the light
  g.clip();
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  g.fillRect(0.02 * m, -1.6 * m, 0.4 * m, 0.7 * m);
  g.fillStyle = 'rgba(255, 255, 255, 0.12)';
  g.fillRect(-0.3 * m, -1.6 * m, 0.12 * m, 0.7 * m);
  g.restore();
  for (const side of [-1, 1]) stroke(g, [p(side * 0.2, 1.38), p(side * 0.27, 1.1)], 0.08 * m, colour); // arms
  g.fillStyle = '#141922';
  g.beginPath();
  g.ellipse(0, -0.98 * m, 0.15 * m, 0.1 * m, 0, 0, 2 * Math.PI); // shorts and saddle
  g.fill();
  g.fillStyle = '#e6edf3'; // helmet
  g.beginPath();
  g.ellipse(0, -1.58 * m, 0.13 * m, 0.12 * m, 0, 0, 2 * Math.PI);
  g.fill();
  stroke(g, [p(0, 1.68), p(0, 1.5)], 0.025 * m, colour);
  g.restore();
}

// Your own front end: track drops (no brakes), stem, front wheel, and your gloved hands.
// Drawn around (0, 0) at the bottom centre of the view; u sets the size.
function drawBike(g, width, height, d, tilt) {
  const u = Math.min(width, height * 1.5);
  g.save();
  g.translate(width / 2, height + u * 0.12); // pivot below the screen, like the tyre contact
  g.rotate(tilt);
  g.translate(0, -u * 0.12);
  const P = (x, y) => [x * u, y * u];
  const metal = g.createLinearGradient(-0.03 * u, 0, 0.03 * u, 0);
  metal.addColorStop(0, '#3a414c');
  metal.addColorStop(0.45, '#c9d1dc');
  metal.addColorStop(1, '#2b313a');

  // Front wheel stretching away under the bars, with the tread rushing past.
  g.fillStyle = '#07090c';
  g.beginPath();
  g.moveTo(...P(-0.022, -0.02));
  g.quadraticCurveTo(...P(-0.018, -0.2), ...P(0, -0.215));
  g.quadraticCurveTo(...P(0.018, -0.2), ...P(0.022, -0.02));
  g.closePath();
  g.fill();
  g.setLineDash([0.012 * u, 0.018 * u]);
  g.lineDashOffset = d * u * 0.02;
  stroke(g, [P(0, -0.02), P(0, -0.205)], 0.008 * u, '#3b434f');
  g.setLineDash([]);
  for (const side of [-1, 1]) stroke(g, [P(side * 0.03, 0.04), P(side * 0.02, -0.075)], 0.014 * u, '#b3302b'); // fork

  // Stem and clamp.
  g.fillStyle = metal;
  g.beginPath();
  g.moveTo(...P(-0.026, 0.06));
  g.lineTo(...P(-0.017, -0.082));
  g.lineTo(...P(0.017, -0.082));
  g.lineTo(...P(0.026, 0.06));
  g.closePath();
  g.fill();

  for (const side of [-1, 1]) {
    // Each half of the bar: along the top, forward into the hook, then down to the drop end.
    const path = () => {
      g.beginPath();
      g.moveTo(...P(0, -0.082));
      g.lineTo(...P(side * 0.11, -0.084));
      g.bezierCurveTo(...P(side * 0.175, -0.088), ...P(side * 0.19, -0.14), ...P(side * 0.2, -0.095));
      g.bezierCurveTo(...P(side * 0.215, -0.04), ...P(side * 0.2, -0.008), ...P(side * 0.165, 0.012));
    };
    g.lineCap = 'round';
    path();
    g.strokeStyle = '#0a0c10';
    g.lineWidth = 0.028 * u;
    g.stroke();
    path();
    g.strokeStyle = '#4b5462'; // highlight along the top of the tube
    g.lineWidth = 0.007 * u;
    g.stroke();
    g.setLineDash([0.004 * u, 0.012 * u]); // edges of the wrapped bar tape
    path();
    g.strokeStyle = '#2a303a';
    g.lineWidth = 0.028 * u;
    g.stroke();
    g.setLineDash([]);
    stroke(g, [P(0, -0.082), P(side * 0.045, -0.083)], 0.022 * u, metal); // bare alloy by the stem
    stroke(g, [P(side * 0.158, 0.016), P(side * 0.17, 0.009)], 0.03 * u, '#c9d1dc'); // end plug

    // Arm and gloved hand wrapped round the drop.
    stroke(g, [P(side * 0.36, 0.12), P(side * 0.26, 0.005)], 0.075 * u, '#b3302b'); // sleeve
    stroke(g, [P(side * 0.27, 0.015), P(side * 0.232, -0.038)], 0.05 * u, '#8f2521'); // cuff
    g.fillStyle = '#171b22';
    g.beginPath();
    g.ellipse(...P(side * 0.215, -0.058), 0.034 * u, 0.046 * u, side * -0.45, 0, 2 * Math.PI);
    g.fill();
    for (let finger = 0; finger < 4; finger += 1) {
      const y = -0.09 + finger * 0.019;
      stroke(g, [P(side * 0.222, y + 0.006), P(side * 0.188, y)], 0.017 * u, '#232934');
    }
    stroke(g, [P(side * 0.205, -0.03), P(side * 0.176, -0.052)], 0.019 * u, '#232934'); // thumb
  }
  stroke(g, [P(-0.018, -0.082), P(0.018, -0.082)], 0.038 * u, metal); // face plate
  g.fillStyle = '#1b2029';
  for (const x of [-0.011, 0.011]) {
    for (const y of [-0.093, -0.071]) {
      g.beginPath();
      g.arc(x * u, y * u, 0.0035 * u, 0, 2 * Math.PI); // bolts
      g.fill();
    }
  }
  g.restore();
}

// Distances are metres ridden since the start; offsets are metres up the track from the racing line.
// `riders`: [{ d, offset, colour }]. `label`: { text, colour } shown at the top, or null.
export function drawRiderView(g, width, height, d, { riders = [], label = null, lapsToGo = 8, offset = 0.4 } = {}) {
  const { project, eye, horizon, focal, heading } = camera(d, width, height, offset);
  // A rider's head tips with the bike, so much of the banking reads as a tilted horizon.
  const lean = bankAt(d) * 0.55;

  g.save();
  g.beginPath();
  g.rect(0, 0, width, height);
  g.clip();
  g.translate(width / 2, height / 2);
  g.rotate(lean);
  g.translate(-width / 2, -height / 2);
  drawSky(g, width, height, horizon, heading, focal);
  g.fillStyle = '#5d6b78'; // concrete in the middle of the track
  g.fillRect(-width, horizon, width * 3, height * 2);

  const ahead = 64;
  const step = 1;
  const first = Math.floor(d - 6);
  const up = (metres) => INNER + metres; // metres up from the inner edge -> offset from the rider's line
  // A point beyond the top of the fence: `out` metres further from the track, `lift` higher.
  const rail = (s, out, lift) => {
    const top = surfacePoint(s, OUTER);
    const next = surfacePoint(s, OUTER + 1);
    return { x: top.x + (next.x - top.x) * out, y: top.y + (next.y - top.y) * out, z: top.z + lift };
  };
  const scene = []; // { far, draw }, painted from the farthest to the nearest
  const add = (p, draw) => scene.push({ far: Math.hypot(p.x - eye.x, p.y - eye.y), draw });
  for (const item of infieldItems(lapsToGo)) add(item, () => drawItem(g, project, item));

  // The rest of the lap, in less detail: it is what you see across the middle.
  for (let s = first + ahead + step; s < first + LAP_M; s += 5) {
    const end = Math.min(s + 5, first + LAP_M);
    add(surfacePoint((s + end) / 2, 3), () => {
      const patch = (from, to, colour) =>
        quad(g, [surfacePoint(s, from), surfacePoint(end, from), surfacePoint(end, to), surfacePoint(s, to)].map(project), colour);
      drawStand(g, project, rail, s, end, false);
      patch(INNER - mark.BAND_WIDTH, INNER, mark.COLOURS.band);
      patch(INNER, OUTER, shade(mark.COLOURS.timber, light(s)));
      patch(INNER + mark.LINES[2].at, INNER + mark.LINES[2].at + 0.12, mark.LINES[2].colour);
      quad(g, [surfacePoint(s, OUTER), surfacePoint(end, OUTER), surfacePoint(end, OUTER, 0.9), surfacePoint(s, OUTER, 0.9)].map(project), '#8d96a3');
    });
  }

  const nearSegment = (s) => {
    const patch = (near, far, from, to, colour) =>
      quad(g, [surfacePoint(near, from), surfacePoint(far, from), surfacePoint(far, to), surfacePoint(near, to)].map(project), colour);
    const strip = (from, to, colour) => patch(s, s + step, up(from), up(to), colour);
    // A line across the track, `at` metres round the lap and `length` metres along it.
    const across = (at, length, width_, colour) => {
      const start = s + ((((at - s) % LAP_M) + LAP_M) % LAP_M);
      if (start < s + step) patch(start - length / 2, start + length / 2, up(0), up(width_), colour);
    };

    const lit = light(s);
    strip(-mark.BAND_WIDTH, 0, mark.COLOURS.band);
    strip(0, mark.TRACK_WIDTH, shade(mark.COLOURS.timber, lit));
    for (let plank = 0.5; plank < mark.TRACK_WIDTH; plank += 1) strip(plank, plank + 0.5, shade(mark.COLOURS.plank, lit));
    // Staggered plank joints: the only thing that runs across the boards, and it shows your speed.
    for (let row = 0; row < 7; row += 1) {
      if ((((s + row * 3) % 7) + 7) % 7 === 0) patch(s, s + 0.06, up(row), up(row + 0.5), '#a9844f');
    }
    for (const line of mark.LINES) strip(line.at, line.at + 0.07, line.colour);
    for (const at of mark.PURSUIT_AT_M) across(at, 0.12, mark.TRACK_WIDTH / 2, mark.COLOURS.red);
    across(mark.TWO_HUNDRED_AT_M, 0.08, mark.TRACK_WIDTH, mark.COLOURS.white);
    across(mark.FINISH_AT_M, 0.72, mark.TRACK_WIDTH, mark.COLOURS.white);
    across(mark.FINISH_AT_M, 0.08, mark.TRACK_WIDTH, mark.COLOURS.black);

    // Safety fence: a plain kick board, posts and a handrail.
    const wall = (from, to, low, high, colour) =>
      quad(g, [surfacePoint(from, OUTER, low), surfacePoint(to, OUTER, low), surfacePoint(to, OUTER, high), surfacePoint(from, OUTER, high)].map(project), colour);
    wall(s, s + step, 0.45, 0.85, 'rgba(190, 210, 235, 0.16)'); // clear panel
    const corner = (at, lift) => project(surfacePoint(at, OUTER, lift));
    if (!drawBoard(g, s, [corner(s, 0.45), corner(s + step, 0.45), corner(s, 0)])) wall(s, s + step, 0, 0.45, '#8d96a3');
    wall(s, s + step, 0.85, 0.93, '#e3e7ed');
    if (((s % 3) + 3) % 3 === 0) wall(s, s + 0.08, 0.45, 0.85, '#e3e7ed');

    // Riders behind or alongside you are out of sight until they are past your front wheel.
    for (const rider of riders) {
      if (rider.d <= d + 0.6 || rider.d < s || rider.d >= s + step) continue;
      const at = project(surfacePoint(rider.d, rider.offset));
      if (!at) continue;
      // A soft shadow on the boards, cast towards the infield.
      patch(rider.d - 1.2, rider.d + 0.5, rider.offset - 0.55, rider.offset + 0.1, 'rgba(40, 24, 8, 0.22)');
      // The world is already tipped by `lean`, so take that off to set the angle seen on screen.
      const tilt = -Math.max(0, turning(rider.d)) * RIVAL_LEAN - lean;
      drawRival(g, at, rider.colour, tilt, rider.d * 1.5);
    }
  };
  for (let s = first + ahead; s >= first; s -= step) add(surfacePoint(s + step / 2, 3), () => nearSegment(s));
  // Bleachers are sorted by their back rows, so the fence and boards sit in front of them.
  for (let s = Math.floor((first + ahead) / 4) * 4; s >= first; s -= 4) {
    add(rail(s + 2, 6, 0), () => drawStand(g, project, rail, s, s + 4, true));
  }
  scene.sort((a, b) => b.far - a.far);
  for (const thing of scene) thing.draw();
  g.restore();
  // Darker corners pull the eye to the track ahead.
  const vignette = g.createRadialGradient(width / 2, height * 0.45, height * 0.35, width / 2, height * 0.45, Math.hypot(width, height) * 0.62);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
  g.fillStyle = vignette;
  g.fillRect(0, 0, width, height);
  drawBike(g, width, height, d, -Math.max(0, turning(d)) * BIKE_LEAN);

  if (label) {
    const size = Math.max(14, height * 0.045);
    g.font = `600 ${size}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    const half = g.measureText(label.text).width / 2 + 10;
    g.fillStyle = 'rgba(13, 17, 23, 0.75)';
    g.fillRect(width / 2 - half, 8, half * 2, size + 10);
    g.fillStyle = label.colour;
    g.fillText(label.text, width / 2, 13);
  }
}
