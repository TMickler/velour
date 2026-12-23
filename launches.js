// Shows the launch log in Settings: what the page noted (index.html) beside what the service worker noted (sw.js).
const $ = (id) => document.getElementById(id);
const time = (at) => new Date(at).toLocaleTimeString([], { hour12: false });

async function describe() {
  let pages = [];
  let asks = [];
  try {
    pages = JSON.parse(localStorage.getItem('velour-launches')) || [];
    const saved = await (await caches.open('log-velour')).match('launch-log');
    if (saved) asks = await saved.json();
  } catch {
    // show what there is
  }
  const lines = [
    ...pages.map((p) => ({
      at: p.at,
      text: `PAGE  ${p.mode}, ${p.seen}, ${p.worker ? 'with' : 'no'} worker: ${p.steps.map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}s`).join(', ')}`,
    })),
    ...asks.map((a) => ({ at: a.at, text: `ASKED ${a.from ? `answered from ${a.from} in ${(a.ms / 1000).toFixed(1)}s` : 'NOT ANSWERED'}` })),
  ].sort((a, b) => b.at - a.at);
  const browser = /(Chrome|Android)[^;)\s]*[ /]?[\d.]+/g;
  return [(navigator.userAgent.match(browser) || []).join(', '), ...lines.map((l) => `${time(l.at)} ${l.text}`)].join('\n');
}

async function show() {
  $('launches').textContent = await describe();
}

document.querySelector('[data-page=settingsPage]').addEventListener('click', show);
$('copyLaunches').addEventListener('click', async () => {
  await show();
  try {
    await navigator.clipboard.writeText($('launches').textContent);
    $('launchMessage').textContent = 'Copied.';
  } catch {
    $('launchMessage').textContent = 'Could not copy. A screenshot works too.';
  }
});
show();
