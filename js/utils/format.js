// Money is stored in paise (integers). ₹1,250.50 → 125050.

const MAX_PAISE = 100_000_000_000; // ₹100 crore, matches the database check

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPaise(paise) {
  return inr.format((paise || 0) / 100);
}

// "+₹40,000.00" for income, "−₹420.00" for expense
export function formatSigned(paise, type) {
  const sign = type === 'income' ? '+' : '−';
  return sign + inr.format(Math.abs(paise) / 100);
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

// ---------- Dates (always local time, never UTC) ----------

const pad = (n) => String(n).padStart(2, '0');

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO() {
  return toISODate(new Date());
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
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

const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });
export function formatMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return monthFormat.format(new Date(y, m - 1, 1));
}

const dayFormat = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const dayYearFormat = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export function formatDay(iso) {
  if (iso === todayISO()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (iso === toISODate(yesterday)) return 'Yesterday';
  const date = parseISODate(iso);
  // Show the year only when it isn't this year (search results can span years).
  return (date.getFullYear() === new Date().getFullYear() ? dayFormat : dayYearFormat).format(date);
}
