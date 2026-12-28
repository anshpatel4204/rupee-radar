// Credit card bills (v4.3): the words and small pieces shared by the
// Accounts page, the card sheet and Home.

import { t, tp } from '../i18n.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatDate, formatPaise } from '../utils/format.js?v=__ASSET_VERSION__';
import { accountName } from '../services/accounts.js?v=__ASSET_VERSION__';
import { ticketStub } from './due-list.js?v=__ASSET_VERSION__';

export const shortDate = (iso) => formatDate(iso, { weekday: false, sameYearShort: true });

// "due today", "due in 4 days", "3 days overdue".
export function dueWhen(cycle) {
  const n = cycle.daysToDue;
  if (n === 0) return t('due today');
  if (n === 1) return t('due tomorrow');
  if (n > 1) return tp(n, 'due in {count} day', 'due in {count} days', { count: n });
  return tp(-n, '{count} day overdue', '{count} days overdue', { count: -n });
}

// The bill's state in a word or two, and its tone:
//   good (paid), warn (due within 3 days), bad (overdue), plain.
export function billState(cycle) {
  if (!cycle) return { tone: 'plain', label: t('No bill dates') };
  if (cycle.status === 'none') return { tone: 'plain', label: t('Nothing billed') };
  if (cycle.status === 'paid') return { tone: 'good', label: t('Paid') };
  if (cycle.status === 'overdue') return { tone: 'bad', label: t('Overdue') };
  const label = cycle.partly ? t('Partly paid') : cycle.daysToDue === 0 ? t('Due today') : t('Due');
  return { tone: cycle.daysToDue <= 3 ? 'warn' : 'plain', label };
}

export function statePill(cycle) {
  const { tone, label } = billState(cycle);
  return el('span', { className: `card-pill is-${tone}`, text: label });
}

// One line about the bill, for a card's row.
export function billLine(summary) {
  const cycle = summary.cycle;
  if (!cycle) return t('Add the statement and due days to follow its bills');
  if (cycle.status === 'none') return t('Nothing to pay. Next statement {date}', { date: shortDate(cycle.next) });
  if (cycle.status === 'paid') return t('Bill paid. Next statement {date}', { date: shortDate(cycle.next) });
  return t('{amount} to pay, {when}', { amount: formatPaise(cycle.left), when: dueWhen(cycle) });
}

// "on the 20th" — the day of the month, for the card's dates.
export function dayOfMonth(day) {
  return t('day {day}', { day });
}

// "Due today", "Due in 4 days", "3 days overdue", for a ticket.
export function dueLabel(cycle) {
  const n = cycle.daysToDue;
  if (n === 0) return t('Due today');
  if (n === 1) return t('Due tomorrow');
  if (n > 1) return tp(n, 'Due in {count} day', 'Due in {count} days', { count: n });
  return tp(-n, '{count} day overdue', '{count} days overdue', { count: -n });
}

// A card's bill as a ticket for Home's Due soon: the due date on the stub,
// what's left, the minimum, and Pay bill.
export function billTicket(card, summary, { onPay }) {
  const c = summary.cycle;
  const { tone } = billState(c);
  const minimum = c.minimumLeft > 0
    ? t('Minimum {amount}', { amount: formatPaise(c.minimumLeft) })
    : t('Minimum paid');
  const pay = el('button', { type: 'button', className: 'btn btn-primary btn-small bill-pay', text: t('Pay bill') });
  pay.addEventListener('click', onPay);
  return el('li', { className: `ticket is-bill is-${tone}`, dataset: { card: card.id } },
    ticketStub(c.due),
    el('div', { className: 'ticket-body' },
      el('div', { className: 'ticket-top' },
        el('span', { className: 'ticket-name', text: t('{name} bill', { name: accountName(card) }) }),
        el('span', { className: 'ticket-amount', text: formatPaise(c.left) }),
      ),
      el('p', { className: 'ticket-meta' },
        el('span', { className: c.status === 'overdue' ? 'ticket-bill-note' : null, text: dueLabel(c) }),
        el('span', { text: minimum }),
        c.partly ? el('span', { text: t('Partly paid') }) : null,
      ),
      el('div', { className: 'ticket-actions' }, pay),
    ),
  );
}

// After a change: a sentence when a card has just reached 80% of its
// limit, or gone over it. before / after: summaries (or undefined).
export function limitNote(card, before, after) {
  if (!after || !after.limit) return null;
  const rank = { ok: 0, warn: 1, over: 2 };
  if (rank[after.level] <= rank[before?.level || 'ok']) return null;
  if (after.level === 'over') return t('{name} is over its limit.', { name: accountName(card) });
  return t('{name}: {percent} of the limit used.', {
    name: accountName(card),
    percent: `${Math.floor(after.used * 100)}%`,
  });
}

// For a recurring payment into a card: the card's bill to suggest when it
// asks (only when its amount changes each time) and a note saying so.
export function billSuggestion(rule, cards) {
  if (rule.type !== 'transfer') return null;
  const c = cards.get(rule.to_account_id)?.cycle;
  if (!c || (c.status !== 'due' && c.status !== 'overdue')) return null;
  return {
    amount: rule.amount_varies ? c.left : null,
    note: t('Card bill: {amount} to pay', { amount: formatPaise(c.left) }),
  };
}
