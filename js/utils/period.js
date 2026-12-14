// Periods for Insights: a month, three months, a year, or any dates.
//
// A period is { kind, from, to }: kind is 'month', '3m', 'year' or
// 'custom', and from / to are calendar dates ("2026-12-01"), both included.
// In the address it is one value, ?p=month:2026-12, 3m:2026-12 (the three
// months up to December), year:2026 or custom:2026-11-01..2026-12-14.

import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { dateLocale, formatDate, shiftDay, shiftMonth, todayISO } from './format.js?v=__ASSET_VERSION__';

export const KINDS = ['month', '3m', 'year', 'custom'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;

const monthEnd = (key) => shiftDay(`${shiftMonth(key, 1)}-01`, -1);
const dayNumber = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

// Days from `from` to `to`, both included.
export const daysIn = (from, to) => dayNumber(to) - dayNumber(from) + 1;

function isRealDate(iso) {
  if (!ISO_DATE.test(iso || '')) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// The period of `kind` that holds `date` (for 3 months: the three months
// ending with date's month).
export function periodOf(kind, date = todayISO()) {
  const key = date.slice(0, 7);
  if (kind === 'month') return { kind, from: `${key}-01`, to: monthEnd(key) };
  if (kind === '3m') return { kind, from: `${shiftMonth(key, -2)}-01`, to: monthEnd(key) };
  if (kind === 'year') return { kind, from: `${key.slice(0, 4)}-01-01`, to: `${key.slice(0, 4)}-12-31` };
  // Custom starts as the last 30 days.
  return { kind: 'custom', from: shiftDay(date, -29), to: date };
}

// The period before (dir -1) or after (dir 1): the same length, next to it.
export function shiftPeriod(period, dir) {
  const { kind, from, to } = period;
  if (kind === 'month') return periodOf('month', `${shiftMonth(from.slice(0, 7), dir)}-01`);
  if (kind === '3m') return periodOf('3m', `${shiftMonth(to.slice(0, 7), 3 * dir)}-01`);
  if (kind === 'year') return periodOf('year', `${Number(from.slice(0, 4)) + dir}-01-01`);
  const length = daysIn(from, to);
  return { kind, from: shiftDay(from, dir * length), to: shiftDay(to, dir * length) };
}

// What to compare a period with: the one before it. While a period is
// still going on, only as many days of the one before as have passed in
// this one (1–14 December is compared with 1–14 November).
export function comparisonFor(period, today = todayISO()) {
  const before = shiftPeriod(period, -1);
  if (period.from <= today && today < period.to) {
    const elapsed = daysIn(period.from, today);
    const to = shiftDay(before.from, elapsed - 1);
    return { ...before, to: to < before.to ? to : before.to, partial: true };
  }
  return { ...before, partial: false };
}

export const includesToday = (period, today = todayISO()) => period.from <= today && today <= period.to;

// ?p= value ⇄ period. Anything unreadable gives this month.
export function periodToParam(period) {
  if (period.kind === 'month') return `month:${period.from.slice(0, 7)}`;
  if (period.kind === '3m') return `3m:${period.to.slice(0, 7)}`;
  if (period.kind === 'year') return `year:${period.from.slice(0, 4)}`;
  return `custom:${period.from}..${period.to}`;
}

export function periodFromParam(value) {
  const [kind, rest = ''] = String(value || '').split(':');
  if ((kind === 'month' || kind === '3m') && MONTH_KEY.test(rest)) return periodOf(kind, `${rest}-01`);
  if (kind === 'year' && /^\d{4}$/.test(rest)) return periodOf('year', `${rest}-01-01`);
  if (kind === 'custom') {
    const [from, to] = rest.split('..');
    if (isRealDate(from) && isRealDate(to) && from <= to) return { kind, from, to };
  }
  return periodOf('month');
}

export { isRealDate };

// "December 2026" · "Oct – Dec 2026" · "2026" · "4 Nov – 14 Dec 2026"
export function periodLabel(period) {
  const { kind, from, to } = period;
  const locale = dateLocale();
  const asDate = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  if (kind === 'month') {
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(asDate(from));
  }
  if (kind === 'year') return from.slice(0, 4);
  if (kind === '3m') {
    const first = new Intl.DateTimeFormat(locale, sameYear ? { month: 'short' } : { month: 'short', year: 'numeric' }).format(asDate(from));
    const last = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }).format(asDate(to));
    return t('{from} – {to}', { from: first, to: last });
  }
  return rangeLabel(from, to);
}

// Any two dates: "14 Dec 2026", "1 – 14 Dec 2026", "4 Nov – 14 Dec 2026",
// "4 Nov 2026 – 3 Jan 2027".
export function rangeLabel(from, to) {
  const locale = dateLocale();
  const asDate = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  if (from === to) return formatDate(from, { weekday: false });
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const sameMonth = sameYear && from.slice(5, 7) === to.slice(5, 7);
  const full = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  if (sameMonth && typeof full.formatRange === 'function') return full.formatRange(asDate(from), asDate(to));
  const first = new Intl.DateTimeFormat(locale, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(asDate(from));
  return t('{from} – {to}', { from: first, to: full.format(asDate(to)) });
}

