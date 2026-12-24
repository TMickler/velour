// The history charts and list on the Rides screen.
import { loadHistory, toHistoryCsv } from './history.js?v=31';
import { formatTime, distanceName } from './sim.js?v=31';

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

function describe(e) {
  if (e.type === 'race') return `${e.name} · ${formatTime(e.seconds)} · ${e.avgWatts} W`;
  if (e.type === 'ftp') return `FTP test · ${e.ftp} W (best minute ${e.bestMinute} W)`;
  return `${e.name} · ${formatTime(e.seconds)}`;
}

function render() {
  const list = loadHistory();
  const points = (type, key) => list.filter((e) => e.type === type).map((e) => ({ date: e.date, value: e[key] }));
  // Times only compare over one distance, and not with bunch races: chart whichever you rode last alone.
  const metres = (e) => e.metres ?? 2000; // before other distances were added
  const alone = list.filter((e) => e.type === 'race' && !/scratch/.test(e.name ?? ''));
  const latest = alone.length ? metres(alone.at(-1)) : 2000;
  $('raceChartTitle').textContent = `${distanceName(latest)} times (lower is faster)`;
  lineChart($('raceChart'), alone.filter((e) => metres(e) === latest).map((e) => ({ date: e.date, value: e.seconds })), (v) => formatTime(v));
  lineChart($('ftpChart'), points('ftp', 'ftp'), (v) => `${Math.round(v)} W`);
  $('historyList').replaceChildren(
    ...list.slice(-30).reverse().map((e) => {
      const item = document.createElement('li');
      item.textContent = `${day(e.date)} · ${describe(e)}`;
      return item;
    }),
  );
  $('exportHistory').disabled = !list.length;
}

$('exportHistory').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([toHistoryCsv(loadHistory())], { type: 'text/csv' }));
  link.download = 'velour-history.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});
window.addEventListener('history-changed', render);
render();
