// A scratch race: you and a field of computer riders, all on one track, with drafting.
// Pure, so it runs in Node tests.
import * as sim from './sim.js?v=40';

export const BIKE_M = 1.8; // front wheel to back wheel
const EFFORT_SHOWN_S = 1.5; // a rider takes this long to get out of the saddle
export const LANE_M = 0.9; // one rider's width up the banking
const BESIDE_M = BIKE_M + 0.1; // closer than this, wheels overlap and riders must be side by side
const SEE_M = 60; // a rider further ahead than this is a break, not a wheel to sit on
const YOUR_TURN_S = 4; // on the front, before someone comes through to take over
const DRAFT_BUILDS_S = 1.5; // it takes a moment to settle into someone's shelter
const DRAFT_FADES_S = 0.6;
const SWING_POWER = 0.65; // off the front, sitting up to drop back
const THROUGH_POWER = 1.4; // times what they can hold, coming through to take over
const ATTACK_EVERY_S = 220; // for each rider with the legs for it, on average
const LANES_PER_S = 2;
const LANE_HOLDS_S = 1; // the track below must stay clear this long before a rider moves back down
const LANE_SHOWN_S = 0.22; // softens the start and end of a move, on screen only
const EASY_LAP_M = 250; // ridden together before the race
const EASY_PACE = 0.82; // of the speed the field's power would hold
const EASY_RAMP_S = 8;

const NAMES = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elena', 'Felipe', 'Gabi', 'Hugo'];
const COLOURS = ['#f0b429', '#3fb950', '#a371f7', '#58a6ff', '#f0f3f6', '#f778ba', '#56d4dd', '#ff7b72'];

// Share of air drag felt `gap` metres behind the back wheel of the rider ahead.
// `inLine` riders in a close line ahead shelter a little more than one.
export function draftFactor(gap, inLine = 1) {
  if (!(gap > -0.3)) return 1;
  const saving = (0.33 + 0.04 * Math.min(2, inLine - 1)) * Math.exp(-Math.max(0, gap) / 7);
  return 1 - saving;
}

// A repeatable random sequence, so a race can be tested.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `watts` is the field's typical sustainable power. Rider 0 is you.
export function createField({ watts, settings, count = 6, seed = Date.now(), raceM = sim.RACE_M }) {
  const rand = random(seed);
  const from = (low, high) => low + (high - low) * rand();
  const riders = [{ name: 'You', colour: '#f85149', you: true, ride: sim.createRide(settings, raceM) }];
  for (let i = 0; i < count; i += 1) {
    const cp = watts * from(0.92, 1.08);
    const wMax = from(12000, 18000);
    riders.push({
      name: NAMES[i % NAMES.length],
      colour: COLOURS[i % COLOURS.length],
      ride: sim.createRide({ riderKg: from(62, 82), bikeKg: 8, cda: from(0.22, 0.26) }, raceM),
      cp,
      wMax,
      wBal: wMax,
      peak: cp * from(2.3,3),
      sprintAt: from(120,280), // metres to go when it jumps
      pullFor: from(12, 26), // seconds on the front before swinging off
      mode: 'ride',
      timer: 0,
      watts: 0,
    });
  }
  for (const [i, r] of riders.entries()) {
    // Two by two behind the line, half on the inside and half a lane up. You are in the second pair.
    const slot = i === 0 ? 2 : i <= 2 ? i - 1 : i;
    const lane = slot % 2;
    const behind = Math.floor(slot / 2) * (BIKE_M + 1.1) + lane * 0.7;
    Object.assign(r, { behind, lane, laneNow: lane, laneSoft: lane, laneShown: lane, clearFor: 0, draft: 1, rolled: 0, effort: 1 });
  }
  const easyV = EASY_PACE * sim.steadySpeed(watts, settings);
  const field = { t: 0, raceM, riders, you: riders[0], rand, watts, yourWatts: 0, pushing: false, easyV, easyS: EASY_LAP_M / easyV + EASY_RAMP_S / 2 };
  rollUp(field, 0);
  return field;
}

// What is drawn moves smoothly between the steps of the simulation, which are too far apart to show one by one.
const remember = (r) => (r.was = { pos: r.pos, lane: r.laneShown, effort: r.effort });
export function shownAt(field, r, t) {
  const k = Math.min(1, Math.max(-1, (t - field.t) / sim.STEP_S)); // one step late, so there is always a next one
  const mix = (from, to) => from + (to - from) * k;
  return { pos: mix(r.was.pos, r.pos), lane: mix(r.was.lane, r.laneShown), effort: mix(r.was.effort, r.effort) };
}

// A rolling start: everyone rides an easy lap together, and the race is on when the front reaches the line,
// `left` seconds from now. Nobody can be dropped before then.
export function rollUp(field, left) {
  const t = Math.max(0, field.easyS - left);
  const v = field.easyV * Math.min(1, t / EASY_RAMP_S);
  const done = t < EASY_RAMP_S ? (v * t) / 2 : field.easyV * (t - EASY_RAMP_S / 2);
  for (const r of field.riders) {
    r.ride.v = v;
    r.ride.d = done - EASY_LAP_M - r.behind;
    r.ride.trace = [[0, r.ride.d, 0]];
    r.pos = r.ride.d;
    remember(r);
  }
}

// Metres from r to o the short way round the track, whoever has ridden more laps: over 0 is in front.
const LAP = sim.LAP_M;
export const between = (r, o) => ((((o.pos - r.pos + LAP / 2) % LAP) + LAP) % LAP) - LAP / 2;
// A lap or more down on r: in the way, but not someone to race or to follow.
const lapped = (r, o) => o.pos < r.pos - LAP / 2;

const ahead = (r, others, test) => {
  let best = null;
  for (const o of others) {
    if (o !== r && between(r, o) > 0 && test(o) && (!best || between(r, o) < between(r, best))) best = o;
  }
  return best;
};

// Everyone from front to back. On a loop that starts after the biggest gap.
function inOrder(riders) {
  const spot = (r) => ((r.pos % LAP) + LAP) % LAP;
  const order = [...riders].sort((a, b) => spot(b) - spot(a) || b.pos - a.pos);
  const room = order.map((r, i) => (i ? spot(order[i - 1]) - spot(r) : spot(order.at(-1)) + LAP - spot(r)));
  const first = room.indexOf(Math.max(...room));
  return [...order.slice(first), ...order.slice(0, first)];
}

// Side by side when wheels overlap: whoever is further back moves up the track.
function placeLanes(field, dt) {
  const order = inOrder(field.riders);
  const placed = [];
  for (const r of order) {
    let lane = r.mode === 'swing' ? 2 : 0;
    // Never drop down onto a rider who is alongside.
    for (const o of order) {
      if (o !== r && Math.abs(between(r, o)) < BESIDE_M && o.laneNow < r.laneNow - 0.1) {
        lane = Math.max(lane, Math.ceil(o.laneNow + 0.9));
      }
    }
    // Look a moment ahead too, so a rider closing fast moves out before the wheels touch.
    const clash = (o) => {
      const now = between(r, o);
      const soon = now + (o.ride.v - r.ride.v) * 0.8;
      return Math.abs(now) < BESIDE_M || (now > 0 && soon < BESIDE_M && !(r.you && now > BESIDE_M && !passing(field) && !lapped(r, o)));
    };
    while (placed.some((o) => clash(o) && Math.abs(o.lane - lane) < 0.9)) lane += 1;
    r.clearFor = lane < r.lane ? r.clearFor + dt : 0;
    if (r.clearFor > 0 && r.clearFor < LANE_HOLDS_S && !placed.some((o) => clash(o) && Math.abs(o.lane - r.lane) < 0.9)) lane = r.lane;
    r.lane = lane;
    placed.push(r);
    const move = Math.sign(lane - r.laneNow) * Math.min(Math.abs(lane - r.laneNow), LANES_PER_S * dt);
    r.laneNow += move;
    r.laneSoft += ((r.laneNow - r.laneSoft) * dt) / LANE_SHOWN_S;
    r.laneShown += ((r.laneSoft - r.laneShown) * dt) / LANE_SHOWN_S;
  }
}

function setDrafts(field, dt) {
  for (const r of field.riders) {
    const sameLane = (o) => Math.abs(o.laneNow - r.laneNow) < 0.6;
    const front = ahead(r, field.riders, sameLane);
    let target = 1;
    if (front) {
      let inLine = 1;
      for (let x = front, next; (next = ahead(x, field.riders, sameLane)) && between(x, next) - BIKE_M < 3; x = next) inLine += 1;
      target = draftFactor(between(r, front) - BIKE_M, inLine);
    }
    r.draft += ((target - r.draft) * dt) / (target < r.draft ? DRAFT_BUILDS_S : DRAFT_FADES_S);
  }
}

const coming = (field) => field.riders.find((o) => o.mode === 'relieve');

// Whoever is next behind you comes past you and `front`, and you both follow.
function sendThrough(field, front) {
  if (coming(field)) return;
  const { you } = field;
  const near = field.riders.filter((o) => !o.you && o !== front && o.mode === 'ride' && !lapped(front, o) && between(you, o) < 0 && between(you, o) > -10);
  if (!near.length) return;
  const next = near.reduce((a, o) => (between(you, o) > between(you, a) ? o : a));
  Object.assign(next, { mode: 'relieve', timer: 0, past: front });
}

// What a computer rider pushes this instant: wheel-sitting, pulls, attacks and the sprint.
function decide(field, r, dt) {
  const { ride } = r;
  const toGo = field.raceM - ride.d;
  const maxPower = r.cp + (r.wBal / r.wMax) * (r.peak - r.cp);
  // Riders alongside count too, so whoever is a little behind drops in line rather than riding abreast.
  const wheel = ahead(r, field.riders, (o) => o.mode !== 'swing' && between(r, o) < SEE_M && !o.ride.finished && !lapped(r, o));
  const behind = field.riders.filter((o) => o !== r && between(r, o) < 0 && between(r, o) > -6 && !lapped(r, o) && !lapped(o, r) && o.mode !== 'swing');
  r.timer += dt;

  if (toGo <= r.sprintAt) {
    r.mode = 'sprint';
    return maxPower;
  }
  if (r.mode === 'attack') {
    if (r.timer < r.attackFor) return Math.min(maxPower, r.cp * r.attackPower);
    r.mode = 'ride';
  }
  if (r.mode === 'relieve') {
    // Coming through to take over: keep at it until clear of whoever was on the front.
    if (between(r.past, r) < BIKE_M + 0.3 && r.timer < 14) return Math.min(maxPower, r.cp * THROUGH_POWER);
    r.mode = 'ride';
  }
  if (r.mode === 'swing') {
    // Drift up and back until the line has gone past, then join the back of it.
    if (behind.length && r.timer < 25) return r.cp * SWING_POWER;
    r.mode = 'ride';
    r.timer = 0;
  }
  // Now and then, someone with legs left tries to get away.
  const fresh = r.wBal > 0.7 * r.wMax;
  if (fresh && toGo > 450 && toGo < field.raceM - 300 && field.rand() < dt / ATTACK_EVERY_S) {
    Object.assign(r, { mode: 'attack', timer: 0, attackFor: 8 + field.rand() * 8, attackPower: 1.45 + field.rand() * 0.2 });
    return Math.min(maxPower, r.cp * r.attackPower);
  }

  if (!wheel) {
    // On the front: set the pace, and hand it over after a turn if anyone is sitting on.
    if (r.mode !== 'lead') Object.assign(r, { mode: 'lead', timer: 0 });
    if (r.timer > r.pullFor && behind.length && toGo > 600) {
      // Never leave you on the front unasked: if you are next in line and not pushing, someone comes past you both.
      const next = behind.reduce((a, o) => (between(r, o) > between(r, a) ? o : a));
      if (!next.you || field.pushing) {
        Object.assign(r, { mode: 'swing', timer: 0 });
        return r.cp * SWING_POWER;
      }
      sendThrough(field, r);
      r.timer = 0;
    }
    return r.cp * (0.98 + 0.1 * (ride.d / field.raceM)); // a turn on the front can be above CP
  }
  // Your turn on the front is short: then whoever is on your wheel comes through.
  if (wheel.you && !lapped(wheel, r) && !ahead(wheel, field.riders, (o) => between(wheel, o) < SEE_M && !lapped(wheel, o))) {
    if (r.mode !== 'wait') Object.assign(r, { mode: 'wait', timer: 0 });
    if (r.timer > YOUR_TURN_S && !coming(field) && !field.pushing) { // you keep the front for as long as you push
      Object.assign(r, { mode: 'relieve', timer: 0, past: wheel });
      return Math.min(maxPower, r.cp * THROUGH_POWER);
    }
  } else if (r.mode !== 'ride') {
    Object.assign(r, { mode: 'ride', timer: 0 });
  }
  // Hold half a metre off the wheel ahead; close bigger gaps briskly but within reason.
  const gap = between(r, wheel) - BIKE_M;
  // Alongside: ease off a little and slot in behind. Otherwise close up to the wheel.
  const target = gap < 0 ? wheel.ride.v - 0.4 : wheel.ride.v + Math.max(-1.5, Math.min(gap > 5 ? 3 : 1.5, (gap - 0.6) * 0.6));
  const want = sim.powerFor(ride.v, target, 1.5, ride.settings, r.draft);
  const cap = gap > 5 ? Math.min(maxPower, r.cp * 1.3) : Math.min(maxPower, r.cp * 1.5);
  return Math.max(-100, Math.min(cap, want)); // below zero: leaning on the pedals
}

// Help with holding a wheel. Power read once a second is too coarse to judge half a metre by, so near a
// wheel you are kept HOLD_M behind it: given up to 30% more than you push, or held back as if leaning on
// the pedals. Push harder than the field's typical power for a moment and it lets go, so all of it counts.
const HOLD_M = 1;
const HOLD_WITHIN_M = 12;
const HOLD_BACK_W = 150;
export const PASS_AT = 1.08; // times the field's typical power, to come past
const SETTLE_AT = 1.02; // and to settle back onto a wheel
const PUSH_OVER_S = 3; // power is averaged over about this long, so one uneven stroke is not a move
const SPRINT_M = 300;
const passing = (field) => field.pushing || field.raceM - field.you.ride.d < SPRINT_M;

function feelPush(field, watts, dt) {
  field.yourWatts += ((watts - field.yourWatts) * dt) / PUSH_OVER_S;
  field.pushing = field.yourWatts > field.watts * (field.pushing ? SETTLE_AT : PASS_AT);
}

function holdWheel(field, watts) {
  const you = field.you;
  if (watts <= 0) return watts;
  const wheel = ahead(you, field.riders, (o) => o.mode !== 'swing' && !o.ride.finished && !lapped(you, o) && between(you, o) > BIKE_M - 0.3);
  const gap = wheel ? between(you, wheel) - BIKE_M : Infinity;
  if (gap > HOLD_WITHIN_M) return watts;
  const target = wheel.ride.v + Math.max(-0.6, Math.min(1, (gap - HOLD_M) * 0.5));
  const want = sim.powerFor(you.ride.v, target, 1.5, you.ride.settings, you.draft);
  return Math.max(passing(field) ? watts : -HOLD_BACK_W, Math.min(watts * 1.3, want));
}

function stepRider(r, watts, dt, drive = watts) {
  const { ride } = r;
  if (ride.finished) {
    // Rolling on past the line, easing up.
    ride.v *= 1 - 0.15 * dt;
    r.rolled += ride.v * dt;
  } else {
    sim.advance(ride, ride.t + sim.STEP_S, () => watts, () => r.draft, () => drive);
  }
  r.watts = watts;
  if (r.cp) r.effort += (((ride.finished ? 0 : watts / r.cp) - r.effort) * dt) / EFFORT_SHOWN_S;
  r.pos = ride.d + r.rolled;
}

// Simulate everyone up to `toT`. `powerAt(t)` gives your watts; you ride whatever you push.
export function advanceField(field, toT, powerAt) {
  const dt = sim.STEP_S;
  while (field.t + dt <= toT + 1e-9) {
    field.riders.forEach(remember);
    placeLanes(field, dt);
    setDrafts(field, dt);
    // Everyone decides from the same moment, then everyone moves.
    const yourWatts = powerAt(field.t);
    feelPush(field, yourWatts, dt);
    const drive = holdWheel(field, yourWatts);
    const plans = field.riders.map((r) => (r.you ? yourWatts : decide(field, r, dt)));
    field.riders.forEach((r, i) => {
      if (!r.you) {
        const over = plans[i] - r.cp;
        r.wBal = Math.min(r.wMax, Math.max(0, r.wBal - (over > 0 ? over : over * 0.4) * dt));
      }
      stepRider(r, plans[i], dt, r.you ? drive : plans[i]);
    });
    field.t += dt;
  }
  return field;
}

// What is going on around you and what to do about it: { kind, text }, or null before and after the race.
export function advice(field) {
  const { you } = field;
  const toGo = field.raceM - you.ride.d;
  if (you.ride.finished || field.t === 0) return null;
  if (toGo < SPRINT_M) return { kind: 'sprint', text: 'Sprint for the line!' };
  const racing = (o) => o.mode !== 'swing' && !o.ride.finished && !lapped(you, o);
  const wheel = ahead(you, field.riders, (o) => racing(o) && between(you, o) < SEE_M && (between(you, o) > BIKE_M - 0.3 || o.mode !== 'relieve'));
  const helper = coming(field);
  const pass = Math.round(field.watts * PASS_AT);
  if (!wheel) {
    if (helper && !field.pushing) return { kind: 'through', text: `${helper.name} takes over. Ease off, follow` };
    const chaser = field.riders.filter((o) => o !== you && racing(o) && between(you, o) < 0).sort((a, b) => between(you, b) - between(you, a))[0];
    const gap = chaser ? -between(you, chaser) - BIKE_M : Infinity;
    if (gap > 8) return { kind: 'away', text: 'You have broken away. Keep it going' };
    if (field.pushing) return { kind: 'lead', text: `You lead. Under ${Math.round(field.watts * SETTLE_AT)} W hands it over` };
    return { kind: 'hand', text: 'You lead. Someone will take over' };
  }
  const gap = between(you, wheel) - BIKE_M;
  if (field.pushing && gap < 4) return { kind: 'pass', text: `Going past ${wheel.name}` };
  if (gap < 4) return { kind: 'wheel', text: `On ${wheel.name}'s wheel. Rest, or ${pass} W to pass` };
  if (gap < 30) return { kind: 'gap', text: `${Math.round(gap)} m to ${wheel.name}. Push to get on` };
  return { kind: 'dropped', text: 'Off the back. Ride your own pace' };
}

// 1 for the leader. Riders past the line are ahead of anyone still racing.
export function position(field, rider = field.you) {
  const key = (r) => (r.ride.finished ? 1e6 - r.ride.t : r.pos);
  return 1 + field.riders.filter((o) => o !== rider && key(o) > key(rider)).length;
}

// Once you have crossed the line: let the others finish, and return everyone in order.
export function results(field) {
  for (let i = 0; i < 4000 && field.riders.some((r) => !r.ride.finished); i += 1) {
    advanceField(field, field.t + sim.STEP_S, () => 0);
  }
  return [...field.riders].sort((a, b) => (a.ride.finished ? a.ride.t : 1e9) - (b.ride.finished ? b.ride.t : 1e9));
}

export const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
