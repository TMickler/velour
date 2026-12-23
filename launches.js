// Shows the launch log in Settings: how far each opening of the app got, as noted by index.html.
const $ = (id) => document.getElementById(id);
const time = (at) => new Date(at).toLocaleTimeString([], { hour12: false });

function describe() {
  let launches = [];
  try {
    launches = JSON.parse(localStorage.getItem('velour-launches')) || [];
  } catch {
    // nothing to show
  }
  const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
  const lines = launches.reverse().map((l) =>
    `${time(l.at)} ${l.mode}, ${l.seen}, ${l.worker ? 'with' : 'no'} worker: ${l.steps.map(([name, ms]) => `${name} ${seconds(ms)}`).join(', ')}`);
  return [navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? '', ...lines].join('\n');
}

function show() {
  $('launches').textContent = describe();
}

document.querySelector('[data-page=settingsPage]').addEventListener('click', show);
$('copyLaunches').addEventListener('click', async () => {
  show();
  try {
    await navigator.clipboard.writeText($('launches').textContent);
    $('launchMessage').textContent = 'Copied.';
  } catch {
    $('launchMessage').textContent = 'Could not copy. A screenshot works too.';
  }
});
show();
