// The card sheet (v4.3): one credit card's bill, this cycle and its limit.

import { t, categoryName } from '../i18n.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, shiftDay, todayISO } from '../utils/format.js?v=__ASSET_VERSION__';
import { daysBetween, effect } from '../utils/cards.js?v=__ASSET_VERSION__';
import { accountName } from '../services/accounts.js?v=__ASSET_VERSION__';
import { accountBadge } from './account-icons.js?v=__ASSET_VERSION__';
import { shortDate, statePill, dayOfMonth } from './card-view.js?v=__ASSET_VERSION__';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

let dialog = null;
let current = null;

const fact = (term, value, className = '') =>
  el('div', { className: `card-fact ${className}`.trim() }, el('dt', { text: term }), el('dd', { text: value }));

function meter(part, whole, label) {
  const share = whole > 0 ? Math.max(0, Math.min(part / whole, 1)) : 0;
  const fill = el('span', { className: 'card-meter-fill' });
  fill.style.setProperty('--share', `${(share * 100).toFixed(1)}%`);
  return el('span', { className: 'card-meter', role: 'img', 'aria-label': label }, fill);
}

function billSection(card, summary) {
  const c = summary.cycle;
  const tone = c.status === 'overdue' ? 'bad' : c.status === 'paid' ? 'good' : c.status === 'due' && c.daysToDue <= 3 ? 'warn' : 'plain';
  const head = el('div', { className: 'card-bill-head' },
    el('h3', { className: 'card-bill-title', text: t('Bill of {date}', { date: shortDate(c.statement) }) }),
    statePill(c),
  );

  if (c.status === 'none') {
    return el('section', { className: 'card-bill is-plain', 'aria-labelledby': 'card-bill-amount' },
      head,
      el('p', { className: 'card-bill-amount', id: 'card-bill-amount', text: formatPaise(0) }),
      el('p', { className: 'card-bill-note', text: t('Nothing was owed on the statement date, so there’s no bill to pay.') }),
    );
  }

  const amountText = c.status === 'paid' ? formatPaise(c.billed) : formatPaise(c.left);
  const amountSub = c.status === 'paid' ? t('paid in full') : t('left to pay');

  return el('section', { className: `card-bill is-${tone}`, 'aria-labelledby': 'card-bill-amount' },
    head,
    el('p', { className: 'card-bill-amount', id: 'card-bill-amount' },
      amountText,
      el('span', { className: 'card-bill-sub', text: amountSub }),
    ),
    el('dl', { className: 'card-facts' },
      fact(t('Due date'), shortDate(c.due)),
      fact(t('Minimum due'), c.status === 'paid' || c.minimumLeft === 0 ? t('Covered') : formatPaise(c.minimumLeft)),
      fact(t('Bill'), formatPaise(c.billed)),
      fact(t('Paid so far'), formatPaise(c.paid)),
    ),
    meter(c.paid, c.billed, t('{paid} of {bill} paid', { paid: formatPaise(c.paid), bill: formatPaise(c.billed) })),
    ...billNotes(card, c).map((text) => el('p', { className: 'card-bill-note', text })),
  );
}

// What happens if the bill isn't paid in full: late fee, interest.
function billNotes(card, c) {
  const notes = [];
  if (c.status !== 'due' && c.status !== 'overdue') return notes;
  const rate = Number(card.interest_percent) || 0;
  if (c.status === 'overdue') {
    notes.push(c.minimumLeft > 0
      ? t('Pay at least the minimum, {amount}, now. Banks add a late fee and interest once the due date passes.', { amount: formatPaise(c.minimumLeft) })
      : t('The minimum is paid, so there’s no late fee. Interest is charged on what’s left until it’s paid.'));
  } else if (c.partly) {
    notes.push(t('Paying only part of the bill costs interest on all of it, from each purchase date. New spending also loses its interest-free days until the bill is cleared.'));
  }
  if (c.interest > 0) {
    notes.push(c.status === 'overdue'
      ? t('About {amount} interest a month at {rate}% on what’s left.', { amount: formatPaise(c.interest), rate: String(rate) })
      : t('Not paid in full by {date}: about {amount} interest a month at {rate}%.', { date: shortDate(c.due), amount: formatPaise(c.interest), rate: String(rate) }));
  }
  return notes;
}

function cycleSection(summary, today) {
  const c = summary.cycle;
  const free = c.freeUntil;
  return el('section', { className: 'card-section', 'aria-labelledby': 'card-cycle-title' },
    el('h3', { className: 'card-section-title', id: 'card-cycle-title', text: t('Since the last statement') }),
    el('dl', { className: 'card-facts' },
      fact(t('Spent'), formatPaise(c.spent)),
      fact(t('Next statement'), shortDate(c.next)),
    ),
    free
      ? el('p', { className: 'card-free' },
          t('Spend on it today and you have until {date} to pay, interest-free ({days} days), if you pay that bill in full.', {
            date: shortDate(free),
            days: daysBetween(today, free),
          }),
        )
      : null,
  );
}

function limitSection(summary) {
  if (!summary.limit) {
    return el('section', { className: 'card-section', 'aria-labelledby': 'card-limit-title' },
      el('h3', { className: 'card-section-title', id: 'card-limit-title', text: t('Limit') }),
      el('p', { className: 'card-muted', text: t('Add the credit limit to see how much of it you’re using.') }),
    );
  }
  const used = summary.owed + summary.emiLeft;
  const available = summary.available;
  const note = summary.level === 'over'
    ? t('You’re over the limit. The bank may decline payments or add a fee.')
    : summary.level === 'warn'
      ? t('Over 80% used. Keeping it under 30% is better for your credit score.')
      : summary.used > 0.3
        ? t('Over 30% used. Keeping it under 30% is better for your credit score.')
        : null;
  const level = summary.level === 'ok' && summary.used > 0.3 ? 'high' : summary.level;
  const label = summary.emiLeft
    ? t('{used} of {limit} limit used, {emi} of it held for card EMIs', { used: formatPaise(used), limit: formatPaise(summary.limit), emi: formatPaise(summary.emiLeft) })
    : t('{used} of {limit} limit used', { used: formatPaise(used), limit: formatPaise(summary.limit) });
  return el('section', { className: `card-section card-limit is-${level}`, 'aria-labelledby': 'card-limit-title' },
    el('h3', { className: 'card-section-title', id: 'card-limit-title', text: t('Limit') }),
    limitMeter(summary, label),
    el('dl', { className: 'card-facts' },
      fact(t('Used'), formatPaise(used)),
      fact(t('Available'), formatPaise(Math.max(available, 0)), available < 0 ? 'is-bad' : ''),
      fact(t('Limit'), formatPaise(summary.limit)),
    ),
    note ? el('p', { className: 'card-limit-note', text: note }) : null,
    emiList(summary),
  );
}

// Owed, then card EMIs still to come (striped): both hold the limit.
function limitMeter(summary, label) {
  const node = el('span', { className: 'card-meter card-meter-split', role: 'img', 'aria-label': label });
  const part = (paise, className) => {
    const share = Math.max(0, Math.min(paise / summary.limit, 1));
    const fill = el('span', { className });
    fill.style.setProperty('--share', `${(share * 100).toFixed(1)}%`);
    return fill;
  };
  const owed = Math.min(summary.owed, summary.limit);
  node.append(part(owed, 'card-meter-fill'));
  if (summary.emiLeft) node.append(part(Math.min(summary.emiLeft, summary.limit - owed), 'card-meter-emi'));
  return node;
}

// Card EMIs: instalment plans billed on this card, and what each has
// still to bill.
function emiList(summary) {
  if (!summary.emis?.length) return null;
  return el('div', { className: 'card-emis' },
    el('p', { className: 'card-emis-title' },
      el('span', { className: 'card-emi-key', 'aria-hidden': 'true' }),
      t('Card EMIs still to be billed: {amount}', { amount: formatPaise(summary.emiLeft) }),
    ),
    el('ul', { className: 'card-emi-list' },
      summary.emis.map((p) => el('li', {},
        el('span', { text: p.name }),
        el('span', { className: 'card-emi-left', text: formatPaise(p.left) }),
      )),
    ),
  );
}

// The entries of the last bill or of this cycle.
function entryText(txn, card, accounts) {
  const other = (id) => accountName(accounts.find((a) => a.id === id)) || '—';
  if (txn.type === 'transfer') {
    return txn.to_account_id === card.id
      ? { title: t('Payment from {account}', { account: other(txn.account_id) }), sub: txn.note || null }
      : { title: t('To {account}', { account: other(txn.to_account_id) }), sub: txn.note || null };
  }
  const category = txn.category ? categoryName(txn.category) : null;
  return txn.note ? { title: txn.note, sub: category } : { title: category || '—', sub: null };
}

function entryList(txns, card, accounts, empty) {
  if (!txns.length) return el('p', { className: 'card-muted card-entries-empty', text: empty });
  return el('ul', { className: 'card-entries' },
    txns.map((txn) => {
      const change = effect(txn, card.id);
      const { title, sub } = entryText(txn, card, accounts);
      return el('li', { className: `card-entry ${change > 0 ? 'is-credit' : ''}`.trim() },
        el('span', { className: 'card-entry-date', text: shortDate(txn.date) }),
        el('span', { className: 'card-entry-main' },
          el('span', { className: 'card-entry-title', text: title }),
          sub ? el('span', { className: 'card-entry-sub', text: sub }) : null,
        ),
        el('span', { className: 'card-entry-amount', text: change > 0 ? `+${formatPaise(change)}` : formatPaise(-change) }),
      );
    }),
  );
}

function statementSection(card, summary, accounts) {
  const c = summary.cycle;
  const views = [
    {
      key: 'bill', label: t('Last bill'),
      range: t('{from} to {to}', { from: shortDate(shiftDay(c.previous, 1)), to: shortDate(c.statement) }),
      txns: c.lastEntries, empty: t('No entries on this bill.'),
    },
    {
      key: 'cycle', label: t('This cycle'),
      range: t('Since {date}', { date: shortDate(shiftDay(c.statement, 1)) }),
      txns: c.thisEntries, empty: t('Nothing spent since the statement.'),
    },
  ];
  const range = el('p', { className: 'card-entries-range', 'aria-live': 'polite' });
  const body = el('div', { className: 'card-entries-body' });
  const buttons = views.map((view) => el('button', {
    type: 'button', className: 'card-tab', 'aria-pressed': 'false', dataset: { view: view.key }, text: view.label,
  }));
  const show = (key) => {
    const view = views.find((v) => v.key === key);
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === key)));
    range.textContent = view.range;
    body.replaceChildren(entryList(view.txns, card, accounts, view.empty));
  };
  buttons.forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
  show(c.status === 'none' ? 'cycle' : 'bill');
  return el('section', { className: 'card-section card-statement', 'aria-labelledby': 'card-statement-title' },
    el('div', { className: 'card-statement-head' },
      el('h3', { className: 'card-section-title', id: 'card-statement-title', text: t('Entries') }),
      el('div', { className: 'card-tabs', role: 'group', 'aria-label': t('Entries') }, buttons),
    ),
    range,
    body,
  );
}

function setupSection(onEdit) {
  return el('section', { className: 'card-setup' },
    el('p', { text: t('Add the statement day and due day from your card bill. Rupee Radar then works out each bill, when it’s due and the minimum, from your entries.') }),
    el('button', { type: 'button', className: 'btn btn-ghost', id: 'card-add-dates', text: t('Add bill dates'), onclick: () => { dialog.close(); onEdit({ focus: 'statement' }); } }),
  );
}

// card: the account; summary: utils/cards.js cardSummary.
// onEdit({ focus }) opens the account's edit sheet; onPay() the Pay bill
// sheet (left out: no Pay bill button). accounts: to name transfers.
export function openCardSheet({ card, summary, accounts = [], onEdit, onPay }) {
  if (!dialog) {
    dialog = el('dialog', { className: 'sheet card-sheet', id: 'card-sheet', 'aria-labelledby': 'card-sheet-title' });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => { current = null; });
    document.body.append(dialog);
  }
  current = card.id;
  const today = todayISO();
  const name = accountName(card);

  const close = el('button', { type: 'button', className: 'icon-btn', 'aria-label': t('Close') });
  close.innerHTML = CLOSE_ICON;
  close.addEventListener('click', () => dialog.close());

  const dates = summary.cycle
    ? t('Statement on {statement}, bill due on {due} of the month', { statement: dayOfMonth(card.statement_day), due: dayOfMonth(card.due_day) })
    : t('Credit card');

  const edit = el('button', { type: 'button', className: 'btn btn-ghost', id: 'card-edit', text: t('Edit card'), onclick: () => { dialog.close(); onEdit({}); } });
  const c = summary.cycle;
  const billDue = c && (c.status === 'due' || c.status === 'overdue');
  const pay = onPay && (billDue || summary.owed > 0)
    ? el('button', {
        type: 'button', className: billDue ? 'btn btn-primary' : 'btn btn-ghost', id: 'card-pay',
        text: billDue ? t('Pay bill') : t('Make a payment'),
        onclick: () => onPay(),
      })
    : null;

  dialog.replaceChildren(
    el('header', { className: 'sheet-head card-sheet-head' },
      el('div', { className: 'card-sheet-name' },
        accountBadge(card),
        el('div', {},
          el('h2', { id: 'card-sheet-title', text: name }),
          el('p', { className: 'card-dates', text: dates }),
        ),
      ),
      close,
    ),
    el('div', { className: 'sheet-body stack card-sheet-body' },
      summary.cycle ? billSection(card, summary) : setupSection(onEdit),
      summary.cycle ? cycleSection(summary, today) : null,
      limitSection(summary),
      summary.cycle ? statementSection(card, summary, accounts) : null,
    ),
    el('footer', { className: 'sheet-foot' },
      edit,
      el('span', { className: 'spacer' }),
      pay || el('button', { type: 'button', className: 'btn btn-ghost', text: t('Close'), onclick: () => dialog.close() }),
    ),
  );
  if (!dialog.open) dialog.showModal();
  close.focus();
}

export const openCardId = () => current;
