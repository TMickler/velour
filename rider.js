// The other riders on their track bikes: a 3D model shaped here in code and drawn by the graphics chip.
// surface.js owns the canvas; view3d.js says where each rider is.
//
// The model is in metres: x forward, y to the rider's right, z up, with the tyres on the boards and the pedals
// turning about x = 0. The body, bike and wheels are one mesh. The legs are made once for each step of a pedal
// stroke, and each rider is drawn with the step that is nearest.
import { LIGHTS } from './night.js?v=40';
export const FLOATS = 8; // position, normal, material, place along the part
const STEPS = 36; // to a turn of the pedals
const BB = [0, 0, 0.285]; // the middle of the cranks
const REAR = [-0.39, 0, 0.335];
const FRONT = [0.585, 0, 0.335];
const CRANK = 0.165;
const LIMB = 0.425; // hip to knee, and knee to ankle
const M = { skin: 0, suit: 1, leg: 2, helmet: 3, frame: 4, rubber: 5, disc: 6, spokes: 7, shoe: 8, metal: 9, black: 10, hair: 11, sleeve: 12 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Mesh {
  constructor() {
    this.data = [];
    this.index = [];
  }

  // A sheet of points, `wide` in each row, wrapped round if `middle` is given (then normals point away from it).
  sheet(rows, wide, material, along, outward) {
    const first = this.data.length / FLOATS;
    const tall = rows.length;
    for (let i = 0; i < tall; i += 1) {
      for (let j = 0; j < wide; j += 1) {
        const a = rows[Math.max(0, i - 1)][j];
        const b = rows[Math.min(tall - 1, i + 1)][j];
        const c = rows[i][(j + wide - 1) % wide];
        const d = rows[i][(j + 1) % wide];
        let n = cross(sub(b, a), sub(d, c));
        const away = outward(i, j);
        if (Math.hypot(...n) < 1e-9) n = away;
        n = unit(n);
        if (dot(n, away) < 0) n = [-n[0], -n[1], -n[2]];
        this.data.push(...rows[i][j], ...n, material, along(i));
        if (i < tall - 1) {
          const p = first + i * wide + j;
          const q = first + i * wide + ((j + 1) % wide);
          this.index.push(p, q, p + wide, q, q + wide, p + wide);
        }
      }
    }
  }

  // A tube through `stations` [x, y, z, half width, half height], smoothed, and rounded off at both ends.
  tube(stations, material, { round = 12, smooth = 4, side = [0, 1, 0], caps = true } = {}) {
    const list = [];
    const n = stations.length;
    for (let i = 0; i < n - 1; i += 1) {
      const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((k) => stations[Math.min(n - 1, Math.max(0, k))]);
      for (let k = 0; k < smooth; k += 1) {
        const t = k / smooth;
        list.push(b.map((_, m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t * t * t)));
      }
    }
    list.push(stations[n - 1]);
    const last = list.length - 1;
    const rings = list.map((p, i) => {
      const t = unit(sub(list[Math.min(last, i + 1)], list[Math.max(0, i - 1)]));
      const s = unit(sub(side, t.map((x) => x * dot(side, t))));
      const u = cross(t, s);
      return { p, t, s, u, w: Math.max(0.001, p[3]), h: Math.max(0.001, p[4]), k: i / last };
    });
    if (caps) {
      const bulge = (r, way) => [0.55, 0.88].map((a) => ({ ...r, p: r.p.map((x, m) => (m < 3 ? x + way * r.t[m] * Math.min(r.w, r.h) * a : x)), w: r.w * Math.sqrt(1 - a * a), h: r.h * Math.sqrt(1 - a * a) }));
      const tip = (r, way) => ({ ...r, p: r.p.map((x, m) => (m < 3 ? x + way * r.t[m] * Math.min(r.w, r.h) : x)), w: 0.0005, h: 0.0005, end: way });
      rings.unshift(tip(rings[0], -1), ...bulge(rings[0], -1).reverse());
      const z = rings[rings.length - 1];
      rings.push(...bulge(z, 1), tip(z, 1));
    }
    const at = (r, j) => {
      const a = (2 * Math.PI * j) / round;
      return [0, 1, 2].map((m) => r.p[m] + r.s[m] * Math.cos(a) * r.w + r.u[m] * Math.sin(a) * r.h);
    };
    const rows = rings.map((r) => Array.from({ length: round }, (_, j) => at(r, j)));
    this.sheet(rows, round, material, (i) => rings[i].k, (i, j) => (rings[i].end ? rings[i].t.map((x) => x * rings[i].end) : sub(rows[i][j], rings[i].p)));
  }

  ball(at, size, material, { round = 14, rows = 9, pitch = 0 } = {}) {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    const spin = ([x, y, z]) => [at[0] + x * c - z * s, at[1] + y, at[2] + x * s + z * c];
    const list = Array.from({ length: rows }, (_, i) => {
      const b = Math.PI * (i / (rows - 1) - 0.5);
      return Array.from({ length: round }, (__, j) => {
        const a = (2 * Math.PI * j) / round;
        return spin([size[0] * Math.max(0.001, Math.cos(b)) * Math.cos(a), size[1] * Math.max(0.001, Math.cos(b)) * Math.sin(a), size[2] * Math.sin(b)]);
      });
    });
    this.sheet(list, round, material, (i) => i / (rows - 1), (i, j) => sub(list[i][j], at));
  }

  // Something turned on a wheel's axle. `profile`: [radius, y] from the inside out.
  turned(at, profile, material, round = 40) {
    const rows = profile.map(([r, y]) => Array.from({ length: round }, (_, j) => {
      const a = (2 * Math.PI * j) / round;
      return [at[0] + r * Math.cos(a), at[1] + y, at[2] + r * Math.sin(a)];
    }));
    this.sheet(rows, round, material, (i) => profile[i][0], (i, j) => {
      const [r, y] = profile[i];
      const p = sub(rows[i][j], at);
      const k = (r - 0.31) * 40; // a tyre faces outwards at its crown and sideways at its walls
      return [p[0] * Math.max(0, k), y >= 0 ? 0.05 : -0.05, p[2] * Math.max(0, k)];
    });
  }
}

function body(m) {
  // Back, from the saddle to the neck, bent low over the bars.
  m.tube([
    [-0.285, 0, 0.985, 0.085, 0.070], [-0.225, 0, 1.020, 0.155, 0.118], [-0.12, 0, 1.095, 0.158, 0.118], [0.00, 0, 1.172, 0.143, 0.106],
    [0.12, 0, 1.235, 0.156, 0.110], [0.22, 0, 1.275, 0.178, 0.105], [0.295, 0, 1.298, 0.176, 0.086], [0.355, 0, 1.318, 0.105, 0.070], [0.40, 0, 1.335, 0.062, 0.060],
  ], M.suit, { round: 26, smooth: 4 });
  m.tube([[0.37, 0, 1.32, 0.056, 0.056], [0.48, 0, 1.375, 0.055, 0.060]], M.skin, { smooth: 3 });
  m.ball([0.535, 0, 1.385], [0.098, 0.074, 0.110], M.skin, { pitch: 0.2 });
  m.ball([0.455, 0, 1.385], [0.045, 0.062, 0.050], M.hair);
  // Helmet: smooth, with a short tail.
  m.tube([
    [0.345, 0, 1.448, 0.030, 0.020], [0.385, 0, 1.452, 0.066, 0.046], [0.44, 0, 1.455, 0.093, 0.076], [0.51, 0, 1.452, 0.104, 0.096],
    [0.58, 0, 1.440, 0.098, 0.095], [0.635, 0, 1.422, 0.074, 0.070],
  ], M.helmet, { round: 24, smooth: 4 });
  m.ball([0.602, 0, 1.392], [0.050, 0.078, 0.034], M.black, { pitch: -0.2 }); // visor

  for (const s of [-1, 1]) {
    m.ball([-0.215, s * 0.078, 0.985], [0.105, 0.088, 0.110], M.leg, { pitch: 0.4 });
    // Arms: suit to just above the elbow, bare forearm, glove on the drops.
    m.tube([[0.265, s * 0.150, 1.270, 0.060, 0.062], [0.290, s * 0.200, 1.190, 0.053, 0.055], [0.325, s * 0.228, 1.095, 0.045, 0.047], [0.338, s * 0.234, 1.055, 0.042, 0.043]], M.sleeve, { side: [1, 0, 0] });
    m.tube([[0.335, s * 0.233, 1.065, 0.039, 0.040], [0.352, s * 0.236, 1.000, 0.040, 0.041], [0.395, s * 0.230, 0.935, 0.041, 0.040], [0.460, s * 0.214, 0.850, 0.032, 0.030], [0.505, s * 0.203, 0.795, 0.027, 0.025]], M.skin, { side: [0, 1, 0] });
    m.tube([[0.490, s * 0.205, 0.812, 0.030, 0.029], [0.530, s * 0.199, 0.768, 0.036, 0.031], [0.565, s * 0.193, 0.735, 0.040, 0.034], [0.578, s * 0.190, 0.700, 0.036, 0.033]], M.black, { smooth: 3 });
  }
}

function crank(m, s, pedal) {
  m.tube([[BB[0], s * 0.062, BB[2], 0.009, 0.017], [pedal[0], s * 0.066, pedal[2], 0.007, 0.012]], M.black, { round: 8, smooth: 1 });
  m.tube([[pedal[0], s * 0.066, pedal[2], 0.007, 0.007], [pedal[0], s * 0.128, pedal[2], 0.022, 0.008]], M.metal, { round: 8, smooth: 1, side: [1, 0, 0] });
}

// With `ridden` false, just the bike, its cranks level.
function bodyAndBike(ridden) {
  const m = new Mesh();
  if (ridden) body(m);
  for (const s of [-1, 1]) {
    // Bars, fork and stays.
    m.tube([[0.50, 0, 0.805, 0.015, 0.015], [0.505, s * 0.12, 0.805, 0.015, 0.012], [0.525, s * 0.178, 0.800, 0.014, 0.013], [0.572, s * 0.190, 0.768, 0.013, 0.013], [0.585, s * 0.191, 0.715, 0.014, 0.014], [0.552, s * 0.192, 0.665, 0.015, 0.015], [0.470, s * 0.193, 0.650, 0.015, 0.015]], M.black, { round: 10, side: [1, 0, 0.3], smooth: 3 });
    m.tube([[0.430, s * 0.014, 0.600, 0.012, 0.022], [0.450, s * 0.034, 0.545, 0.010, 0.026], [0.500, s * 0.040, 0.455, 0.008, 0.022], [0.585, s * 0.040, 0.335, 0.007, 0.013]], M.frame, { round: 10, smooth: 3 });
    m.tube([[-0.02, s * 0.026, 0.290, 0.008, 0.017], [-0.18, s * 0.036, 0.306, 0.007, 0.015], [-0.39, s * 0.048, 0.335, 0.006, 0.014]], M.frame, { round: 8, smooth: 2 });
    m.tube([[-0.112, s * 0.010, 0.655, 0.006, 0.013], [-0.24, s * 0.036, 0.510, 0.006, 0.014], [-0.39, s * 0.048, 0.335, 0.006, 0.012]], M.frame, { round: 8, smooth: 2 });
    for (const [x, z, r] of [[-0.39, 0.335, 0.012], [0.585, 0.335, 0.010]]) m.tube([[x, s * 0.03, z, r, r], [x, s * 0.062, z, r, r]], M.metal, { round: 8, smooth: 1, side: [1, 0, 0] });
  }
  if (!ridden) for (const s of [-1, 1]) crank(m, s, [BB[0] + s * CRANK, s * 0.108, BB[2]]);
  m.tube([[0.40, 0, 0.795, 0.022, 0.026], [0.50, 0, 0.805, 0.024, 0.020]], M.black, { smooth: 2 }); // stem
  m.tube([[0.404, 0, 0.785, 0.019, 0.030], [0.432, 0, 0.590, 0.021, 0.036]], M.frame, { smooth: 2 });
  m.tube([[0.00, 0, 0.300, 0.024, 0.036], [0.21, 0, 0.445, 0.019, 0.038], [0.418, 0, 0.625, 0.017, 0.036]], M.frame, { smooth: 2 });
  m.tube([[-0.135, 0, 0.768, 0.014, 0.022], [0.40, 0, 0.755, 0.015, 0.023]], M.frame, { smooth: 2 });
  m.tube([[0.00, 0, 0.285, 0.024, 0.030], [-0.075, 0, 0.520, 0.014, 0.036], [-0.142, 0, 0.785, 0.013, 0.028]], M.frame, { smooth: 2 });
  m.tube([[-0.142, 0, 0.785, 0.010, 0.022], [-0.185, 0, 0.918, 0.010, 0.020]], M.black, { smooth: 1 });
  m.tube([[-0.325, 0, 0.938, 0.066, 0.016], [-0.26, 0, 0.940, 0.070, 0.020], [-0.17, 0, 0.934, 0.038, 0.018], [-0.055, 0, 0.932, 0.018, 0.015]], M.black, { smooth: 3 });
  m.tube([[0, -0.052, 0.285, 0.020, 0.020], [0, 0.052, 0.285, 0.020, 0.020]], M.metal, { round: 10, smooth: 1, side: [1, 0, 0] });

  // Wheels: a disc at the back, five spokes and a deep rim at the front.
  const tyre = [[0.311, -0.0100], [0.322, -0.0118], [0.331, -0.0080], [0.335, 0], [0.331, 0.0080], [0.322, 0.0118], [0.311, 0.0100]];
  for (const at of [REAR, FRONT]) m.turned(at, tyre, M.rubber, 48);
  for (const s of [-1, 1]) {
    m.turned(REAR, [[0.005, s * 0.030], [0.05, s * 0.027], [0.20, s * 0.016], [0.312, s * 0.0105]], M.disc, 48);
    m.turned(FRONT, [[0.232, s * 0.0015], [0.250, s * 0.0110], [0.312, s * 0.0105]], M.disc, 48);
    m.turned(FRONT, [[0.004, s * 0.026], [0.030, s * 0.022], [0.034, s * 0.004]], M.disc, 20);
    m.turned(FRONT, [[0.030, s * 0.0045], [0.240, s * 0.0035]], M.spokes, 40);
  }
  // Chain, chainring and sprocket, on the right.
  m.turned([0, 0.046, 0.285], [[0.060, 0.003], [0.092, 0.003], [0.098, 0], [0.092, -0.003]], M.metal, 32);
  m.turned([-0.39, 0.046, 0.335], [[0.012, 0.003], [0.030, 0.003], [0.031, -0.003]], M.metal, 16);
  for (const [a, b] of [[0.382, 0.366], [0.188, 0.305]]) m.tube([[0, 0.046, a, 0.0035, 0.005], [-0.39, 0.046, b, 0.0035, 0.005]], M.metal, { round: 5, smooth: 1 });
  return m;
}

// Knee position for a hip and ankle: the two bones meet in front of the line between them.
export function kneeAt(hip, ankle) {
  const dx = ankle[0] - hip[0];
  const dz = ankle[2] - hip[2];
  const far = Math.min(Math.hypot(dx, dz), 2 * LIMB - 0.002);
  const out = Math.sqrt(LIMB * LIMB - (far * far) / 4);
  const l = Math.hypot(dx, dz);
  return [(hip[0] + ankle[0]) / 2 - (dz / l) * out, (hip[1] + ankle[1]) / 2, (hip[2] + ankle[2]) / 2 + (dx / l) * out];
}

// Legs, shoes and cranks with the pedals `turn` (0 to 1) of the way round.
export function legs(turn) {
  const m = new Mesh();
  for (const s of [-1, 1]) {
    const a = -2 * Math.PI * turn + (s > 0 ? 0 : Math.PI); // forwards over the top
    const pedal = [BB[0] + CRANK * Math.cos(a), s * 0.108, BB[2] + CRANK * Math.sin(a)];
    const pitch = 0.30 + 0.17 * Math.sin(a - 0.6); // toes down, least so when pushing
    const heel = [-Math.cos(pitch), 0, Math.sin(pitch)];
    const lift = [Math.sin(pitch), 0, Math.cos(pitch)];
    const foot = (back, up, y = pedal[1]) => [pedal[0] + heel[0] * back + lift[0] * up, y, pedal[2] + heel[2] * back + lift[2] * up];
    const hip = [-0.185, s * 0.088, 0.985];
    const ankle = foot(0.125, 0.108, s * 0.102);
    const knee = kneeAt(hip, ankle);
    knee[1] = s * 0.092;
    const mix = (p, q, k, forward = 0) => [0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * k + (i === 0 ? forward : 0));
    m.tube([
      [...hip, 0.080, 0.092], [...mix(hip, knee, 0.25), 0.080, 0.090], [...mix(hip, knee, 0.55), 0.069, 0.077], [...mix(hip, knee, 0.85), 0.053, 0.058],
      [...knee, 0.050, 0.054], [...mix(knee, ankle, 0.14, -0.008), 0.049, 0.053], [...mix(knee, ankle, 0.30, -0.020), 0.054, 0.060],
      [...mix(knee, ankle, 0.55, -0.014), 0.044, 0.047], [...mix(knee, ankle, 0.82), 0.031, 0.034], [...ankle, 0.031, 0.036],
    ], M.leg, { round: 14, smooth: 3 });
    m.tube([
      [...foot(0.170, 0.050), 0.026, 0.034], [...foot(0.125, 0.055), 0.032, 0.046], [...foot(0.060, 0.043), 0.037, 0.036],
      [...foot(-0.005, 0.030), 0.044, 0.026], [...foot(-0.065, 0.024), 0.036, 0.018],
    ], M.shoe, { round: 12, smooth: 3 });
    crank(m, s, pedal);
  }
  return m;
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aPart;
layout(location=3) in vec3 aNextPos; // the legs a little further round
layout(location=4) in vec3 aNextNormal;
uniform mat4 uView, uModel;
uniform float uMix, uRock;
out vec3 vLocal, vWorld, vNormal, vFlat;
out vec2 vPart;
void main() {
  vec3 at = mix(aPos, aNextPos, uMix), normal = mix(aNormal, aNextNormal, uMix);
  vLocal = at; vFlat = normal;
  // The bike rocks underneath; shoulders and head stay almost still above it.
  at.y += at.z * tan(uRock) * 0.75 * smoothstep(0.78, 1.25, at.z);
  vec4 world = uModel * vec4(at, 1.0);
  vWorld = world.xyz; vPart = aPart;
  vNormal = mat3(uModel) * normal;
  gl_Position = uView * world;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vLocal, vWorld, vNormal, vFlat;
in vec2 vPart;
uniform mat4 uModel;
uniform vec3 uEye, uSun, uColour, uSkin;
uniform float uSpin, uNumber, uRidden, uNight;
uniform sampler2D uNoise, uPrint;
out vec4 colour;
${LIGHTS}
#define BOUNCE (vec3(0.62, 0.42, 0.22) * mix(0.62, 0.30, uNight)) // light coming back up off the timber

vec3 sky(vec3 r) { return mix(mix(vec3(0.62, 0.76, 0.92), DUSK_LOW, uNight), mix(vec3(0.10, 0.27, 0.62), DUSK_HIGH, uNight), pow(clamp(r.z, 0.0, 1.0), 0.6)); }
float edge(float at, float x) { float w = max(fwidth(x), 1e-5); return clamp((x - at) / w + 0.5, 0.0, 1.0); }

void main() {
  int part = int(vPart.x + 0.5);
  float along = vPart.y;
  vec3 p = vLocal, n = normalize(vFlat);
  vec3 dark = vec3(0.014, 0.015, 0.018);
  float luma = dot(uColour, vec3(0.3, 0.6, 0.1));
  vec3 second = luma > 0.35 ? vec3(0.030, 0.045, 0.10) : vec3(0.80); // trim that shows up against the kit
  vec3 base = dark;
  float gloss = 0.04, tight = 24.0, sheen = 0.0, wrinkle = 0.0;
  float ao = 1.0, glow = 0.0;

  if (part == ${M.skin}) { base = uSkin; gloss = 0.05; tight = 18.0; sheen = 0.15; }
  else if (part == ${M.suit}) {
    // Metres up the back from the saddle, along the spine.
    float up = dot(p.xz - vec2(-0.22, 1.02), vec2(0.905, 0.425));
    float side = abs(p.y);
    base = uColour;
    if (p.x < 0.36) {
      float chevron = up - 0.40 + side * 0.75;
      base = mix(base, second, edge(0.0, chevron) * (1.0 - edge(0.035, chevron)));
      base = mix(base, uColour * 0.30, edge(0.052, chevron));
      base = mix(base, uColour * 0.30, edge(0.35, -n.z + 0.35) * 0.9); // darker underneath
      float hem = up - 0.035 + side * 0.25; // shorts
      base = mix(base, dark, 1.0 - edge(0.0, hem));
      base = mix(base, second, (1.0 - edge(0.012, hem)) * edge(0.0, hem));
      // The race number, on the small of the back.
      vec2 at = vec2((p.y + 0.078) / 0.156, (up - 0.085) / 0.150);
      if (n.z > 0.0 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) {
        vec4 t = textureGrad(uPrint, vec2((at.x + uNumber) / 8.0, 1.0 - at.y), vec2(dFdx(at.x) / 8.0, -dFdx(at.y)), vec2(dFdy(at.x) / 8.0, -dFdy(at.y)));
        base = mix(base, pow(t.rgb / max(t.a, 0.01), vec3(2.2)), t.a);
      }
    }
    gloss = 0.035; tight = 14.0; sheen = 0.35; wrinkle = 1.0;
  } else if (part == ${M.sleeve}) {
    base = mix(uColour, second, edge(0.80, along) * (1.0 - edge(0.93, along)));
    gloss = 0.035; tight = 14.0; sheen = 0.35; wrinkle = 1.0;
  } else if (part == ${M.leg}) {
    // Shorts to above the knee, bare leg, white sock.
    base = mix(dark, uSkin, edge(0.330, along));
    base = mix(base, uColour, edge(0.300, along) * (1.0 - edge(0.332, along)));
    base = mix(base, vec3(0.78), edge(0.800, along));
    if (p.z > 0.86 && p.x < -0.09) base = dark;
    float bare = edge(0.330, along) * (1.0 - edge(0.800, along));
    gloss = mix(0.03, 0.06, bare); tight = 16.0; sheen = 0.25; wrinkle = 1.0 - bare;
  } else if (part == ${M.helmet}) {
    float band = abs(p.y);
    base = mix(vec3(0.82), uColour, 1.0 - edge(0.026, band));
    base = mix(base, dark, edge(0.040, band) * (1.0 - edge(0.052, band)) * edge(-0.60, -p.x)); // vents
    base = mix(base, dark, 1.0 - edge(1.402, p.z));
    gloss = 0.05; tight = 160.0;
  } else if (part == ${M.frame}) {
    base = mix(vec3(0.020, 0.021, 0.024), uColour, edge(0.44, p.z + p.x * 0.35));
    gloss = 0.05; tight = 140.0;
  } else if (part == ${M.rubber}) {
    base = mix(vec3(0.42, 0.27, 0.13), vec3(0.030), edge(0.319, along)); // tan walls
    glow = (1.0 - edge(0.317, along)) * 0.9;
    gloss = 0.02; tight = 10.0;
  } else if (part == ${M.disc}) {
    base = vec3(0.022, 0.023, 0.026);
    float a = atan(p.z - 0.335, p.x + 0.39);
    if (p.x < 0.0) base = mix(base, uColour * 0.8, edge(0.262, along) * (1.0 - edge(0.276, along)));
    if (p.x < 0.0) glow = edge(0.258, along) * (1.0 - edge(0.282, along));
    gloss = 0.05; tight = 60.0;
  } else if (part == ${M.spokes}) {
    float a = atan(p.z - 0.335, p.x - 0.585) + uSpin;
    float r = length(p.xz - vec2(0.585, 0.335));
    if (abs(fract(a * 5.0 / 6.2831853) - 0.5) * 6.2831853 / 5.0 * r > 0.017 + 0.10 * pow(max(0.0, r - 0.17), 1.5)) discard;
    base = vec3(0.022, 0.023, 0.026); gloss = 0.05; tight = 60.0;
    glow = 0.5 * smoothstep(0.20, 0.27, r);
  } else if (part == ${M.shoe}) { base = mix(vec3(0.80), dark, 1.0 - edge(-0.55, n.z)); gloss = 0.05; tight = 70.0; }
  else if (part == ${M.metal}) { base = vec3(0.30, 0.30, 0.31); gloss = 0.35; tight = 40.0; }
  else if (part == ${M.hair}) { base = vec3(0.020, 0.013, 0.009); }
  else { base = dark; gloss = 0.04; tight = 40.0; }

  // Shade where the body closes in on itself: between the legs, under the chest, behind the thighs.
  float inner = clamp(-n.y * sign(p.y) * 1.2, 0.0, 1.0) * smoothstep(0.22, 0.10, abs(p.y));
  if (part == ${M.leg} || part == ${M.shoe}) ao *= 1.0 - 0.62 * inner;
  ao *= mix(1.0, 0.50, uRidden * smoothstep(0.1, -0.7, n.z) * smoothstep(0.55, 1.0, p.z));
  if (part == ${M.leg}) ao *= mix(0.62, 1.0, smoothstep(1.02, 0.80, p.z + 0.18 * abs(p.y) / 0.1));
  if (part >= ${M.frame} && part <= ${M.spokes}) ao *= 0.80;
  float shaded = 1.0; // the sun, blocked by the rider's own back
  vec3 toSun = transpose(mat3(uModel)) * uSun;
  if (part != ${M.suit} && part != ${M.sleeve} && part != ${M.helmet} && p.z < 1.12 && uRidden > 0.5) {
    float t = (1.10 - p.z) / max(toSun.z, 0.15);
    vec2 q = p.xy + toSun.xy * t - vec2(-0.02, 0.0);
    q.x -= clamp(q.x, -0.24, 0.30);
    shaded = smoothstep(0.10, 0.17, length(q));
  }

  vec3 N = vNormal;
  if (wrinkle > 0.0) {
    vec3 a = texture(uNoise, p.xz * vec2(1.1, 2.6) + p.y * 0.7).rgb - 0.5;
    N += mat3(uModel) * vec3(a.r, a.g, a.b) * 0.35 * wrinkle;
  }
  N = normalize(N);
  vec3 V = normalize(uEye - vWorld);
  if (dot(N, V) < 0.0 && part == ${M.spokes}) N = -N;
  float facing = clamp(dot(N, V), 0.0, 1.0);
  float lit = clamp((dot(N, uSun) + 0.12) / 1.12, 0.0, 1.0) * shaded;
  vec3 around = mix(BOUNCE, SKYLIGHT, clamp(N.z * 0.5 + 0.5, 0.0, 1.0));
  vec3 c = base * (SUNLIGHT * lit + around * ao);
  vec3 R = reflect(-V, N);
  float f = gloss + (tight > 50.0 ? 0.55 : 0.10) * pow(1.0 - facing, 5.0);
  vec3 seen = R.z > 0.0 ? sky(R) : vec3(0.40, 0.27, 0.14);
  c = mix(c, seen * ao, f * (tight > 30.0 ? 1.0 : 0.5));
  c += SUNLIGHT * pow(max(dot(R, uSun), 0.0), tight) * (gloss * 6.0) * shaded * (tight > 50.0 ? 2.2 : 0.5);
  c += base * sheen * pow(1.0 - facing, 3.0) * around;
  c = mix(c, HAZE, 1.0 - exp(-length(uEye - vWorld) * 0.0016));
  if (uNight > 0.5) {
    // Neon: light from the fence catching their edges, and glowing rims in their own colour.
    vec3 kit = uColour / max(max(uColour.r, uColour.g), max(uColour.b, 0.01));
    vec3 edge_ = mix(CYAN, PINK, smoothstep(-0.5, 0.5, dot(N, normalize(mat3(uModel) * vec3(0.0, 1.0, 0.0)))));
    c += edge_ * pow(1.0 - facing, 3.0) * 0.55 * ao;
    c += kit * glow * uRidden * 1.6;
  }
  c = c / (1.0 + max(c - 0.75, 0.0));
  colour = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

// Race numbers 1 to 8 on one strip, black on white with a line of lettering underneath.
function numbers() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 128 });
  const g = canvas.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 8; i += 1) {
    g.fillStyle = '#f4f4f1';
    g.beginPath();
    g.roundRect(i * 128 + 8, 6, 112, 116, 10);
    g.fill();
    g.fillStyle = '#111';
    g.font = '900 88px Inter, Roboto, system-ui, sans-serif';
    g.fillText(String(i + 1), i * 128 + 64, 58);
    g.font = '800 16px Inter, Roboto, system-ui, sans-serif';
    g.fillText('VELOUR', i * 128 + 64, 109);
  }
  return canvas;
}

const SKINS = [[0.52, 0.29, 0.19], [0.30, 0.150, 0.085], [0.62, 0.38, 0.27], [0.13, 0.062, 0.038], [0.44, 0.235, 0.145]];
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

// The model matrix for a rider at `at`, heading along `ahead`, tipped `roll` radians to the left.
export function placeRider(at, ahead, roll) {
  const f = unit(ahead);
  const flat = unit([-f[1], f[0], 0]);
  const top = cross(f, flat);
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  const right = [0, 1, 2].map((i) => flat[i] * c + top[i] * s);
  const up = [0, 1, 2].map((i) => top[i] * c - flat[i] * s);
  return new Float32Array([...f, 0, ...right, 0, ...up, 0, ...at, 1]);
}

// Build everything on `gl`. `compile` makes a program; `noiseUnit` and `printUnit` are texture units.
export function createRiders(gl, { compile, upload, sun, noiseUnit, printUnit }) {
  const program = compile(VERTEX, FRAGMENT);
  if (!program) return null;
  const uniform = Object.fromEntries(['uView', 'uModel', 'uEye', 'uSun', 'uColour', 'uSkin', 'uMix', 'uRock', 'uSpin', 'uNumber', 'uRidden', 'uNight', 'uNoise', 'uPrint'].map((n) => [n, gl.getUniformLocation(program, n)]));
  const store = (data, index, next = 0) => { // `next`: how many bytes on the following pose is, if it moves
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
    [[3, 0], [3, 12], [2, 24], ...(next ? [[3, next], [3, next + 12]] : [])].forEach(([size, at], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS * 4, at);
    });
    return { vao, count: index.length };
  };
  const whole = bodyAndBike(true);
  const still = store(whole.data, whole.index);
  const bare = bodyAndBike(false);
  const parked = store(bare.data, bare.index);
  const steps = Array.from({ length: STEPS + 1 }, (_, i) => legs(i / STEPS)); // the last is the first again
  const each = steps[0].index.length;
  const size = steps[0].data.length / FLOATS;
  const all = new Float32Array(steps.length * steps[0].data.length);
  steps.forEach((m, i) => all.set(m.data, i * steps[0].data.length));
  const moving = store(all, steps.slice(0, STEPS).flatMap((m, i) => m.index.map((k) => k + i * size)), size * FLOATS * 4);
  gl.bindVertexArray(null);
  gl.activeTexture(gl.TEXTURE0 + printUnit);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const art = numbers();
  upload(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art));
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.useProgram(program);
  gl.uniform1i(uniform.uNoise, noiseUnit);
  gl.uniform1i(uniform.uPrint, printUnit);
  gl.uniform3f(uniform.uSun, sun.x, sun.y, sun.z);

  // `riders`: [{ model, colour, number, d, turn, rock }], d being metres ridden, which turns the wheels, and `turn` how many
  // times the pedals have gone round,
  // `rock` the part of the tilt that is the rider's own doing. Without a d it is a parked bike with nobody on it.
  return function draw(view, eye, riders, night) {
    gl.useProgram(program);
    gl.uniform1f(uniform.uNight, night ? 1 : 0);
    gl.uniformMatrix4fv(uniform.uView, false, view);
    gl.uniform3f(uniform.uEye, eye.x, eye.y, eye.z);
    for (const { model, colour, number, d, turn, rock = 0 } of riders) {
      gl.uniformMatrix4fv(uniform.uModel, false, model);
      gl.uniform1f(uniform.uMix, 0);
      gl.uniform1f(uniform.uRock, rock);
      gl.uniform3fv(uniform.uColour, linear(colour));
      gl.uniform3fv(uniform.uSkin, SKINS[number % SKINS.length]);
      gl.uniform1f(uniform.uNumber, number % 8);
      gl.uniform1f(uniform.uRidden, d === undefined ? 0 : 1);
      if (d === undefined) {
        gl.uniform1f(uniform.uSpin, number);
        gl.bindVertexArray(parked.vao);
        gl.drawElements(gl.TRIANGLES, parked.count, gl.UNSIGNED_INT, 0);
        continue;
      }
      gl.uniform1f(uniform.uSpin, (d / 0.335) % (2 * Math.PI));
      gl.bindVertexArray(still.vao);
      gl.drawElements(gl.TRIANGLES, still.count, gl.UNSIGNED_INT, 0);
      const round = (turn - Math.floor(turn)) * STEPS;
      const step = Math.floor(round) % STEPS;
      gl.uniform1f(uniform.uMix, round - Math.floor(round));
      gl.bindVertexArray(moving.vao);
      gl.drawElements(gl.TRIANGLES, each, gl.UNSIGNED_INT, step * each * 4);
    }
    gl.bindVertexArray(null);
  };
}
