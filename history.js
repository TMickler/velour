// Every race, workout and FTP test, kept in the browser.
import { DISTANCES, parseRecord } from './sim.js?v=36';

const KEY = 'velour.history';
const LIMIT = 500;

export function parseHistory(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list)
      ? list.filter((e) => ['race', 'ftp', 'workout'].includes(e?.type) && typeof e.date === 'string')
      : [];
  } catch {
    return [];
  }
}

export function toHistoryCsv(list) {
  const rows = list.map((e) =>
    [e.date, e.type, e.name ?? '', e.seconds ?? '', e.avgWatts ?? '', e.ftp ?? '', e.bestMinute ?? ''].join(','),
  );
  return ['date,type,name,seconds,average_watts,ftp,best_minute_watts', ...rows, ''].join('\n');
}

export function loadHistory() {
  try {
    return parseHistory(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function store(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-LIMIT)));
  } catch {
    // storage full or blocked: history is a nicety, the best ride is saved separately
  }
}

// The full record of each race (laps and power through it), for the Rides screen. Oldest go first when it fills up:
// a browser allows about five million characters in all, and the best rides must always fit.
const RIDES_KEY = 'velour.rides';
const RIDES_ROOM = 1.2e6;

// About one point a second is plenty to look at and to race against. Power is averaged so nothing is lost between.
export function thin(record) {
  const trace = [record.trace[0]];
  let sum = 0;
  let count = 0;
  record.trace.slice(1).forEach(([t, d, w], i, all) => {
    sum += w;
    count += 1;
    if (t - trace.at(-1)[0] < 0.99 && i < all.length - 1) return;
    trace.push([t, d, Math.round(sum / count)]);
    sum = 0;
    count = 0;
  });
  return { ...record, trace };
}

function loadRides() {
  try {
    const list = JSON.parse(localStorage.getItem(RIDES_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function storeRides(list) {
  const texts = list.map((r) => JSON.stringify(r));
  let size = texts.reduce((sum, t) => sum + t.length, 0);
  while (texts.length && size > RIDES_ROOM) size -= texts.shift().length;
  try {
    localStorage.setItem(RIDES_KEY, `[${texts.join(',')}]`);
  } catch {
    // storage full or blocked: the ride still shows in the list, without its laps
  }
}

export const keepRide = (record) => storeRides([...loadRides(), thin(record)]);

// The record of the ride at `date`, or null. Rides from before they were all kept may still be a best or a last.
export function findRide(date) {
  const kept = loadRides().find((r) => r?.date === date);
  if (kept) return parseRecord(JSON.stringify(kept));
  for (const metres of DISTANCES) {
    for (const kind of ['best', 'last']) {
      const record = parseRecord(localStorage.getItem(`velour.${kind}.${metres}`));
      if (record?.date === date) return record;
    }
  }
  return null;
}

// Once: the bests and last rides from before every ride was kept.
export function adoptRides() {
  if (localStorage.getItem(RIDES_KEY) !== null) return;
  const old = new Map();
  for (const metres of DISTANCES) {
    for (const kind of ['best', 'last']) {
      const record = parseRecord(localStorage.getItem(`velour.${kind}.${metres}`));
      if (record) old.set(record.date, thin(record));
    }
  }
  if (old.size) storeRides([...old.values()].sort((a, b) => a.date.localeCompare(b.date)));
}

export function removeEntry(entry) {
  store(loadHistory().filter((e) => !(e.date === entry.date && e.type === entry.type)));
  storeRides(loadRides().filter((r) => r?.date !== entry.date));
  window.dispatchEvent(new CustomEvent('history-changed'));
}

export function addEntry(entry) {
  store([...loadHistory(), entry]);
  window.dispatchEvent(new CustomEvent('history-changed'));
}

// Rides saved before history existed appear in it once.
export function seedHistory(entries) {
  if (!loadHistory().length && entries.length) store(entries.sort((a, b) => a.date.localeCompare(b.date)));
}
