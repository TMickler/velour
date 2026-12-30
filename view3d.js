// Rider's-eye view of the 250 m track, drawn in perspective on a 2D canvas.
import { lineOf, pedalTurn, rockOf } from './wander.js?v=40';
import { trackPoint, LAP_M, STRAIGHT_M, BEND_R } from './sim.js?v=40';
import * as mark from './markings.js?v=40';
import { drawSky, drawStand, drawItem, infieldItems, SUN } from './scenery.js?v=40';
import { drawSurface, whenPictureLoads } from './surface.js?v=40';
import { placeRider } from './rider.js?v=40';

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
  const eye = surfacePoint(d - 2, offset, 1.5); // level with the other riders' heads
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
  return { project, eye, fx, fy, horizon, focal, heading: Math.atan2(fy, fx) };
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

const LAST_SEEN_M = -0.9; // a rider this far ahead of you (so behind) has left the picture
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
  ['#e8ecf2', '#1f4f99', 'FULL GAS'],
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

// Your own handlebars and hands: a picture rendered by tools/cockpit.py.
const cockpit = typeof Image === 'undefined' ? null : new Image();
if (cockpit) cockpit.src = 'cockpit.webp?v=40';
// The same picture after dark: dimmer and bluer, with the neon catching it from both sides.
let dim = null;
function cockpitAtNight() {
  if (dim) return dim;
  dim = Object.assign(document.createElement('canvas'), { width: cockpit.naturalWidth, height: cockpit.naturalHeight });
  const g = dim.getContext('2d');
  const { width, height } = dim;
  g.drawImage(cockpit, 0, 0);
  const over = (mode, colours) => {
    const across = g.createLinearGradient(0, 0, width, 0);
    colours.forEach((c, i) => across.addColorStop(i / (colours.length - 1), c));
    g.globalCompositeOperation = mode;
    g.fillStyle = across;
    g.fillRect(0, 0, width, height);
  };
  over('multiply', ['#5f86c8', '#7d78a8', '#b0669c']);
  over('color-dodge', ['#0b3a52', '#120c1c', '#4a0c33']);
  g.globalCompositeOperation = 'destination-in'; // both filled the empty parts too
  g.drawImage(cockpit, 0, 0);
  return dim;
}
export const onCockpit = (redraw) => {
  cockpit?.addEventListener('load', redraw);
  whenPictureLoads(redraw);
};
const YOU = 99; // your own way of riding, in wander.js
const M_PER_TURN = 7; // metres ridden per turn of the pedals, near enough

const COCKPIT_RISE = 0.007; // the computer stands this much of the picture's width above the bars
const SCREEN = { x: -0.0252, y: 0.0030, w: 0.0504, h: 0.0587 }; // the computer's screen, in widths of the picture

// The live numbers on the computer: { watts, kmh, share }, `share` being power over FTP.
function drawScreen(g, w, top, live) {
  const x = SCREEN.x * w;
  const y = top + SCREEN.y * w;
  const W = SCREEN.w * w;
  const H = SCREEN.h * w;
  const text = (value, px, at, size, colour, weight = 700) => {
    g.font = `${weight} ${size * H}px system-ui, sans-serif`;
    g.fillStyle = colour;
    g.fillText(value, x + px * W, y + at * H);
  };
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  text(live.watts, 0.5, 0.42, 0.4, '#f4f8fc');
  // A bar for how hard that is, full at one and a half times FTP, with a tick at FTP.
  g.fillStyle = '#26303b';
  g.fillRect(x + 0.1 * W, y + 0.52 * H, 0.8 * W, 0.05 * H);
  g.fillStyle = '#3987e5';
  g.fillRect(x + 0.1 * W, y + 0.52 * H, 0.8 * W * Math.min(1, Math.max(0, live.share / 1.5)), 0.05 * H);
  g.fillStyle = '#f4f8fc';
  g.fillRect(x + (0.1 + 0.8 / 1.5) * W - 0.75, y + 0.49 * H, 1.5, 0.11 * H);
  text(live.kmh, 0.5, 0.88, 0.25, '#c3cdd8', 600);
}

function drawBike(g, width, height, d, tilt, live, night) {
  if (!cockpit?.naturalWidth) return;
  const u = Math.min(width, height * 1.5);
  const w = u * 0.94 * 1.35; // wider than the view, so the arms run off the sides
  const top = -u * 0.12 - w * (0.1412 + COCKPIT_RISE);
  g.save();
  g.translate(width / 2, height + u * 0.12); // pivot below the screen, like the tyre contact
  // Rocking a little with each stroke, and more the harder you push.
  const rock = 0.004 + 0.016 * Math.min(1, Math.max(0, ((live?.share ?? 0) - 1) / 1.2));
  g.rotate(tilt + rock * Math.sin((d * 2 * Math.PI) / M_PER_TURN));
  g.drawImage(night ? cockpitAtNight() : cockpit, -w / 2, top, w, (w * cockpit.naturalHeight) / cockpit.naturalWidth);
  if (live) drawScreen(g, w, top, live);
  g.restore();
}

// The track is a loop: a rider a lap up or down is still on it. Their distance, moved by whole laps to be in front of
// someone at `d`, or just behind.
export const roundTo = (theirs, d) => d + LAST_SEEN_M + ((((theirs - d - LAST_SEEN_M) % LAP_M) + LAP_M) % LAP_M);
const light3 = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

// Distances are metres ridden since the start; offsets are metres up the track from the racing line.
// `riders`: [{ d, offset, colour, effort }], effort being power over what they can sustain. `live` as in drawScreen. `label`: { text, colour } shown at the top, or null.
export function drawRiderView(g, width, height, d, { riders = [], label = null, lapsToGo = 8, offset = 0.4, live = null, night = false } = {}) {
  offset += lineOf(YOU, d) * 0.4; // you wander too, though gently: it is your eyes that move
  riders = riders.map((r, i) => ({ ...r, real: r.d, d: roundTo(r.d, d), lane: r.offset, offset: r.offset + lineOf(i, r.d) }));
  const { project, eye, fx, fy, horizon, focal, heading } = camera(d, width, height, offset);
  // A rider's head tips with the bike, so much of the banking reads as a tilted horizon.
  const lean = bankAt(d) * 0.55;

  g.save();
  g.beginPath();
  g.rect(0, 0, width, height);
  g.clip();
  g.translate(width / 2, height / 2);
  g.rotate(lean);
  g.translate(-width / 2, -height / 2);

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
  const drawOther = (rider) => {
    const at = project(surfacePoint(rider.d, rider.offset));
    // The world is already tipped by `lean`, so take that off to set the angle seen on screen.
    if (at) drawRival(g, at, rider.colour, -Math.max(0, turning(rider.d)) * RIVAL_LEAN - lean, rider.d * 1.5);
  };

  const seen = riders.flatMap((rider, number) => {
    if (rider.d < d + LAST_SEEN_M || rider.d > first + ahead) return [];
    const at = surfacePoint(rider.d, rider.offset);
    const to = surfacePoint(rider.d + 0.5, rider.lane + lineOf(number, rider.real + 0.5));
    const from = surfacePoint(rider.d - 0.5, rider.lane + lineOf(number, rider.real - 0.5));
    const roll = Math.max(0, turning(rider.d)) * RIVAL_LEAN + bankAt(rider.d) * 0.55;
    const rock = rockOf(number, rider.real, rider.effort);
    const model = placeRider([at.x, at.y, at.z], [to.x - from.x, to.y - from.y, to.z - from.z], roll + rock);
    return [{ model, rock, colour: rider.colour, number, d: rider.real, turn: pedalTurn(number, rider.real) }];
  });
  const surface = drawSurface(
    { point: surfacePoint, inner: INNER, sun: SUN_DIR, brands: BOARDS },
    { eye, fx, fy, focal, horizon, width, height, lean },
    [{ d: d - 1.3, offset, colour: '#ff2d7e' }, ...riders].map((r) => ({ s: r.d, up: r.offset - INNER, glow: light3(r.colour) })),
    globalThis.devicePixelRatio || 1,
    { riders: seen, lapsToGo, night },
  );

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
      // A soft shadow on the boards, cast towards the infield.
      patch(rider.d - 1.2, rider.d + 0.5, rider.offset - 0.55, rider.offset + 0.1, 'rgba(40, 24, 8, 0.22)');
      drawOther(rider);
    }
  };
  const paint = () => {
    scene.sort((a, b) => b.far - a.far);
    for (const thing of scene.splice(0)) thing.draw();
  };
  // Bleachers are sorted by their back rows, so the fence and boards sit in front of them.
  const nearStands = () => {
    for (let s = Math.floor((first + ahead) / 4) * 4; s >= first; s -= 4) {
      add(rail(s + 2, 6, 0), () => drawStand(g, project, rail, s, s + 4, true));
    }
  };
  const people = () => {
    for (const item of infieldItems(lapsToGo)) add(item, () => drawItem(g, project, item));
  };

  if (surface) {
    g.save();
    g.translate(width / 2, height / 2);
    g.rotate(-lean); // the picture is already tipped
    g.drawImage(surface, -width / 2, -height / 2, width, height);
    g.restore();
  } else {
    drawSky(g, width, height, horizon, heading, focal);
    g.fillStyle = '#5d6b78'; // concrete in the middle of the track
    g.fillRect(-width, horizon, width * 3, height * 2);
    people();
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
    for (let s = first + ahead; s >= first; s -= step) add(surfacePoint(s + step / 2, 3), () => nearSegment(s));
    nearStands();
    paint();
  }
  g.restore();
  if (night && !surface) { // the plain view is just turned down
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#4a4a86';
    g.fillRect(0, 0, width, height);
    g.globalCompositeOperation = 'source-over';
  }
  // Darker corners pull the eye to the track ahead.
  const vignette = g.createRadialGradient(width / 2, height * 0.45, height * 0.35, width / 2, height * 0.45, Math.hypot(width, height) * 0.62);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
  g.fillStyle = vignette;
  g.fillRect(0, 0, width, height);
  drawBike(g, width, height, d, -Math.max(0, turning(d)) * BIKE_LEAN, live, night);

  if (label) {
    let size = Math.max(14, height * 0.045);
    g.font = `600 ${size}px system-ui, sans-serif`;
    // Clear of the clock on the left and the numbers on the right.
    const room = width >= 900 ? width - 2 * 262 : width - 40;
    size = Math.floor(size * Math.min(1, room / g.measureText(label.text).width));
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
