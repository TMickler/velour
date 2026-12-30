// The people and kit in the middle of the track, as 3D models: coaches, team tents, benches and parked bikes.
// What stands where comes from infieldItems in scenery.js, which also has the plain drawings.
import { LIGHTS } from './night.js?v=37';
import { Mesh, FLOATS, placeRider } from './rider.js?v=37';
import { infieldItems } from './scenery.js?v=37';

const FLOOR = -0.3; // the infield floor, as in surface.js
const TRACKSIDE_Y = 25.5; // where riders pass along the straights
const WAVES = 100; // added to a colour number for an arm that waves

// Colours used by the models, by number. Teams come first.
const COLOURS = [
  '#c62f2f', '#1f4f99', '#2f7d4f', '#d98a1f', '#6b4aa0', '#f0b429', // 0-5: shirts and tents
  '#20252e', '#3a3f4a', '#8a7a60', // 6-8: trousers
  '#c08a68', '#8f5a3c', '#d9a583', '#54331f', // 9-12: skin
  '#1b1410', '#5a3a20', '#8d8a86', // 13-15: hair
  '#f2f2ef', '#101216', '#a9b0b8', '#58b4e5', '#5b6473', // 16-20: white, black, metal, bottle, plastic
];
const WHITE = 16;
const BLACK = 17;
const METAL = 18;
const BOTTLE = 19;
const PLASTIC = 20;
const BOARD = 50; // the face of the lap board, which is a picture

// Copy a model into the scene, turned to `heading` at x, y. Heading 0 looks along x; y is to its right.
function put(scene, model, x, y, heading, z = FLOOR) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const base = scene.data.length / FLOATS;
  for (let i = 0; i < model.data.length; i += FLOATS) {
    const [px, py, pz, nx, ny, nz, material, along] = model.data.slice(i, i + FLOATS);
    scene.data.push(x + px * c - py * s, y + px * s + py * c, z + pz, nx * c - ny * s, nx * s + ny * c, nz, material, along);
  }
  for (const i of model.index) scene.index.push(base + i);
}

// A box from its middle, half sizes and colour. `along` runs 0 to 1 up its sides.
function box(m, [x, y, z], [a, b, c], material) {
  for (const [axis, way] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const half = [a, b, c];
    const first = m.data.length / FLOATS;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const at = [0, 0, 0];
      at[axis] = way * half[axis];
      at[u] = p * half[u];
      at[v] = q * half[v];
      const n = [0, 0, 0];
      n[axis] = way;
      m.data.push(x + at[0], y + at[1], z + at[2], ...n, material, (at[2] / c + 1) / 2);
    }
    m.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
}

function flat(m, corners, material, along = [0, 0, 1, 1]) {
  const [a, b, , d] = corners;
  const u = b.map((x, i) => x - a[i]);
  const v = d.map((x, i) => x - a[i]);
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  n = n.map((x) => (n[2] < 0 ? -x : x) / l);
  const first = m.data.length / FLOATS;
  corners.forEach((p, i) => m.data.push(...p, ...n, material, along[i]));
  m.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
}

// Someone standing, looking along x. `pose`: 'board', 'wave', 'watch' (stopwatch in hand) or 'hips'.
function person({ shirt, legs, skin, hair, pose, cap }) {
  const m = new Mesh();
  for (const s of [-1, 1]) {
    m.tube([[-0.01, s * 0.085, 0.93, 0.090, 0.098], [0.01, s * 0.100, 0.70, 0.080, 0.085], [0.02, s * 0.110, 0.50, 0.062, 0.066], [-0.01, s * 0.115, 0.30, 0.058, 0.062], [-0.01, s * 0.120, 0.09, 0.052, 0.058]], legs, { round: 12 });
    m.tube([[-0.07, s * 0.120, 0.045, 0.038, 0.040], [0.02, s * 0.125, 0.050, 0.046, 0.044], [0.13, s * 0.135, 0.032, 0.044, 0.028], [0.18, s * 0.138, 0.026, 0.032, 0.020]], WHITE, { round: 10 });
    const shoulder = [0, s * 0.185, 1.42];
    let elbow = [-0.03, s * 0.265, 1.16];
    let hand = [0.06, s * 0.250, 0.92];
    let colour = skin;
    let sleeve = shirt;
    if (pose === 'hips') [elbow, hand] = [[-0.08, s * 0.380, 1.20], [0.06, s * 0.190, 1.02]];
    if (pose === 'watch' && s === 1) [elbow, hand] = [[0.02, 0.275, 1.17], [0.27, 0.120, 1.27]];
    if (pose === 'board') [elbow, hand] = [[0.12, s * 0.310, 1.50], [0.16, s * 0.300, 1.80]];
    if (pose === 'wave' && s === 1) {
      [elbow, hand] = [[0.06, 0.420, 1.56], [0.10, 0.400, 1.86]];
      [colour, sleeve] = [skin + WAVES, shirt + WAVES];
    }
    const mid = shoulder.map((x, i) => x * 0.35 + elbow[i] * 0.65);
    m.tube([[...shoulder, 0.068, 0.070], [...mid, 0.060, 0.062]], sleeve, { round: 12 });
    m.tube([[...mid, 0.042, 0.044], [...elbow, 0.040, 0.042], [...elbow.map((x, i) => (x + hand[i]) / 2), 0.040, 0.038], [...hand, 0.026, 0.028]], colour, { round: 12 });
    m.ball([hand[0] + 0.01, hand[1], hand[2] + (pose === 'board' || (pose === 'wave' && s === 1) ? 0.06 : -0.04)], [0.032, 0.042, 0.062], colour, { round: 10, rows: 7 });
    if (pose === 'watch' && s === 1) m.ball([0.30, 0.105, 1.30], [0.018, 0.030, 0.030], BLACK, { round: 10, rows: 7 });
  }
  m.tube([[0, 0, 0.88, 0.150, 0.110], [0, 0, 0.92, 0.176, 0.124], [0, 0, 0.975, 0.172, 0.120]], legs, { round: 20, smooth: 2 }); // hips
  m.tube([[0, 0, 0.985, 0.164, 0.110], [0.005, 0, 1.04, 0.158, 0.108], [0.01, 0, 1.22, 0.172, 0.118], [0, 0, 1.36, 0.190, 0.112], [-0.01, 0, 1.44, 0.165, 0.090], [-0.01, 0, 1.49, 0.080, 0.065]], shirt, { round: 20 });
  m.tube([[0, 0, 0.965, 0.174, 0.121], [0, 0, 0.995, 0.170, 0.117]], BLACK, { round: 20, smooth: 1, caps: false }); // belt
  m.tube([[-0.005, 0, 1.47, 0.054, 0.056], [0.015, 0, 1.58, 0.052, 0.055]], skin, { round: 12 });
  m.ball([0.025, 0, 1.665], [0.098, 0.077, 0.118], skin, { round: 18, rows: 13 });
  m.ball([0.122, 0, 1.650], [0.020, 0.015, 0.024], skin, { round: 8, rows: 7 });
  for (const s of [-1, 1]) m.ball([0.02, s * 0.078, 1.66], [0.022, 0.010, 0.030], skin, { round: 8, rows: 7 });
  m.ball([-0.004, 0, 1.700], [0.103, 0.085, 0.108], hair, { round: 18, rows: 13 });
  if (cap !== undefined) {
    m.ball([0.012, 0, 1.722], [0.110, 0.092, 0.090], cap, { round: 18, rows: 13 });
    m.ball([0.130, 0, 1.728], [0.075, 0.068, 0.009], cap, { round: 14, rows: 7 });
  }
  // Pass on a cord round the neck.
  flat(m, [[0.136, -0.035, 1.10], [0.136, 0.035, 1.10], [0.136, 0.035, 1.20], [0.136, -0.035, 1.20]], WHITE);
  return m;
}

// The lap board, held up overhead: a white panel in a black frame, seen from the front.
const BOARD_AT = { x: 0.20, z: 2.17, half: 0.42, tall: 0.34 };
function lapBoard() {
  const m = new Mesh();
  const { x, z, half, tall } = BOARD_AT;
  box(m, [x, 0, z], [0.018, half + 0.03, tall + 0.03], BLACK);
  const first = m.data.length / FLOATS;
  // Seen from in front, the person's right is on the left.
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) m.data.push(x + 0.021, half - u * 2 * half, z - tall + v * 2 * tall, 1, 0, 0, BOARD + u, v);
  m.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  return m;
}

function tent(team) {
  const m = new Mesh();
  const half = 1.55;
  const eaves = 2.15;
  const top = 3.0;
  for (const x of [-1, 1]) for (const y of [-1, 1]) m.tube([[x * 1.48, y * 1.48, 0, 0.022, 0.022], [x * 1.48, y * 1.48, 2.2, 0.022, 0.022]], METAL, { round: 8, smooth: 1, side: [1, 0, 0] });
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
  corners.forEach(([x, y], i) => {
    const [x2, y2] = corners[(i + 1) % 4];
    // Each side of the roof sags a little between its poles.
    const rows = 5;
    for (let r = 0; r < rows; r += 1) {
      const level = (k) => [1 - k, eaves + (top - eaves) * k ** 1.25];
      const [a, za] = level(r / rows);
      const [b, zb] = level((r + 1) / rows);
      flat(m, [[x * a, y * a, za], [x2 * a, y2 * a, za], [x2 * b, y2 * b, zb], [x * b, y * b, zb]], i % 2 ? WHITE : team);
    }
    flat(m, [[x * 1.005, y * 1.005, eaves - 0.24], [x2 * 1.005, y2 * 1.005, eaves - 0.24], [x2, y2, eaves + 0.01], [x, y, eaves + 0.01]], team);
  });
  flat(m, [[-1.5, -1.5, 0.012], [1.5, -1.5, 0.012], [1.5, 1.5, 0.012], [-1.5, 1.5, 0.012]], PLASTIC);
  // Work bench with a tool chest, a rack of spare wheels and a cool box.
  box(m, [-0.3, -0.7, 0.86], [0.85, 0.32, 0.025], METAL);
  for (const x of [-1.1, 0.5]) for (const y of [-0.98, -0.42]) box(m, [x, y, 0.42], [0.022, 0.022, 0.42], METAL);
  box(m, [-0.75, -0.7, 1.03], [0.28, 0.18, 0.15], team);
  for (const z of [0.98, 1.08]) box(m, [-0.75, -0.515, z], [0.24, 0.008, 0.035], METAL);
  box(m, [0.15, -0.72, 0.98], [0.16, 0.14, 0.10], PLASTIC);
  box(m, [1.05, 0.9, 0.20], [0.30, 0.20, 0.18], WHITE);
  box(m, [1.05, 0.9, 0.40], [0.31, 0.21, 0.025], team);
  for (let i = 0; i < 4; i += 1) {
    const at = [-1.05 + i * 0.05, 0.55 + i * 0.16, 0.34];
    m.turned(at, [[0.285, -0.011], [0.335, 0], [0.285, 0.011]], BLACK, 28);
    for (const s of [-1, 1]) m.turned(at, i % 2 ? [[0.23, s * 0.010], [0.30, s * 0.010]] : [[0.01, s * 0.022], [0.30, s * 0.010]], i % 2 ? BLACK : PLASTIC, 28);
  }
  return m;
}

function bench(team) {
  const m = new Mesh();
  box(m, [0, 0, 0.44], [0.90, 0.17, 0.022], METAL);
  for (const x of [-0.75, 0.75]) for (const y of [-0.13, 0.13]) box(m, [x, y, 0.21], [0.022, 0.022, 0.21], PLASTIC);
  m.tube([[-0.78, 0, 0.60, 0.13, 0.13], [-0.30, 0, 0.60, 0.13, 0.13]], team, { round: 16, smooth: 2, side: [0, 1, 0] }); // kit bag
  m.tube([[-0.68, 0, 0.735, 0.025, 0.006], [-0.54, 0, 0.80, 0.025, 0.006], [-0.40, 0, 0.735, 0.025, 0.006]], BLACK, { round: 6 });
  for (const [x, y] of [[0.25, 0.02], [0.36, -0.05], [0.47, 0.04]]) {
    m.tube([[x, y, 0.475, 0.036, 0.036], [x, y, 0.62, 0.036, 0.036], [x, y, 0.655, 0.022, 0.022]], BOTTLE, { round: 12, smooth: 2, side: [1, 0, 0] });
    m.ball([x, y, 0.685], [0.024, 0.024, 0.020], BLACK, { round: 8, rows: 5 });
  }
  flat(m, [[0.60, -0.19, 0.468], [0.85, -0.19, 0.468], [0.85, 0.16, 0.468], [0.60, 0.16, 0.468]], WHITE); // towel
  flat(m, [[0.60, -0.19, 0.20], [0.85, -0.19, 0.20], [0.85, -0.185, 0.468], [0.60, -0.185, 0.468]], WHITE);
  return m;
}

// The bar a parked bike leans on.
function stand() {
  const m = new Mesh();
  for (const x of [-0.30, 0.30]) m.tube([[x, 0.22, 0, 0.016, 0.016], [x, 0.10, 0.74, 0.016, 0.016]], METAL, { round: 8, smooth: 1, side: [1, 0, 0] });
  m.tube([[-0.36, 0.10, 0.74, 0.016, 0.016], [0.36, 0.10, 0.74, 0.016, 0.016]], METAL, { round: 8, smooth: 1 });
  return m;
}

// Everything but the bikes in one mesh, the parked bikes, and the shadows on the floor as { x, y, along: [x, y],
// across: [x, y] }, each half an ellipse's size.
export function layOut(sun) {
  const scene = new Mesh();
  const bikes = [];
  const shadows = [];
  const fall = [-sun.x / sun.z, -sun.y / sun.z]; // a shadow's reach for each metre of height
  const long = Math.hypot(...fall);
  const cast = (x, y, tall, wide) => {
    const reach = (long * tall) / 2;
    shadows.push({ x: x + (fall[0] * tall) / 2, y: y + (fall[1] * tall) / 2, along: [(fall[0] / long) * (reach + wide), (fall[1] / long) * (reach + wide)], across: [(-fall[1] / long) * wide, (fall[0] / long) * wide] });
  };
  let n = 0;
  for (const item of infieldItems(0)) {
    const { x, y, kind } = item;
    const team = Math.max(0, COLOURS.indexOf(item.colour));
    n += 1;
    if (kind === 'coach') {
      const board = item.board !== undefined;
      // The board faces the riders coming down the straight; everyone else looks at the nearest straight.
      const heading = board ? Math.PI - 0.42 : Math.sign(y) * (Math.PI / 2 + 0.5 * Math.sin(n * 7));
      const look = { shirt: team, legs: 6 + (n % 3), skin: 9 + ((n * 3) % 4), hair: 13 + (n % 3), cap: n % 3 ? team : undefined };
      put(scene, person({ ...look, pose: board ? 'board' : item.wave ? 'wave' : n % 2 ? 'watch' : 'hips' }), x, y, heading);
      if (board) put(scene, lapBoard(), x, y, heading);
      cast(x, y, 1.8, 0.24);
    } else if (kind === 'tent') {
      put(scene, tent(team), x, y, 0);
      cast(x, y, 2.3, 1.9);
    } else if (kind === 'bench') {
      put(scene, bench(team), x, y, 0.15);
      cast(x, y, 0.5, 0.55);
    } else {
      const heading = Math.abs(y) > 15 ? 0.75 : 0.4 + n;
      put(scene, stand(), x, y, heading);
      bikes.push({ x, y, colour: item.colour === '#20252e' ? ['#e4572e', '#e8ecf2', '#3b8ea5', '#f0b429'][n % 4] : item.colour, number: n, model: placeRider([x, y, FLOOR], [Math.cos(heading), Math.sin(heading), 0], -0.07) });
      cast(x + Math.cos(heading) * 0.3, y + Math.sin(heading) * 0.3, 0.7, 0.3);
      cast(x - Math.cos(heading) * 0.3, y - Math.sin(heading) * 0.3, 0.7, 0.3);
    }
  }
  return { scene, bikes, shadows };
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aPart;
uniform mat4 uView;
uniform float uTime;
uniform vec3 uPalette[${COLOURS.length}];
out vec3 vPos, vNormal, vColour;
out vec3 vPart; // number, along, 1 on the lap board's face
void main() {
  vec3 p = aPos;
  int n = int(aPart.x + 0.5);
  bool face = n >= ${BOARD} && n < ${WAVES};
  if (n >= ${WAVES}) {
    n -= ${WAVES};
    float up = max(0.0, p.z - ${(FLOOR + 1.42).toFixed(2)});
    p.x += sin(uTime * 5.5 + floor(p.y / 10.0)) * up * 0.55;
  }
  vPos = p; vNormal = aNormal;
  vPart = face ? vec3(aPart.x - ${BOARD.toFixed(1)}, aPart.y, 1.0) : vec3(float(n), aPart.y, 0.0);
  vColour = face ? vec3(1.0) : uPalette[n];
  gl_Position = uView * vec4(p, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vPos, vNormal, vColour, vPart;
uniform vec3 uEye, uSun;
uniform float uNight;
uniform sampler2D uNoise, uLaps;
out vec4 colour;
${LIGHTS}
#define BOUNCE (vec3(0.30, 0.32, 0.34) * mix(0.75, 0.25, uNight)) // off the concrete
void main() {
  vec3 V = normalize(uEye - vPos), N = normalize(vNormal);
  bool back = dot(N, V) < 0.0;
  if (back) N = -N;
  vec3 base = vColour;
  if (vPart.z > 0.5) base = pow(texture(uLaps, vec2(vPart.x, 1.0 - vPart.y)).rgb, vec3(2.2));
  float height = vPos.z - ${FLOOR.toFixed(2)};
  vec3 folds = texture(uNoise, vPos.xz * vec2(1.3, 1.9) + vPos.y * 0.8).rgb - 0.5;
  if (vPart.z < 0.5 && vPart.x < 8.5) N = normalize(N + folds * 0.45);
  float lit = clamp((dot(N, uSun) + 0.12) / 1.12, 0.0, 1.0);
  // Canvas glows a little when the sun is on its other side.
  if (back && height > 1.9) lit = max(lit, 0.28 * max(dot(-N, uSun), 0.0));
  float ground = mix(0.60, 1.0, smoothstep(0.0, 0.5, height));
  vec3 c = base * (SUNLIGHT * lit + mix(BOUNCE, SKYLIGHT, N.z * 0.5 + 0.5) * ground);
  vec3 R = reflect(-V, N);
  bool shiny = vPart.x > 15.5 && vPart.z < 0.5;
  c += SUNLIGHT * pow(max(dot(R, uSun), 0.0), shiny ? 40.0 : 12.0) * (shiny ? 0.30 : 0.05);
  c = mix(c, HAZE, 1.0 - exp(-length(uEye - vPos) * 0.0016));
  c *= 1.0 - 0.3 * uNight; // the floodlights are aimed at the track
  if (back && height > 1.9) c += base * vec3(1.0, 0.72, 0.42) * 0.9 * uNight; // a lamp in each tent
  if (vPart.z > 0.5) c = mix(c, base * 0.95, uNight); // the lap board lights up
  c += mix(CYAN, PINK, smoothstep(-0.4, 0.4, N.x)) * pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.30 * uNight;
  c = c / (1.0 + max(c - 0.75, 0.0));
  colour = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

export function createInfield(gl, { compile, sun, noiseUnit, lapsUnit }) {
  const program = compile(VERTEX, FRAGMENT);
  if (!program) return null;
  const uniform = Object.fromEntries(['uView', 'uEye', 'uSun', 'uTime', 'uNight', 'uPalette', 'uNoise', 'uLaps'].map((n) => [n, gl.getUniformLocation(program, n)]));
  const { scene, bikes, shadows } = layOut(sun);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(scene.data), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(scene.index), gl.STATIC_DRAW);
  [[3, 0], [3, 12], [2, 24]].forEach(([size, at], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS * 4, at);
  });
  gl.bindVertexArray(null);
  gl.useProgram(program);
  gl.uniform3fv(uniform.uPalette, COLOURS.flatMap((hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)));
  gl.uniform1i(uniform.uNoise, noiseUnit);
  gl.uniform1i(uniform.uLaps, lapsUnit);
  gl.uniform3f(uniform.uSun, sun.x, sun.y, sun.z);

  const card = Object.assign(document.createElement('canvas'), { width: 256, height: 208 });
  const texture = gl.createTexture();
  let shown = null;
  const write = (laps) => {
    shown = laps;
    const g = card.getContext('2d');
    g.fillStyle = '#fdfdfb';
    g.fillRect(0, 0, 256, 208);
    g.fillStyle = '#0c0d10';
    g.font = '900 190px Inter, Roboto, system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(laps), 128, 114, 236);
    gl.activeTexture(gl.TEXTURE0 + lapsUnit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, card);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  const draw = (view, eye, laps, night) => {
    if (laps !== shown) write(laps);
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniform.uView, false, view);
    gl.uniform3f(uniform.uEye, eye.x, eye.y, eye.z);
    gl.uniform1f(uniform.uNight, night ? 1 : 0);
    gl.uniform1f(uniform.uTime, (performance.now() / 1000) % 1000);
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, scene.index.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  };
  return { draw, bikes, shadows };
}
