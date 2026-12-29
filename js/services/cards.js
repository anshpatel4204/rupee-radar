// Credit card bills (v4.3): loading what the bill sums need.
//
// A card's bill comes from its entries since the statement before last,
// plus its balance before them (starting balance + earlier months).

import { listTransactions } from './transactions.js?v=__ASSET_VERSION__';
import { balancesAt, isCard } from './accounts.js?v=__ASSET_VERSION__';
import { cardSummary } from '../utils/cards.js?v=__ASSET_VERSION__';
import { isPlan } from '../utils/recurring.js?v=__ASSET_VERSION__';
import { shiftDay, shiftMonth, todayISO } from '../utils/format.js?v=__ASSET_VERSION__';

// The first month whose entries are needed: two months back always holds
// the statement before last; never before tracking starts.
export function cardWindow(startMonth, today = todayISO()) {
  const from = shiftMonth(today.slice(0, 7), -2);
  const start = startMonth ? String(startMonth).slice(0, 7) : null;
  return start && start > from ? start : from;
}

// Entries from that month up to today (all accounts: the sums pick out
// each card's). Returns { from: 'YYYY-MM', txns }.
export async function listCardEntries(startMonth, today = todayISO()) {
  const from = cardWindow(startMonth, today);
  const txns = await listTransactions({ from: `${from}-01`, to: shiftDay(today, 1) });
  return { from, txns };
}

// Instalment plans billed on a card (card EMIs).
export const cardPlans = (rules, cardId) =>
  (rules || []).filter((r) => isPlan(r) && r.type === 'expense' && r.account_id === cardId);

// Recurring transfers that pay a card's bill.
export const billPayers = (rules, cardId) =>
  (rules || []).filter((r) => r.type === 'transfer' && r.to_account_id === cardId);

// Every open card's summary (see utils/cards.js cardSummary), by id.
export function summarizeCards({ accounts, monthly, startMonth, entries, rules = [], today = todayISO() }) {
  const cards = accounts.filter((a) => isCard(a) && !a.archived);
  const result = new Map();
  if (!cards.length || !entries) return result;
  // Entries from before tracking started don't count (fetched without
  // knowing the start month, the window can begin earlier).
  const start = startMonth ? String(startMonth).slice(0, 7) : null;
  const from = start && start > entries.from ? start : entries.from;
  const txns = from === entries.from ? entries.txns : entries.txns.filter((t) => t.date >= `${from}-01`);
  const base = balancesAt(shiftMonth(from, -1), cards, monthly || [], startMonth);
  for (const card of cards) {
    result.set(card.id, cardSummary(card, {
      base: base.get(card.id) || 0,
      txns,
      today,
      plans: cardPlans(rules, card.id),
    }));
  }
  return result;
}
