// The sums behind the Budgets page (v4.1). Plain functions of the data, so
// they can be checked on their own.
//
// Words used here:
//   limit      the budget for the month
//   spent      money out in the month so far (a split counts once: its
//              parts add up to the purchase; transfers never count)
//   committed  recurring money out still to come this month (rent, EMIs),
//              due ones not yet added included
//   free       limit − spent − committed: what is really left to spend

import { entriesUntil } from './recurring.js?v=__ASSET_VERSION__';

export const TOTAL = 'total';
export const WARN_AT = 0.8; // amber from 80% used

const key = (categoryId) => categoryId ?? TOTAL;

const daysInMonth = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

// The limits in force in a month: Map of TOTAL or category id → paise.
// The latest row starting on or before the month wins; an empty one means
// no budget.
export function limitsFor(rows, monthKey) {
  const first = `${monthKey}-01`;
  const latest = new Map();
  for (const row of rows) {
    if (row.start_month > first) continue;
    const k = key(row.category_id);
    const seen = latest.get(k);
    if (!seen || row.start_month > seen.start_month) latest.set(k, row);
  }
  const limits = new Map();
  for (const [k, row] of latest) if (row.amount_paise) limits.set(k, Number(row.amount_paise));
  return limits;
}

// Money out by category: { total, byCategory: Map, fixed: Map } where fixed
// is the part added by recurring rules (rent on the 1st isn't a pace).
export function spending(transactions) {
  const byCategory = new Map();
  const fixed = new Map();
  let total = 0;
  let totalFixed = 0;
  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    const amount = Number(t.amount_paise);
    total += amount;
    byCategory.set(t.category_id, (byCategory.get(t.category_id) || 0) + amount);
    if (t.recurring_id) {
      totalFixed += amount;
      fixed.set(t.category_id, (fixed.get(t.category_id) || 0) + amount);
    }
  }
  fixed.set(TOTAL, totalFixed);
  return { total, byCategory, fixed };
}

// Recurring money out still to come up to the month's last day:
// Map of TOTAL or category id → paise. A rule whose amount changes each
// time has no amount to count.
export function committedUntil(rules, monthKey) {
  const last = `${monthKey}-${String(daysInMonth(monthKey)).padStart(2, '0')}`;
  const first = `${monthKey}-01`;
  const map = new Map([[TOTAL, 0]]);
  for (const rule of rules) {
    if (rule.type !== 'expense' || rule.amount_varies) continue;
    for (const { date, amount } of entriesUntil(rule, last)) {
      // A due one from an earlier month is added with its own date, so it
      // belongs to that month.
      if (date < first) continue;
      const paise = Number(amount) || 0;
      if (!paise) continue;
      map.set(TOTAL, map.get(TOTAL) + paise);
      map.set(rule.category_id, (map.get(rule.category_id) || 0) + paise);
    }
  }
  return map;
}

// Average money out a month over the given months (a missing month counts
// as nothing spent), rounded to a tidy amount: Map of TOTAL or category id
// → paise. Used to suggest a limit.
export function averages(transactions, months) {
  const sums = new Map([[TOTAL, 0]]);
  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    const amount = Number(t.amount_paise);
    sums.set(TOTAL, sums.get(TOTAL) + amount);
    sums.set(t.category_id, (sums.get(t.category_id) || 0) + amount);
  }
  const out = new Map();
  for (const [k, sum] of sums) {
    if (sum > 0) out.set(k, tidy(sum / months));
  }
  return out;
}

// ₹5,437 → ₹5,500; ₹837 → ₹850; ₹43,120 → ₹43,500: up to a round step.
export function tidy(paise) {
  const rupees = paise / 100;
  const step = rupees >= 20000 ? 500 : rupees >= 2000 ? 100 : 50;
  return Math.max(step, Math.ceil(rupees / step) * step) * 100;
}

// Everything the page says about one budget in one month.
//   today: 'YYYY-MM-DD' (only used when the month is the current one)
// Returns { limit, spent, committed, left, free, used, level, over,
//           current, daysLeft, perDay, projected, elapsed }
// level: 'ok' (under 80%), 'warn' (80% to the limit), 'over'.
// For the month in progress: perDay (what is free, a day, today included)
// and projected (fixed entries so far + what's committed + everyday
// spending carried on at its pace), from the third day on.
export function status({ limit, spent, committed = 0, fixed = 0, monthKey, today }) {
  const used = limit ? spent / limit : 0;
  const level = spent > limit ? 'over' : used >= WARN_AT ? 'warn' : 'ok';
  const days = daysInMonth(monthKey);
  const current = Boolean(today) && today.slice(0, 7) === monthKey;
  const result = {
    limit,
    spent,
    committed: current ? committed : 0,
    left: limit - spent,
    free: limit - spent - (current ? committed : 0),
    used,
    level,
    over: Math.max(spent - limit, 0),
    current,
    days,
    elapsed: 1,
    daysLeft: 0,
    perDay: 0,
    projected: null,
  };
  if (!current) return result;
  const day = Number(today.slice(8, 10));
  result.elapsed = day / days;
  result.daysLeft = days - day + 1;
  // Whole rupees a day; the estimate to the nearest ₹100 (it's an estimate).
  result.perDay = result.free > 0 ? Math.floor(result.free / result.daysLeft / 100) * 100 : 0;
  if (day >= 3) {
    const everyday = Math.max(spent - fixed, 0);
    result.projected = Math.round((fixed + committed + (everyday * days) / day) / 10000) * 10000;
  }
  return result;
}

// The order on the page: over first, then the closest to their limit.
export function byConcern(a, b) {
  const rank = { over: 0, warn: 1, ok: 2 };
  return rank[a.status.level] - rank[b.status.level] || b.status.used - a.status.used;
}
