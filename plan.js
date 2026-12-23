// The training plan: what to ride, in order, and what counts as done. Pure, so it runs in Node tests.
import { WORKOUTS, RAMP_TEST, totalSeconds } from './workouts.js?v=29';

const workout = (id, why) => ({ kind: 'workout', id, why });
const race = (opponent, pct, why) => ({ kind: 'race', opponent, pct, why });

export const PLAN = {
  id: 'build4',
  name: '4-week 2 km build',
  weeks: [
    [
      workout('endurance30', 'Easy and steady. Builds the engine everything else runs on.'),
      workout('minutes', 'Hard minutes teach you to hold pursuit pace.'),
      race('steady', 95, 'A 2 km against an even-paced rival. Learn your pacing.'),
    ],
    [
      workout('endurance45', 'A longer steady ride.'),
      workout('30-30', 'Short, sharp efforts with quick recoveries.'),
      workout('sweetspot', 'Just under threshold: the best value for raising FTP.'),
    ],
    [
      workout('endurance45', 'Steady again, to absorb the work.'),
      workout('tabata', 'Very hard and very short. Builds your top end for the sprint.'),
      workout('2km', 'Race-pace blocks the length of a 2 km.'),
      race('field', 95, 'Race the bunch: sit on wheels, save energy, then sprint.'),
    ],
    [
      workout('easy30', 'A rest week. Spin easy so you are fresh for the test.'),
      workout('ramp', 'Find your new FTP. Every workout adjusts to it.'),
      race('ghost', null, 'Race your best 2 km. Fresh legs, new FTP: go for a record.'),
    ],
  ],
};

const OPPONENTS = { steady: 'computer, steady', fast: 'computer, fast start', strong: 'computer, strong finish' };

export function sessionName(session) {
  if (session.kind === 'race') {
    if (session.opponent === 'field') return 'Scratch race against the field';
    if (session.opponent === 'ghost') return '2 km against your best';
    return `2 km against the ${OPPONENTS[session.opponent]} (${session.pct}% FTP)`;
  }
  return session.id === 'ramp' ? RAMP_TEST.name : WORKOUTS.find((w) => w.id === session.id).name;
}

// Every session in order, with its week.
export const sessions = (plan = PLAN) => plan.weeks.flatMap((week, w) => week.map((s) => ({ ...s, week: w + 1 })));

export const createState = (now, ftp) => ({ plan: PLAN.id, started: now, ftpAtStart: ftp, done: {}, active: null });

// Index of the first session neither done nor skipped, or -1 when the plan is finished.
export const nextIndex = (state, list = sessions()) => list.findIndex((_, i) => !state.done[i]);

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export const rodeToday = (state, now) => Object.values(state.done).some((d) => d.how === 'done' && sameDay(d.date, now));

export function mark(state, index, how, date) {
  return { ...state, done: { ...state.done, [index]: { how, date } }, active: state.active === index ? null : state.active };
}

// Does a history entry complete a session? Most of a workout has to have been ridden.
export function completes(session, entry) {
  if (session.kind === 'race') return entry.type === 'race' && (session.opponent === 'field') === /scratch/.test(entry.name ?? '');
  if (session.id === 'ramp') return entry.type === 'ftp';
  if (entry.type !== 'workout') return false;
  const w = WORKOUTS.find((x) => x.id === session.id);
  return entry.name === w.name && entry.seconds >= 0.75 * totalSeconds(w.steps);
}

export function parseState(text) {
  try {
    const state = JSON.parse(text);
    return state?.plan === PLAN.id && typeof state.done === 'object' ? state : null;
  } catch {
    return null;
  }
}
