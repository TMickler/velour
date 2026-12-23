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
];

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
