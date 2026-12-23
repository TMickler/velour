// Every race, workout and FTP test, kept in the browser.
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

export function addEntry(entry) {
  store([...loadHistory(), entry]);
  window.dispatchEvent(new CustomEvent('history-changed'));
}

// Rides saved before history existed appear in it once.
export function seedHistory(entries) {
  if (!loadHistory().length && entries.length) store(entries.sort((a, b) => a.date.localeCompare(b.date)));
}
