// Who the signed-in person is, for the header and the profile page.

// White initials on each of these pass WCAG AA (contrast 5.2:1 or more).
const AVATAR_COLORS = [
  '#5B4B9A', '#1F7A5C', '#2F5DA8', '#A4283F', '#8A5A12',
  '#6529A9', '#0E6E7A', '#8C0779', '#4E6B1F', '#B0442A',
];

const NAME_CACHE_PREFIX = 'rr-name:';

// The name to show: what they saved on the profile page, else the name they
// gave at sign-up, else nothing (callers fall back to the email).
export function displayNameOf(profile, user) {
  return (profile?.display_name || user?.user_metadata?.display_name || '').trim();
}

// "Ansh Patel" → "AP", "ansh" → "A", "अंश पटेल" → "अप". Falls back to the
// first letter of the email. Splits by grapheme so combined characters
// (Devanagari, Gujarati, emoji) stay whole.
export function initialsOf(name, email = '') {
  const source = (name || '').trim() || String(email).split('@')[0];
  const words = source.split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return '?';
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
  const first = (word) => (segmenter ? segmenter.segment(word)[Symbol.iterator]().next().value?.segment : word[0]) || '';
  const letters = words.length > 1 ? first(words[0]) + first(words[words.length - 1]) : first(words[0]);
  return letters.toLocaleUpperCase();
}

// The same person always gets the same colour.
export function avatarColorFor(seed) {
  let hash = 0;
  for (const char of String(seed)) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

// Remember the name per user so the header can show it before the
// profile loads. Best effort: storage can be full or blocked.
export function cachedName(userId) {
  try {
    return localStorage.getItem(NAME_CACHE_PREFIX + userId) || '';
  } catch {
    return '';
  }
}

export function cacheName(userId, name) {
  try {
    if (name) localStorage.setItem(NAME_CACHE_PREFIX + userId, name);
    else localStorage.removeItem(NAME_CACHE_PREFIX + userId);
  } catch {
    /* ignore */
  }
}
