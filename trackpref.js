// Whether workouts and cardio show the track behind the numbers. One choice for every screen that offers it.
const KEY = 'velour.workout-track';
let on = true;
try {
  on = localStorage.getItem(KEY) !== 'off';
} catch {
  // keep the default
}

export const trackOn = () => on;

const tick = () => {
  for (const box of document.querySelectorAll('.on-track')) box.checked = on;
};

export function setTrackOn(value) {
  on = value;
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off');
  } catch {
    // not remembered
  }
  tick();
  window.dispatchEvent(new CustomEvent('track-choice'));
}

for (const box of document.querySelectorAll('.on-track')) box.addEventListener('change', () => setTrackOn(box.checked));
tick();
