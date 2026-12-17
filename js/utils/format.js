// Money is stored in paise (integers). ₹1,250.50 → 125050.
//
// How amounts and dates look follows the person's preferences (js/prefs.js):
// Indian (₹1,23,456.00) or international (₹123,456.00) grouping, their date
// format, and their time zone for "today". Exports always stay ISO.

import { getPrefs, amountsHidden } from '../prefs.js?v=__ASSET_VERSION__';
import { t } from '../i18n.js?v=__ASSET_VERSION__';

const MAX_PAISE = 100_000_000_000; // ₹100 crore, matches the database check

// Formatters are slow to build, so each one is made once and reused.
const formatters = new Map();
function memo(kind, locale, options) {
  const key = `${kind}|${locale}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) {
    f = kind === 'number' ? new Intl.NumberFormat(locale, options) : new Intl.DateTimeFormat(locale, options);
    formatters.set(key, f);
  }
  return f;
}

// Digit grouping comes from the number format, never from the language,
// so Hindi and Gujarati pages keep the same ₹1,23,456.00.
function numberLocale() {
  return getPrefs().number_format === 'international' ? 'en-US' : 'en-IN';
}

// Month and weekday names come from the language (Latin digits throughout).
const DATE_LOCALES = { en: 'en-IN', hi: 'hi-IN-u-nu-latn', gu: 'gu-IN-u-nu-latn' };
export function dateLocale() {
  return DATE_LOCALES[getPrefs().language] || DATE_LOCALES.en;
}

const MONEY = { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 };

// Privacy mode (js/prefs.js): every amount is the same four dots, so not
// even its length gives the size away. Exports use their own formatting
// and are never hidden.
const HIDDEN = '₹••••';

export function formatPaise(paise) {
  if (amountsHidden()) return HIDDEN;
  return memo('number', numberLocale(), MONEY).format((paise || 0) / 100);
}

// "+₹40,000.00" for income, "−₹420.00" for expense
export function formatSigned(paise, type) {
  const sign = type === 'income' ? '+' : '−';
  if (amountsHidden()) return sign + HIDDEN;
  return sign + memo('number', numberLocale(), MONEY).format(Math.abs(paise) / 100);
}

// Counts: 1,234 / 1,23,456 / 123,456
export function formatCount(n) {
  return memo('number', numberLocale(), { maximumFractionDigits: 0 }).format(n || 0);
}

// Chart axis labels: ₹50K, ₹1.5L, ₹2Cr (Indian) or ₹150K, ₹20M (international)
export function formatCompactPaise(paise) {
  if (amountsHidden()) return '₹••';
  return `₹${memo('number', numberLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(Math.round(paise / 100))}`;
}

// An example amount for the preferences page.
export function formatPaiseAs(paise, numberFormat) {
  return memo('number', numberFormat === 'international' ? 'en-US' : 'en-IN', MONEY).format(paise / 100);
}

// Accepts "1250", "1,250.5", "₹ 1,250.50". Returns paise or null when invalid.
export function parseRupeesToPaise(input) {
  const cleaned = String(input ?? '').replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ''] = cleaned.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > MAX_PAISE) return null;
  return paise;
}

// Like parseRupeesToPaise, but allows 0 and negative amounts ("-5,000").
// Used for the starting balance. Returns paise or null when invalid.
export function parseSignedRupeesToPaise(input) {
  const cleaned = String(input ?? '').replace(/[,\s₹]/g, '').replace(/^−/, '-');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const negative = cleaned.startsWith('-');
  const [whole, fraction = ''] = cleaned.replace('-', '').split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise > MAX_PAISE) return null;
  return negative && paise ? -paise : paise;
}

export function paiseToInput(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  return `${sign}${rupees}.${rest}`;
}

// ---------- Dates ----------
//
// Transaction dates are calendar dates ("2026-12-04"), not moments, so they
// are never shifted between time zones. Only "today" depends on the time zone
// chosen on the profile page.

const pad = (n) => String(n).padStart(2, '0');

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// { y, m, d } of today in the person's time zone.
function todayParts() {
  const zone = getPrefs().timezone;
  let parts;
  try {
    parts = memo('date', 'en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date());
  } catch {
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
  }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

export function todayISO() {
  const { y, m, d } = todayParts();
  return `${y}-${pad(m)}-${pad(d)}`;
}

// "2026-12-04", -1 → "2026-12-03" (pure calendar arithmetic)
export function shiftDay(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + delta));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function currentMonthKey() {
  const { y, m } = todayParts();
  return `${y}-${pad(m)}`;
}

export function isValidMonthKey(key) {
  return typeof key === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
}

export function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

// { from: '2026-12-01', to: '2027-01-01' } → use date >= from and date < to
export function monthRange(key) {
  return { from: `${key}-01`, to: `${shiftMonth(key, 1)}-01` };
}

// "December 2026"
export function formatMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return memo('date', dateLocale(), { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}

// "December" (no year)
export function formatMonthName(key) {
  const [y, m] = key.split('-').map(Number);
  return memo('date', dateLocale(), { month: 'long' }).format(new Date(y, m - 1, 1));
}

// "Dec" (chart axis)
export function formatMonthShort(key) {
  const [y, m] = key.split('-').map(Number);
  return memo('date', dateLocale(), { month: 'short' }).format(new Date(y, m - 1, 1));
}

// A full date in the chosen format:
//   d_mon_yyyy → "Fri, 4 Dec 2026" (year left out with sameYearShort when it is this year)
//   dd_mm_yyyy → "Fri, 04/12/2026"
//   yyyy_mm_dd → "Fri, 2026-12-04"
export function formatDate(iso, { format = getPrefs().date_format, weekday = true, sameYearShort = false } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const locale = dateLocale();
  if (format === 'dd_mm_yyyy' || format === 'yyyy_mm_dd') {
    const digits = format === 'dd_mm_yyyy' ? `${pad(d)}/${pad(m)}/${y}` : `${y}-${pad(m)}-${pad(d)}`;
    return weekday ? `${memo('date', locale, { weekday: 'short' }).format(date)}, ${digits}` : digits;
  }
  const showYear = !sameYearShort || y !== todayParts().y;
  const options = { day: 'numeric', month: 'short' };
  if (weekday) options.weekday = 'short';
  if (showYear) options.year = 'numeric';
  return memo('date', locale, options).format(date);
}

// Ledger day headings: "Today", "Yesterday", then the chosen format.
export function formatDay(iso) {
  const today = todayISO();
  if (iso === today) return t('Today');
  if (iso === shiftDay(today, -1)) return t('Yesterday');
  // Search results can span years, so the year shows when it isn't this one.
  return formatDate(iso, { sameYearShort: true });
}
