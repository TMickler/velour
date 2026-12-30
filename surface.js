// The whole view from the bike but for your own handlebars, drawn by the graphics chip (WebGL 2): the timber
// track, its fence, the stands and the landscape here, the other riders in rider.js and the people in the middle
// in infield.js. Without WebGL view3d.js draws a plainer view itself. The pictures used here are made by the scripts in tools/.
import { LAP_M } from './sim.js?v=38';
import { LIGHTS } from './night.js?v=38';
import * as mark from './markings.js?v=38';
import { createRiders } from './rider.js?v=38';
import { createInfield } from './infield.js?v=38';

const STEP_M = 0.25; // length of each piece of the track
const PIECES = 16; // and how many across it: where the banking changes the boards twist, and big flat pieces would bend the lines
const BOARD_H = 0.6; // printed boards along the foot of the fence
const GLASS_H = 0.97; // clear panels above them
const RAIL_R = 0.034;
const POST_EVERY_M = 2.5;
const MAX_SHADOWS = 8;
const MAX_PIXELS = 2.2e6; // enough to look sharp; more only costs battery
const ROWS = 2; // of seats: low stands leave room for the sky
const ROW_H = 0.7;
const ROW_D = 1.1;
const FRONT = 1.2; // metres from the fence to the first row
const WALL_H = ROWS * ROW_H + 0.95; // top of the wall behind them
const SEAT_M = 0.5;
const MAST_H = 13; // of the floodlights, above the foot of the fence
const AISLE_M = 25; // one every so often, without seats
const BAND = mark.BAND_WIDTH;
const WIDE = mark.TRACK_WIDTH;

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aAlong;
layout(location=2) in vec3 aOut;
layout(location=3) in vec3 aNormal;
layout(location=4) in vec3 aWhere; // metres round the lap, metres up (or fence height), kind
uniform mat4 uView;
uniform vec3 uEye;
uniform float uTime;
out vec3 vPos, vAlong, vOut, vNormal, vWhere;
void main() {
  if (aWhere.z > 9.5) { // lights: flat, turned to face you
    vec3 to = uEye - aPos;
    vec3 side = normalize(vec3(-to.y, to.x, 0.0));
    vPos = aPos + side * aAlong.x + vec3(0.0, 0.0, aAlong.y);
    vAlong = aAlong; vOut = aOut; vNormal = vec3(0.0); vWhere = aWhere;
    gl_Position = uView * vec4(vPos, 1.0);
    return;
  }
  if (aWhere.z > 8.5) {
    vWhere = aWhere; vPos = aPos; vAlong = vOut = vNormal = vec3(0.0);
    gl_Position = uView * vec4(aPos, 1.0);
    return;
  }
  if (aWhere.z > 7.5) { // the whole view, for the landscape
    vWhere = aWhere; vPos = aPos; vAlong = vOut = vNormal = vec3(0.0);
    gl_Position = vec4(aPos.xy, 0.0, 1.0);
    return;
  }
  if (aWhere.z > 6.5) { // people and palms: flat pictures that turn to face you. aAlong: size and random number
    vec3 to = uEye - aPos;
    vec3 side = normalize(vec3(-to.y, to.x, 0.0));
    float close = 1.0 - smoothstep(15.0, 40.0, length(to));
    float hop = aAlong.z < 0.0 ? 0.0 : abs(sin(uTime * (5.0 + 3.0 * aAlong.z) + aAlong.z * 40.0)) * 0.10 * close * step(0.45, aAlong.z);
    float sway = aAlong.z < 0.0 ? sin(uTime * 0.9 + aPos.x) * 0.10 * aAlong.y / 9.0 : 0.0;
    vPos = aPos + side * (aAlong.x + sway) + vec3(0.0, 0.0, aAlong.y + hop);
    vAlong = aAlong; vOut = aOut; vNormal = aNormal; vWhere = aWhere;
    gl_Position = uView * vec4(vPos, 1.0);
    return;
  }
  vPos = aPos; vAlong = aAlong; vOut = aOut; vNormal = aNormal; vWhere = aWhere;
  gl_Position = uView * vec4(aPos, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vPos, vAlong, vOut, vNormal, vWhere;
uniform vec3 uEye, uSun;
uniform vec3 uShadow[${MAX_SHADOWS}]; // riders: metres round, metres up, 1 if used
uniform sampler2D uBoards, uNoise, uLand, uSprites;
uniform vec4 uLook; // screen to direction: tangents, horizon, cosine and sine of the lean
uniform vec2 uAhead, uLean;
uniform float uNight, uTime;
uniform vec3 uGlow[${MAX_SHADOWS}]; // each rider's colour, lighting the boards under the bike at night
uniform float uLandReady, uBlimpReady, uBlimp; // uBlimp: its bearing
uniform sampler2D uBlimpArt;
out vec4 colour;

const float LAP = ${LAP_M.toFixed(1)};
const float WIDE = ${WIDE.toFixed(2)};
${LIGHTS}

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
// 1 inside [from, from + width], with edges as soft as one pixel.
float stripe(float x, float from, float width) {
  float w = max(fwidth(x), 1e-4);
  return clamp((x - from) / w + 0.5, 0.0, 1.0) * clamp((from + width - x) / w + 0.5, 0.0, 1.0);
}
// Shortest way round the lap from b to a.
float round_(float a, float b) { return mod(a - b + LAP * 0.5, LAP) - LAP * 0.5; }

vec3 sky(vec3 r) {
  float up = clamp(r.z, 0.0, 1.0);
  return mix(mix(vec3(0.62, 0.76, 0.92), DUSK_LOW, uNight), mix(vec3(0.10, 0.27, 0.62), DUSK_HIGH, uNight), pow(up, 0.6));
}
const float PI = 3.14159265;
// The neon tube along the top of the fence: pink into blue round the lap, with a pulse running along it.
vec3 neon(float s) {
  vec3 tube = mix(PINK, CYAN, 0.5 + 0.5 * sin(s * 2.0 * PI / 62.5));
  float run = fract(s / 62.5 - uTime * 0.35);
  return tube * (0.75 + 1.4 * pow(run, 10.0));
}
vec3 landscape(vec3 d) {
  float up = atan(d.z, length(d.xy));
  vec2 at = vec2(atan(d.y, d.x) / (2.0 * PI) + 0.5, (radians(45.0) - up) / radians(48.0));
  vec3 plain = pow(sky(normalize(d)), vec3(1.0 / 2.2));
  vec3 seen = mix(plain, textureLod(uLand, vec2(at.x, clamp(at.y, 0.002, 0.998)), 0.0).rgb, uLandReady);
  // The blimp: metres become radians, 0.33 across and 0.135 high, 0.32 up.
  vec2 c = vec2(cos(uBlimp), sin(uBlimp));
  vec2 b = vec2(atan(c.x * d.y - c.y * d.x, dot(c, d.xy)) / 0.33 + 0.5, (0.32 - up) / 0.135 + 0.5);
  vec4 art = textureGrad(uBlimpArt, b, dFdx(b), dFdy(b));
  float on = step(0.0, b.x) * step(b.x, 1.0) * step(0.0, b.y) * step(b.y, 1.0) * uBlimpReady;
  return seen * (1.0 - art.a * on) + art.rgb * mix(vec3(1.0), vec3(0.62, 0.52, 0.85), uNight) * on;
}
vec3 board(float s, float h, float blur) {
  return lin(textureLod(uBoards, vec2(s / 31.25, 1.0 - h / ${BOARD_H.toFixed(2)}), blur).rgb);
}
// How much of the sun gets past a wall of height \`tall\`, \`away\` metres outwards.
float past(float away, float tall, vec3 out_, float drop) {
  float k = dot(uSun, out_);
  if (k <= 0.02) return 1.0;
  float t = away / k;
  float h = uSun.z * t - drop;
  return smoothstep(tall - 0.05 - 0.03 * t, tall + 0.05 + 0.03 * t, h);
}

vec3 timber(vec3 p, vec3 V, out float gloss, out vec3 bump) {
  float s = vWhere.x, v = vWhere.y;
  // Strips of pine 45 mm wide and about 4 m long, laid end to end.
  float across = v / 0.045;
  float strip = floor(across);
  float fine = fwidth(across);
  float shift = hash(vec2(strip, 3.0)) * 4.0;
  float run = (s + shift) / 4.0;
  float piece = floor(run);
  float near = 1.0 - smoothstep(0.35, 1.1, fine); // strips blend together once they are thinner than a pixel
  float tone = mix(0.5, hash(vec2(strip, piece)), near);
  float warm = mix(0.5, hash(vec2(piece, strip + 9.0)), near);
  float grain = texture(uNoise, vec2(s * 0.10 + strip * 0.37, v * 5.5)).r - 0.5;
  float figure = texture(uNoise, vec2(s * 0.35 + strip * 0.71, v * 14.0 + strip * 0.13)).g - 0.5;
  float broad = texture(uNoise, vec2(s * 0.011, v * 0.09)).b - 0.5;
  vec3 wood = mix(vec3(0.60, 0.345, 0.135), vec3(0.80, 0.545, 0.265), tone * 0.50 + 0.25);
  wood *= mix(vec3(1.04, 0.98, 0.90), vec3(0.98, 1.01, 1.06), warm);
  wood *= 1.0 + grain * 0.30 * (0.35 + 0.65 * near) + figure * 0.24 * near + broad * 0.20;
  // Gaps between strips, end joints, and a pair of nails wherever a strip crosses a joist.
  float cell = fract(across);
  float edge = min(cell, 1.0 - cell);
  float gap = (1.0 - smoothstep(0.02, 0.02 + max(fine, 0.03), edge)) * near;
  float ends = abs(fract(run + 0.5) - 0.5) * 4.0;
  float px = fwidth(s);
  float joint = (1.0 - smoothstep(0.002, 0.003 + px, ends)) * near * clamp(0.02 / max(px, 0.004), 0.0, 1.0);
  float joist = abs(fract(s / 0.5 + 0.5) - 0.5) * 0.5;
  float nail = (1.0 - smoothstep(0.003, 0.004 + px, joist)) * (1.0 - smoothstep(0.10, 0.12 + fine, abs(cell - 0.5))) * (1.0 - smoothstep(0.12, 0.45, fine)) * clamp(0.01 / max(px, 0.003), 0.0, 1.0);
  wood *= 1.0 - 0.24 * gap - 0.45 * joint - 0.4 * nail;
  // Rubber laid down where everyone rides.
  float lane = exp(-pow((v - 0.45) / 0.38, 2.0)) + 0.45 * exp(-pow((v - 1.5) / 0.7, 2.0));
  float streak = texture(uNoise, vec2(s * 0.021, v * 3.1)).a;
  wood *= 1.0 - lane * (0.05 + 0.24 * smoothstep(0.52, 0.80, streak));

  // Paint: the blue band, the lines along the track and the lines across it.
  float paint = 0.0;
  vec3 ink = vec3(0.0);
  float wear = 0.93 + 0.14 * figure + 0.12 * broad;
  float blue = 1.0 - clamp(v / max(fwidth(v), 1e-4) + 0.5, 0.0, 1.0);
  ink = lin(vec3(0.27, 0.66, 0.88)); paint = blue;
  float m = stripe(v, ${mark.LINES[0].at.toFixed(2)}, 0.07); ink = mix(ink, vec3(0.012), m); paint = max(paint, m);
  m = stripe(v, ${mark.LINES[1].at.toFixed(2)}, 0.07); ink = mix(ink, lin(vec3(0.82, 0.10, 0.10)), m); paint = max(paint, m);
  m = stripe(v, ${mark.LINES[2].at.toFixed(2)}, 0.07); ink = mix(ink, lin(vec3(0.07, 0.29, 0.70)), m); paint = max(paint, m);
  float on = step(0.0, v);
  m = max(stripe(round_(s, ${mark.PURSUIT_AT_M[0].toFixed(1)}), -0.04, 0.08), stripe(round_(s, ${mark.PURSUIT_AT_M[1].toFixed(1)}), -0.04, 0.08)) * on * step(v, WIDE * 0.5);
  ink = mix(ink, lin(vec3(0.82, 0.10, 0.10)), m); paint = max(paint, m);
  m = stripe(round_(s, ${mark.TWO_HUNDRED_AT_M.toFixed(1)}), -0.04, 0.08) * on; ink = mix(ink, vec3(0.86), m); paint = max(paint, m);
  m = stripe(round_(s, ${mark.FINISH_AT_M.toFixed(1)}), -0.36, 0.72) * on; ink = mix(ink, vec3(0.86), m); paint = max(paint, m);
  m = stripe(round_(s, ${mark.FINISH_AT_M.toFixed(1)}), -0.025, 0.05) * on; ink = mix(ink, vec3(0.012), m); paint = max(paint, m);
  wood = mix(wood, ink * wear * (1.0 - 0.09 * gap), paint * 0.97);

  // Each strip sits at a very slightly different angle, which breaks up the shine.
  bump = vOut * ((tone - 0.5) * 0.030 * near + (grain * 0.012)) + vAlong * ((warm - 0.5) * 0.012 * near);
  gloss = (1.0 - 0.5 * gap) * (0.85 + 0.5 * broad) * (1.0 - 0.35 * lane);
  return wood;
}

void main() {
  if (vWhere.z > 9.5) { // light in the air, added to what is behind it
    float k;
    if (vAlong.z < -1.5) { // a beam, from the lamps at the top down to the track
      float fall = 1.0 - vWhere.y;
      k = (1.0 - smoothstep(0.0, 1.0, abs(vWhere.x) / mix(1.0, 0.12, vWhere.y))) * vWhere.y * vWhere.y * 0.085 * smoothstep(0.0, 0.25, fall + 0.02);
    } else {
      float r = length(vWhere.xy);
      k = max(0.0, exp(-r * r * 26.0) * 1.3 + exp(-r * 4.2) * 0.42 - 0.012);
      if (vAlong.z >= 0.0) { // a camera flash: now and then, for a moment
        float beat = floor(uTime * 9.0);
        k *= step(0.9965, hash(vec2(floor(vAlong.z * 200.0 + 0.5), mod(beat, 977.0)))) * 1.6;
      }
    }
    colour = vec4(pow(vOut * k, vec3(1.0 / 1.6)), 0.0);
    return;
  }
  if (vWhere.z > 8.5) { // a shadow on the infield floor
    colour = vec4(vec3(0.0), 0.52 * smoothstep(1.0, 0.45, length(vWhere.xy)));
    return;
  }
  if (vWhere.z > 7.5) {
    // Undo the lean, then turn the spot on screen into a direction.
    vec2 p = vPos.xy * uLook.xy;
    p = vec2(p.x * uLean.x + p.y * uLean.y, -p.x * uLean.y + p.y * uLean.x);
    colour = vec4(landscape(vec3(uAhead + vec2(-uAhead.y, uAhead.x) * p.x, uLook.z - p.y)), 1.0);
    return;
  }
  if (vWhere.z > 6.5) {
    vec4 t = texture(uSprites, vWhere.xy);
    // Smaller copies of the picture thin out, so ask for less cover there.
    float k = clamp((t.a - 0.4) / max(fwidth(t.a), 0.0001) + 0.5, 0.0, 1.0);
    if (k < 0.05) discard;
    float lit = 0.80 + 0.30 * clamp(dot(vOut, uSun), -0.6, 1.0);
    vec3 c = lin(t.rgb / max(t.a, 0.01)) * lit * vNormal.x * mix(vec3(1.0), vec3(0.34, 0.25, 0.42), uNight);
    c = mix(c, HAZE, 1.0 - exp(-length(uEye - vPos) * 0.0016));
    colour = vec4(pow(c, vec3(1.0 / 2.2)), k);
    return;
  }
  vec3 V = normalize(uEye - vPos);
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vAlong), O = normalize(vOut);
  float kind = vWhere.z;
  vec3 c;
  float alpha = 1.0;

  if (kind < 0.5) { // boards of the track
    float gloss; vec3 bump;
    vec3 wood = timber(vPos, V, gloss, bump);
    float away = WIDE - vWhere.y;
    float rise = away * O.z; // the foot of the fence is this much higher than here
    vec3 level = normalize(vec3(O.xy, 0.0));
    float flat_ = away * length(O.xy);
    float sun = past(flat_, ${GLASS_H.toFixed(2)} * 0.62, level, rise) * past(flat_ + 3.4, 1.65, level, rise);
    // Riders' shadows, thrown away from the sun across the boards.
    vec2 throw_ = -vec2(dot(uSun, T), dot(uSun, O)) / max(dot(uSun, N), 0.25) * 1.45;
    float dark = 0.0, touch = 0.0;
    vec3 pool = vec3(0.0);
    for (int i = 0; i < ${MAX_SHADOWS}; i++) {
      if (uShadow[i].z < 0.5) continue;
      vec2 from = vec2(round_(vWhere.x, uShadow[i].x), vWhere.y - uShadow[i].y);
      if (abs(from.x) > 6.0) continue;
      float k = clamp(dot(from, throw_) / dot(throw_, throw_), 0.0, 1.0);
      vec2 q = (from - throw_ * k) / vec2(mix(0.80, 0.42, k), mix(0.07, 0.24, k));
      dark = max(dark, 1.0 - smoothstep(0.55, 1.25 + 0.5 * k, length(q)));
      touch = max(touch, 1.0 - smoothstep(0.2, 1.3, length(from / vec2(1.0, 0.22))));
      pool += uGlow[i] * exp(-dot(from / vec2(1.25, 0.55), from / vec2(1.25, 0.55)));
    }
    sun *= 1.0 - 0.88 * dark;
    float corner = 1.0 - 0.45 * exp(-away * 4.0); // dirt and shade at the foot of the fence
    float lit = max(dot(N, uSun), 0.0) * sun;
    c = wood * (SUNLIGHT * lit + SKYLIGHT * corner * (1.0 - 0.45 * touch));
    if (uNight > 0.5) { // neon under the bikes, and what the fence and its boards throw on the timber
      vec3 spill = board(vWhere.x, 0.3, 5.5) * 0.55 * exp(-away * 1.6) + neon(vWhere.x) * 0.16 * exp(-away * 0.75);
      c += (wood * 0.8 + 0.06) * (pool * 1.5 + spill * 1.6);
      c += CYAN * 0.40 * (1.0 - clamp(vWhere.y / max(fwidth(vWhere.y), 1e-4) + 0.5, 0.0, 1.0)); // the blue band glows
    }
    // Lacquer: a soft mirror of the fence and the sky.
    vec3 M = normalize(N + bump);
    vec3 R = reflect(-V, M);
    float facing = max(dot(M, V), 0.0);
    float shine = (0.035 + 0.40 * pow(1.0 - facing, 5.0)) * gloss * (1.0 + 0.9 * uNight);
    vec3 seen = sky(R);
    float outward = dot(R, level);
    if (outward > 0.02) {
      float t = flat_ / outward;
      float h = R.z * t - rise;
      float soft = 0.05 + 0.05 * t;
      vec3 stands = vec3(0.17, 0.20, 0.25);
      float h2 = R.z * (flat_ + 2.0) / outward - rise;
      seen = mix(stands, seen, smoothstep(1.6, 2.2, h2));
      seen = mix(board(vWhere.x + dot(R, T) * t, clamp(h, 0.05, 0.55), 2.0 + 0.35 * t) * mix(0.85, 1.7, uNight), seen, smoothstep(${BOARD_H.toFixed(2)} - soft, ${BOARD_H.toFixed(2)} + soft, h));
      float tube = (h - 1.0) / (0.04 + soft);
      seen += neon(vWhere.x + dot(R, T) * t) * exp(-tube * tube) * 1.5 * uNight;
    }
    c = mix(c, seen, shine);
    float glare = pow(max(dot(R, uSun), 0.0), 90.0) * 1.6 + pow(max(dot(R, uSun), 0.0), 10.0) * 0.10;
    c += SUNLIGHT * glare * sun * gloss * (0.25 + 1.5 * shine);
  } else if (kind < 1.5) { // printed boards
    float h = vWhere.y;
    vec3 print = lin(texture(uBoards, vec2(vWhere.x / 31.25, 1.0 - h / ${BOARD_H.toFixed(2)})).rgb);
    float lit = max(dot(N, uSun), 0.0);
    vec3 bounce = vec3(0.50, 0.34, 0.17) * mix(0.55, 0.2, uNight) * exp(-h * 2.6); // light coming back up off the timber
    c = print * (SUNLIGHT * lit * 0.9 + SKYLIGHT * 0.95 + bounce);
    c = mix(c, print * 1.35 + 0.02, uNight); // lit from inside after dark
    c *= 1.0 - 0.6 * (1.0 - uNight) * exp(-h * 26.0);
    float seam = abs(fract(vWhere.x / ${POST_EVERY_M.toFixed(2)} + 0.5) - 0.5) * ${POST_EVERY_M.toFixed(2)};
    c *= 1.0 - 0.45 * (1.0 - smoothstep(0.004, 0.010 + fwidth(vWhere.x), seam)) * clamp(0.03 / fwidth(vWhere.x), 0.0, 1.0);
    float trim = smoothstep(${BOARD_H.toFixed(2)} - 0.035, ${BOARD_H.toFixed(2)} - 0.03, h);
    c = mix(c, vec3(0.62) * (SUNLIGHT * lit + SKYLIGHT), trim);
    vec3 R = reflect(-V, N);
    c = mix(c, sky(R) * 0.8, 0.02 + 0.25 * pow(1.0 - max(dot(N, V), 0.0), 5.0));
  } else if (kind < 2.5) { // clear panels
    vec3 R = reflect(-V, N);
    float f = 0.05 + 0.55 * pow(1.0 - abs(dot(N, V)), 4.0);
    float smear = texture(uNoise, vec2(vWhere.x * 0.13 + vWhere.y * 0.4, vWhere.y * 0.9)).b;
    c = sky(vec3(R.xy, abs(R.z))) * 0.95 + SUNLIGHT * 0.05;
    alpha = clamp(f + 0.05 + 0.10 * smoothstep(0.5, 0.75, smear), 0.0, 0.7);
    float lip = smoothstep(${GLASS_H.toFixed(2)} - 0.05, ${GLASS_H.toFixed(2)}, vWhere.y);
    alpha = max(alpha, lip * 0.35);
    c = mix(c, neon(vWhere.x) * (0.10 + 0.55 * lip) + board(vWhere.x, 0.5, 5.0) * 0.12, uNight);
  } else if (kind < 3.5) { // metal rail and posts
    vec3 R = reflect(-V, N);
    float lit = max(dot(N, uSun), 0.0);
    vec3 under = vec3(0.40, 0.27, 0.14) * (1.0 - 0.6 * uNight);
    c = vec3(0.60, 0.62, 0.65) * (SUNLIGHT * lit * 0.55 + mix(under, SKYLIGHT, clamp(N.z * 0.5 + 0.5, 0.0, 1.0)) * 0.6);
    c = mix(c, R.z > 0.0 ? sky(R) : under * 0.8, 0.38);
    c += SUNLIGHT * pow(max(dot(R, uSun), 0.0), 40.0) * 1.2;
    if (kind > 3.1) c = mix(c, neon(vWhere.x) * 1.5 + 0.25 * pow(max(dot(N, V), 0.0), 3.0), uNight);
  } else if (kind > 5.5) { // seats, in blocks of colour
    float n = floor(vWhere.x / ${SEAT_M.toFixed(2)}), row = floor(vWhere.y + 0.5);
    float x = abs(fract(vWhere.x / ${SEAT_M.toFixed(2)}) - 0.5) * 2.0;
    float w = fwidth(vWhere.x) / ${SEAT_M.toFixed(2)} * 2.0;
    float gap = smoothstep(0.86 - w, 0.86 + w, x) * clamp(0.25 / w, 0.25, 1.0);
    float pick = hash(vec2(floor(n / 10.0), row));
    float odd = mix(hash(vec2(n, row + 5.0)), 0.5, smoothstep(0.3, 1.0, w)); // too small to tell apart far off
    vec3 seat = pick < 0.40 ? vec3(0.82, 0.56, 0.03) : pick < 0.70 ? vec3(0.03, 0.30, 0.13) : vec3(0.04, 0.16, 0.46);
    if (odd > 0.90) seat = vec3(0.75);
    c = mix(seat * (0.90 + 0.2 * odd), vec3(0.05), gap) * (neon(vWhere.x) * 0.15 * uNight + SUNLIGHT * (1.0 - 0.75 * uNight) * max(dot(N, uSun), 0.0) + SKYLIGHT * (0.55 + 0.45 * N.z));
    vec3 R = reflect(-V, N);
    c += SUNLIGHT * pow(max(dot(R, uSun), 0.0), 30.0) * 0.25 * (1.0 - gap);
  } else if (kind > 4.5) { // concrete steps, and the wall behind with the waves of Copacabana's promenade
    float h = vWhere.y; // height above the foot of the fence
    float n = texture(uNoise, vec2(vWhere.x * 0.21, h * 0.4 + O.z)).r * 0.5 + texture(uNoise, vec2(vWhere.x * 0.04, h * 0.15)).b * 0.5 - 0.5;
    vec3 stone = vec3(0.40, 0.39, 0.37) * (1.0 + 0.55 * n);
    if (N.z < 0.5) stone *= 0.80 + 0.2 * smoothstep(-0.7, 0.0, h);
    float wall = step(${(WALL_H - 1.65).toFixed(2)}, h) * step(N.z, 0.5) * step(1.5, length(vNormal));
    float wave = sin(vWhere.x * 2.0 * PI / 3.125) * 0.17 + ${(WALL_H - 0.52).toFixed(2)};
    float w = fwidth(h) + fwidth(vWhere.x) * 0.35;
    float pattern = smoothstep(-w, w, abs(h - wave) - 0.15);
    vec3 mosaic = mix(vec3(0.045, 0.05, 0.06), vec3(0.66, 0.64, 0.60), pattern);
    stone = mix(stone, mosaic * (1.0 + 0.4 * n), wall);
    stone = mix(stone, vec3(0.72), wall * smoothstep(${(WALL_H - 0.09).toFixed(2)} - w, ${(WALL_H - 0.09).toFixed(2)}, h));
    c = stone * (neon(vWhere.x) * 0.22 * exp(-max(h, 0.0) * 0.5) * uNight + SUNLIGHT * (1.0 - 0.75 * uNight) * max(dot(N, uSun), 0.0) + SKYLIGHT * (0.70 + 0.30 * N.z));
  } else { // sealed concrete in the middle
    vec2 p = vPos.xy;
    float n = texture(uNoise, p * 0.045).b * 0.6 + texture(uNoise, p * 0.31).r * 0.4 - 0.5;
    c = vec3(0.150, 0.175, 0.200) * (1.0 + 0.45 * n);
    vec2 slab = abs(fract(p / 5.0 + 0.5) - 0.5) * 5.0;
    vec2 w = fwidth(p);
    c *= 1.0 - 0.35 * max((1.0 - smoothstep(0.01, 0.015 + w.x, slab.x)) * clamp(0.03 / w.x, 0.0, 1.0), (1.0 - smoothstep(0.01, 0.015 + w.y, slab.y)) * clamp(0.03 / w.y, 0.0, 1.0));
    c *= SUNLIGHT * uSun.z * 0.9 * (1.0 - 0.45 * uNight) + SKYLIGHT;
    vec3 R = reflect(-V, N);
    c = mix(c, sky(R), 0.02 + 0.30 * pow(1.0 - max(dot(N, V), 0.0), 5.0));
  }
  float haze = 1.0 - exp(-length(uEye - vPos) * 0.0016);
  c = mix(c, HAZE, haze);
  c = c / (1.0 + max(c - 0.75, 0.0)); // roll off the brightest parts
  colour = vec4(pow(c, vec3(1.0 / 2.2)) * alpha, alpha);
}`;

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((x) => x / l);
};

const PERSON_V = 1.86 / 8; // height of one person on the sheet of sprites, which is 8 m across and down

// The stands in cross-section: metres out from the fence and up from its foot, kind (5 concrete, 6 seats), row.
const STAND = [[0.03, -ROW_H, FRONT, -ROW_H, 5]];
for (let row = 0; row < ROWS; row += 1) {
  const o = FRONT + row * ROW_D;
  const h = row * ROW_H;
  STAND.push([o, h - ROW_H, o, h, 5], [o, h, o + ROW_D, h, 5]);
  STAND.push([o + 0.45, h + 0.34, o + 0.45, h + 0.42, 6, row], [o + 0.45, h + 0.42, o + 0.85, h + 0.40, 6, row], [o + 0.85, h + 0.44, o + 0.92, h + 0.80, 6, row]);
}
STAND.push([FRONT + ROWS * ROW_D, (ROWS - 1) * ROW_H, FRONT + ROWS * ROW_D, WALL_H, 5, 0, true]);

const random = (n) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

// Every corner of the track and fence, once round the lap. `point(d, offset, lift)` is view3d's surfacePoint.
export function buildMesh(point, inner, shadows = []) {
  const data = [];
  const solid = [];
  const glass = [];
  const floor = [];
  const people = [];
  const land = [];
  const masts = [];
  const glow = [];
  const at = (s, up, lift = 0) => {
    const p = point(s, inner + up, lift);
    return [p.x, p.y, p.z];
  };
  let count = 0;
  const vertex = (pos, along, out, normal, where) => {
    data.push(...pos, ...along, ...out, ...normal, ...where);
    count += 1;
    return count - 1;
  };
  const join = (list, a, b, c, d) => list.push(a, b, c, a, c, d);
  const steps = Math.round(LAP_M / STEP_M);
  const up = [0, 0, 1];
  const RING = 8;
  let last = null;
  for (let i = 0; i <= steps; i += 1) {
    const s = i * STEP_M;
    const along = unit(minus(at(s + 0.5, 3), at(s - 0.5, 3)));
    const out = unit(minus(at(s, WIDE), at(s, 0)));
    let normal = unit(cross(along, out));
    if (normal[2] < 0) normal = normal.map((x) => -x);
    const level = unit([out[0], out[1], 0]);
    const inward = level.map((x) => -x);
    const foot = at(s, WIDE);
    const raise = (h) => [foot[0], foot[1], foot[2] + h];
    const here = {
      track: Array.from({ length: PIECES + 1 }, (_, k) => -BAND + ((WIDE + BAND) * k) / PIECES).map((v) => vertex(at(s, v), along, out, normal, [s, v, 0])),
      board: [0, BOARD_H].map((h) => vertex(raise(h), along, level, inward, [s, h, 1])),
      glass: [BOARD_H, GLASS_H].map((h) => vertex(raise(h), along, level, inward, [s, h, 2])),
      rail: Array.from({ length: RING }, (_, k) => {
        const a = (2 * Math.PI * k) / RING;
        const n = [inward[0] * Math.cos(a), inward[1] * Math.cos(a), Math.sin(a)];
        const c = raise(GLASS_H + RAIL_R * 0.6);
        return vertex(c.map((x, j) => x + n[j] * RAIL_R), along, level, n, [s, k, 3.2]);
      }),
      stand: STAND.map(([o1, h1, o2, h2, kind, tag, back]) => {
        const flat = Math.abs(h2 - h1) < 0.03;
        // The wall is marked by a longer normal, which the shader looks for.
        const n = (flat ? up : unit([inward[0], inward[1], kind === 6 ? 0.25 : 0])).map((x) => x * (back ? 2 : 1));
        return [[o1, h1], [o2, h2]].map(([o, h]) => vertex(raise(h).map((x, j) => x + level[j] * o), along, level, n, [s, kind === 6 ? tag : h, kind]));
      }),
      floor: vertex([at(s, 1)[0], at(s, 1)[1], -0.3], along, level, up, [s, 0, 4]),
    };
    if (last) {
      for (let k = 0; k < PIECES; k += 1) join(solid, last.track[k], here.track[k], here.track[k + 1], last.track[k + 1]);
      join(solid, last.board[0], here.board[0], here.board[1], last.board[1]);
      join(glass, last.glass[0], here.glass[0], here.glass[1], last.glass[1]);
      for (let k = 0; k < RING; k += 1) join(solid, last.rail[k], here.rail[k], here.rail[(k + 1) % RING], last.rail[(k + 1) % RING]);
      const aisle = Math.abs(s / AISLE_M - Math.round(s / AISLE_M)) * AISLE_M < 0.7;
      here.stand.forEach(([a, b], k) => {
        if (STAND[k][4] === 6 && aisle) return;
        join(solid, last.stand[k][0], a, b, last.stand[k][1]);
      });
      const middle = vertex([0, 0, -0.3], along, level, up, [s, 0, 4]);
      floor.push(last.floor, here.floor, middle);
    }
    last = here;
    // Spectators, thinly spread, and palms behind the wall.
    const sprite = (o, h, wide, tall, [u0, v0, u1, v1], random, bright) => {
      const foot2 = raise(h).map((x, j) => x + level[j] * o);
      const corner = (dx, dz, u, v) => vertex(foot2, [dx, dz, random], inward, [bright, 0, 0], [u, v, 7]);
      join(people, corner(-wide / 2, 0, u0, v1), corner(wide / 2, 0, u1, v1), corner(wide / 2, tall, u1, v0), corner(-wide / 2, tall, u0, v0));
    };
    if (i < steps && i % 4 === 0) {
      for (let row = ROWS - 1; row >= 0; row -= 1) {
        const key = i * 7 + row;
        const nearAisle = Math.abs(s / AISLE_M - Math.round(s / AISLE_M)) * AISLE_M < 1;
        if (nearAisle || random(key) > 0.36) continue;
        const who = Math.floor(random(key + 0.3) * 16);
        const u = (who % 8) / 8;
        const v = who < 8 ? 0 : PERSON_V;
        sprite(FRONT + row * ROW_D + 0.42, row * ROW_H - 0.01, 1, 1.86, [u, v, u + 1 / 8, v + PERSON_V], random(key + 0.6), 0.9 + 0.2 * random(key + 0.8));
      }
    }
    // After dark: floodlights on masts behind the stands, with their beams, and flashes among the crowd.
    const lamp = (o, h, wide, low, high, tint, tag) => {
      const from = raise(h).map((x, j) => x + level[j] * o);
      const corner = (x, y, u, v) => vertex(from, [x, y, tag], tint, up, [u, v, 10]);
      join(glow, corner(-wide, low, -1, low === -high ? -1 : 0), corner(wide, low, 1, low === -high ? -1 : 0), corner(wide, high, 1, 1), corner(-wide, high, -1, 1));
    };
    if (i < steps && i % 125 === 60) {
      const o = FRONT + ROWS * ROW_D + 1.5;
      const pole = (dx, wide, low, high, kind) => {
        const corner = (x, h) => vertex(raise(h).map((c, j) => c + level[j] * o + along[j] * x), along, level, inward, [s, h, kind]);
        join(masts, corner(dx - wide, low), corner(dx + wide, low), corner(dx + wide, high), corner(dx - wide, high));
      };
      pole(0, 0.13, -1, MAST_H, 3);
      pole(0, 1.75, MAST_H - 0.95, MAST_H + 0.95, 3);
      for (const x of [-1.2, 0, 1.2]) for (const y of [-0.5, 0.5]) lamp2(x, y);
      lamp(o - 0.5, MAST_H, 7.5, -7.5, 7.5, [0.62, 0.70, 1.0], -1);
      lamp(o - 3.5, MAST_H - 13, 7, 0, 13, [0.55, 0.62, 1.0], -2);
      function lamp2(x, y) {
        const from = raise(MAST_H + y).map((c, j) => c + level[j] * (o - 0.3) + along[j] * x);
        const corner = (dx, dy) => vertex(from, [dx * 0.95, dy * 0.95, -1], [1.6, 1.6, 1.7], up, [dx, dy, 10]);
        join(glow, corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1));
      }
    }
    if (i < steps && i % 9 === 3) lamp(FRONT + 0.3 + ROW_D * (i % 2), 1.2 + 0.7 * (i % 2), 0.9, -0.9, 0.9, [1.5, 1.55, 1.8], Math.round(random(i + 0.7) * 200) / 200);
    if (i < steps && i % 56 === 20) {
      const kind = Math.floor(random(i + 0.1) * 3);
      const tall = 7.6 + 2.4 * random(i + 0.2);
      const v0 = (4 + 0.05) / 8;
      sprite(FRONT + ROWS * ROW_D + 2 + 4 * random(i + 0.4), -1.5, tall * (8 / 3 / 3.93), tall, [kind / 3, v0, (kind + 1) / 3, 0.997], -1, 0.9);
    }
    if (i < steps && Math.abs(s / POST_EVERY_M - Math.round(s / POST_EVERY_M)) < 1e-6) {
      // A square post just behind the panels: the face towards the track and one to each side.
      const half = 0.03;
      const face = (dx1, dy1, dx2, dy2, n) => {
        const corner = (dx, dy, h) => raise(h).map((x, j) => x + along[j] * dx + level[j] * dy);
        const [a, b, c, d] = [[dx1, dy1, 0], [dx2, dy2, 0], [dx2, dy2, GLASS_H], [dx1, dy1, GLASS_H]].map((p) => vertex(corner(...p), along, level, n, [s, p[2], 3]));
        join(solid, a, b, c, d);
      };
      face(-half, 0.012, half, 0.012, inward);
      face(-half, 0.012, -half, 0.07, along.map((x) => -x));
      face(half, 0.012, half, 0.07, along);
    }
  }
  join(land, ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => vertex([x, y, 0], up, up, up, [0, 0, 8])));
  const shade = [];
  for (const { x, y, along, across } of shadows) {
    join(shade, ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => vertex([x + along[0] * u + across[0] * v, y + along[1] * u + across[1] * v, -0.3], up, up, up, [u, v, 9])));
  }
  return { data: new Float32Array(data), shade, land, floor, solid, masts, people, glass, glow };
}

// The same perspective as view3d's camera, tipped by `lean`, as a matrix for the graphics chip.
export function viewMatrix({ eye, fx, fy, focal, horizon, width, height, lean }) {
  const side = [-fy, fx, 0];
  const ahead = [fx, fy, 0];
  const dot = (a) => a[0] * eye.x + a[1] * eye.y + a[2] * eye.z;
  // Screen position times depth, measured from the middle of the view, before leaning.
  const right = [...side.map((x) => x * focal), -dot(side) * focal];
  const down = [0, 1, 2].map((i) => (i === 2 ? -focal : 0) + (horizon - height / 2) * ahead[i]);
  down.push(focal * eye.z - (horizon - height / 2) * dot(ahead));
  const depth = [...ahead, -dot(ahead)];
  const c = Math.cos(lean);
  const n = Math.sin(lean);
  const x = right.map((r, i) => ((r * c - down[i] * n) * 2) / width);
  const y = right.map((r, i) => (-(r * n + down[i] * c) * 2) / height);
  const near = 0.3;
  const far = 400;
  const z = depth.map((v, i) => (v * (far + near)) / (far - near) - (i === 3 ? (2 * far * near) / (far - near) : 0));
  const m = new Float32Array(16);
  [x, y, z, depth].forEach((row, r) => row.forEach((v, col) => (m[col * 4 + r] = v)));
  return m;
}

function noiseTexture(gl) {
  // Smooth random blotches in four channels, tiling at the edges.
  const n = 256;
  const pixels = new Uint8Array(n * n * 4);
  let seed = 7;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let c = 0; c < 4; c += 1) {
    const sum = new Float32Array(n * n);
    let total = 0;
    for (let cells = c === 2 ? 8 : 32, weight = 1; cells <= 128; cells *= 2, weight *= 0.6) {
      const grid = Float32Array.from({ length: cells * cells }, rand);
      const k = cells / n;
      for (let y = 0; y < n; y += 1) {
        for (let x = 0; x < n; x += 1) {
          const gx = x * k;
          const gy = y * k;
          const x0 = Math.floor(gx);
          const y0 = Math.floor(gy);
          const ease = (t) => t * t * (3 - 2 * t);
          const tx = ease(gx - x0);
          const ty = ease(gy - y0);
          const v = (a, b) => grid[(b % cells) * cells + (a % cells)];
          sum[y * n + x] += weight * ((v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx) * (1 - ty) + (v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx) * ty);
        }
      }
      total += weight;
    }
    for (let i = 0; i < n * n; i += 1) pixels[i * 4 + c] = Math.min(255, Math.max(0, ((sum[i] / total - 0.5) * 1.7 + 0.5) * 255));
  }
  return upload(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels));
}

function upload(gl, fill) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  fill();
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return texture;
}

// Printed boards, five to a run. Read from the track they go right to left, so they are painted mirrored.
function boardArt(brands) {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 80;
  const g = canvas.getContext('2d');
  const w = canvas.width / brands.length;
  const h = canvas.height;
  brands.forEach(([back, ink, text], i) => {
    g.save();
    g.translate((i + 1) * w, 0);
    g.scale(-1, 1);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.16; // slanted flashes at each end
    g.fillStyle = ink;
    for (const x of [0.03, 0.07, 0.11, 0.86, 0.90, 0.94]) {
      g.beginPath();
      g.moveTo(x * w + 22, 0);
      g.lineTo(x * w + 40, 0);
      g.lineTo(x * w + 18, h);
      g.lineTo(x * w, h);
      g.fill();
    }
    g.globalAlpha = 1;
    g.font = `italic 900 ${h * 0.74}px Inter, Roboto, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h * 0.54, w * 0.66);
    g.restore();
  });
  return canvas;
}

function compile(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  const why = gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s)).join(' ');
  console.warn(`Shader failed, using the plain view: ${why}`);
  return null;
}

const PARTS = ['land', 'floor', 'shade', 'solid', 'masts', 'people', 'glass', 'glow']; // in the order they are drawn

function create({ point, inner, sun, brands }) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  // Chrome does not always turn software drawing down itself, and it is far too slow for this.
  const chip = gl.getExtension('WEBGL_debug_renderer_info');
  const name = chip ? String(gl.getParameter(chip.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(name) && !globalThis.velourSoftwareTrack) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }
  const program = compile(gl, VERTEX, FRAGMENT);
  if (!program) return null;
  const infield = createInfield(gl, { compile: (v, f) => compile(gl, v, f), sun, noiseUnit: 1, lapsUnit: 6 });
  if (!infield) return null;
  gl.useProgram(program);
  const mesh = buildMesh(point, inner, infield.shadows);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
  for (let i = 0; i < 5; i += 1) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 60, i * 12);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(PARTS.flatMap((name) => mesh[name])), gl.STATIC_DRAW);
  const uniform = (name) => gl.getUniformLocation(program, name);
  gl.activeTexture(gl.TEXTURE1);
  noiseTexture(gl);
  gl.activeTexture(gl.TEXTURE0);
  const art = boardArt(brands);
  upload(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniform('uBoards'), 0);
  gl.uniform1i(uniform('uNoise'), 1);
  gl.uniform3f(uniform('uSun'), sun.x, sun.y, sun.z);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  mesh.start = {};
  PARTS.reduce((n, name) => ((mesh.start[name] = n), n + mesh[name].length), 0);
  gl.uniform1i(uniform('uSprites'), 3);
  gl.uniform1i(uniform('uBlimpArt'), 5);
  const drawRiders = createRiders(gl, { compile: (v, f) => compile(gl, v, f), upload, sun, noiseUnit: 1, printUnit: 4 });
  if (!drawRiders) return null;
  const kit = { canvas, gl, mesh, program, drawRiders, infield, landReady: false, nightReady: false, spritesReady: false, blimpReady: false };
  for (const name of ['uView', 'uEye', 'uShadow', 'uTime', 'uLook', 'uAhead', 'uLean', 'uLandReady', 'uBlimp', 'uBlimpReady', 'uNight', 'uGlow', 'uLand']) kit[name] = uniform(name);
  // The pictures arrive a moment later; until then there is a plain sky and an empty stand.
  const load = (unit_, url, ready, mips) => {
    gl.activeTexture(gl.TEXTURE0 + unit_);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const image = new Image();
    image.onload = () => {
      if (gl.isContextLost()) return;
      const most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      let source = image;
      if (image.width > most) {
        source = Object.assign(document.createElement('canvas'), { width: most, height: Math.round((image.height * most) / image.width) });
        source.getContext('2d').drawImage(image, 0, 0, source.width, source.height);
      }
      gl.activeTexture(gl.TEXTURE0 + unit_);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, mips);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      kit[ready] = true;
      stats.pictures += 1;
      onPicture();
    };
    image.src = url;
  };
  // Only the skyline that is wanted, day or night.
  const asked = {};
  kit.skyline = (night) => {
    if (asked[night]) return;
    asked[night] = true;
    if (night) load(7, 'night.webp?v=38', 'nightReady', false);
    else load(2, 'background.webp?v=38', 'landReady', false);
  };
  load(3, 'sprites.webp?v=38', 'spritesReady', true);
  load(5, 'blimp.webp?v=38', 'blimpReady', true);
  return kit;
}

// If pictures come too slowly, draw this one with fewer pixels until they keep up.
const SLOW_MS = 24;
const HOPELESS_MS = 45;
const LOWEST = 0.4;
const SAMPLE = 45;
let quality = 1;
let previous = 0;
let gaps = [];
export const stats = { quality: 1, fps: 0, ready: false, pictures: 0, plain: '' }; // plain: why the detailed view is not used
let onPicture = () => {};
export const whenPictureLoads = (redraw) => (onPicture = redraw); // so a view that is standing still is drawn again
function keepUp() {
  const now = performance.now();
  const gap = now - previous;
  previous = now;
  if (gap > 500) return; // not animating
  gaps.push(gap);
  if (gaps.length < SAMPLE) return;
  const typical = gaps.sort((a, b) => a - b)[SAMPLE >> 1]; // the middle one, so a single hiccup does not count
  gaps = [];
  if (typical > HOPELESS_MS && quality <= LOWEST) {
    made = null; // the plain track from here on
    stats.plain = `the detailed one only managed ${Math.round(1000 / typical)} a second`;
  }
  if (typical > SLOW_MS) quality = Math.max(LOWEST, quality * 0.85);
  Object.assign(stats, { quality, fps: Math.round(1000 / typical) });
}

let made; // undefined until first asked for, null if this device cannot do it

// Draw the track as seen by `view`, and return the picture, or null if it cannot be drawn here.
// `shadows`: [{ s, up, glow }] for everyone riding, metres round the lap and up the track, and the light under their bike. `riders` as in rider.js.
export function drawSurface(setup, view, shadows, density, { riders = [], lapsToGo = 0, night = false } = {}) {
  if (typeof document === 'undefined') return null;
  if (made === undefined) {
    made = create(setup);
    if (!made) stats.plain = 'no graphics chip available';
  }
  if (!made || made.gl.isContextLost()) return null;
  keepUp();
  if (!made) return null;
  const { canvas, gl, mesh } = made;
  const scale = quality * Math.min(density, Math.sqrt(MAX_PIXELS / (view.width * view.height)));
  const w = Math.max(1, Math.round(view.width * scale));
  const h = Math.max(1, Math.round(view.height * scale));
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  made.skyline(night);
  gl.useProgram(made.program);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  made.matrix = viewMatrix(view);
  gl.uniformMatrix4fv(made.uView, false, made.matrix);
  gl.uniform3f(made.uEye, view.eye.x, view.eye.y, view.eye.z);
  const list = new Float32Array(MAX_SHADOWS * 3);
  shadows.slice(0, MAX_SHADOWS).forEach(({ s, up }, i) => list.set([((s % LAP_M) + LAP_M) % LAP_M, up, 1], i * 3));
  gl.uniform3fv(made.uShadow, list);
  const pools = new Float32Array(MAX_SHADOWS * 3);
  if (night) shadows.slice(0, MAX_SHADOWS).forEach(({ glow }, i) => pools.set(glow, i * 3));
  gl.uniform3fv(made.uGlow, pools);
  gl.uniform1f(made.uNight, night ? 1 : 0);
  gl.uniform1i(made.uLand, night ? 7 : 2);
  gl.uniform1f(made.uTime, (performance.now() / 1000) % 1000);
  gl.uniform4f(made.uLook, view.width / 2 / view.focal, view.height / 2 / -view.focal, (view.horizon - view.height / 2) / view.focal, 0);
  gl.uniform2f(made.uAhead, view.fx, view.fy);
  gl.uniform2f(made.uLean, Math.cos(view.lean), Math.sin(view.lean));
  gl.uniform1f(made.uLandReady, (night ? made.nightReady : made.landReady) ? 1 : 0);
  gl.uniform1f(made.uBlimpReady, made.blimpReady ? 1 : 0);
  gl.uniform1f(made.uBlimp, Math.PI - 0.12 * Math.sin(performance.now() / 40000)); // off the back straight, nosing along
  const draw = (name) => gl.drawElements(gl.TRIANGLES, mesh[name].length, gl.UNSIGNED_INT, mesh.start[name] * 4);
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST); // the landscape and the floor lie behind everything
  draw('land');
  draw('floor');
  gl.enable(gl.BLEND);
  draw('shade');
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
  draw('solid');
  if (night) draw('masts');
  made.infield.draw(made.matrix, view.eye, lapsToGo, night);
  // Parked bikes, leaving out those behind you, and everyone racing.
  const ahead = made.infield.bikes.filter(({ x, y }) => (x - view.eye.x) * view.fx + (y - view.eye.y) * view.fy > -1);
  made.drawRiders(made.matrix, view.eye, [...ahead, ...riders], night);
  gl.useProgram(made.program);
  if (made.spritesReady) {
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    draw('people');
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.colorMask(false, false, false, true); // their soft edges leave the picture see-through: make it solid again
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
  }
  gl.enable(gl.BLEND);
  gl.depthMask(false);
  draw('glass');
  if (night) draw('glow');
  gl.depthMask(true);
  stats.ready = true;
  return canvas;
}
