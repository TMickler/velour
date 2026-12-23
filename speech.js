// Spoken cues through the browser's built-in speech, switchable in Settings.
const KEY = 'velour.speech';

let on = true;
try {
  on = localStorage.getItem(KEY) !== 'off';
} catch {
  // storage blocked: speak by default
}

export const speechOn = () => on;

export function setSpeech(value) {
  on = value;
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off');
  } catch {
    // not remembered
  }
  if (!value) window.speechSynthesis?.cancel();
}

export function say(text) {
  if (!on || !window.speechSynthesis) return;
  window.speechSynthesis.cancel(); // a stale cue is worse than a clipped one
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

// 191.4 -> "3 minutes 11.4 seconds"
export function spokenTime(seconds) {
  const tenths = Math.round(seconds * 10);
  const m = Math.floor(tenths / 600);
  const s = ((tenths % 600) / 10).toFixed(1);
  return m ? `${m} minute${m === 1 ? '' : 's'} ${s} seconds` : `${s} seconds`;
}
