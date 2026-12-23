// Rider's-eye view of the 250 m track, drawn in perspective on a 2D canvas.
import { trackPoint, LAP_M, STRAIGHT_M, BEND_R } from './sim.js?v=9';

const INNER = -1.5; // metres right of the racing line: the inside edge
const OUTER = 6; // the top of the banking
const STRAIGHT_BANK = 12;
const BEND_BANK = 42;
const EASE_M = 14; // the banking changes over this distance either side of a bend

// Banking angle in radians at distance d round the lap (measured like trackPoint).
export function bankAt(d) {
  const bend = Math.PI * BEND_R;
  const half = STRAIGHT_M / 2;
  const s = ((d % LAP_M) + LAP_M) % LAP_M;
  let outside = Infinity; // metres to the nearest bend
  for (const start of [half, half + bend + STRAIGHT_M]) {
    for (const x of [s - LAP_M, s, s + LAP_M]) outside = Math.min(outside, Math.max(start - x, x - start - bend, 0));
  }
  const k = Math.max(0, 1 - outside / EASE_M);
  return ((STRAIGHT_BANK + (BEND_BANK - STRAIGHT_BANK) * k * k * (3 - 2 * k)) * Math.PI) / 180;
}

// A point `offset` metres up the track from the racing line, `lift` metres above the boards.
export function surfacePoint(d, offset, lift = 0) {
  const p = trackPoint(d);
  const q = trackPoint(d + 0.5);
  const b = trackPoint(d - 0.5);
  const length = Math.hypot(q.x - b.x, q.y - b.y);
  const fx = (q.x - b.x) / length;
  const fy = (q.y - b.y) / length;
  const bank = bankAt(d);
  const up = offset - INNER;
  const across = INNER + up * Math.cos(bank);
  // Riding anticlockwise, the outside of the track is on the right: (-fy, fx) with y pointing down.
  return { x: p.x - fy * across, y: p.y + fx * across, z: up * Math.sin(bank) + lift };
}

function camera(d, width, height) {
  const eye = surfacePoint(d - 1.5, 0.3, 1.7); // just behind the handlebars
  const look = surfacePoint(d + 9, 0.5, 0.5);
  const dx = look.x - eye.x;
  const dy = look.y - eye.y;
  const flat = Math.hypot(dx, dy);
  const fx = dx / flat;
  const fy = dy / flat;
  const focal = Math.max(height, width * 0.55);
  const horizon = height * 0.42 - (focal * (look.z - eye.z)) / flat / 3;
  return (p) => {
    const rx = p.x - eye.x;
    const ry = p.y - eye.y;
    const depth = rx * fx + ry * fy;
    if (depth < 0.8) return null; // behind the camera
    const side = -rx * fy + ry * fx;
    return { x: width / 2 + (focal * side) / depth, y: horizon - (focal * (p.z - eye.z)) / depth, scale: focal / depth, depth };
  };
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

// A simple side-on-from-behind cyclist, `at` being the spot where the tyre meets the boards.
function drawRival(g, at, colour) {
  const m = at.scale;
  const { x, y } = at;
  g.strokeStyle = '#11151b';
  g.lineWidth = Math.max(1.5, 0.07 * m);
  g.beginPath();
  g.ellipse(x, y - 0.34 * m, 0.05 * m, 0.34 * m, 0, 0, 2 * Math.PI);
  g.stroke();
  g.strokeStyle = colour;
  g.lineCap = 'round';
  g.lineWidth = Math.max(2, 0.13 * m);
  g.beginPath();
  g.moveTo(x - 0.14 * m, y - 0.4 * m);
  g.lineTo(x - 0.1 * m, y - 0.95 * m);
  g.lineTo(x + 0.1 * m, y - 0.95 * m);
  g.lineTo(x + 0.14 * m, y - 0.4 * m);
  g.stroke();
  g.fillStyle = colour;
  g.beginPath();
  g.ellipse(x, y - 1.15 * m, 0.24 * m, 0.3 * m, 0, 0, 2 * Math.PI);
  g.fill();
  g.beginPath();
  g.arc(x, y - 1.52 * m, 0.13 * m, 0, 2 * Math.PI);
  g.fill();
}

function drawHandlebars(g, width, height) {
  const w = Math.min(width, height * 1.6);
  const cx = width / 2;
  g.strokeStyle = '#05070a';
  g.lineCap = 'round';
  g.lineWidth = Math.max(5, w * 0.018);
  g.beginPath();
  g.moveTo(cx - w * 0.17, height + 8);
  g.quadraticCurveTo(cx - w * 0.19, height - w * 0.08, cx - w * 0.1, height - w * 0.055);
  g.lineTo(cx + w * 0.1, height - w * 0.055);
  g.quadraticCurveTo(cx + w * 0.19, height - w * 0.08, cx + w * 0.17, height + 8);
  g.stroke();
  g.beginPath();
  g.moveTo(cx, height - w * 0.055);
  g.lineTo(cx, height + 8);
  g.stroke();
}

// `rival` is null or { d, colour, name }; distances are metres ridden since the start.
export function drawRiderView(g, width, height, d, rival) {
  const project = camera(d, width, height);
  const lean = bankAt(d) * 0.35; // the rider leans in, so the world tips the other way

  g.save();
  g.beginPath();
  g.rect(0, 0, width, height);
  g.clip();
  g.fillStyle = '#1b2431';
  g.fillRect(0, 0, width, height);
  g.translate(width / 2, height / 2);
  g.rotate(lean);
  g.translate(-width / 2, -height / 2);
  g.fillStyle = '#17301f'; // infield
  g.fillRect(-width, height * 0.48, width * 3, height * 2);

  const ahead = 64;
  const step = 1;
  const first = Math.floor((d - 6) / step) * step;
  for (let s = first + ahead; s >= first; s -= step) {
    const strip = (from, to, colour, lift = 0, near = s, far = s + step) =>
      quad(
        g,
        [surfacePoint(near, from, lift), surfacePoint(far, from, lift), surfacePoint(far, to, lift), surfacePoint(near, to, lift)].map(project),
        colour,
      );
    const shade = Math.floor(s / 2) % 2 === 0;
    strip(INNER, -0.7, '#1f6feb'); // blue band
    strip(-0.7, OUTER, shade ? '#a37b4f' : '#97714a'); // timber
    strip(-0.34, -0.26, '#14100c'); // measurement line
    strip(0.55, 0.65, '#d64541'); // sprinters' line
    strip(2.9, 3.0, '#3b6fd6'); // stayers' line
    const inLap = ((s % LAP_M) + LAP_M) % LAP_M;
    if (inLap < step) strip(-0.7, OUTER, '#f2f2f2', 0, s - inLap, s - inLap + 0.5); // finish line
    // Barrier at the top of the banking.
    quad(
      g,
      [surfacePoint(s, OUTER), surfacePoint(s + step, OUTER), surfacePoint(s + step, OUTER, 1.1), surfacePoint(s, OUTER, 1.1)].map(project),
      shade ? '#39455a' : '#e6edf3',
    );
    // A rider who is behind you is out of sight; the label says how far.
    if (rival && rival.d > d - 0.3 && rival.d >= s && rival.d < s + step) {
      const at = project(surfacePoint(rival.d, 1.3));
      if (at) drawRival(g, at, rival.colour);
    }
  }
  g.restore();
  drawHandlebars(g, width, height);

  if (rival) {
    const gap = rival.d - d;
    const metres = Math.abs(gap) < 10 ? Math.abs(gap).toFixed(1) : Math.round(Math.abs(gap));
    const text = `${rival.name} ${metres} m ${gap >= 0 ? 'ahead' : 'behind'}`;
    g.font = `600 ${Math.max(14, height * 0.045)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    const half = g.measureText(text).width / 2 + 10;
    g.fillStyle = 'rgba(13, 17, 23, 0.75)';
    g.fillRect(width / 2 - half, 8, half * 2, Math.max(14, height * 0.045) + 10);
    g.fillStyle = rival.colour;
    g.fillText(text, width / 2, 13);
  }
}
