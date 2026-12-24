// The Rides screen: this week, every ride with its laps and power, bests and progress.
import { findRide, loadHistory, removeEntry, toHistoryCsv } from './history.js?v=36';
import { distanceName, formatTime, recordDistance } from './sim.js?v=36';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const day = (date) => new Date(date).toLocaleDateString([], { month: 'short', day: 'numeric' });

function el(name, attributes, text) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

// One series over successive attempts. Tap or hover a point to read it.
function lineChart(host, points, format) {
  host.replaceChildren();
  if (!points.length) {
    host.textContent = 'Nothing yet.';
    return;
  }
  const W = 520;
  const H = 180;
  const left = 56;
  const right = 16;
  const top = 26;
  const bottom = 24;
  const values = points.map((p) => p.value);
  let low = Math.min(...values);
  let high = Math.max(...values);
  const pad = (high - low) * 0.1 || high * 0.05 || 1;
  low -= pad;
  high += pad;
  const x = (i) => (points.length === 1 ? (left + W - right) / 2 : left + (i * (W - left - right)) / (points.length - 1));
  const y = (v) => top + ((high - v) * (H - top - bottom)) / (high - low);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  for (const v of [low + pad, high - pad]) {
    svg.append(
      el('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), class: 'grid' }),
      el('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, format(v)),
    );
  }
  svg.append(el('text', { x: left, y: H - 6 }, day(points[0].date)));
  if (points.length > 1) svg.append(el('text', { x: W - right, y: H - 6, 'text-anchor': 'end' }, day(points.at(-1).date)));
  svg.append(el('polyline', { points: points.map((p, i) => `${x(i)},${y(p.value)}`).join(' '), class: 'series' }));
  const readout = el('text', { x: W - right, y: 14, 'text-anchor': 'end', class: 'readout' });
  const show = (p) => (readout.textContent = `${day(p.date)} · ${format(p.value)}`);
  show(points.at(-1));
  points.forEach((p, i) => {
    const hit = el('circle', { cx: x(i), cy: y(p.value), r: 14, fill: 'transparent' });
    hit.addEventListener('pointerenter', () => show(p));
    hit.addEventListener('click', () => show(p));
    svg.append(el('circle', { cx: x(i), cy: y(p.value), r: 4.5, class: 'dot' }), hit);
  });
  svg.append(readout);
  host.append(svg);
}

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const tile = (value, label, note) => {
  const box = make('div', 'tile');
  box.append(make('b', '', value), make('span', '', label));
  if (note) box.append(make('small', '', note));
  return box;
};
const button = (text, className, act) => {
  const node = make('button', className, text);
  node.addEventListener('click', () => act(node));
  return node;
};
const table = (heads, rows) => {
  const node = make('table', 'laps');
  const head = node.createTHead().insertRow();
  for (const text of heads) head.append(make('th', '', text));
  const body = node.createTBody();
  for (const cells of rows) {
    const row = body.insertRow();
    for (const cell of cells) {
      const td = row.insertCell();
      if (typeof cell === 'object') td.append(cell);
      else td.textContent = cell;
    }
  }
  return node;
};
const minutes = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const signed = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`;
const metres = (e) => e.metres ?? 2000; // before other distances were added
const bunch = (e) => /scratch/.test(e.name ?? '');
const same = (a, b) => a && b && a.date === b.date && a.type === b.type;
const TYPES = { race: 'Race', ftp: 'FTP test', workout: 'Workout' };

const PAGE = 12;
let filter = '';
let shown = PAGE;
let chosen = null; // the ride opened beside the list
let distance = null; // charted; null: whichever was last ridden alone

function figure(e) {
  if (e.type === 'race') return [formatTime(e.seconds), `${e.avgWatts} W`];
  if (e.type === 'ftp') return [`${e.ftp} W`, 'FTP'];
  return [minutes(e.seconds), 'ridden'];
}

// The fastest race alone at each distance: bunch races are drafted, so they do not compare.
function bestsOf(list) {
  const bests = new Map();
  for (const e of list) {
    if (e.type !== 'race' || bunch(e)) continue;
    const best = bests.get(metres(e));
    if (!best || e.seconds < best.seconds) bests.set(metres(e), e);
  }
  return new Map([...bests].sort((a, b) => a[0] - b[0]));
}

// This week against last, Monday to Sunday.
function drawWeek(list) {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const before = new Date(monday);
  before.setDate(before.getDate() - 7);
  const sums = (from, to) => {
    const some = list.filter((e) => new Date(e.date) >= from && new Date(e.date) < to);
    const total = (key) => some.reduce((sum, e) => sum + key(e), 0);
    return { rides: some.length, minutes: Math.round(total((e) => e.seconds ?? 0) / 60), km: total((e) => (e.type === 'race' ? metres(e) : 0)) / 1000 };
  };
  const now = sums(monday, new Date(8.64e15));
  const last = sums(before, monday);
  const tests = list.filter((e) => e.type === 'ftp');
  const change = tests.length > 1 ? tests.at(-1).ftp - tests.at(-2).ftp : 0;
  $('weekTiles').replaceChildren(
    tile(now.rides, 'rides this week', `${last.rides} last week`),
    tile(`${now.minutes} min`, 'ridden this week', `${last.minutes} min last week`),
    tile(`${now.km} km`, 'raced this week', `${last.km} km last week`),
    tile(tests.length ? `${tests.at(-1).ftp} W` : '--', 'last FTP test', tests.length > 1 ? `${change < 0 ? '−' : '+'}${Math.abs(change)} W on the one before` : tests.length ? day(tests[0].date) : 'none yet'),
  );
}

// Power through a race, with a line at each lap. Touch or hover to read a moment.
function powerChart(record) {
  const W = 620;
  const H = 210;
  const left = 46;
  const right = 10;
  const top = 26;
  const bottom = 24;
  const points = record.trace;
  const lap = 250;
  const long = recordDistance(record);
  const step = [50, 100, 200, 250, 500].find((s) => Math.max(...points.map((p) => p[2])) <= s * 4) ?? 1000;
  const high = step * Math.max(1, Math.ceil(Math.max(...points.map((p) => p[2])) / step));
  const x = (d) => left + (Math.min(d, long) * (W - left - right)) / long;
  const y = (w) => top + ((high - w) * (H - top - bottom)) / high;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Power through the race' });
  for (let w = 0; w <= high; w += step) {
    svg.append(el('line', { x1: left, x2: W - right, y1: y(w), y2: y(w), class: 'grid' }), el('text', { x: left - 8, y: y(w) + 4, 'text-anchor': 'end' }, w));
  }
  const every = Math.ceil(record.splits.length / 10);
  for (let i = 0; i < record.splits.length; i += every) {
    svg.append(el('text', { x: x((i + 0.5) * lap), y: H - 6, 'text-anchor': 'middle' }, record.splits.length > 12 ? i + 1 : `Lap ${i + 1}`));
    if (i) svg.append(el('line', { x1: x(i * lap), x2: x(i * lap), y1: top, y2: H - bottom, class: 'grid' }));
  }
  const mean = y(record.avgWatts);
  svg.append(
    el('line', { x1: left, x2: W - right, y1: mean, y2: mean, class: 'mean' }),
    el('polyline', { points: points.slice(1).map((p) => `${x(p[1]).toFixed(1)},${y(p[2]).toFixed(1)}`).join(' '), class: 'series' }),
  );
  const cursor = el('line', { y1: top, y2: H - bottom, class: 'cursor', visibility: 'hidden' });
  const dot = el('circle', { r: 4.5, class: 'dot', visibility: 'hidden' });
  const readout = el('text', { x: W - right, y: 14, 'text-anchor': 'end', class: 'readout' });
  const rest = () => {
    readout.textContent = `Dashed: average ${record.avgWatts} W`;
    for (const mark of [cursor, dot]) mark.setAttribute('visibility', 'hidden');
  };
  const read = (event) => {
    const box = svg.getBoundingClientRect();
    const d = ((((event.clientX - box.left) * W) / box.width - left) * long) / (W - left - right);
    const p = points.slice(1).reduce((a, b) => (Math.abs(b[1] - d) < Math.abs(a[1] - d) ? b : a));
    readout.textContent = `${formatTime(p[0])} · ${Math.round(Math.min(p[1], long))} m · ${p[2]} W`;
    for (const [key, value] of [['x1', x(p[1])], ['x2', x(p[1])], ['visibility', 'visible']]) cursor.setAttribute(key, value);
    for (const [key, value] of [['cx', x(p[1])], ['cy', y(p[2])], ['visibility', 'visible']]) dot.setAttribute(key, value);
  };
  rest();
  svg.addEventListener('pointerdown', read);
  svg.addEventListener('pointermove', read);
  svg.addEventListener('pointerleave', rest);
  svg.append(cursor, dot, readout);
  const host = make('div', 'chart power-chart');
  host.append(svg);
  return host;
}

function lapTable(record) {
  const times = record.splits.map((t, i) => t - (record.splits[i - 1] ?? 0));
  const quickest = Math.min(...times);
  return table(['Lap', 'Time', 'Total', 'Speed', 'Power'], times.map((t, i) => {
    const from = record.splits[i] - t;
    const part = record.trace.filter((p) => p[0] > from && p[0] <= record.splits[i]);
    const power = part.length ? `${Math.round(part.reduce((sum, p) => sum + p[2], 0) / part.length)} W` : '';
    return [i + 1, t === quickest ? make('b', '', `${t.toFixed(2)} fastest`) : t.toFixed(2), formatTime(record.splits[i]), `${(900 / t).toFixed(1)} km/h`, power];
  }));
}

function drawDetail(list) {
  const e = chosen;
  const host = $('rideDetail');
  if (!e) {
    host.replaceChildren(make('p', '', 'Your races, workouts and FTP tests show up here once you have ridden one.'));
    return;
  }
  const when = new Date(e.date).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const parts = [make('h2', '', e.name || TYPES[e.type]), make('p', 'when', when)];
  const tiles = make('div', 'tiles');
  const actions = make('div', 'ride-actions');
  if (e.type === 'race') {
    const record = findRide(e.date);
    const best = bestsOf(list).get(metres(e));
    tiles.append(tile(formatTime(e.seconds), 'time', bunch(e) || !best ? '' : same(e, best) ? 'your best' : `${signed(e.seconds - best.seconds)} s on your best`));
    const kg = record?.settings?.riderKg;
    tiles.append(tile(`${e.avgWatts} W`, 'average', kg ? `${(e.avgWatts / kg).toFixed(1)} W/kg` : ''));
    const top = e.maxWatts ?? (record && Math.max(...record.trace.map((p) => p[2])));
    if (top) tiles.append(tile(`${top} W`, 'highest'));
    tiles.append(tile(((metres(e) * 3.6) / e.seconds).toFixed(1), 'km/h average'));
    parts.push(tiles);
    if (record) {
      parts.push(make('h3', '', 'Power (W)'), powerChart(record), make('h3', '', 'Laps'), lapTable(record));
      actions.append(
        button('Race this ride', 'small', () => window.dispatchEvent(new CustomEvent('chase-ride', { detail: record }))),
        button('Export (CSV)', 'secondary small', () => window.dispatchEvent(new CustomEvent('export-ride', { detail: record }))),
      );
    } else {
      parts.push(make('p', '', 'Laps and power were not kept for this one. They are for every race from now on.'));
    }
  } else if (e.type === 'ftp') {
    const before = list.filter((o) => o.type === 'ftp' && o.date < e.date).at(-1);
    tiles.append(tile(`${e.ftp} W`, 'FTP', before ? `${e.ftp < before.ftp ? '−' : '+'}${Math.abs(e.ftp - before.ftp)} W on the one before` : 'your first test'), tile(`${e.bestMinute} W`, 'best minute'));
    parts.push(tiles);
  } else {
    const times = list.filter((o) => o.type === 'workout' && o.name === e.name);
    tiles.append(tile(minutes(e.seconds), 'ridden'), tile(times.length, times.length === 1 ? 'time done' : 'times done', times.length > 1 ? `first on ${day(times[0].date)}` : ''));
    parts.push(tiles);
  }
  actions.append(button('Delete', 'secondary small', (node) => {
    if (node.dataset.sure) {
      chosen = null;
      removeEntry(e);
      return;
    }
    node.dataset.sure = 'yes';
    node.textContent = 'Tap again to delete';
    setTimeout(() => {
      delete node.dataset.sure;
      node.textContent = 'Delete';
    }, 4000);
  }));
  parts.splice(parts.indexOf(tiles) + 1, 0, actions);
  host.replaceChildren(...parts);
}

function drawList(list) {
  const some = list.filter((e) => !filter || e.type === filter).reverse();
  const bests = bestsOf(list);
  $('historyList').replaceChildren(
    ...some.slice(0, shown).map((e) => {
      const [value, unit] = figure(e);
      const row = button('', 'ride', () => {
        chosen = e;
        render();
        $('rideDetail').scrollIntoView({ block: 'nearest' });
      });
      const name = make('span', 'name', e.name || TYPES[e.type]);
      if (same(e, bests.get(metres(e)))) name.append(make('em', '', 'Best'));
      name.append(make('small', '', new Date(e.date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })));
      const result = make('span', 'result', value);
      result.append(make('small', '', unit));
      row.append(name, result);
      row.setAttribute('aria-pressed', !!same(e, chosen));
      const item = make('li');
      item.append(row);
      return item;
    }),
  );
  if (!some.length) $('historyList').append(make('li', '', 'Nothing yet.'));
  $('moreRides').hidden = some.length <= shown;
  for (const b of $('rideFilter').children) b.setAttribute('aria-pressed', b.dataset.type === filter);
}

function drawBests(list) {
  const rows = [...bestsOf(list)].map(([m, e]) => [
    distanceName(m), make('b', '', formatTime(e.seconds)), `${e.avgWatts} W`, day(e.date),
    button('Open', 'secondary small', () => {
      chosen = e;
      render();
      $('rideDetail').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }),
  ]);
  $('bests').replaceChildren(rows.length ? table(['Distance', 'Time', 'Power', 'Date', ''], rows) : make('p', '', 'Race alone, a ghost or the computer to set one.'));
}

// Times only compare over one distance, and not with bunch races.
function drawCharts(list) {
  const alone = list.filter((e) => e.type === 'race' && !bunch(e));
  const ridden = [...new Set(alone.map(metres))].sort((a, b) => a - b);
  const m = ridden.includes(distance) ? distance : alone.length ? metres(alone.at(-1)) : 2000;
  $('raceChartTitle').textContent = `${distanceName(m)} times (lower is faster)`;
  $('chartDistance').hidden = ridden.length < 2;
  $('chartDistance').replaceChildren(...ridden.map((each) => {
    const chip = button(distanceName(each), '', () => {
      distance = each;
      drawCharts(list);
    });
    chip.setAttribute('aria-pressed', each === m);
    return chip;
  }));
  lineChart($('raceChart'), alone.filter((e) => metres(e) === m).map((e) => ({ date: e.date, value: e.seconds })), (v) => formatTime(v));
  lineChart($('ftpChart'), list.filter((e) => e.type === 'ftp').map((e) => ({ date: e.date, value: e.ftp })), (v) => `${Math.round(v)} W`);
}

function render() {
  const list = loadHistory();
  chosen = list.find((e) => same(e, chosen)) ?? list.at(-1) ?? null;
  drawWeek(list);
  drawList(list);
  drawDetail(list);
  drawBests(list);
  drawCharts(list);
  $('exportHistory').disabled = !list.length;
}

for (const chip of $('rideFilter').children) {
  chip.addEventListener('click', () => {
    filter = chip.dataset.type;
    shown = PAGE;
    render();
  });
}
$('moreRides').addEventListener('click', () => {
  shown += PAGE * 2;
  render();
});
$('exportHistory').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([toHistoryCsv(loadHistory())], { type: 'text/csv' }));
  link.download = 'velour-history.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});
window.addEventListener('history-changed', () => {
  chosen = null; // open the newest
  render();
});
render();
