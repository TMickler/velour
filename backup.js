// Everything the app has saved, as one file, and back again.
const PREFIX = 'velour.'; // github.io is shared by all your pages, so only these keys are ours

const ourKeys = (storage) =>
  Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key.startsWith(PREFIX));

export function makeBackup(storage, date) {
  const data = Object.fromEntries(ourKeys(storage).map((key) => [key, storage.getItem(key)]));
  return { app: 'velour-backup', version: 1, date, data };
}

// The backup if the file is a sound one, otherwise null.
export function parseBackup(text) {
  try {
    const backup = JSON.parse(text);
    const entries = Object.entries(backup.data);
    const ok =
      backup.app === 'velour-backup' &&
      backup.version === 1 &&
      entries.length > 0 &&
      entries.every(([key, value]) => key.startsWith(PREFIX) && typeof value === 'string');
    return ok ? backup : null;
  } catch {
    return null;
  }
}

// Replace what is saved with the backup. If it cannot all be written, nothing changes.
export function applyBackup(storage, backup) {
  const before = makeBackup(storage, '').data;
  const write = (data) => {
    for (const key of ourKeys(storage)) storage.removeItem(key);
    for (const [key, value] of Object.entries(data)) storage.setItem(key, value);
  };
  try {
    write(backup.data);
  } catch (err) {
    write(before);
    throw err;
  }
}

function setUp() {
  const $ = (id) => document.getElementById(id);
  const say = (text) => ($('backupMessage').textContent = text);

  // Ask Android not to clear the app's data when storage runs low.
  navigator.storage?.persist?.().catch(() => {});

  $('backupAll').addEventListener('click', () => {
    const date = new Date().toISOString();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(makeBackup(localStorage, date))], { type: 'application/json' }));
    link.download = `velour-backup-${date.slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    say(`Saved ${link.download} to your downloads.`);
  });

  $('restoreAll').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    const backup = parseBackup(await file.text());
    if (!backup) return say('That file is not a Velour backup.');
    const when = new Date(backup.date).toLocaleDateString();
    if (!confirm(`Replace everything saved here with the backup from ${when}?`)) return;
    try {
      applyBackup(localStorage, backup);
    } catch (err) {
      return say(`Could not restore: ${err.message}`);
    }
    location.reload(); // every screen reads its saved values at start-up
  });
}

if (typeof document !== 'undefined') setUp();
