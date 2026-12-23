// Heart-rate packets, training zones and the time-in-zone timer. Pure, so it runs in Node tests.

// Heart Rate Measurement (0x2A37): flags, then the rate as 8 or 16 bits.
export function parseHeartRate(view) {
  if (view.byteLength < 2) return null;
  const wide = view.getUint8(0) & 0x01;
  if (wide && view.byteLength < 3) return null;
  const bpm = wide ? view.getUint16(1, true) : view.getUint8(1);
  return bpm > 0 ? bpm : null; // straps send 0 when they lose contact
}

// Shares of maximum heart rate.
export const ZONES = [
  { number: 1, name: 'Very easy', low: 0.5, high: 0.6 },
  { number: 2, name: 'Endurance', low: 0.6, high: 0.7 },
  { number: 3, name: 'Aerobic', low: 0.7, high: 0.8 },
  { number: 4, name: 'Hard', low: 0.8, high: 0.9 },
  { number: 5, name: 'Maximum', low: 0.9, high: 1 },
];

// Beats per minute covered by a zone, both ends included.
export function zoneRange(number, maxBpm) {
  const zone = ZONES[number - 1];
  return [Math.round(zone.low * maxBpm), number === 5 ? maxBpm : Math.round(zone.high * maxBpm) - 1];
}

export function zoneOf(bpm, maxBpm) {
  for (let number = 5; number >= 1; number -= 1) {
    if (bpm >= zoneRange(number, maxBpm)[0]) return number;
  }
  return 0;
}

export const createSession = (zone, targetSeconds) => ({ zone, targetSeconds, inZone: 0, total: 0, done: false });

// Count `seconds` at `bpm`. Returns 'below', 'in' or 'above' the target zone.
export function trackSession(session, seconds, bpm, maxBpm) {
  const [low, high] = zoneRange(session.zone, maxBpm);
  const where = bpm < low ? 'below' : bpm > high ? 'above' : 'in';
  if (!session.done) {
    session.total += seconds;
    if (where === 'in') session.inZone = Math.min(session.targetSeconds, session.inZone + seconds);
    session.done = session.inZone >= session.targetSeconds - 1e-9;
  }
  return where;
}
