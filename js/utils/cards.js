// Credit card bills (v4.3): the sums, as plain functions of the data.
//
// A card has a statement day and a due day (days of the month, read off
// the bill). Everything spent up to and on the statement day is on that
// statement; anything after it waits for the next one. Paying the whole
// statement by the due date means no interest.
//
// On a card account, money out (purchases, transfers out) lowers the
// balance and money in (payments, refunds) raises it; a negative balance
// is what's owed. These sums use the same signs.

import { shiftMonth } from './format.js?v=__ASSET_VERSION__';

export const MIN_DUE_FLOOR = 20000; // ₹200: the usual floor of a minimum due
export const DEFAULT_MIN_PERCENT = 5;

const daysIn = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

// The given day in a month, moved back to the month's last day if it has
// fewer days (a statement on the 31st comes on 28 February).
export function dayIn(monthKey, day) {
  return `${monthKey}-${String(Math.min(day, daysIn(monthKey))).padStart(2, '0')}`;
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// The latest statement date on or before `date`.
export function lastStatement(day, date) {
  const s = dayIn(date.slice(0, 7), day);
  return s <= date ? s : dayIn(shiftMonth(date.slice(0, 7), -1), day);
}

// The first statement date after `date`.
export function nextStatement(day, date) {
  const s = dayIn(date.slice(0, 7), day);
  return s > date ? s : dayIn(shiftMonth(date.slice(0, 7), 1), day);
}

// The statement a purchase on `date` is billed on: the first statement date
// on or after it.
export function statementFor(day, date) {
  const s = dayIn(date.slice(0, 7), day);
  return s >= date ? s : dayIn(shiftMonth(date.slice(0, 7), 1), day);
}

// When a statement must be paid: the first due day after the statement date.
export function dueAfter(statement, dueDay) {
  const d = dayIn(statement.slice(0, 7), dueDay);
  return d > statement ? d : dayIn(shiftMonth(statement.slice(0, 7), 1), dueDay);
}

export const hasCycle = (card) => Boolean(card?.statement_day && card?.due_day);

// The first day on or after `date` that is the card's due day.
export function nextDueDay(card, date) {
  const d = dayIn(date.slice(0, 7), card.due_day);
  return d >= date ? d : dayIn(shiftMonth(date.slice(0, 7), 1), card.due_day);
}

// Paid in full by this date, a purchase made on `date` costs no interest.
export function interestFreeUntil(card, date) {
  if (!hasCycle(card)) return null;
  return dueAfter(statementFor(card.statement_day, date), card.due_day);
}

// What an entry does to a card's balance (0 when it isn't the card's).
export function effect(txn, cardId) {
  const amount = Number(txn.amount_paise);
  if (txn.type === 'transfer') {
    if (txn.to_account_id === cardId) return amount;
    if (txn.account_id === cardId) return -amount;
    return 0;
  }
  if (txn.account_id !== cardId) return 0;
  return txn.type === 'income' ? amount : -amount;
}

// The minimum due on a statement: a share of it (5% unless the card says
// otherwise), at least ₹200, never more than the statement.
export function minimumDue(card, statement) {
  if (statement <= 0) return 0;
  const percent = Number(card.min_due_percent) || DEFAULT_MIN_PERCENT;
  return Math.min(statement, Math.max(Math.round((statement * percent) / 100), MIN_DUE_FLOOR));
}

// Everything about one card on `today`.
//   base: the card's balance before `from`; txns: entries since `from`
//   (any accounts: the card's are picked out). `from` must be on or before
//   the start of the previous cycle (two months back is always enough).
//   plans: recurring instalment plans on this card (card EMIs), whose
//   amount still to be billed holds part of the limit.
// Returns {
//   owed, limit, available, used (0–1), level ('ok' | 'warn' | 'over'),
//   emiLeft, emis ([{ id, name, left }]: card EMIs still to be billed),
//   cycle: null | {
//     statement, previous, next, due, daysToDue,
//     billed, paid, left, minimum, minimumLeft,
//     status: 'none' | 'paid' | 'due' | 'overdue', partly,
//     spent (this cycle), credits (this cycle), interest (a month if not
//     paid in full: on the whole bill, or on what's left once overdue),
//     lastEntries, thisEntries, freeUntil (for spending today)
//   }
// }
export function cardSummary(card, { base = 0, txns = [], today, plans = [] }) {
  const mine = txns
    .filter((t) => t.date <= today && effect(t, card.id) !== 0)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const balanceAt = (date) => mine.reduce((sum, t) => (t.date <= date ? sum + effect(t, card.id) : sum), base);

  const owed = Math.max(-balanceAt(today), 0);
  const limit = card.credit_limit_paise ? Number(card.credit_limit_paise) : 0;
  const emis = plans
    .map((p) => ({ id: p.id, name: p.name, left: Math.max(Number(p.total_paise || 0) - Number(p.already_paid_paise || 0) - Number(p.paid_paise || 0), 0) }))
    .filter((p) => p.left > 0);
  const emiLeft = emis.reduce((sum, p) => sum + p.left, 0);
  const used = limit ? (owed + emiLeft) / limit : 0;
  const result = {
    owed,
    limit,
    emiLeft,
    emis,
    available: limit ? limit - owed - emiLeft : null,
    used,
    level: !limit ? 'ok' : used > 1 ? 'over' : used >= 0.8 ? 'warn' : 'ok',
    cycle: null,
  };
  if (!hasCycle(card)) return result;

  const statement = lastStatement(card.statement_day, today);
  const previous = lastStatement(card.statement_day, addDays(statement, -1));
  const due = dueAfter(statement, card.due_day);
  const billed = Math.max(-balanceAt(statement), 0);
  const after = mine.filter((t) => t.date > statement);
  const credits = after.reduce((sum, t) => sum + Math.max(effect(t, card.id), 0), 0);
  const spent = after.reduce((sum, t) => sum + Math.max(-effect(t, card.id), 0), 0);
  const left = Math.max(billed - credits, 0);
  const minimum = minimumDue(card, billed);
  let status = 'none';
  if (billed > 0) status = left === 0 ? 'paid' : today > due ? 'overdue' : 'due';
  const rate = Number(card.interest_percent) || 0;

  result.cycle = {
    statement,
    previous,
    next: nextStatement(card.statement_day, today),
    due,
    daysToDue: daysBetween(today, due),
    billed,
    paid: Math.min(credits, billed),
    left,
    minimum,
    minimumLeft: Math.max(minimum - credits, 0),
    status,
    partly: status !== 'paid' && credits > 0 && billed > 0,
    spent,
    credits,
    // Not paid in full by the due date, the whole bill draws interest;
    // after it, what's left keeps drawing it.
    interest: left > 0 && rate ? Math.round(((status === 'overdue' ? left : billed) * rate) / 100) : 0,
    lastEntries: mine.filter((t) => t.date > previous && t.date <= statement).reverse(),
    thisEntries: after.slice().reverse(),
    freeUntil: interestFreeUntil(card, today),
  };
  return result;
}

// Interest-free days for spending today, for "Best card to use today".
export function freeDays(card, today) {
  const until = interestFreeUntil(card, today);
  return until ? daysBetween(today, until) : null;
}

// The card to spend on today: the one whose bill for today's spending is
// due last, among cards with bill dates and limit to spare. Only when
// there's a choice. items: [{ card, summary }]. Returns
// { card, days, until } or null.
export function bestCard(items, today) {
  const choices = items
    .filter(({ card, summary }) => hasCycle(card) && (summary.available === null || summary.available > 0))
    .map(({ card, summary }) => ({ card, summary, until: interestFreeUntil(card, today) }));
  if (items.filter(({ card }) => hasCycle(card)).length < 2 || !choices.length) return null;
  choices.sort((a, b) => b.until.localeCompare(a.until)
    || (b.summary.available ?? Infinity) - (a.summary.available ?? Infinity));
  const best = choices[0];
  return { card: best.card, until: best.until, days: daysBetween(today, best.until) };
}

// All open cards together: owed, bills left to pay (and the first due
// date), and the limit used across cards that have one.
export function cardsTotal(summaries) {
  let owed = 0;
  let toPay = 0;
  let nextDue = null;
  let limit = 0;
  let used = 0;
  for (const s of summaries) {
    owed += s.owed;
    const c = s.cycle;
    if (c && (c.status === 'due' || c.status === 'overdue')) {
      toPay += c.left;
      if (!nextDue || c.due < nextDue) nextDue = c.due;
    }
    if (s.limit) {
      limit += s.limit;
      used += s.owed + s.emiLeft;
    }
  }
  return { owed, toPay, nextDue, limit, used, share: limit ? used / limit : null };
}
