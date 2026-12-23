// Interval workouts and the clock that steps through them. Pure, so it runs in Node tests.
// Power is a percentage of the rider's FTP.

const step = (label, seconds, pct) => ({ label, seconds, pct });
const repeat = (times, hard, easy) =>
  Array.from({ length: times }, (_, i) => [
    step(`Hard ${i + 1}/${times}`, hard[0], hard[1]),
    step(`Easy ${i + 1}/${times}`, easy[0], easy[1]),
  ]).flat();
const workout = (id, name, warmUp, main, coolDown) => ({
  id,
  name,
  steps: [step('Warm up', warmUp, 55), ...main, step('Cool down', coolDown, 45)],
});

export const WORKOUTS = [
  workout('30-30', '30 / 30s', 180, repeat(8, [30, 130], [30, 50]), 180),
  workout('tabata', 'Tabata 20 / 10', 300, repeat(8, [20, 150], [10, 40]), 240),
  workout('minutes', '1-minute repeats', 240, repeat(5, [60, 115], [90, 50]), 180),
  workout('2km', '2 km sharpener', 240, repeat(3, [120, 105], [120, 50]), 180),
  workout('sweetspot', 'Sweet spot 2 × 10 min', 600, repeat(2, [600, 90], [300, 55]), 300),
  workout('endurance30', 'Endurance 30 min', 300, [step('Steady', 1200, 65)], 300),
  workout('endurance45', 'Endurance 45 min', 300, [step('Steady', 2100, 65)], 300),
  workout('easy30', 'Easy spin 30 min', 300, [step('Easy', 1200, 50)], 300),
];

// Ramp test: an easy warm-up, then one-minute steps in fixed watts until the rider cannot hold one.
export const RAMP_TEST = {
  id: 'ramp',
  name: 'Ramp test (find your FTP)',
  ramp: true,
  steps: [
    { label: 'Warm up', seconds: 300, watts: 80 },
    ...Array.from({ length: 30 }, (_, i) => ({ label: `Ramp minute ${i + 1}`, seconds: 60, watts: 100 + 20 * i })),
  ],
};
export const MIN_RAMP_S = 180; // a shorter effort says nothing useful about FTP

// Best average power over any full minute, from (watts, seconds) samples.
export function createMeter(windowS = 60) {
  const samples = [];
  let time = 0;
  let energy = 0;
  return {
    best: 0,
    add(watts, seconds) {
      samples.push([watts, seconds]);
      time += seconds;
      energy += watts * seconds;
      while (time - samples[0][1] >= windowS - 1e-6) {
        const [w, s] = samples.shift();
        time -= s;
        energy -= w * s;
      }
      if (time >= windowS - 1e-6) this.best = Math.max(this.best, energy / time);
    },
  };
}
export const ftpFromRamp = (bestMinute) => Math.round(bestMinute * 0.75);

export const totalSeconds = (steps) => steps.reduce((sum, s) => sum + s.seconds, 0);

export function createRun(workoutToRun) {
  return { steps: workoutToRun.steps, index: 0, left: workoutToRun.steps[0].seconds, done: false };
}

// Move on by `seconds` of pedalling.
export function advanceRun(run, seconds) {
  let remaining = seconds;
  while (!run.done && remaining > 0) {
    const used = Math.min(run.left, remaining);
    run.left -= used;
    remaining -= used;
    if (run.left <= 1e-9) skipStep(run);
  }
  return run;
}

export function skipStep(run) {
  if (run.index + 1 >= run.steps.length) {
    run.done = true;
    run.left = 0;
  } else {
    run.index += 1;
    run.left = run.steps[run.index].seconds;
  }
  return run;
}

export const secondsRemaining = (run) =>
  run.done ? 0 : run.left + totalSeconds(run.steps.slice(run.index + 1));

// Target in watts, with the rider's harder/easier adjustment, kept within sane limits.
export const targetWatts = (pct, ftp, intensity) =>
  Math.min(800, Math.max(40, Math.round((pct * ftp * intensity) / 10000)));

// Ramp steps are fixed watts; workout steps are relative to FTP.
export const stepWatts = (s, ftp, intensity) => s.watts ?? targetWatts(s.pct, ftp, intensity);
