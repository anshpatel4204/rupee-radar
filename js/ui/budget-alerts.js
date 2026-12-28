// Budget alerts (v4.1): right after an entry is saved, a note when it took a
// budget past 80% of its limit or over it. Nothing is said when a budget
// was already past that point before the entry, or when an entry goes down.

import { t, categoryName } from '../i18n.js?v=__ASSET_VERSION__';
import { formatPaise, formatMonthName, currentMonthKey, monthRange } from '../utils/format.js?v=__ASSET_VERSION__';
import { listTransactions } from '../services/transactions.js?v=__ASSET_VERSION__';
import { listBudgets } from '../services/budgets.js?v=__ASSET_VERSION__';
import { TOTAL, WARN_AT, limitsFor, spending } from '../utils/budgets.js?v=__ASSET_VERSION__';
import { percent } from './budget-view.js?v=__ASSET_VERSION__';

const levelOf = (spent, limit) => (spent > limit ? 'over' : spent >= limit * WARN_AT ? 'warn' : 'ok');
const rank = { ok: 0, warn: 1, over: 2 };

// Money out an entry brings to its month and category: [{ date, category_id,
// amount }]. A split gives one per part; other types give nothing.
export function outgoings(entry) {
  if (!entry || entry.type !== 'expense') return [];
  if (Array.isArray(entry.parts) && entry.parts.length) {
    return entry.parts.map((p) => ({ date: p.date || entry.date, category_id: p.category_id ?? entry.category_id, amount: Number(p.amount_paise) }));
  }
  return [{ date: entry.date, category_id: entry.category_id, amount: Number(entry.amount_paise) }];
}

// The budgets that this change took to a new level, in one month:
// [{ key, level, spent, limit }], the biggest news first.
//   transactions: the month's entries after the change
//   added / removed: outgoings() of the new and the old version
export function crossings({ rows, month, transactions, added = [], removed = [] }) {
  const limits = limitsFor(rows, month);
  if (!limits.size) return [];
  const inMonth = (e) => e.date && e.date.slice(0, 7) === month;
  const delta = new Map();
  const bump = (k, v) => delta.set(k, (delta.get(k) || 0) + v);
  for (const e of added.filter(inMonth)) {
    bump(TOTAL, e.amount);
    bump(e.category_id, e.amount);
  }
  for (const e of removed.filter(inMonth)) {
    bump(TOTAL, -e.amount);
    bump(e.category_id, -e.amount);
  }
  const spent = spending(transactions);
  const found = [];
  for (const [k, d] of delta) {
    if (d <= 0 || !limits.has(k)) continue;
    const limit = limits.get(k);
    const after = k === TOTAL ? spent.total : spent.byCategory.get(k) || 0;
    const level = levelOf(after, limit);
    if (rank[level] > rank[levelOf(after - d, limit)]) found.push({ key: k, level, spent: after, limit });
  }
  // Over before close; a category before the monthly total.
  return found.sort((a, b) => rank[b.level] - rank[a.level] || (a.key === TOTAL) - (b.key === TOTAL));
}

// The words for up to two of them.
export function crossingText(list, { month, categories }) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const other = month !== currentMonthKey();
  return list.slice(0, 2).map(({ key, level, spent, limit }) => {
    let name = key === TOTAL ? t('Monthly total') : categoryName(byId.get(key) || { name: t('Uncategorised') });
    if (other) name = t('{name} in {month}', { name, month: formatMonthName(month) });
    if (level === 'over') {
      return t('{name} is over budget: {spent} of {limit}.', { name, spent: formatPaise(spent), limit: formatPaise(limit) });
    }
    return t('{name}: {percent} of the {limit} budget used.', { name, percent: percent(spent / limit), limit: formatPaise(limit) });
  }).join(' ');
}

// For a page after a save: the note to add to its message, or ''.
//   rows: the budgets (null: load them); known: { month, transactions } the
//   page already has, so that month isn't fetched again
export async function budgetNote({ rows = null, categories, added = [], removed = [], known = null }) {
  if (!added.length) return '';
  if (rows === null) rows = await listBudgets().catch(() => []);
  if (!rows?.length) return '';
  const months = [...new Set([...added, ...removed].map((e) => e.date?.slice(0, 7)).filter(Boolean))];
  const notes = [];
  for (const month of months) {
    if (!limitsFor(rows, month).size) continue;
    try {
      const transactions = known?.month === month ? known.transactions : await listTransactions(monthRange(month));
      const list = crossings({ rows, month, transactions, added, removed });
      if (list.length) notes.push(crossingText(list, { month, categories }));
    } catch (error) {
      console.warn(error); // an alert is a nicety: never get in the way of the save
    }
  }
  return notes.join(' ');
}
