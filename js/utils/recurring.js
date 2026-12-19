// Recurring rules: their dates and how they read.
// Dates are calendar dates ("2026-12-14"), worked out exactly like
// recurring_next() in the database, so the app and the server agree.

import { t, tp, currentLanguage, compareText } from '../i18n.js?v=__ASSET_VERSION__';
import { formatCount, formatPaise, formatDate, dateLocale } from './format.js?v=__ASSET_VERSION__';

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

// ---------------------------------------------------------------------------
// Instalment plans: a rule with a total ends once that much is paid (an EMI
// of ₹5,000 until ₹30,000 is paid). The money decides, not the count: pay
// more one month and fewer instalments are left. The database adds up the
// plan's entries into paid_paise; already_paid_paise is what was paid
// before the app.
// ---------------------------------------------------------------------------

export const isPlan = (rule) => rule.total_paise !== null && rule.total_paise !== undefined;
export const planPaid = (rule) => Number(rule.already_paid_paise || 0) + Number(rule.paid_paise || 0);
export const planLeft = (rule) => (isPlan(rule) ? Math.max(Number(rule.total_paise) - planPaid(rule), 0) : null);
export const isPaidOff = (rule) => isPlan(rule) && planLeft(rule) === 0;

// What the next entry asks for: the rule's amount, or, at the end of a
// plan, what's left.
export function nextAmount(rule) {
  const amount = Number(rule.amount_paise);
  return isPlan(rule) ? Math.min(amount, planLeft(rule)) : amount;
}

// A plan from its next date (or `from`): how much is left, in how many
// instalments, the last one's amount and the date it comes.
export function planOutlook(rule, from = rule.next_due) {
  const step = Number(rule.amount_paise);
  const left = planLeft(rule);
  const count = left > 0 ? Math.ceil(left / step) : 0;
  let end = null;
  if (count) {
    end = from;
    for (let i = 1; i < count; i += 1) end = nextAfter(rule, end);
  }
  return {
    total: Number(rule.total_paise),
    paid: planPaid(rule),
    left,
    count,
    last: count ? left - step * (count - 1) : 0,
    end,
  };
}

// What changes when `paise` is paid towards a plan: an instalment on its
// date (`scheduled`, so the next date moves on), a skip (paise 0,
// scheduled), or a payment on top (not scheduled). The message to show,
// or null when the plan just goes on as planned.
export function planNotice(rule, paise, { scheduled = true } = {}) {
  if (!isPlan(rule)) return null;
  const before = planOutlook(rule);
  const paid = { ...rule, paid_paise: Number(rule.paid_paise || 0) + paise };
  const after = planOutlook(paid, scheduled ? nextAfter(rule, rule.next_due) : rule.next_due);
  const name = rule.name;
  if (!after.left) return t('“{name}” is paid off. The plan is closed.', { name });
  if (after.end === before.end) return null;
  const date = formatDate(after.end, { sameYearShort: true, weekday: false });
  const was = formatDate(before.end, { sameYearShort: true, weekday: false });
  if (after.end < before.end) {
    const fewer = before.count - (scheduled ? 1 : 0) - after.count;
    return tp(fewer,
      '{count} instalment fewer: “{name}” now ends on {date}, not {was}.',
      '{count} instalments fewer: “{name}” now ends on {date}, not {was}.',
      { count: formatCount(fewer), name, date, was });
  }
  if (!paise) return t('“{name}” skipped: the plan now ends on {date}, not {was}.', { name, date, was });
  const more = after.count - (before.count - 1);
  return tp(more,
    '{count} more instalment: “{name}” now ends on {date}, not {was}.',
    '{count} more instalments: “{name}” now ends on {date}, not {was}.',
    { count: formatCount(more), name, date, was });
}

// "₹15,000 of ₹30,000 paid · 3 left · ends on 20 May": a plan in a line.
export function planSummary(rule) {
  const o = planOutlook(rule);
  if (!o.left) return t('Paid off: {total}', { total: formatPaise(o.total) });
  return [
    t('{paid} of {total} paid', { paid: formatPaise(o.paid), total: formatPaise(o.total) }),
    tp(o.count, '{count} instalment left', '{count} instalments left', { count: formatCount(o.count) }),
    t('ends on {date}', { date: formatDate(o.end, { sameYearShort: true, weekday: false }) }),
  ].join(' · ');
}

// Has the rule run its course (past its end date, done its number of
// times, or, for a plan, paid off)?
export function isEnded(rule) {
  return Boolean(
    (rule.end_date && rule.next_due > rule.end_date) ||
    (rule.max_count && rule.times_done >= rule.max_count) ||
    isPaidOff(rule),
  );
}

// The rule's entries from its next due date up to `until` (inclusive), at
// most `limit` of them, stopping at its end: [{ date, amount }]. A plan's
// last one is what's left, and there are none after it.
export function entriesUntil(rule, until, limit = 60) {
  const list = [];
  if (rule.paused || isEnded(rule)) return list;
  const amount = Number(rule.amount_paise);
  let left = planLeft(rule);
  let date = rule.next_due;
  let done = rule.times_done;
  while (date <= until && list.length < limit) {
    if (rule.end_date && date > rule.end_date) break;
    if (rule.max_count && done >= rule.max_count) break;
    if (left !== null && left <= 0) break;
    const step = left === null ? amount : Math.min(amount, left);
    list.push({ date, amount: step });
    if (left !== null) left -= step;
    done += 1;
    date = nextAfter(rule, date);
  }
  return list;
}

export const datesUntil = (rule, until, limit = 60) => entriesUntil(rule, until, limit).map((e) => e.date);

// Every entry the rules still have, from each one's next due date up to
// `until` (inclusive): [{ rule, date, amount }], soonest first. Paused and
// ended rules have none.
export function plannedEntries(rules, until, limit = 60) {
  const list = [];
  for (const rule of rules) {
    for (const { date, amount } of entriesUntil(rule, until, limit)) list.push({ rule, date, amount });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || compareText(a.rule.name, b.rule.name));
}

// What planned entries do to the total balance: money in minus money out.
// Transfers move money between your own accounts, so they add nothing.
export function plannedChange(entries) {
  let total = 0;
  for (const { rule, amount } of entries) {
    if (rule.type === 'income') total += Number(amount);
    else if (rule.type === 'expense') total -= Number(amount);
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
