// The Plan screen: shows what to ride today, starts it, and ticks it off when it is done.
import * as plan from './plan.js?v=34';
import { loadHistory } from './history.js?v=34';
import { getFtp } from './ftp.js?v=34';

const KEY = 'velour.plan';
const $ = (id) => document.getElementById(id);
const list = plan.sessions();

let state = load();

function load() {
  try {
    return plan.parseState(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // not remembered
  }
}

const ensure = () => (state ??= plan.createState(new Date().toISOString(), getFtp()));

function render() {
  const s = state ?? plan.createState(new Date().toISOString(), getFtp());
  const next = plan.nextIndex(s, list);
  $('planTitle').textContent = plan.PLAN.name;
  const done = Object.values(s.done).filter((d) => d.how === 'done').length;
  $('today').hidden = next < 0;
  $('planFinished').hidden = next >= 0;
  if (next >= 0) {
    const session = list[next];
    const ofWeek = plan.PLAN.weeks[session.week - 1];
    const inWeek = list.slice(0, next + 1).filter((x) => x.week === session.week).length;
    $('planWeek').textContent = `Week ${session.week} of ${plan.PLAN.weeks.length} · ride ${inWeek} of ${ofWeek.length} · ${done} done so far`;
    $('todayLabel').textContent = plan.rodeToday(s, new Date().toISOString())
      ? 'Done for today. A rest day helps; or ride the next one when you are ready'
      : 'Today';
    $('todayName').textContent = plan.sessionName(session);
    $('todayWhy').textContent = session.why;
  } else {
    $('planWeek').textContent = `All ${list.length} sessions finished.`;
    const ftp = getFtp();
    const change = ftp - (s.ftpAtStart ?? ftp);
    $('planSummary').textContent = `Your FTP is ${ftp} W${change ? `, ${change > 0 ? 'up' : 'down'} ${Math.abs(change)} W since you started` : ''}. Start again for another block.`;
  }
  $('planList').replaceChildren(
    ...list.flatMap((session, i) => {
      const items = [];
      if (i === 0 || list[i - 1].week !== session.week) {
        const head = document.createElement('li');
        head.className = 'week';
        head.textContent = `Week ${session.week}`;
        items.push(head);
      }
      const item = document.createElement('li');
      const how = s.done[i]?.how;
      item.dataset.state = how ?? (i === next ? 'next' : '');
      item.textContent = `${how === 'done' ? '✓' : how === 'skipped' ? '–' : i === next ? '▶' : '·'} ${plan.sessionName(session)}`;
      items.push(item);
      return items;
    }),
  );
}

function setNote(text) {
  $('todayNote').textContent = text;
}

// Open the right screen with the session set up, and start it if the trainer is ready.
function go() {
  ensure();
  const index = plan.nextIndex(state, list);
  const session = list[index];
  state.active = index;
  state.activeAt = new Date().toISOString();
  save();
  if (session.kind === 'workout') {
    document.querySelector('[data-page=intervalsPage]').click();
    $('workout').value = session.id;
    $('workout').dispatchEvent(new Event('change'));
    if (!$('startWorkout').disabled) $('startWorkout').click();
  } else {
    document.querySelector('[data-page=racePage]').click();
    $('distance').value = 2000;
    $('opponent').value = session.opponent;
    if (session.pct) $('rivalPct').value = session.pct;
    $('opponent').dispatchEvent(new Event('change'));
    if (!$('start').disabled) $('start').click();
  }
  setNote($('startWorkout').disabled && $('start').disabled ? 'Connect the trainer, then press Start.' : '');
}

function markNext(how) {
  ensure();
  state = plan.mark(state, plan.nextIndex(state, list), how, new Date().toISOString());
  save();
  setNote('');
  render();
}

// A ride finished: if it was the session started from here, tick it off.
window.addEventListener('history-changed', () => {
  if (state?.active === null || state?.active === undefined) return;
  const entry = loadHistory().at(-1);
  if (!entry || entry.date < state.activeAt) return;
  const session = list[state.active];
  if (plan.completes(session, entry)) {
    state = plan.mark(state, state.active, 'done', entry.date);
    setNote(`Nice work: ${plan.sessionName(session)} done.`);
  } else if (entry.type === 'workout') {
    setNote('Not quite all of it. Ride it again, or mark it done.');
  }
  save();
  render();
});

$('todayGo').addEventListener('click', go);
$('todayDone').addEventListener('click', () => markNext('done'));
$('todaySkip').addEventListener('click', () => markNext('skipped'));
$('planRestart').addEventListener('click', () => {
  if (state && !confirm('Start the 4-week plan again from the beginning?')) return;
  state = plan.createState(new Date().toISOString(), getFtp());
  save();
  setNote('');
  render();
});
window.addEventListener('ftp-changed', render);
render();
