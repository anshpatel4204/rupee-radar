// Instant start (v4.4): the last data a page showed, kept on this device so
// the page can draw it straight away and then update it from the server.
//
// One copy per page, for the signed-in person only (another account on the
// same browser never sees it). Cleared on sign-out. Reading and writing
// never throw: without storage the page just waits for the server.

const PREFIX = 'rr-snap:';
const FORMAT = 1;
const MAX_CHARS = 1_500_000; // about 3 MB of storage: well inside the quota

export function readSnapshot(userId, page) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFIX + page));
    if (saved?.v === FORMAT && saved.user === userId && saved.data) return saved.data;
  } catch {
    /* none, or unreadable */
  }
  return null;
}

export function writeSnapshot(userId, page, data) {
  try {
    const text = JSON.stringify({ v: FORMAT, user: userId, at: Date.now(), data });
    if (text.length > MAX_CHARS) {
      window.localStorage.removeItem(PREFIX + page);
      return;
    }
    window.localStorage.setItem(PREFIX + page, text);
  } catch {
    /* storage full or blocked: next time the page just waits */
  }
}

export function clearSnapshots() {
  try {
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* nothing to clear */
  }
}
