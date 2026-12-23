// Coming back to the app after an update: reload into the new version, never in the middle of a ride.
const CHECK_EVERY_MS = 10 * 60 * 1000;

const versionOf = (text) => Number(/ride\.js\?v=(\d+)/.exec(text)?.[1] ?? 0);
const running = versionOf(document.querySelector('script[src^="ride.js"]')?.getAttribute('src') ?? '');
// A race, a workout or a cardio session in progress.
const busy = () => document.body.dataset.phase === 'riding' || document.body.dataset.workout === 'on';

let waiting = false; // a newer version is out, waiting for the ride to end
let lastCheck = 0;

async function check() {
  if (waiting || document.visibilityState !== 'visible' || Date.now() - lastCheck < 5000) return;
  lastCheck = Date.now();
  try {
    const response = await fetch(`./?update=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok || versionOf(await response.text()) <= running) return;
  } catch {
    return; // offline: carry on with this version
  }
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  waiting = true;
  const reload = () => {
    if (busy()) return setTimeout(reload, 5000);
    location.reload();
  };
  reload();
}

document.addEventListener('visibilitychange', check);
addEventListener('pageshow', check);
addEventListener('focus', check);
setInterval(check, CHECK_EVERY_MS);
