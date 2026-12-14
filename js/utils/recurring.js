// Recurring rules: their dates and how they read.
// Dates are calendar dates ("2026-12-14"), worked out exactly like
// recurring_next() in the database, so the app and the server agree.

import { t, currentLanguage, compareText } from '../i18n.js?v=__ASSET_VERSION__';
import { formatCount, dateLocale } from './format.js?v=__ASSET_VERSION__';

const pad = (n) => String(n).padStart(2, '0');
const parts = (iso) => iso.split('-').map(Number);
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayNumber = (value) => {
  const [y, m, d] = parts(value);
  return Date.UTC(y, m - 1, d) / 86400000;
};
const fromDayNumber = (n) => {
  const date = new Date(n * 86400000);
  return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
};

// The k-th date of a monthly or yearly schedule (k = 0 is the start).
function monthStep(rule, k) {
  const [y, m, d] = parts(rule.start_date);
  const months = rule.every * (rule.unit === 'year' ? 12 : 1) * k;
  const index = (m - 1) + months;
  const year = y + Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = daysInMonth(year, month);
  return iso(year, month, rule.last_day ? last : Math.min(d, last));
}

// The first date of the rule's schedule after `after` (its start date if
// `after` is earlier).
export function nextAfter(rule, after) {
  if (after < rule.start_date) return rule.start_date;
  if (rule.unit === 'day' || rule.unit === 'week') {
    const step = rule.every * (rule.unit === 'week' ? 7 : 1);
    const start = dayNumber(rule.start_date);
    return fromDayNumber(start + (Math.floor((dayNumber(after) - start) / step) + 1) * step);
  }
  const [sy, sm] = parts(rule.start_date);
  const [ay, am] = parts(after);
  const months = rule.every * (rule.unit === 'year' ? 12 : 1);
  let k = Math.max(Math.floor(((ay - sy) * 12 + am - sm) / months) - 1, 0);
  for (;;) {
    const date = monthStep(rule, k);
    if (date > after) return date;
    k += 1;
  }
}

// Has the rule run its course (past its end date, or done its number of
// times)?
export function isEnded(rule) {
  return Boolean(
    (rule.end_date && rule.next_due > rule.end_date) ||
    (rule.max_count && rule.times_done >= rule.max_count),
  );
}

// The rule's dates from its next due date up to `until` (inclusive), at
// most `limit` of them, stopping at its end.
export function datesUntil(rule, until, limit = 60) {
  const dates = [];
  if (rule.paused || isEnded(rule)) return dates;
  let date = rule.next_due;
  let done = rule.times_done;
  while (date <= until && dates.length < limit) {
    if (rule.end_date && date > rule.end_date) break;
    if (rule.max_count && done >= rule.max_count) break;
    dates.push(date);
    done += 1;
    date = nextAfter(rule, date);
  }
  return dates;
}

// Every date the rules still have, from each one's next due date up to
// `until` (inclusive): [{ rule, date }], soonest first. Paused and ended
// rules have none.
export function plannedEntries(rules, until, limit = 60) {
  const list = [];
  for (const rule of rules) {
    for (const date of datesUntil(rule, until, limit)) list.push({ rule, date });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || compareText(a.rule.name, b.rule.name));
}

// What planned entries do to the total balance: money in minus money out.
// Transfers move money between your own accounts, so they add nothing.
export function plannedChange(entries) {
  let total = 0;
  for (const { rule } of entries) {
    if (rule.type === 'income') total += Number(rule.amount_paise);
    else if (rule.type === 'expense') total -= Number(rule.amount_paise);
  }
  return total;
}

// Roughly what the rule comes to in a month (for "every month, about").
export function monthlyAmount(rule) {
  const perMonth = { day: 365.25 / 12, week: 52.18 / 12, month: 1, year: 1 / 12 }[rule.unit];
  return Math.round((rule.amount_paise * perMonth) / rule.every);
}

const isLastDayOfMonth = (value) => {
  const [y, m, d] = parts(value);
  return d === daysInMonth(y, m);
};
export { isLastDayOfMonth };

// 1 → "1st" in English; other languages write the plain number.
function dayOfMonth(n) {
  if (currentLanguage() !== 'en') return formatCount(n);
  const rem100 = n % 100;
  const suffix = rem100 >= 11 && rem100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${suffix}`;
}

// How a rule repeats, in words:
//   "Every day" · "Every 3 days" · "Every week on Tuesday" ·
//   "Every 2 weeks on Tuesday" · "Every month on the 14th" ·
//   "Every 3 months on the last day" · "Every year on 14 December"
export function scheduleText(rule) {
  const n = formatCount(rule.every);
  const one = rule.every === 1;
  const [y, m, d] = parts(rule.start_date);
  const date = new Date(y, m - 1, d);
  switch (rule.unit) {
    case 'day':
      return one ? t('Every day') : t('Every {n} days', { n });
    case 'week': {
      const weekday = new Intl.DateTimeFormat(dateLocale(), { weekday: 'long' }).format(date);
      return one ? t('Every week on {weekday}', { weekday }) : t('Every {n} weeks on {weekday}', { n, weekday });
    }
    case 'month':
      if (rule.last_day) return one ? t('Every month on the last day') : t('Every {n} months on the last day', { n });
      return one ? t('Every month on the {day}', { day: dayOfMonth(d) }) : t('Every {n} months on the {day}', { n, day: dayOfMonth(d) });
    default: {
      const day = new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'long' }).format(date);
      return one ? t('Every year on {date}', { date: day }) : t('Every {n} years on {date}', { n, date: day });
    }
  }
}
