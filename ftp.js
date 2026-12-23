// The rider's FTP, shared by the race and interval screens.
const KEY = 'velour.ftp';
export const DEFAULT_FTP = 150;
export const validFtp = (w) => w >= 50 && w <= 500;

let current = DEFAULT_FTP;
try {
  const stored = Number(localStorage.getItem(KEY));
  if (validFtp(stored)) current = stored;
} catch {
  // storage blocked: keep the default
}

export const getFtp = () => current;

export function setFtp(watts) {
  if (!validFtp(watts)) return;
  current = watts;
  try {
    localStorage.setItem(KEY, String(watts));
  } catch {
    // not remembered, but still used now
  }
  window.dispatchEvent(new CustomEvent('ftp-changed'));
}
