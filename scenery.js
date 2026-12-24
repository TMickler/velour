// Everything around the boards: sky, bleachers, and the people and kit in the middle.
// `project` turns a world point into screen coordinates, or null if it is behind the camera.

// A repeatable pseudo-random number, so the crowd does not flicker between frames.
const noise = (n) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

function polygon(g, points, colour) {
  if (points.some((p) => !p)) return;
  g.beginPath();
  for (const p of points) g.lineTo(p.x, p.y);
  g.closePath();
  g.fillStyle = colour;
  g.fill();
}

const CLOUDS = Array.from({ length: 11 }, (_, i) => ({
  azimuth: (i / 11) * 2 * Math.PI + noise(i) * 0.4,
  height: 0.2 + noise(i + 20) * 0.22, // fraction of the view above the horizon
  size: 0.6 + noise(i + 40) * 0.8,
}));

// Silver envelope, red fins, gondola underneath, and the name down its side.
function drawBlimp(g, x, y, length) {
  const half = length / 2;
  const fat = length * 0.19;
  g.fillStyle = '#c62f2f';
  for (const side of [-1, 1]) {
    g.beginPath(); // tail fins
    g.moveTo(x - half * 0.62, y + side * fat * 0.45);
    g.lineTo(x - half * 1.06, y + side * fat * 1.3);
    g.lineTo(x - half * 0.92, y);
    g.fill();
  }
  const skin = g.createLinearGradient(0, y - fat, 0, y + fat);
  skin.addColorStop(0, '#ffffff');
  skin.addColorStop(1, '#8f9aac');
  g.fillStyle = skin;
  g.beginPath();
  g.ellipse(x, y, half, fat, 0, 0, 2 * Math.PI);
  g.fill();
  g.fillStyle = '#39424f';
  g.fillRect(x - length * 0.09, y + fat * 0.93, length * 0.2, fat * 0.34);
  g.fillStyle = '#c62f2f';
  g.font = `800 ${fat * 0.85}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('VELOUR', x + length * 0.03, y);
}

// The skyline as a fraction of the view above the horizon, for any compass bearing.
const turnFrom = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const peak = (a, at, halfWidth, tall, shape) => tall * Math.exp(-((Math.abs(turnFrom(a, at)) / halfWidth) ** shape));
const SUGARLOAF = -0.25; // ahead as you ride the home straight
const CORCOVADO = -2.3;
const farRidge = (a) => 0.17 + 0.035 * Math.sin(3 * a + 1) + 0.022 * Math.sin(7 * a) + 0.01 * Math.sin(17 * a + 2);
const nearRidge = (a) =>
  Math.max(
    0.1 + 0.025 * Math.sin(5 * a + 4) + 0.012 * Math.sin(13 * a),
    peak(a, CORCOVADO, 0.3, 0.34, 1.5),
    peak(a, CORCOVADO + 0.5, 0.3, 0.2, 2),
    peak(a, 1.9, 0.4, 0.22, 2),
  );
const sugarloaf = (a) => Math.max(peak(a, SUGARLOAF, 0.15, 0.31, 4), peak(a, SUGARLOAF - 0.3, 0.17, 0.17, 2.5));

// Rio-style hills all the way round, with the granite dome and the statue on the summit.
function drawMountains(g, width, height, horizon, heading, focal) {
  const xAt = (bearing) => width / 2 + focal * Math.tan(turnFrom(bearing, heading)) * 0.8;
  const range = (shape, colour) => {
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(-width * 0.4, horizon + 2);
    for (let x = -width * 0.4; x <= width * 1.4; x += 5) {
      const bearing = heading + Math.atan((x - width / 2) / (focal * 0.8));
      g.lineTo(x, horizon - height * Math.max(0, shape(bearing)));
    }
    g.lineTo(width * 1.4, horizon + 2);
    g.fill();
  };
  range(farRidge, '#7f9fc4');
  range(sugarloaf, '#75716f');
  range(nearRidge, '#3f6b52');

  if (Math.abs(turnFrom(CORCOVADO, heading)) < 1.15) {
    const x = xAt(CORCOVADO);
    const top = horizon - height * nearRidge(CORCOVADO);
    const u = height * 0.012;
    g.fillStyle = '#f4f1ea';
    g.fillRect(x - u * 0.45, top - u * 4, u * 0.9, u * 4.2); // body
    g.fillRect(x - u * 0.8, top - u * 0.4, u * 1.6, u * 1.4); // plinth, sunk into the summit
    g.fillRect(x - u * 1.9, top - u * 3.3, u * 3.8, u * 0.6); // outstretched arms
    g.beginPath();
    g.arc(x, top - u * 4.4, u * 0.55, 0, 2 * Math.PI);
    g.fill();
  }
}

// Where the sun hangs, in radians: compass bearing in track coordinates, and height above the horizon.
export const SUN = { bearing: 0.7, elevation: 0.6 };

function drawSun(g, width, height, horizon, heading, focal) {
  const off = turnFrom(SUN.bearing, heading);
  if (Math.abs(off) > 1.3) return;
  const x = width / 2 + focal * Math.tan(off) * 0.8;
  const y = horizon - height * 0.5;
  const glow = g.createRadialGradient(x, y, 0, x, y, height * 0.35);
  glow.addColorStop(0, 'rgba(255, 250, 225, 0.95)');
  glow.addColorStop(0.08, 'rgba(255, 246, 210, 0.8)');
  glow.addColorStop(0.3, 'rgba(255, 240, 200, 0.18)');
  glow.addColorStop(1, 'rgba(255, 240, 200, 0)');
  g.fillStyle = glow;
  g.fillRect(x - height * 0.35, y - height * 0.35, height * 0.7, height * 0.7);
}

// Clouds keep their compass bearing, so they swing past as you go round a bend.
export function drawSky(g, width, height, horizon, heading, focal) {
  const sky = g.createLinearGradient(0, horizon - height * 0.6, 0, horizon);
  sky.addColorStop(0, '#2f6fc4');
  sky.addColorStop(1, '#bfe0f7');
  g.fillStyle = sky;
  g.fillRect(-width, -height, width * 3, horizon + height);
  drawSun(g, width, height, horizon, heading, focal);
  g.fillStyle = 'rgba(255, 255, 255, 0.9)';
  for (const cloud of CLOUDS) {
    const off = Math.atan2(Math.sin(cloud.azimuth - heading), Math.cos(cloud.azimuth - heading));
    if (Math.abs(off) > 1.15) continue;
    const x = width / 2 + focal * Math.tan(off) * 0.8;
    const y = horizon - height * cloud.height;
    const r = height * 0.04 * cloud.size;
    g.beginPath();
    for (const [dx, dy, k] of [[-1.5, 0.2, 0.75], [-0.5, -0.25, 1.05], [0.6, -0.1, 0.95], [1.6, 0.25, 0.65], [0.1, 0.3, 1]]) {
      g.moveTo(x + dx * r + k * r, y + dy * r);
      g.ellipse(x + dx * r, y + dy * r, k * r, k * r * 0.7, 0, 0, 2 * Math.PI);
    }
    g.fill();
  }
  drawMountains(g, width, height, horizon, heading, focal);
  drawAirship(g, width, height, horizon, heading, focal * 0.8);
}

// The blimp hangs off the back straight, so it comes into view once a lap, nosing slowly along.
const blimp = typeof Image === 'undefined' ? null : new Image();
if (blimp) blimp.src = 'blimp.webp?v=32';
export function drawAirship(g, width, height, horizon, heading, focal) {
  const now = typeof performance === 'undefined' ? 0 : performance.now() / 1000;
  const off = turnFrom(Math.PI - 0.12 * Math.sin(now / 40), heading);
  if (Math.abs(off) > 1.15) return;
  const x = width / 2 + focal * Math.tan(off);
  const y = horizon - height * 0.34 + height * 0.004 * Math.sin(now / 3);
  if (!blimp?.naturalWidth) return drawBlimp(g, x, y, height * 0.3);
  const w = height * 0.34;
  const h = (w * blimp.naturalHeight) / blimp.naturalWidth;
  g.drawImage(blimp, x - w / 2, y - h / 2, w, h);
}

const SHIRTS = ['#e4572e', '#f3a712', '#3b8ea5', '#f1f1f1', '#7b4ea3', '#3f9b5c', '#d64550', '#2d5fbf'];

// One stretch of bleachers. `rail(s, out, up)` gives a point beyond the top of the fence.
export function drawStand(g, project, rail, from, to, crowd) {
  const rows = 2; // low stands leave room for the sky
  const face = (out, low, high, colour) =>
    polygon(g, [rail(from, out, low), rail(to + 0.06, out, low), rail(to + 0.06, out, high), rail(from, out, high)].map(project), colour);
  face(1.2 + rows * 1.1, -1, rows * 0.7 + 0.7, '#566274'); // back wall
  face(1.2 + rows * 1.1, rows * 0.7 + 0.7, rows * 0.7 + 0.95, '#e8ecf2');
  for (let row = rows - 1; row >= 0; row -= 1) {
    const out = 1.2 + row * 1.1;
    const up = row * 0.7;
    face(out, up - 0.7, up, row % 2 ? '#7d8796' : '#8b95a4');
    if (!crowd) continue;
    for (let s = Math.ceil(from / 1.3) * 1.3; s < to; s += 1.3) {
      const key = Math.round(s / 1.3) * 7 + row;
      if (noise(key) < 0.6) continue; // an empty seat
      const hip = project(rail(s, out + 0.3, up));
      if (!hip) continue;
      const m = hip.scale;
      g.fillStyle = SHIRTS[Math.floor(noise(key + 3) * SHIRTS.length)];
      g.fillRect(hip.x - 0.24 * m, hip.y - 0.66 * m, 0.48 * m, 0.66 * m);
      g.fillStyle = noise(key + 5) < 0.5 ? '#c99572' : '#8a5a3c';
      g.beginPath();
      g.arc(hip.x, hip.y - 0.82 * m, 0.16 * m, 0, 2 * Math.PI);
      g.fill();
    }
  }
}

function line(g, at, points, width, colour) {
  g.strokeStyle = colour;
  g.lineWidth = Math.max(1, width * at.scale);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  for (const [x, y] of points) g.lineTo(at.x + x * at.scale, at.y - y * at.scale);
  g.stroke();
}

function disc(g, at, x, y, r, colour) {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(at.x + x * at.scale, at.y - y * at.scale, r * at.scale, 0, 2 * Math.PI);
  g.fill();
}

function box(g, at, x, y, w, h, colour) {
  g.fillStyle = colour;
  g.fillRect(at.x + x * at.scale, at.y - (y + h) * at.scale, w * at.scale, h * at.scale);
}

function coach(g, at, item) {
  line(g, at, [[-0.14, 0], [-0.08, 0.85]], 0.14, '#20252e');
  line(g, at, [[0.14, 0], [0.08, 0.85]], 0.14, '#20252e');
  line(g, at, [[0, 0.9], [0, 1.4]], 0.4, item.colour);
  disc(g, at, 0, 1.72, 0.14, '#b98260');
  box(g, at, -0.15, 1.78, 0.3, 0.08, item.colour); // cap
  if (item.board !== undefined) {
    // The lap board, held up beside the head.
    line(g, at, [[0.18, 1.35], [0.45, 1.6]], 0.09, item.colour);
    line(g, at, [[-0.18, 1.35], [-0.3, 1.0]], 0.09, item.colour);
    box(g, at, 0.3, 1.6, 0.85, 0.75, '#ffffff');
    g.fillStyle = '#111111';
    g.font = `700 ${Math.max(6, 0.62 * at.scale)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(item.board, at.x + 0.725 * at.scale, at.y - 1.97 * at.scale);
  } else {
    const wave = item.wave ? [[0.18, 1.35], [0.45, 1.55], [0.5, 1.95]] : [[0.18, 1.35], [0.34, 1.05], [0.16, 1.15]];
    line(g, at, wave, 0.09, item.colour);
    line(g, at, [[-0.18, 1.35], [-0.34, 1.05], [-0.16, 1.15]], 0.09, item.colour);
  }
}

function bike(g, at, item) {
  for (const x of [-0.52, 0.52]) {
    g.strokeStyle = '#111418';
    g.lineWidth = Math.max(1, 0.05 * at.scale);
    g.beginPath();
    g.arc(at.x + x * at.scale, at.y - 0.36 * at.scale, 0.33 * at.scale, 0, 2 * Math.PI);
    g.stroke();
  }
  line(g, at, [[-0.52, 0.36], [-0.12, 0.36], [0.3, 0.78], [-0.24, 0.8], [-0.12, 0.36], [-0.26, 0.9]], 0.045, item.colour);
  line(g, at, [[0.52, 0.36], [0.28, 0.9], [0.44, 0.92]], 0.045, item.colour);
  line(g, at, [[-0.34, 0.91], [-0.18, 0.91]], 0.06, '#111418'); // saddle
}

function tent(g, at, item) {
  for (const x of [-1.4, 1.4]) line(g, at, [[x, 0], [x, 2.1]], 0.07, '#c9d0da');
  polygon(
    g,
    [[-1.6, 2.05], [1.6, 2.05], [0, 2.95]].map(([x, y]) => ({ x: at.x + x * at.scale, y: at.y - y * at.scale })),
    item.colour,
  );
  box(g, at, -1.6, 1.92, 3.2, 0.16, '#f1f1f1');
  box(g, at, -0.9, 0, 1.8, 0.75, '#4a5261'); // work bench
}

function bench(g, at, item) {
  box(g, at, -0.9, 0.42, 1.8, 0.1, '#c9d0da');
  for (const x of [-0.8, 0.72]) box(g, at, x, 0, 0.08, 0.42, '#8b95a4');
  box(g, at, -0.7, 0.52, 0.34, 0.42, item.colour); // kit bag
  line(g, at, [[0.45, 0.52], [0.45, 0.82]], 0.13, '#58b4e5'); // bottle
}

const DRAW = { coach, bike, tent, bench };

// The infield, in the same plan coordinates as the track: x along the straights, y across.
export function infieldItems(lapsToGo) {
  const items = [
    { kind: 'coach', x: 9, y: 22, colour: '#c62f2f', board: String(lapsToGo) },
    { kind: 'coach', x: -2, y: 21.5, colour: '#1f4f99', wave: true },
    { kind: 'coach', x: -14, y: 21, colour: '#2f7d4f' },
    { kind: 'coach', x: 3, y: -21.5, colour: '#f0b429', wave: true },
    { kind: 'coach', x: 27, y: 6, colour: '#6b4aa0' },
    { kind: 'coach', x: -25, y: -8, colour: '#c62f2f' },
  ];
  const teams = ['#c62f2f', '#1f4f99', '#2f7d4f', '#d98a1f'];
  [[-18, -9], [-6, 8], [9, -8], [21, 7]].forEach(([x, y], i) => {
    const colour = teams[i];
    items.push(
      { kind: 'tent', x, y, colour },
      { kind: 'bike', x: x + 3, y: y + 1.5, colour },
      { kind: 'bike', x: x + 4.6, y: y - 0.5, colour },
      { kind: 'bench', x: x - 3, y: y + 1, colour },
      { kind: 'coach', x: x - 1.5, y: y + 2.5, colour },
    );
  });
  for (const x of [-20, -16, 16, 20]) items.push({ kind: 'bike', x, y: 19.5, colour: '#20252e' });
  for (const x of [-10, 14]) items.push({ kind: 'bench', x, y: 20, colour: '#1f4f99' });
  return items;
}

export function drawItem(g, project, item) {
  const at = project({ x: item.x, y: item.y, z: 0 });
  if (at) DRAW[item.kind](g, at, item);
}
