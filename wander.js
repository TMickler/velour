// How riders differ: nobody holds a perfect line, turns the same gear or sits as still as the next one.
// Everything follows the metres ridden, so a bike standing still does not sway.
const TURN = 2 * Math.PI;

// A steady number from 0 to 1 for a rider, different for each `n`.
const trait = (rider, n) => {
  const x = Math.sin((rider + 1) * 127.1 + n * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const MOST_M = 0.26; // nobody strays further than this from their lane: bikes side by side are 0.9 m apart

// Metres up the track from the lane's middle: a slow drift round the lap, a wander, and small corrections.
export function lineOf(rider, d) {
  const loose = 0.45 + 0.55 * trait(rider, 0); // some are tidier than others
  const wave = (n, metres, size) => size * Math.sin((d / (metres * (0.85 + 0.3 * trait(rider, n)))) * TURN + trait(rider, n + 10) * TURN);
  return loose * (wave(1, 110, 0.10) + wave(2, 38, 0.10) + wave(3, 15, 0.045));
}

// Metres ridden per turn of the pedals.
export const gearOf = (rider) => 6.4 + 1.3 * trait(rider, 4);

// Turns of the pedals so far.
export const pedalTurn = (rider, d) => d / gearOf(rider) + trait(rider, 5);

// Radians the bike is tipped to the left by the rider's own movement. `effort` is power over what they can sustain:
// quiet when cruising, thrown from side to side in a sprint.
export function rockOf(rider, d, effort = 1) {
  const hard = Math.min(1, Math.max(0, (effort - 0.95) / 0.85));
  const size = 0.016 + 0.014 * trait(rider, 6) + hard * (0.085 + 0.05 * trait(rider, 7));
  return size * Math.sin(pedalTurn(rider, d) * TURN);
}
