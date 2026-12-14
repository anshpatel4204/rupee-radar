// Insights: how money moved over a month, three months, a year or any dates,
// compared with the period before. Every entry is loaded once; changing the
// period only redraws.

import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { listAllTransactions } from '../services/transactions.js?v=__ASSET_VERSION__';
import { listAccounts, accountName } from '../services/accounts.js?v=__ASSET_VERSION__';
import { accountBadge, accountIcon } from '../ui/account-icons.js?v=__ASSET_VERSION__';
import { byCategory, renderBreakdown } from '../charts/breakdown.js?v=__ASSET_VERSION__';
import { el, $, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, formatCount, todayISO } from '../utils/format.js?v=__ASSET_VERSION__';
import {
  periodOf,
  shiftPeriod,
  comparisonFor,
  periodFromParam,
  periodToParam,
  periodLabel,
  rangeLabel,
  isRealDate,
  daysIn,
} from '../utils/period.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { t, tp, compareText, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

// i18n: English keys, translated where shown
const MODES = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
];
const MODE_ICONS = { upi: 'upi', cash: 'cash', card: 'credit_card', bank: 'bank' };
const MAX_CUSTOM_DAYS = 3660; // about ten years

const state = {
  period: periodFromParam(new URLSearchParams(window.location.search).get('p')),
  transactions: [],
  accounts: [],
  firstDate: null, // the oldest entry's date
  payView: 'mode',
  loaded: false,
};

const ui = {
  account: $('#account'),
  presets: $('#period-presets'),
  prev: $('#period-prev'),
  next: $('#period-next'),
  label: $('#period-label'),
  custom: $('#period-custom'),
  from: $('#period-from'),
  to: $('#period-to'),
  customError: $('#period-error'),
  compare: $('#period-compare'),
  body: $('#ins-body'),
  statIn: $('#stat-in'),
  statOut: $('#stat-out'),
  statSaved: $('#stat-saved'),
  statRate: $('#stat-rate'),
  deltaIn: $('#delta-in'),
  deltaOut: $('#delta-out'),
  deltaSaved: $('#delta-saved'),
  deltaRate: $('#delta-rate'),
  rateFill: $('#rate-fill'),
  note: $('#ins-note'),
  income: $('#income-breakdown'),
  incomeSub: $('#income-sub'),
  pay: $('#pay-bars'),
  paySub: $('#pay-sub'),
  payView: $('#pay-view'),
};

const session = await requireAuth();
if (session) start(session);

async function start(session) {
  document.body.dataset.auth = 'ready';
  mountAccountMenu(ui.account, session.user);
  wirePeriod();
  ui.payView.addEventListener('change', (event) => {
    state.payView = event.target.value;
    renderPay();
  });
  onPrefsChange(() => render());
  onLanguageChange(() => render());
  renderPeriod();
  await load();
}

async function load() {
  ui.body.setAttribute('aria-busy', 'true');
  ui.body.classList.add('is-loading');
  try {
    const [transactions, accounts] = await Promise.all([listAllTransactions(), listAccounts()]);
    state.transactions = transactions;
    state.accounts = accounts;
    state.firstDate = transactions.reduce((min, txn) => (min === null || txn.date < min ? txn.date : min), null);
    state.loaded = true;
    render();
  } catch (error) {
    console.error(error);
    ui.body.replaceChildren(
      el('div', { className: 'empty is-error', role: 'alert' },
        el('p', { className: 'empty-title', text: t('Couldn’t load your insights.') }),
        el('p', { text: friendlyDbError(error) }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
      ),
    );
  } finally {
    ui.body.setAttribute('aria-busy', 'false');
    ui.body.classList.remove('is-loading');
  }
}

// ---------------------------------------------------------------------------
// Period
// ---------------------------------------------------------------------------

function wirePeriod() {
  ui.presets.addEventListener('change', (event) => {
    const kind = event.target.value;
    const today = todayISO();
    // Keep looking at about the same time: the new period holds the old
    // one's last day (or today, if that's earlier).
    const anchor = state.period.to < today ? state.period.to : today;
    if (kind === 'custom') {
      setPeriod({ kind: 'custom', from: state.period.from, to: state.period.to });
      ui.from.focus();
    } else {
      setPeriod(periodOf(kind, anchor));
    }
  });
  ui.prev.addEventListener('click', () => setPeriod(shiftPeriod(state.period, -1)));
  ui.next.addEventListener('click', () => setPeriod(shiftPeriod(state.period, 1)));
  ui.custom.addEventListener('submit', (event) => {
    event.preventDefault();
    const from = ui.from.value;
    const to = ui.to.value;
    if (!isRealDate(from) || !isRealDate(to)) {
      setFormError(ui.customError, t('Pick a start and an end date.'));
      (isRealDate(from) ? ui.to : ui.from).focus();
      return;
    }
    if (from > to) {
      setFormError(ui.customError, t('The start date must be on or before the end date.'));
      ui.from.focus();
      return;
    }
    if (daysIn(from, to) > MAX_CUSTOM_DAYS) {
      setFormError(ui.customError, t('Pick at most ten years.'));
      ui.from.focus();
      return;
    }
    setPeriod({ kind: 'custom', from, to });
  });
}

function setPeriod(period) {
  state.period = period;
  setFormError(ui.customError, '');
  // Written by hand so the address stays readable: ?p=month:2026-12
  const url = new URL(window.location.href);
  url.search = `?p=${periodToParam(period)}`;
  window.history.replaceState(null, '', url);
  render();
}

function renderPeriod() {
  const { period } = state;
  const today = todayISO();
  ui.presets.querySelector(`input[value="${period.kind}"]`).checked = true;
  ui.label.textContent = periodLabel(period);
  // Later periods haven't happened yet; earlier ones stop at the first entry.
  ui.next.disabled = period.to >= today;
  ui.prev.disabled = state.loaded && (!state.firstDate || period.from <= state.firstDate);
  ui.custom.hidden = period.kind !== 'custom';
  if (period.kind === 'custom') {
    ui.from.value = period.from;
    ui.to.value = period.to;
  }
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

const within = (txns, { from, to }) => txns.filter((txn) => txn.date >= from && txn.date <= to);

function totals(txns) {
  let income = 0;
  let expense = 0;
  for (const txn of txns) {
    if (txn.type === 'income') income += txn.amount_paise;
    else if (txn.type === 'expense') expense += txn.amount_paise;
  }
  const saved = income - expense;
  return { income, expense, saved, rate: income > 0 ? (saved / income) * 100 : null, count: txns.length };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function render() {
  renderPeriod();
  if (!state.loaded) return;
  const current = within(state.transactions, state.period);
  const comparison = comparisonFor(state.period);
  const before = within(state.transactions, comparison);
  renderCompare(comparison, before);
  renderSummary(totals(current), before.length ? totals(before) : null);
  renderIncome(current);
  renderPay(current, before);
}

function renderCompare(comparison, before) {
  const name = comparison.partial || comparison.kind === 'custom'
    ? rangeLabel(comparison.from, comparison.to)
    : periodLabel(comparison);
  if (!before.length) {
    ui.compare.textContent = t('Nothing was logged in {period}, so there’s nothing to compare with.', { period: name });
  } else if (comparison.partial) {
    ui.compare.textContent = t('Compared with {period}: the same number of days of the period before.', { period: name });
  } else {
    ui.compare.textContent = t('Compared with {period}.', { period: name });
  }
}

const percentOf = (change, base) => (base ? Math.round((Math.abs(change) / Math.abs(base)) * 100) : null);

// A small "↑ ₹2,400 (12%)" under a number. good: which way is good news
// ('up', 'down' or null when neither is).
function renderDelta(node, current, previous, { good = 'up', points = false } = {}) {
  node.className = 'ins-delta';
  if (previous === null || previous === undefined || current === null) {
    node.replaceChildren();
    node.hidden = true;
    return;
  }
  node.hidden = false;
  const change = current - previous;
  const rounded = points ? Math.round(change) : change;
  if (rounded === 0) {
    node.classList.add('is-same');
    node.replaceChildren(t('No change'));
    return;
  }
  const up = rounded > 0;
  const tone = good === null ? 'is-neutral' : (up === (good === 'up') ? 'is-good' : 'is-bad');
  node.classList.add(tone);
  let text;
  if (points) {
    const n = Math.abs(rounded);
    text = tp(n, '{count} point', '{count} points', { count: formatCount(n) });
  } else {
    const pct = percentOf(change, previous);
    text = pct === null
      ? formatPaise(Math.abs(change))
      : t('{amount} ({percent}%)', { amount: formatPaise(Math.abs(change)), percent: formatCount(pct) });
  }
  node.replaceChildren(
    el('span', { className: 'ins-arrow', 'aria-hidden': 'true', text: up ? '↑' : '↓' }),
    el('span', { className: 'visually-hidden', text: up ? t('Up') : t('Down') }),
    ` ${text}`,
  );
}

const rateText = (rate) => (rate === null ? '—' : `${formatCount(Math.round(rate))}%`);

function renderSummary(now, before) {
  ui.statIn.textContent = formatPaise(now.income);
  ui.statOut.textContent = formatPaise(now.expense);
  ui.statSaved.textContent = formatPaise(now.saved);
  ui.statSaved.classList.toggle('is-negative', now.saved < 0);
  ui.statRate.textContent = rateText(now.rate);
  ui.statRate.classList.toggle('is-negative', now.rate !== null && now.rate < 0);

  renderDelta(ui.deltaIn, now.income, before?.income ?? null, { good: 'up' });
  renderDelta(ui.deltaOut, now.expense, before?.expense ?? null, { good: 'down' });
  renderDelta(ui.deltaSaved, now.saved, before?.saved ?? null, { good: 'up' });
  renderDelta(ui.deltaRate, now.rate, before ? before.rate : null, { good: 'up', points: true });

  const fill = now.rate === null ? 0 : Math.min(Math.max(now.rate, 0), 100);
  ui.rateFill.style.width = `${fill.toFixed(1)}%`;

  let note;
  if (!now.count) note = t('Nothing logged in this period.');
  else if (!now.income) note = t('No money in was logged in this period.');
  else if (now.saved < 0) note = t('You spent {amount} more than came in.', { amount: formatPaise(-now.saved) });
  else note = t('You kept {percent}% of what came in.', { percent: formatCount(Math.round(now.rate)) });
  if (now.income && before && before.rate !== null) {
    const was = formatCount(Math.round(before.rate));
    const diff = Math.round(now.rate) - Math.round(before.rate);
    if (diff > 0) note += ` ${t('That’s up from {percent}% the period before.', { percent: was })}`;
    else if (diff < 0) note += ` ${t('That’s down from {percent}% the period before.', { percent: was })}`;
  }
  ui.note.textContent = note;
}

function renderIncome(current) {
  const rows = byCategory(current, 'income');
  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  ui.incomeSub.textContent = rows.length
    ? t('{amount} from {categories}', {
      amount: formatPaise(total),
      categories: tp(rows.length, '{count} category', '{count} categories', { count: formatCount(rows.length) }),
    })
    : '';
  renderBreakdown(ui.income, {
    rows,
    kind: 'income',
    emptyText: t('No money in was logged in this period.'),
  });
}

// Money out by payment mode, or by account, with the change since the
// period before.
function renderPay(current = within(state.transactions, state.period), before = within(state.transactions, comparisonFor(state.period))) {
  const view = state.payView;
  ui.payView.querySelector(`input[value="${view}"]`).checked = true;
  const spend = (txns) => txns.filter((txn) => txn.type === 'expense');
  const key = view === 'mode' ? (txn) => txn.payment_mode || 'other' : (txn) => txn.account_id;
  const sum = (txns) => {
    const map = new Map();
    for (const txn of spend(txns)) {
      const k = key(txn);
      const row = map.get(k) || { amount: 0, count: 0 };
      row.amount += txn.amount_paise;
      row.count += 1;
      map.set(k, row);
    }
    return map;
  };
  const now = sum(current);
  const then = sum(before);
  const hasBefore = before.length > 0;
  const total = [...now.values()].reduce((s, r) => s + r.amount, 0);

  const describe = (k) => {
    if (view === 'mode') {
      const mode = MODES.find((m) => m.value === k);
      const badge = el('span', { className: 'acct-badge acct-badge-sm pay-badge', 'aria-hidden': 'true' });
      badge.append(accountIcon(MODE_ICONS[k] || 'wallet', 14));
      return { name: mode ? t(mode.label) : t('Other'), badge };
    }
    const account = state.accounts.find((a) => a.id === k);
    return {
      name: account ? accountName(account) : t('Other'),
      badge: account ? accountBadge(account, { size: 'sm' }) : el('span', { className: 'acct-badge acct-badge-sm', 'aria-hidden': 'true' }),
    };
  };

  const rows = [...now.entries()]
    .map(([k, r]) => ({ key: k, ...r, ...describe(k), before: then.get(k)?.amount || 0 }))
    .sort((a, b) => b.amount - a.amount || compareText(a.name, b.name));

  ui.paySub.textContent = rows.length
    ? (view === 'mode'
      ? t('{amount} out, by payment mode', { amount: formatPaise(total) })
      : t('{amount} out, by account', { amount: formatPaise(total) }))
    : '';

  if (!rows.length) {
    ui.pay.replaceChildren(el('div', { className: 'chart-empty' }, el('p', { text: t('No money out was logged in this period.') })));
    return;
  }
  const max = rows[0].amount;
  ui.pay.replaceChildren(el('ul', { className: 'pay-list' }, rows.map((r) => {
    const share = Math.round((r.amount / total) * 100);
    const shareText = r.amount > 0 && share < 1 ? '<1%' : `${formatCount(share)}%`;
    const fill = el('span', { className: 'breakdown-fill' });
    fill.style.setProperty('--w', `${Math.max((r.amount / max) * 100, 1.5).toFixed(2)}%`);
    const change = r.amount - r.before;
    let changeText = '';
    if (hasBefore) {
      if (!r.before) changeText = t('None the period before');
      else if (!change) changeText = t('Same as the period before');
      else changeText = change > 0
        ? t('{amount} more than the period before', { amount: formatPaise(change) })
        : t('{amount} less than the period before', { amount: formatPaise(-change) });
    }
    const count = tp(r.count, '{count} payment', '{count} payments', { count: formatCount(r.count) });
    return el('li', { className: 'pay-row' },
      r.badge,
      el('span', { className: 'pay-name', text: r.name }),
      el('span', { className: 'pay-amount', text: formatPaise(r.amount) }),
      el('span', { className: 'pay-share', text: shareText }),
      el('span', { className: 'breakdown-bar pay-bar', 'aria-hidden': 'true' }, fill),
      el('span', { className: 'pay-meta' },
        el('span', { text: count }),
        changeText ? el('span', { className: `pay-change${change > 0 && r.before ? ' is-up' : change < 0 ? ' is-down' : ''}`, text: changeText }) : null,
      ),
    );
  })));
}
