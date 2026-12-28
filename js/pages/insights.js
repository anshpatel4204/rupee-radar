// Insights: how money moved over a month, three months, a year or any dates,
// compared with the period before. Every entry is loaded once; changing the
// period only redraws.

import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { listAllTransactions } from '../services/transactions.js?v=__ASSET_VERSION__';
import { listAccounts, accountName, balancesAt, summarize, isCard, isSavings } from '../services/accounts.js?v=__ASSET_VERSION__';
import { getSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listBudgets } from '../services/budgets.js?v=__ASSET_VERSION__';
import { listCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { TOTAL, limitsFor, spending, status as budgetStatus } from '../utils/budgets.js?v=__ASSET_VERSION__';
import { budgetBar, percent, categoryDot } from '../ui/budget-view.js?v=__ASSET_VERSION__';
import { accountBadge, accountIcon } from '../ui/account-icons.js?v=__ASSET_VERSION__';
import { byCategory, renderBreakdown } from '../charts/breakdown.js?v=__ASSET_VERSION__';
import { el, $, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, formatCount, formatDate, formatMonth, formatMonthName, todayISO, shiftMonth } from '../utils/format.js?v=__ASSET_VERSION__';
import {
  within,
  totals,
  earlierPeriods,
  categoryChanges,
  fixedFlexible,
  biggestExpenses,
  categoriesUsed,
  categoryByMonth,
  collapseSplits,
  dailyOut,
  dayStats,
  accountMonthly,
  moneyFlow,
} from '../utils/insights.js?v=__ASSET_VERSION__';
import { renderMonthBars } from '../charts/month-bars.js?v=__ASSET_VERSION__';
import { renderCalendar, weekdayNames, MAX_CALENDAR_DAYS } from '../charts/calendar.js?v=__ASSET_VERSION__';
import { renderNetWorth } from '../charts/networth.js?v=__ASSET_VERSION__';
import { renderFlow } from '../charts/flow.js?v=__ASSET_VERSION__';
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
import { t, tp, tParts, categoryName, compareText, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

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
  budgets: [], // budget rows (v4.1), for the Budgets panel
  categories: [],
  period: periodFromParam(new URLSearchParams(window.location.search).get('p')),
  transactions: [],
  accounts: [],
  firstDate: null, // the oldest entry's date
  payView: 'mode',
  changesView: 'before',
  showAllChanges: false,
  closeupId: null, // the category in the close-up; null picks the biggest
  animate: true, // bars grow in on the next draw
  day: null, // the day picked in the calendar
  settings: null, // { start_month } or null
  loaded: false,
};

const CHANGES_SHOWN = 6;
const USUAL_PERIODS = 3;

const ui = {
  account: $('#account'),
  budPanel: $('#bud-ins-panel'),
  budSub: $('#bud-ins-sub'),
  bud: $('#bud-ins'),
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
  changes: $('#changes'),
  changesSub: $('#changes-sub'),
  changesView: $('#changes-view'),
  fixed: $('#fixed'),
  fixedSub: $('#fixed-sub'),
  closeup: $('#closeup'),
  closeupSub: $('#closeup-sub'),
  closeupPick: $('#closeup-category'),
  closeupBody: $('#closeup-body'),
  biggest: $('#biggest'),
  biggestSub: $('#biggest-sub'),
  flow: $('#flow'),
  flowSub: $('#flow-sub'),
  calendar: $('#calendar'),
  calSub: $('#cal-sub'),
  calDetail: $('#cal-detail'),
  days: $('#days'),
  daysSub: $('#days-sub'),
  nwHead: $('#nw-head'),
  nwSub: $('#nw-sub'),
  networth: $('#networth'),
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
  ui.changesView.addEventListener('change', (event) => {
    state.changesView = event.target.value;
    render();
  });
  ui.closeupPick.addEventListener('change', () => {
    state.closeupId = ui.closeupPick.value || null;
    render();
  });
  // Redraw the charts when the layout width changes (rotating a phone).
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    if (Math.abs(window.innerWidth - lastWidth) < 40) return;
    lastWidth = window.innerWidth;
    render();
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
    const [transactions, accounts, settings, budgets, categories] = await Promise.all([
      listAllTransactions(),
      listAccounts(),
      getSettings().catch(() => null),
      // Only for the Budgets panel (v4.1): without them it stays hidden.
      listBudgets().catch(() => []),
      listCategories().catch(() => []),
    ]);
    state.budgets = budgets;
    state.categories = categories;
    state.transactions = transactions;
    state.accounts = accounts;
    state.settings = settings;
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
  state.animate = true;
  state.day = null;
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
// Rendering
// ---------------------------------------------------------------------------

function render() {
  renderPeriod();
  if (!state.loaded) return;
  // Bars grow in when a new period is shown, not on every small redraw.
  ui.body.classList.toggle('no-anim', !state.animate);
  state.animate = false;
  const current = within(state.transactions, state.period);
  const comparison = comparisonFor(state.period);
  const before = within(state.transactions, comparison);
  // "Your usual": up to three earlier periods, from the first entry on.
  const usualPeriods = earlierPeriods(state.period, USUAL_PERIODS)
    .filter((p) => state.firstDate && p.to >= state.firstDate);
  const usual = usualPeriods.map((p) => within(state.transactions, p));
  renderCompare(comparison, before);
  renderSummary(totals(current), before.length ? totals(before) : null);
  renderChanges(current, before, usual, comparison);
  renderFixed(current, before);
  renderBudgets();
  renderCloseup(current, before);
  renderFlowPanel(current);
  renderIncome(current);
  renderPay(current, before);
  renderDays(current);
  renderBiggest(current);
  renderNetWorthPanel();
}

const periodName = (p) => (p.partial || p.kind === 'custom' ? rangeLabel(p.from, p.to) : periodLabel(p));

function renderCompare(comparison, before) {
  const name = periodName(comparison);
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

// ---------------------------------------------------------------------------
// What changed: each category's money out against the period before, or
// against your usual (the average of the periods before)
// ---------------------------------------------------------------------------

// "↑ ₹2,400 (32%)", "↓ ₹600 (12%)", "↑ ₹900 (new)", "No change"
function changeLabel(change, base) {
  if (!change) return t('No change');
  const amount = formatPaise(Math.abs(change));
  const text = base
    ? t('{amount} ({percent}%)', { amount, percent: formatCount(percentOf(change, base)) })
    : t('{amount} (new)', { amount });
  return `${change > 0 ? '↑' : '↓'} ${text}`;
}

function renderChanges(current, before, usual, comparison) {
  const usualInput = ui.changesView.querySelector('input[value="usual"]');
  usualInput.disabled = usual.length === 0;
  usualInput.closest('label').classList.toggle('is-disabled', usual.length === 0);
  if (state.changesView === 'usual' && !usual.length) state.changesView = 'before';
  ui.changesView.querySelector(`input[value="${state.changesView}"]`).checked = true;
  const vsUsual = state.changesView === 'usual';

  if (vsUsual) {
    ui.changesSub.textContent = state.period.kind === 'month'
      ? tp(usual.length, 'Compared with the month before', 'Compared with your average over the {count} months before', { count: formatCount(usual.length) })
      : tp(usual.length, 'Compared with the period before', 'Compared with your average over the {count} periods before', { count: formatCount(usual.length) });
  } else {
    ui.changesSub.textContent = t('Compared with {period}', { period: periodName(comparison) });
  }

  if (!vsUsual && !before.length) {
    ui.changes.replaceChildren(el('div', { className: 'chart-empty' },
      el('p', { text: t('Nothing was logged in the period before, so there’s nothing to compare yet.') })));
    return;
  }

  const rows = categoryChanges(current, before, vsUsual ? usual : [])
    .map((r) => {
      const base = vsUsual ? r.average : r.previous;
      return { ...r, base, change: r.amount - base };
    })
    .filter((r) => r.amount > 0 || r.base > 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.amount - a.amount || compareText(a.name, b.name));

  if (!rows.length) {
    ui.changes.replaceChildren(el('div', { className: 'chart-empty' }, el('p', { text: t('No money out was logged in this period.') })));
    return;
  }

  const biggest = Math.max(...rows.map((r) => Math.abs(r.change)), 1);
  const list = el('ul', { className: 'changes-list' });
  rows.forEach((r, i) => {
    const up = r.change > 0;
    const width = `${((Math.abs(r.change) / biggest) * 50).toFixed(2)}%`;
    const bar = el('span', { className: `change-bar${up ? ' is-up' : r.change < 0 ? ' is-down' : ''}`, 'aria-hidden': 'true' });
    bar.style.setProperty('--w', width);
    const dot = el('span', { className: 'breakdown-dot', 'aria-hidden': 'true' });
    dot.style.setProperty('--dot', r.color);
    const wasText = vsUsual ? t('usually {amount}', { amount: formatPaise(r.base) }) : t('was {amount}', { amount: formatPaise(r.base) });
    const button = el('button', {
      type: 'button',
      className: 'change-row',
      'aria-label': t('{name}: {amount}, {was}, {change}. Show a close-up', {
        name: r.name,
        amount: formatPaise(r.amount),
        was: wasText,
        change: changeLabel(r.change, r.base).replace('↑', t('Up')).replace('↓', t('Down')),
      }),
      onclick: () => openCloseup(r.id),
    },
      dot,
      el('span', { className: 'change-name', text: r.name }),
      el('span', { className: 'change-amounts' },
        el('strong', { text: formatPaise(r.amount) }),
        el('span', { text: wasText }),
      ),
      el('span', { className: 'change-track', 'aria-hidden': 'true' }, bar),
      el('span', { className: `change-text${up ? ' is-up' : r.change < 0 ? ' is-down' : ''}`, 'aria-hidden': 'true', text: changeLabel(r.change, r.base) }),
    );
    const item = el('li', {}, button);
    if (i >= CHANGES_SHOWN && !state.showAllChanges) item.hidden = true;
    list.append(item);
  });

  const parts = [list];
  const hidden = rows.length - CHANGES_SHOWN;
  if (hidden > 0) {
    parts.push(el('button', {
      type: 'button',
      className: 'btn-text breakdown-more',
      'aria-expanded': String(state.showAllChanges),
      text: state.showAllChanges
        ? t('Show fewer')
        : tp(hidden, 'Show {count} more category', 'Show {count} more categories', { count: formatCount(hidden) }),
      onclick: () => {
        state.showAllChanges = !state.showAllChanges;
        renderChanges(current, before, usual, comparison);
      },
    }));
  }
  ui.changes.replaceChildren(...parts);
}

// ---------------------------------------------------------------------------
// Fixed (recurring payments) and flexible (everything else)
// ---------------------------------------------------------------------------

function renderFixed(current, before) {
  const now = fixedFlexible(current);
  const then = before.length ? fixedFlexible(before) : null;
  const total = now.fixed + now.flexible;
  if (!total) {
    ui.fixedSub.textContent = '';
    ui.fixed.replaceChildren(el('div', { className: 'chart-empty' }, el('p', { text: t('No money out was logged in this period.') })));
    return;
  }
  const share = (v) => Math.round((v / total) * 100);
  ui.fixedSub.textContent = t('{percent}% of your spending was fixed', { percent: formatCount(share(now.fixed)) });

  const bar = el('div', { className: 'ff-bar', 'aria-hidden': 'true' });
  for (const [key, value] of [['fixed', now.fixed], ['flexible', now.flexible]]) {
    if (!value) continue;
    const seg = el('span', { className: `ff-seg is-${key}` });
    seg.style.flexGrow = String(value);
    bar.append(seg);
  }

  // i18n: English keys, translated where shown
  const kinds = [
    { key: 'fixed', title: 'Fixed', hint: 'Added by your recurring payments', amount: now.fixed, count: now.fixedCount, was: then?.fixed },
    { key: 'flexible', title: 'Flexible', hint: 'Everything else', amount: now.flexible, count: now.flexibleCount, was: then?.flexible },
  ];
  const rows = el('ul', { className: 'ff-list' }, kinds.map((k) => {
    let change = '';
    if (k.was !== undefined) {
      const diff = k.amount - k.was;
      change = !diff
        ? t('Same as the period before')
        : diff > 0
          ? t('{amount} more than the period before', { amount: formatPaise(diff) })
          : t('{amount} less than the period before', { amount: formatPaise(-diff) });
    }
    return el('li', { className: `ff-row is-${k.key}` },
      el('span', { className: 'ff-key', 'aria-hidden': 'true' }),
      el('span', { className: 'ff-title' }, el('strong', { text: t(k.title) }), el('span', { text: t(k.hint) })),
      el('span', { className: 'ff-amount' },
        el('strong', { text: formatPaise(k.amount) }),
        el('span', { text: `${formatCount(share(k.amount))}%` }),
      ),
      el('span', { className: 'ff-meta' },
        el('span', { text: tp(k.count, '{count} payment', '{count} payments', { count: formatCount(k.count) }) }),
        change ? el('span', { text: change }) : null,
      ),
    );
  }));

  const parts = [bar, rows];
  if (!now.fixed) {
    parts.push(el('p', { className: 'ff-hint' },
      ...tParts('None of this came from a recurring payment. Set up rent, subscriptions or SIPs on the {page} and they’ll show here.', {
        page: el('a', { href: 'recurring.html', text: t('Recurring page') }),
      }),
    ));
  }
  ui.fixed.replaceChildren(...parts);
}

// ---------------------------------------------------------------------------
// Category close-up: one category over 12 months, and its biggest entries
// ---------------------------------------------------------------------------

function openCloseup(categoryId) {
  state.closeupId = categoryId;
  render();
  ui.closeup.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  ui.closeup.focus({ preventScroll: true });
}

// The 12 months the close-up shows: up to the end of the period (or this
// month, if the period runs on past it).
function closeupMonths() {
  const today = todayISO();
  const endKey = (state.period.to < today ? state.period.to : today).slice(0, 7);
  const keys = [];
  for (let i = 11; i >= 0; i--) keys.push(shiftMonth(endKey, -i));
  return keys;
}

function renderCloseup(current, before) {
  const categories = categoriesUsed(state.transactions);
  if (!categories.length) {
    ui.closeup.hidden = true;
    return;
  }
  ui.closeup.hidden = false;

  // The category picked, else the period's biggest money out.
  let selected = categories.find((c) => c.id === state.closeupId);
  if (!selected) {
    const top = [...collapseSplits(current.filter((txn) => txn.type === 'expense'))]
      .reduce((map, txn) => map.set(txn.category_id, (map.get(txn.category_id) || 0) + txn.amount_paise), new Map());
    const topId = [...top.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    selected = categories.find((c) => c.id === topId) || categories[0];
  }

  const option = (c) => el('option', { value: c.id, text: c.name, selected: c.id === selected.id });
  const out = categories.filter((c) => c.type === 'expense');
  const inc = categories.filter((c) => c.type === 'income');
  ui.closeupPick.replaceChildren(
    ...(out.length ? [el('optgroup', { label: t('Money out') }, out.map(option))] : []),
    ...(inc.length ? [el('optgroup', { label: t('Money in') }, inc.map(option))] : []),
  );
  ui.closeupPick.value = selected.id;

  const mine = (txns) => txns.filter((txn) => txn.category_id === selected.id);
  const nowTxns = mine(current);
  const nowTotal = nowTxns.reduce((sum, txn) => sum + txn.amount_paise, 0);
  const nowCount = collapseSplits(nowTxns).length; // a split payment is one entry
  const beforeTotal = before.length ? mine(before).reduce((sum, txn) => sum + txn.amount_paise, 0) : null;

  const keys = closeupMonths();
  const months = categoryByMonth(state.transactions, selected.id, keys);
  // The average counts the months since your first entry, not the ones
  // before you started.
  const firstKey = state.firstDate ? state.firstDate.slice(0, 7) : keys[0];
  const counted = months.filter((m) => m.key >= firstKey);
  const average = counted.length ? Math.round(counted.reduce((sum, m) => sum + m.amount, 0) / counted.length) : 0;
  const top = months.reduce((a, b) => (b.amount > a.amount ? b : a), months[0]);
  // Months that overlap the period are drawn in full colour.
  const highlight = new Set(keys.filter((k) => `${k}-01` <= state.period.to && `${shiftMonth(k, 1)}-01` > state.period.from));

  ui.closeupSub.textContent = selected.type === 'income'
    ? t('Money in, {from} to {to}', { from: formatMonth(keys[0]), to: formatMonth(keys[11]) })
    : t('Money out, {from} to {to}', { from: formatMonth(keys[0]), to: formatMonth(keys[11]) });

  let change = '';
  if (beforeTotal !== null) {
    const diff = nowTotal - beforeTotal;
    change = !diff
      ? t('Same as the period before')
      : diff > 0
        ? t('{amount} more than the period before', { amount: formatPaise(diff) })
        : t('{amount} less than the period before', { amount: formatPaise(-diff) });
  }

  const stat = (label, value, note) => el('div', { className: 'closeup-stat' },
    el('dt', { text: label }),
    el('dd', { className: 'closeup-value', text: value }),
    note ? el('dd', { className: 'closeup-note', text: note }) : null,
  );
  const stats = el('dl', { className: 'closeup-stats' },
    stat(t('This period'), formatPaise(nowTotal), [tp(nowCount, '{count} entry', '{count} entries', { count: formatCount(nowCount) }), change].filter(Boolean).join(', ')),
    stat(t('Monthly average'), formatPaise(average), tp(counted.length, 'over {count} month', 'over {count} months', { count: formatCount(counted.length) })),
    stat(t('Highest month'), top.amount ? formatPaise(top.amount) : '—', top.amount ? formatMonth(top.key) : t('Nothing in these months')),
  );
  stats.style.setProperty('--dot', selected.color);

  const chart = el('div', { className: 'closeup-chart' });
  const entries = collapseSplits(nowTxns).sort((a, b) => b.amount_paise - a.amount_paise).slice(0, 5);
  const list = entries.length
    ? el('ol', { className: 'entry-list' }, entries.map((txn) => entryRow(txn, { showCategory: false })))
    : el('p', { className: 'closeup-none', text: t('Nothing in this category during this period.') });

  ui.closeupBody.replaceChildren(
    stats,
    chart,
    el('h3', { className: 'closeup-h3', text: t('Biggest entries this period') }),
    list,
  );
  renderMonthBars(chart, {
    months,
    highlight,
    color: selected.color,
    average: average || null,
    label: t('{name}, month by month', { name: selected.name }),
  });
}

// One entry: date, what and where, amount. Splits show their total.
function entryRow(txn, { showCategory = true, rank = null } = {}) {
  const account = state.accounts.find((a) => a.id === txn.account_id);
  const mode = MODES.find((m) => m.value === txn.payment_mode);
  const where = txn.parts
    ? t('Split payment')
    : [...new Set([account ? accountName(account) : null, mode ? t(mode.label) : null].filter(Boolean))].join(', ');
  const dot = el('span', { className: 'breakdown-dot', 'aria-hidden': 'true' });
  dot.style.setProperty('--dot', /^#[0-9a-f]{6}$/i.test(txn.category?.color || '') ? txn.category.color : '#7A7486');
  const name = txn.category ? categoryName(txn.category) : t('Uncategorised');
  return el('li', { className: 'entry-row' },
    rank !== null ? el('span', { className: 'entry-rank', text: formatCount(rank) }) : null,
    el('span', { className: 'entry-main' },
      el('span', { className: 'entry-what' },
        showCategory ? dot : null,
        el('span', { className: 'entry-name', text: txn.note || name }),
      ),
      el('span', { className: 'entry-meta' },
        [formatDate(txn.date, { sameYearShort: true }), txn.note && showCategory ? name : null, where]
          .filter(Boolean)
          .map((part) => el('span', { text: part })),
      ),
    ),
    el('span', { className: `entry-amount is-${txn.type}`, text: formatPaise(txn.amount_paise) }),
  );
}

// ---------------------------------------------------------------------------
// Biggest expenses
// ---------------------------------------------------------------------------

function renderBiggest(current) {
  const items = biggestExpenses(current, 10);
  ui.biggestSub.textContent = items.length
    ? tp(items.length, 'The largest payment in this period', 'The {count} largest payments in this period', { count: formatCount(items.length) })
    : '';
  ui.biggest.replaceChildren(items.length
    ? el('ol', { className: 'entry-list is-ranked' }, items.map((txn, i) => entryRow(txn, { rank: i + 1 })))
    : el('div', { className: 'chart-empty' }, el('p', { text: t('No money out was logged in this period.') })));
}

// ---------------------------------------------------------------------------
// Money flow
// ---------------------------------------------------------------------------

function renderFlowPanel(current) {
  const flow = moneyFlow(current, { maxSources: 4, maxUses: window.innerWidth < 560 ? 4 : 6 });
  if (!flow.total) {
    ui.flowSub.textContent = '';
    ui.flow.replaceChildren(el('div', { className: 'chart-empty' }, el('p', { text: t('Nothing logged in this period.') })));
    return;
  }
  ui.flowSub.textContent = flow.income >= flow.expense
    ? t('{in} came in, {out} went out, {left} was left over', {
      in: formatPaise(flow.income), out: formatPaise(flow.expense), left: formatPaise(flow.income - flow.expense),
    })
    : t('{in} came in, {out} went out: {more} more than came in', {
      in: formatPaise(flow.income), out: formatPaise(flow.expense), more: formatPaise(flow.expense - flow.income),
    });
  renderFlow(ui.flow, flow, { label: t('Money flow: where the money came from and where it went') });
}

// ---------------------------------------------------------------------------
// Spending calendar and Days
// ---------------------------------------------------------------------------

function renderDays(current) {
  const today = todayISO();
  const stats = dayStats(state.transactions, state.period, today);
  const daily = dailyOut(current);
  const { from, to } = state.period;
  const tooLong = daysIn(from, to) > MAX_CALENDAR_DAYS;
  // Longer periods draw weeks side by side: the calendar takes the full width.
  ui.calendar.closest('.ins-grid').classList.toggle('is-wide', state.period.kind !== 'month');

  // The day shown under the calendar: the one picked, else the biggest.
  if (!state.day || state.day < from || state.day > to) {
    state.day = stats?.top[0]?.date || (from <= today && today <= to ? today : from);
  }
  ui.calSub.textContent = tooLong
    ? ''
    : t('Darker days, more money out. Pick a day to see it.');
  const calendar = renderCalendar(ui.calendar, {
    from,
    to,
    today,
    daily,
    selected: state.day,
    monthGrid: state.period.kind === 'month',
    onPick: (date) => pickDay(date, current),
  });
  renderDayDetail(current, tooLong);

  if (!stats || !stats.total) {
    ui.daysSub.textContent = stats ? tp(stats.days, '{count} day so far', '{count} days so far', { count: formatCount(stats.days) }) : '';
    ui.days.replaceChildren(el('div', { className: 'chart-empty' }, el('p', {
      text: stats ? t('No money out was logged in this period.') : t('This period hasn’t started yet.'),
    })));
    return;
  }
  ui.daysSub.textContent = stats.to < to
    ? t('{count} so far, up to today', { count: tp(stats.days, '{count} day', '{count} days', { count: formatCount(stats.days) }) })
    : tp(stats.days, '{count} day', '{count} days', { count: formatCount(stats.days) });

  const top = stats.top[0];
  const biggest = el('div', { className: 'days-top' },
    el('p', { className: 'days-label', text: t('Biggest day') }),
    el('p', { className: 'days-value', text: formatPaise(top.amount) }),
    el('p', { className: 'days-note' },
      el('strong', { text: formatDate(top.date) }),
      ' ',
      el('span', { text: t('{count}, mostly {category}', {
        count: tp(top.count, '{count} payment', '{count} payments', { count: formatCount(top.count) }),
        category: top.mostly,
      }) }),
    ),
  );

  const facts = el('dl', { className: 'days-facts' },
    el('div', {},
      el('dt', { text: t('Average a day') }),
      el('dd', { text: formatPaise(stats.average) }),
    ),
    el('div', {},
      el('dt', { text: t('Days with no spending') }),
      el('dd', { text: t('{count} of {days}', { count: formatCount(stats.noSpendDays), days: formatCount(stats.days) }) }),
    ),
  );

  // Each weekday's average, Monday first, the costliest one marked.
  const names = weekdayNames('short');
  const longNames = weekdayNames('long');
  const maxAvg = Math.max(...stats.weekdays.map((w) => w.average), 1);
  const week = el('div', { className: 'days-week' },
    el('p', { className: 'days-week-title', text: stats.costliest
      ? t('{weekday} costs the most: {amount} on average', { weekday: longNames[stats.costliest.index], amount: formatPaise(stats.costliest.average) })
      : '' }),
    el('ul', { className: 'week-bars' }, stats.weekdays.map((w) => {
      const bar = el('span', { className: 'week-fill' });
      bar.style.setProperty('--h', `${Math.max((w.average / maxAvg) * 100, w.average ? 4 : 0).toFixed(1)}%`);
      return el('li', {
        className: `week-bar${stats.costliest && w.index === stats.costliest.index ? ' is-top' : ''}`,
        'aria-label': t('{weekday}: {amount} on average', { weekday: longNames[w.index], amount: formatPaise(w.average) }),
      },
        el('span', { className: 'week-track', 'aria-hidden': 'true' }, bar),
        el('span', { className: 'week-name', 'aria-hidden': 'true', text: names[w.index] }),
      );
    })),
  );

  const list = el('ol', { className: 'days-list' }, stats.top.map((d, i) => el('li', {},
    el('button', {
      type: 'button',
      className: `days-item${d.date === state.day ? ' is-selected' : ''}`,
      dataset: { date: d.date },
      'aria-label': t('{date}: {amount}. Show this day', { date: formatDate(d.date), amount: formatPaise(d.amount) }),
      onclick: () => {
        pickDay(d.date, current);
        calendar.focusDay(d.date);
      },
    },
      el('span', { className: 'entry-rank', text: formatCount(i + 1) }),
      el('span', { className: 'days-item-date', text: formatDate(d.date, { sameYearShort: true }) }),
      el('span', { className: 'days-item-cat', text: d.mostly }),
      el('span', { className: 'days-item-amount', text: formatPaise(d.amount) }),
    ),
  )));

  ui.days.replaceChildren(
    biggest,
    facts,
    week,
    el('h3', { className: 'closeup-h3', text: t('Your 5 biggest days') }),
    list,
  );
}

function pickDay(date, current) {
  state.day = date;
  for (const cell of ui.calendar.querySelectorAll('.cal-day')) {
    const on = cell.dataset.date === date;
    cell.classList.toggle('is-selected', on);
    cell.setAttribute('aria-pressed', String(on));
  }
  for (const item of ui.days.querySelectorAll('.days-item')) item.classList.toggle('is-selected', item.dataset.date === date);
  renderDayDetail(current, false);
}

function renderDayDetail(current, tooLong) {
  if (tooLong || !state.day) {
    ui.calDetail.replaceChildren();
    return;
  }
  const entries = collapseSplits(current.filter((txn) => txn.type === 'expense' && txn.date === state.day))
    .sort((a, b) => b.amount_paise - a.amount_paise);
  const total = entries.reduce((sum, txn) => sum + txn.amount_paise, 0);
  const today = todayISO();
  const head = el('p', { className: 'cal-detail-head' },
    el('strong', { text: formatDate(state.day) }),
    ' ',
    el('span', { text: state.day > today
      ? t('Still to come')
      : entries.length
        ? t('{amount} in {count}', { amount: formatPaise(total), count: tp(entries.length, '{count} payment', '{count} payments', { count: formatCount(entries.length) }) })
        : t('Nothing spent') }),
  );
  ui.calDetail.replaceChildren(head, entries.length
    ? el('ol', { className: 'entry-list' }, entries.slice(0, 5).map((txn) => entryRow(txn)))
    : '');
}

// ---------------------------------------------------------------------------
// Net worth over time
// ---------------------------------------------------------------------------

// Up to 36 months ending with the period (or this month), at least 12.
function netWorthMonths() {
  const today = todayISO();
  const endKey = (state.period.to < today ? state.period.to : today).slice(0, 7);
  let startKey = state.period.from.slice(0, 7);
  const back12 = shiftMonth(endKey, -11);
  if (startKey > back12) startKey = back12;
  const back36 = shiftMonth(endKey, -35);
  if (startKey < back36) startKey = back36;
  const keys = [];
  for (let key = startKey; key <= endKey; key = shiftMonth(key, 1)) keys.push(key);
  return keys;
}

// ---------------------------------------------------------------------------
// Budgets (v4.1): each month of the period against its monthly total, and
// how each category budget did. A budget is monthly, so a month counts in
// full even when the period only touches part of it. Hidden without budgets.
// ---------------------------------------------------------------------------

const BUDGET_MONTHS = 12;

function periodMonths(period) {
  const last = [period.to, todayISO()].sort()[0].slice(0, 7);
  const months = [];
  for (let key = period.from.slice(0, 7); key <= last; key = shiftMonth(key, 1)) months.push(key);
  return months.slice(-BUDGET_MONTHS);
}

function renderBudgets() {
  const rows = state.budgets || [];
  ui.budPanel.hidden = !rows.length;
  if (!rows.length) return;
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const byId = new Map((state.categories || []).map((c) => [c.id, c]));
  const months = periodMonths(state.period)
    .map((key) => {
      const limits = limitsFor(rows, key);
      const spent = spending(state.transactions.filter((txn) => txn.date.startsWith(key)));
      return { key, limits, spent };
    })
    .filter((m) => m.limits.size);

  if (!months.length) {
    ui.budSub.textContent = '';
    ui.bud.replaceChildren(el('div', { className: 'chart-empty' }, el('p', { text: t('No budgets in this period.') })));
    return;
  }

  const years = new Set(months.map((m) => m.key.slice(0, 4)));
  const label = (key) => (years.size > 1 || key.slice(0, 4) !== thisMonth.slice(0, 4) ? formatMonth(key) : formatMonthName(key));
  const make = (m, k) => budgetStatus({
    limit: m.limits.get(k),
    spent: k === TOTAL ? m.spent.total : m.spent.byCategory.get(k) || 0,
    fixed: m.spent.fixed.get(k) || 0,
    monthKey: m.key,
    today: m.key === thisMonth ? today : null,
  });

  const parts = [];
  // The monthly total, month by month.
  const withTotal = months.filter((m) => m.limits.has(TOTAL));
  if (withTotal.length) {
    const list = el('ol', { className: 'bud-ins-months', role: 'list' });
    let within = 0;
    for (const m of withTotal) {
      const s = make(m, TOTAL);
      if (s.level !== 'over') within += 1;
      const note = s.level === 'over'
        ? t('Over by {amount}', { amount: formatPaise(s.over) })
        : s.current ? t('{amount} left so far', { amount: formatPaise(s.left) }) : t('Under by {amount}', { amount: formatPaise(s.left) });
      list.append(el('li', { className: `bud-ins-month lvl-${s.level}` },
        el('span', { className: 'bud-ins-label', text: label(m.key) }),
        budgetBar(s, { name: label(m.key) }),
        el('span', { className: 'bud-ins-figures' },
          el('span', { className: 'bud-amounts' },
            el('strong', { text: formatPaise(s.spent) }), ' ',
            el('span', { className: 'bud-of', text: t('of {amount}', { amount: formatPaise(s.limit) }) }),
          ),
          el('span', { className: 'bud-line', text: note }),
        ),
      ));
    }
    ui.budSub.textContent = tp(withTotal.length, 'Within the monthly total in {within} of {count} month', 'Within the monthly total in {within} of {count} months', { within: formatCount(within), count: formatCount(withTotal.length) });
    parts.push(el('h3', { className: 'bud-ins-heading', text: t('Monthly total') }), list);
  } else {
    ui.budSub.textContent = t('Category budgets, month by month');
  }

  // Each category budget over the months it had one.
  const stats = new Map();
  for (const m of months) {
    for (const k of m.limits.keys()) {
      if (k === TOTAL || !byId.has(k)) continue;
      const s = make(m, k);
      const entry = stats.get(k) || { months: 0, within: 0, spent: 0, limit: 0, worst: 0 };
      entry.months += 1;
      if (s.level !== 'over') entry.within += 1;
      entry.spent += s.spent;
      entry.limit = s.limit; // the latest limit in the period
      entry.worst = Math.max(entry.worst, s.over);
      stats.set(k, entry);
    }
  }
  if (stats.size) {
    const sorted = [...stats.entries()].sort((a, b) => (a[1].within / a[1].months) - (b[1].within / b[1].months) || b[1].worst - a[1].worst);
    const body = el('tbody');
    for (const [k, e] of sorted) {
      const category = byId.get(k);
      const allWithin = e.within === e.months;
      body.append(el('tr', { className: allWithin ? '' : 'is-over' },
        el('th', { scope: 'row' }, el('span', { className: 'bud-cat' }, categoryDot(category), el('span', { className: 'bud-name', text: categoryName(category) }))),
        el('td', { text: t('{within} of {count}', { within: formatCount(e.within), count: formatCount(e.months) }) }),
        el('td', { text: formatPaise(Math.round(e.spent / e.months)) }),
        el('td', { text: formatPaise(e.limit) }),
        el('td', { text: e.worst ? formatPaise(e.worst) : '–' }),
      ));
    }
    parts.push(
      el('h3', { className: 'bud-ins-heading', text: t('Category budgets') }),
      el('div', { className: 'bud-ins-table-wrap' },
        el('table', { className: 'bud-ins-table' },
          el('caption', { className: 'visually-hidden', text: t('How each category budget did in this period') }),
          el('thead', {}, el('tr', {},
            el('th', { scope: 'col', text: t('Category') }),
            el('th', { scope: 'col', text: t('Months within') }),
            el('th', { scope: 'col', text: t('Spent a month') }),
            el('th', { scope: 'col', text: t('Limit') }),
            el('th', { scope: 'col', text: t('Most over') }),
          )),
          body,
        ),
      ),
    );
  }
  if (months.some((m) => m.key === thisMonth)) {
    parts.push(el('p', { className: 'bud-ins-note', text: t('This month counts as it stands today.') }));
  }
  ui.bud.replaceChildren(...parts);
}

function renderNetWorthPanel() {
  const startMonth = state.settings?.start_month || null;
  const monthly = accountMonthly(state.transactions);
  const firstKey = state.firstDate ? state.firstDate.slice(0, 7) : null;
  const keys = netWorthMonths();
  const points = keys.map((key) => {
    // Not tracked: before the tracking start month, or before any entry.
    if ((startMonth && `${key}-01` < startMonth) || (!startMonth && (!firstKey || key < firstKey))) return { key, total: null };
    return { key, ...summarize(state.accounts, balancesAt(key, state.accounts, monthly, startMonth)) };
  });
  const tracked = points.filter((p) => p.total !== null);
  if (!tracked.length) {
    ui.nwHead.replaceChildren();
    ui.nwSub.textContent = '';
    ui.networth.replaceChildren(el('div', { className: 'chart-empty' }, el('p', { text: t('Nothing to show yet. Add entries, or set your starting balances on the Accounts page.') })));
    return;
  }
  ui.nwSub.textContent = t('What your accounts add up to at the end of each month, from {from} to {to}', {
    from: formatMonth(keys[0]),
    to: formatMonth(keys[keys.length - 1]),
  });
  const last = tracked[tracked.length - 1];
  const first = tracked[0];
  const change = last.total - first.total;
  const signedPaise = (v) => `${v < 0 ? '−' : ''}${formatPaise(Math.abs(v))}`;
  ui.nwHead.replaceChildren(
    el('p', { className: `nw-value${last.total < 0 ? ' is-negative' : ''}`, text: signedPaise(last.total) }),
    el('p', { className: 'nw-caption' },
      t('At the end of {month}', { month: formatMonth(last.key) }),
      tracked.length > 1
        ? el('span', { className: `ins-delta ${change > 0 ? 'is-good' : change < 0 ? 'is-bad' : 'is-same'}` },
          change
            ? `${change > 0 ? '↑' : '↓'} ${t('{amount} since {month}', { amount: formatPaise(Math.abs(change)), month: formatMonth(first.key) })}`
            : t('No change since {month}', { month: formatMonth(first.key) }))
        : null,
    ),
  );
  renderNetWorth(ui.networth, {
    points,
    hasCards: state.accounts.some(isCard),
    hasSavings: state.accounts.some(isSavings),
    label: t('Net worth, month by month'),
  });
}
