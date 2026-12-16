// Display preferences: theme, number format, date format, time zone and
// language. They are saved on the profile row, so they follow the person to
// every device. A copy is kept in localStorage so each page can paint and
// format correctly on its first frame, before the profile has loaded
// (js/theme-init.js reads the same copy for the theme).

const STORAGE_KEY = 'rr-prefs';

export const PREF_KEYS = ['theme', 'number_format', 'date_format', 'timezone', 'language'];

export const DEFAULT_PREFS = Object.freeze({
  theme: 'system',
  number_format: 'indian',
  date_format: 'd_mon_yyyy',
  timezone: 'Asia/Kolkata',
  language: 'en',
});

const ALLOWED = {
  theme: ['system', 'light', 'dark'],
  number_format: ['indian', 'international'],
  date_format: ['d_mon_yyyy', 'dd_mm_yyyy', 'yyyy_mm_dd'],
  language: ['en', 'hi', 'gu'],
};

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------

// Browsers still list some zones by their old names (Chrome says
// "Asia/Calcutta"). Show and save the current name when the browser
// understands it.
const RENAMED = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Africa/Asmera': 'Africa/Asmara',
  'America/Coral_Harbour': 'America/Atikokan',
};

const validZones = new Map();
export function isValidTimeZone(zone) {
  if (typeof zone !== 'string' || !zone || zone.length > 64) return false;
  if (!validZones.has(zone)) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      validZones.set(zone, true);
    } catch {
      validZones.set(zone, false);
    }
  }
  return validZones.get(zone);
}

export function normalizeTimeZone(zone) {
  const modern = RENAMED[zone];
  return modern && isValidTimeZone(modern) ? modern : zone;
}

// The zone this device is set to, or null if the browser won't say.
export function deviceTimeZone() {
  try {
    const zone = normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    return isValidTimeZone(zone) ? zone : null;
  } catch {
    return null;
  }
}

// "UTC+05:30" for a zone, right now (it changes with daylight saving).
export function utcOffsetLabel(zone, at = new Date()) {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName');
    const value = part ? part.value : 'GMT';
    return value === 'GMT' ? 'UTC' : value.replace('GMT', 'UTC').replace('-', '−');
  } catch {
    return '';
  }
}

// "Asia/Kolkata" → "Kolkata"; "America/Indiana/Knox" → "Knox, Indiana"
export function cityOf(zone) {
  const parts = zone.split('/');
  if (parts.length === 1) return zone.replace(/_/g, ' ');
  return parts.slice(1).reverse().join(', ').replace(/_/g, ' ');
}

export function regionOf(zone) {
  return zone.includes('/') ? zone.split('/')[0] : 'Other';
}

// Every zone the browser knows, current names, sorted by region then city.
export function listTimeZones() {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  const set = new Set(zones.map(normalizeTimeZone));
  set.add('UTC');
  set.add(DEFAULT_PREFS.timezone);
  return [...set]
    .filter(isValidTimeZone)
    .sort((a, b) => regionOf(a).localeCompare(regionOf(b)) || cityOf(a).localeCompare(cityOf(b)));
}

// ---------------------------------------------------------------------------
// Current preferences
// ---------------------------------------------------------------------------

function sanitize(raw) {
  const out = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, allowed] of Object.entries(ALLOWED)) {
    if (allowed.includes(raw[key])) out[key] = raw[key];
  }
  const zone = normalizeTimeZone(raw.timezone);
  if (isValidTimeZone(zone)) out.timezone = zone;
  return out;
}

function readCache() {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeCache(prefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked: the prefs still apply to this page */
  }
}

let current = Object.freeze(sanitize(readCache()));
const listeners = new Set();

export function getPrefs() {
  return current;
}

// fn(prefs, changedKeys) runs whenever a preference changes, so a page can
// re-render its amounts and dates. Returns a function that unsubscribes.
export function onPrefsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

const darkQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function paintTheme(pref) {
  const root = document.documentElement;
  root.dataset.themePref = pref;
  root.dataset.theme = pref === 'dark' || (pref === 'system' && darkQuery?.matches) ? 'dark' : 'light';
  // The phone's browser bar follows (js/theme-init.js adds the tag).
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.dataset.theme === 'dark' ? '#13111C' : '#F1F0F6');
}

function applyTheme(pref, { animate = false } = {}) {
  const root = document.documentElement;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const wouldChange = (pref === 'dark' || (pref === 'system' && darkQuery?.matches) ? 'dark' : 'light') !== root.dataset.theme;
  // A short cross-fade when the person switches the theme themselves.
  if (animate && wouldChange && !reduce && typeof document.startViewTransition === 'function') {
    document.startViewTransition(() => paintTheme(pref));
  } else {
    paintTheme(pref);
  }
}

// ---------------------------------------------------------------------------
// Applying changes
// ---------------------------------------------------------------------------

// Preferences the person changed on this page. A profile that was fetched
// before the change (and arrives after it) must not undo them.
const changedHere = new Set();

// source: a profile row, or just the fields that changed.
// options.local: the person just changed these, here or in another tab, so
//   they win over a profile load that is still on its way.
// options.animate: cross-fade a theme change (when the person clicked it).
// Returns the keys that changed.
export function applyPrefs(source, { local = false, animate = false } = {}) {
  if (!source) return [];
  const merged = { ...current };
  for (const key of PREF_KEYS) {
    if (source[key] === undefined || source[key] === null) continue;
    if (local) changedHere.add(key);
    else if (changedHere.has(key)) continue;
    merged[key] = source[key];
  }
  const next = sanitize(merged);
  const changed = PREF_KEYS.filter((key) => next[key] !== current[key]);
  writeCache(next);
  // The theme is checked even when nothing changed, in case theme-init.js
  // didn't run (an old cached page) or another tab changed it.
  if (changed.includes('theme') || document.documentElement.dataset.themePref !== next.theme) {
    applyTheme(next.theme, { animate });
  }
  if (!changed.length) return changed;
  current = Object.freeze(next);
  notify(changed);
  return changed;
}

function notify(changed) {
  for (const fn of listeners) {
    try {
      fn(current, changed);
    } catch (error) {
      console.error(error);
    }
  }
}

// ---------------------------------------------------------------------------
// Privacy mode: every amount shown as ₹•••• until shown again. Kept on this
// device only, not on the profile, so hiding amounts on a shared laptop
// doesn't hide them on your phone. Pages hear about it through
// onPrefsChange (changed = ['privacy']) and redraw, like a number format change.
// ---------------------------------------------------------------------------

const HIDE_KEY = 'rr-hide-amounts';

function readHidden() {
  try {
    return window.localStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return false;
  }
}

let hidden = readHidden();
document.documentElement.dataset.amounts = hidden ? 'hidden' : 'shown';

export function amountsHidden() {
  return hidden;
}

function paintHidden(on) {
  hidden = on;
  document.documentElement.dataset.amounts = on ? 'hidden' : 'shown';
  notify(['privacy']);
}

export function setAmountsHidden(on) {
  if (Boolean(on) === hidden) return;
  try {
    if (on) window.localStorage.setItem(HIDE_KEY, '1');
    else window.localStorage.removeItem(HIDE_KEY);
  } catch {
    /* storage blocked: hidden on this page only */
  }
  paintHidden(Boolean(on));
}

// Another tab saved new preferences, or hid or showed amounts: follow it here too.
window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) applyPrefs(sanitize(readCache()), { local: true });
  if (event.key === HIDE_KEY && (event.newValue === '1') !== hidden) paintHidden(event.newValue === '1');
});
