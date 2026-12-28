// Credit card bills (v4.3): the words and small pieces shared by the
// Accounts page, the card sheet and Home.

import { t, tp } from '../i18n.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatDate, formatPaise } from '../utils/format.js?v=__ASSET_VERSION__';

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
