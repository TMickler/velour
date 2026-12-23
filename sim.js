// Pure simulation: no DOM, no Bluetooth, so it can be tested in Node.

export const LAP_M = 250;
export const RACE_M = 2000; // unless another distance is chosen
export const DISTANCES = [500, 1000, 2000, 3000, 4000, 5000, 10000];
export const distanceName = (m) => (m < 1000 ? `${m} m` : `${m / 1000} km`);

const G = 9.81;
const AIR_DENSITY = 1.2; // kg/m^3, a warm indoor track
const CRR = 0.0022; // tubular tyres on timber
const EFFICIENCY = 0.975; // drivetrain
const STEP_S = 0.05;
const TRACE_EVERY_S = 0.25;

export const DEFAULT_SETTINGS = { riderKg: 75, bikeKg: 8, cda: 0.23 };

// Force holding a rider back at speed v. `draft` scales the air drag: 1 alone, less on a wheel.
export function resistance(v, settings, draft = 1) {
  const mass = settings.riderKg + settings.bikeKg;
  return 0.5 * AIR_DENSITY * settings.cda * draft * v * v + CRR * mass * G;
}

// Watts at the pedals to go from v to `target` m/s over `seconds`, at that draft.
export function powerFor(v, target, seconds, settings, draft = 1) {
  const mass = settings.riderKg + settings.bikeKg;
  const speed = Math.max(v, 1);
  return ((0.5 * mass * (target * target - v * v)) / seconds + resistance(speed, settings, draft) * speed) / EFFICIENCY;
}

// One physics step. Working in kinetic energy avoids dividing by zero speed at the start.
// Negative watts slow the bike, as leaning back on fixed-gear pedals does.
export function nextSpeed(v, watts, settings, dt, draft = 1) {
  const mass = settings.riderKg + settings.bikeKg;
  const drag = v > 0 ? resistance(v, settings, draft) : 0;
  const energy = 0.5 * mass * v * v + (watts * EFFICIENCY - drag * v) * dt;
  return Math.sqrt((2 * Math.max(0, energy)) / mass);
}

// Speed held on `watts` alone, m/s.
export function steadySpeed(watts, settings) {
  let low = 0;
  let high = 30;
  for (let i = 0; i < 40; i += 1) {
    const v = (low + high) / 2;
    if ((resistance(v, settings) * v) / EFFICIENCY < watts) low = v;
    else high = v;
  }
  return low;
}

export function createRide(settings, raceM = RACE_M) {
  return {
    settings: { ...settings },
    raceM,
    t: 0, // seconds simulated
    d: 0, // metres covered
    v: 0, // m/s
    joules: 0,
    splits: [], // cumulative seconds at the end of each lap
    trace: [[0, 0, 0]], // [seconds, metres, watts]
    finished: false,
  };
}

export { STEP_S };

// Advance the ride to time `toT`. `powerAt(t)` gives the watts at ride time t,
// `draftAt(t)` the share of air drag the rider feels (1 unless on someone's wheel).
// `driveAt(watts)` can move the bike with a little more or less than was pedalled; what was pedalled is recorded.
export function advance(ride, toT, powerAt, draftAt = () => 1, driveAt = (watts) => watts) {
  const { raceM } = ride;
  while (!ride.finished && ride.t + STEP_S <= toT + 1e-9) {
    const watts = powerAt(ride.t);
    const v = nextSpeed(ride.v, driveAt(watts), ride.settings, STEP_S, draftAt(ride.t));
    const d = ride.d + ((ride.v + v) / 2) * STEP_S;
    const t = ride.t + STEP_S;

    // Interpolate the moment each lap line is crossed.
    let line = (ride.splits.length + 1) * LAP_M;
    while (line <= Math.min(d, raceM)) {
      ride.splits.push(ride.t + (STEP_S * (line - ride.d)) / (d - ride.d));
      line += LAP_M;
    }

    ride.v = v;
    if (ride.splits.length === raceM / LAP_M) {
      const end = ride.splits.at(-1);
      ride.joules += watts * (end - ride.t);
      ride.t = end;
      ride.d = raceM;
      ride.finished = true;
      ride.trace.push([end, raceM, watts]);
    } else {
      ride.joules += watts * STEP_S;
      ride.t = t;
      ride.d = d;
      if (t - ride.trace.at(-1)[0] >= TRACE_EVERY_S - 1e-9) ride.trace.push([t, d, watts]);
    }
  }
  return ride;
}

// How a computer rider spreads its effort, as a multiple of its power
// at a given fraction of the distance. Each averages about 1.
export const STYLES = {
  steady: () => 1,
  fast: (done) => 1.15 - 0.3 * done, // goes out hard, then fades
  strong: (done) => 0.85 + 0.3 * done, // builds to the finish
};

// A computer rider's whole race, in the same shape as a saved ride so it can be raced like a ghost.
export function computerRide(watts, style, settings, raceM = RACE_M) {
  const ride = createRide(settings, raceM);
  advance(ride, 3600, () => watts * STYLES[style](ride.d / raceM));
  return toRecord(ride, new Date(0).toISOString());
}

// Linear interpolation in a trace: find column `out` where column `key` equals x.
function lookup(trace, key, out, x) {
  if (x <= trace[0][key]) return trace[0][out];
  let lo = 0;
  let hi = trace.length - 1;
  if (x >= trace[hi][key]) return trace[hi][out];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (trace[mid][key] <= x) lo = mid;
    else hi = mid;
  }
  const span = trace[hi][key] - trace[lo][key];
  return trace[lo][out] + ((trace[hi][out] - trace[lo][out]) * (x - trace[lo][key])) / span;
}

export const timeAtDistance = (trace, d) => lookup(trace, 1, 0, d);
export const distanceAtTime = (trace, t) => lookup(trace, 0, 1, t);

export function toRecord(ride, date) {
  const round = (x, places) => Number(x.toFixed(places));
  return {
    app: 'velour',
    version: 1,
    date,
    time: round(ride.t, 3),
    avgWatts: Math.round(ride.joules / ride.t),
    settings: ride.settings,
    splits: ride.splits.map((s) => round(s, 3)),
    trace: ride.trace.map(([t, d, w]) => [round(t, 2), round(d, 2), w]),
  };
}

export const recordDistance = (record) => record.splits.length * LAP_M;

// Returns the record if it is a complete, usable ride, otherwise null.
export function parseRecord(text) {
  try {
    const r = JSON.parse(text);
    const numbers = (a) => Array.isArray(a) && a.every(Number.isFinite);
    const ok =
      r.app === 'velour' &&
      r.version === 1 &&
      typeof r.date === 'string' &&
      Number.isFinite(r.time) &&
      r.time > 0 &&
      Number.isFinite(r.avgWatts) &&
      numbers(r.splits) &&
      DISTANCES.includes(recordDistance(r)) &&
      Array.isArray(r.trace) &&
      r.trace.length > 1 &&
      r.trace.every((p) => numbers(p) && p.length === 3);
    return ok ? r : null;
  } catch {
    return null;
  }
}

export function toCsv(record) {
  const laps = record.splits.map((total, i) => {
    const lapTime = total - (record.splits[i - 1] ?? 0);
    return `${i + 1},${(i + 1) * LAP_M},${lapTime.toFixed(3)},${total.toFixed(3)}`;
  });
  const samples = record.trace.map(([t, d, w]) => `${t},${d},${w}`);
  return [
    'lap,metres,lap_seconds,total_seconds',
    ...laps,
    '',
    'seconds,metres,watts',
    ...samples,
    '',
  ].join('\n');
}

// 71.234 -> "1:11.23"
export function formatTime(seconds) {
  const hundredths = Math.round(seconds * 100);
  const m = Math.floor(hundredths / 6000);
  const s = ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
}

// Positive means behind the ghost.
export const formatGap = (seconds) => `${seconds >= 0 ? '+' : '−'}${Math.abs(seconds).toFixed(2)}`;

// Point on a 250 m oval, `d` metres after the finish line (middle of the home straight),
// riding anticlockwise. Metres, origin at the centre, y pointing down the screen.
export const STRAIGHT_M = 45;
export const BEND_R = (LAP_M - 2 * STRAIGHT_M) / (2 * Math.PI);

export function trackPoint(d) {
  const half = STRAIGHT_M / 2;
  const bend = Math.PI * BEND_R;
  let s = ((d % LAP_M) + LAP_M) % LAP_M;
  if (s < half) return { x: s, y: BEND_R };
  s -= half;
  if (s < bend) {
    const a = s / BEND_R;
    return { x: half + BEND_R * Math.sin(a), y: BEND_R * Math.cos(a) };
  }
  s -= bend;
  if (s < STRAIGHT_M) return { x: half - s, y: -BEND_R };
  s -= STRAIGHT_M;
  if (s < bend) {
    const a = s / BEND_R;
    return { x: -half - BEND_R * Math.sin(a), y: -BEND_R * Math.cos(a) };
  }
  s -= bend;
  return { x: -half + s, y: BEND_R };
}
