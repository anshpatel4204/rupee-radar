// The numbers behind the Insights page, worked out in the browser from the
// entries loaded once. Amounts are paise; dates are calendar dates.

import { categoryName, compareText, t } from '../i18n.js?v=__ASSET_VERSION__';
import { shiftDay, todayISO } from './format.js?v=__ASSET_VERSION__';
import { shiftPeriod, daysIn } from './period.js?v=__ASSET_VERSION__';

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
export const NEUTRAL = '#7A7486';

// Entries dated from..to (both included).
export const within = (txns, { from, to }) => txns.filter((txn) => txn.date >= from && txn.date <= to);

// Money in, money out, what was left and the savings rate (%, or null
// without money in). Transfers stay between your own accounts: not counted.
export function totals(txns) {
  let income = 0;
  let expense = 0;
  for (const txn of txns) {
    if (txn.type === 'income') income += txn.amount_paise;
    else if (txn.type === 'expense') expense += txn.amount_paise;
  }
  const saved = income - expense;
  return { income, expense, saved, rate: income > 0 ? (saved / income) * 100 : null, count: txns.length };
}

// The n periods before this one, newest first. While a period is still going
// on, each of them is cut to the same number of days, so they compare fairly.
export function earlierPeriods(period, n, today = todayISO()) {
  const partial = period.from <= today && today < period.to;
  const elapsed = partial ? daysIn(period.from, today) : null;
  const list = [];
  let p = period;
  for (let k = 0; k < n; k++) {
    p = shiftPeriod(p, -1);
    const to = partial ? shiftDay(p.from, elapsed - 1) : p.to;
    list.push({ ...p, to: to < p.to ? to : p.to, partial });
  }
  return list;
}

// Category → { id, name, color, type, amount, count } for one type.
export function byCategoryMap(txns, type = 'expense') {
  const map = new Map();
  for (const txn of txns) {
    if (txn.type !== type) continue;
    const row = map.get(txn.category_id) || {
      id: txn.category_id,
      name: txn.category ? categoryName(txn.category) : t('Uncategorised'),
      color: isHex(txn.category?.color) ? txn.category.color : NEUTRAL,
      type,
      amount: 0,
      count: 0,
    };
    row.amount += txn.amount_paise;
    row.count += 1;
    map.set(txn.category_id, row);
  }
  return map;
}

// How each category's money out moved: against the period before, and
// against the average of the earlier periods ("your usual"). Categories
// spent on in either are listed, biggest move first.
//   before: entries of the period before; usual: [entries of each earlier period]
export function categoryChanges(current, before, usual = []) {
  const now = byCategoryMap(current);
  const then = byCategoryMap(before);
  const earlier = usual.map((txns) => byCategoryMap(txns));
  const ids = new Set([...now.keys(), ...then.keys(), ...earlier.flatMap((m) => [...m.keys()])]);
  const rows = [];
  for (const id of ids) {
    const info = now.get(id) || then.get(id) || earlier.map((m) => m.get(id)).find(Boolean);
    const amount = now.get(id)?.amount || 0;
    const previous = then.get(id)?.amount || 0;
    const average = earlier.length
      ? Math.round(earlier.reduce((sum, m) => sum + (m.get(id)?.amount || 0), 0) / earlier.length)
      : null;
    rows.push({
      id,
      name: info.name,
      color: info.color,
      amount,
      count: now.get(id)?.count || 0,
      previous,
      average,
    });
  }
  return rows;
}

// Fixed (added by a recurring payment) and flexible (everything else)
// money out. A split payment counts as one payment.
export function fixedFlexible(txns) {
  const out = { fixed: 0, flexible: 0, fixedCount: 0, flexibleCount: 0 };
  for (const txn of collapseSplits(txns)) {
    if (txn.type !== 'expense') continue;
    if (txn.recurring_id) {
      out.fixed += txn.amount_paise;
      out.fixedCount += 1;
    } else {
      out.flexible += txn.amount_paise;
      out.flexibleCount += 1;
    }
  }
  return out;
}

// One purchase paid several ways (a split) counts once, with its total.
export function collapseSplits(txns) {
  const items = [];
  const splits = new Map();
  for (const txn of txns) {
    if (!txn.split_id) {
      items.push(txn);
      continue;
    }
    let item = splits.get(txn.split_id);
    if (!item) {
      item = { ...txn, amount_paise: 0, parts: [] };
      splits.set(txn.split_id, item);
      items.push(item);
    }
    item.parts.push(txn);
    item.amount_paise += txn.amount_paise;
  }
  return items;
}

// The biggest money-out entries, biggest first.
export function biggestExpenses(txns, limit = 10) {
  return collapseSplits(txns.filter((txn) => txn.type === 'expense'))
    .sort((a, b) => b.amount_paise - a.amount_paise || b.date.localeCompare(a.date))
    .slice(0, limit);
}

// Every category that has entries, money out first, then money in, each
// by name: [{ id, name, color, type }]
export function categoriesUsed(txns) {
  const map = new Map();
  for (const txn of txns) {
    if (txn.type === 'transfer' || map.has(txn.category_id)) continue;
    map.set(txn.category_id, {
      id: txn.category_id,
      name: txn.category ? categoryName(txn.category) : t('Uncategorised'),
      color: isHex(txn.category?.color) ? txn.category.color : NEUTRAL,
      type: txn.type,
    });
  }
  return [...map.values()].sort((a, b) => (a.type === b.type ? compareText(a.name, b.name) : a.type === 'expense' ? -1 : 1));
}

// A category's total for each month: [{ key: '2026-12', amount, count }]
export function categoryByMonth(txns, categoryId, monthKeys) {
  const map = new Map(monthKeys.map((key) => [key, { key, amount: 0, count: 0 }]));
  for (const txn of collapseSplits(txns.filter((x) => x.category_id === categoryId))) {
    const row = map.get(txn.date.slice(0, 7));
    if (!row) continue;
    row.amount += txn.amount_paise;
    row.count += 1;
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------

// Money out per day: Map(date → { amount, count, categories: Map(id →
// { name, amount }) }). A split payment counts once.
export function dailyOut(txns) {
  const map = new Map();
  for (const txn of collapseSplits(txns)) {
    if (txn.type !== 'expense') continue;
    const day = map.get(txn.date) || { amount: 0, count: 0, categories: new Map() };
    day.amount += txn.amount_paise;
    day.count += 1;
    const cat = day.categories.get(txn.category_id) || {
      name: txn.category ? categoryName(txn.category) : t('Uncategorised'),
      amount: 0,
    };
    cat.amount += txn.amount_paise;
    day.categories.set(txn.category_id, cat);
    map.set(txn.date, day);
  }
  return map;
}

// Monday first: 0 = Monday … 6 = Sunday.
export const weekdayIndex = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
};

// What the period's days looked like, up to today: the biggest days, the
// average a day, the days with no spending and each weekday's average.
// Null when the period hasn't started.
export function dayStats(txns, period, today = todayISO()) {
  const end = period.to < today ? period.to : today;
  if (end < period.from) return null;
  const days = daysIn(period.from, end);
  const daily = dailyOut(within(txns, { from: period.from, to: end }));
  let total = 0;
  for (const day of daily.values()) total += day.amount;

  const weekdays = Array.from({ length: 7 }, (_, i) => ({ index: i, total: 0, days: 0 }));
  for (let date = period.from, i = 0; i < days; i++, date = shiftDay(date, 1)) {
    const w = weekdays[weekdayIndex(date)];
    w.days += 1;
    w.total += daily.get(date)?.amount || 0;
  }
  for (const w of weekdays) w.average = w.days ? Math.round(w.total / w.days) : 0;
  const costliest = weekdays.reduce((a, b) => (b.average > a.average ? b : a), weekdays[0]);

  const top = [...daily.entries()]
    .map(([date, d]) => ({
      date,
      amount: d.amount,
      count: d.count,
      mostly: [...d.categories.values()].sort((a, b) => b.amount - a.amount)[0]?.name || '',
    }))
    .sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date))
    .slice(0, 5);

  const spendDays = [...daily.values()].filter((d) => d.amount > 0).length;
  return {
    from: period.from,
    to: end,
    days,
    total,
    average: Math.round(total / days),
    noSpendDays: days - spendDays,
    top,
    weekdays,
    costliest: costliest.average > 0 ? costliest : null,
  };
}

// ---------------------------------------------------------------------------
// Net worth
// ---------------------------------------------------------------------------

// Each account's change in each month, like the account_monthly view:
//   [{ account_id, month: '2026-12-01', change_paise }]
export function accountMonthly(txns) {
  const map = new Map();
  const add = (accountId, month, change) => {
    const key = `${accountId}|${month}`;
    const row = map.get(key) || { account_id: accountId, month, change_paise: 0 };
    row.change_paise += change;
    map.set(key, row);
  };
  for (const txn of txns) {
    const month = `${txn.date.slice(0, 7)}-01`;
    if (txn.type === 'income') add(txn.account_id, month, txn.amount_paise);
    else if (txn.type === 'expense') add(txn.account_id, month, -txn.amount_paise);
    else if (txn.type === 'transfer') {
      add(txn.account_id, month, -txn.amount_paise);
      if (txn.to_account_id) add(txn.to_account_id, month, txn.amount_paise);
    }
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Money flow
// ---------------------------------------------------------------------------

// Where the period's money came from and where it went, for the flow
// diagram. The two sides always balance: what was left over is "Saved"
// on the right; spending more than came in draws "From your balance" on
// the left. Small categories join "Other".
//   → { sources: [...], uses: [...], total }, each { id, name, color, amount, kind }
export function moneyFlow(txns, { maxSources = 5, maxUses = 6 } = {}) {
  const rank = (map) => [...map.values()].sort((a, b) => b.amount - a.amount || compareText(a.name, b.name));
  const fold = (rows, max, otherName) => {
    if (rows.length <= max + 1) return rows.map((r) => ({ ...r, kind: 'category' }));
    const kept = rows.slice(0, max).map((r) => ({ ...r, kind: 'category' }));
    const rest = rows.slice(max);
    kept.push({
      id: 'other',
      name: otherName,
      color: NEUTRAL,
      amount: rest.reduce((sum, r) => sum + r.amount, 0),
      count: rest.length,
      kind: 'other',
    });
    return kept;
  };
  const sources = fold(rank(byCategoryMap(txns, 'income')), maxSources, t('Other money in'));
  const uses = fold(rank(byCategoryMap(txns, 'expense')), maxUses, t('Other spending'));
  const income = sources.reduce((sum, r) => sum + r.amount, 0);
  const expense = uses.reduce((sum, r) => sum + r.amount, 0);
  if (income > expense) uses.push({ id: 'saved', name: t('Left over'), amount: income - expense, kind: 'saved' });
  if (expense > income) sources.push({ id: 'balance', name: t('From your balance'), amount: expense - income, kind: 'balance' });
  return { sources, uses, total: Math.max(income, expense), income, expense };
}
