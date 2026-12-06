import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { getProfile } from '../services/profile.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { listCategories, sortCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { getSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listAccounts, openingTotal, accountName, isCard, isSavings } from '../services/accounts.js?v=__ASSET_VERSION__';
import { openStartingBalances } from '../ui/starting-balances.js?v=__ASSET_VERSION__';
import {
  listTransactions,
  listAllTransactions,
  searchTransactions,
  listMonthlyTotals,
  createTransaction,
  updateTransaction,
  deleteTransaction,
} from '../services/transactions.js?v=__ASSET_VERSION__';
import {
  formatPaise,
  formatSigned,
  parseRupeesToPaise,
  paiseToInput,
  todayISO,
  currentMonthKey,
  isValidMonthKey,
  shiftMonth,
  monthRange,
  formatMonth,
  formatMonthName,
  formatDay,
  formatCount,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { carryForward } from '../utils/balance.js?v=__ASSET_VERSION__';
import { transactionsToCsv, transactionsToJson, downloadFile } from '../utils/export.js?v=__ASSET_VERSION__';
import { expenseByCategory, renderBreakdown } from '../charts/breakdown.js?v=__ASSET_VERSION__';
import { renderTrend, renderTrendTable, rupeesCompact } from '../charts/trend.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError as dbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { t, tp, categoryName, currentLanguage, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

// On this page a foreign-key error means the chosen category or account
// was deleted.
const friendlyDbError = (error) =>
  dbError(error, { 23503: t('That category or account no longer exists. Reload the page and pick another one.') });

// i18n: English keys, translated where shown
const PAYMENT_MODES = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer' };
const modeName = (mode) => (PAYMENT_MODES[mode] ? t(PAYMENT_MODES[mode]) : '');

const state = {
  month: initialMonth(),
  typeFilter: 'all', // all, income, expense, transfer
  categoryFilter: 'all',
  accountFilter: 'all',
  categories: [],
  transactions: [],
  monthlyTotals: [], // [{ month, income_paise, expense_paise }] for carry forward
  settings: null, // { start_month } or null (no tracking start month set yet)
  accounts: [],
  profile: null, // name and defaults for new transactions, or null
  userId: null,
  editing: null, // transaction being edited, or null when adding
  loadToken: 0,
  loaded: false, // true once the first month has been shown
  // Search across all months. results is null when not searching.
  search: { query: '', results: null, truncated: false, token: 0 },
};

const ui = {
  account: $('#account'),
  monthLabel: $('#month-label'),
  prevMonth: $('#prev-month'),
  nextMonth: $('#next-month'),
  thisMonth: $('#this-month'),
  balance: $('#balance'),
  balanceCaption: $('#balance-caption'),
  totalIn: $('#total-in'),
  totalOut: $('#total-out'),
  meterFill: $('#meter-fill'),
  meterCaption: $('#meter-caption'),
  carryItem: $('#carry-item'),
  carryLabel: $('#carry-label'),
  carryAmount: $('#carry-amount'),
  openingText: $('#opening-text'),
  editOpening: $('#edit-opening'),
  insights: $('#insights'),
  breakdown: $('#breakdown'),
  breakdownSub: $('#breakdown-sub'),
  trend: $('#trend'),
  trendSummary: $('#trend-summary'),
  trendRange: $('#trend-range'),
  trendTableToggle: $('#trend-table-toggle'),
  trendTable: $('#trend-table'),
  addButton: $('#add-txn'),
  typeFilter: $('#type-filter'),
  categoryFilter: $('#category-filter'),
  accountFilter: $('#account-filter'),
  ledgerBody: $('#ledger-body'),
  ledgerTitle: $('#ledger-title'),
  search: $('#search'),
  searchStatus: $('#search-status'),
  searchStatusText: $('#search-status-text'),
  searchClear: $('#search-clear'),
  exportOpen: $('#export-open'),
  exportDialog: $('#export-dialog'),
  exportForm: $('#export-form'),
  exportMonthTitle: $('#export-month-title'),
  exportMonthText: $('#export-month-text'),
  exportError: $('#export-error'),
  exportDownload: $('#export-download'),
  dialog: $('#txn-dialog'),
  form: $('#txn-form'),
  dialogTitle: $('#txn-dialog-title'),
  category: $('#txn-category'),
  fields: $('#txn-fields'),
  txnAccount: $('#txn-account'),
  accountLabel: $('#txn-account-label'),
  toAccount: $('#txn-to-account'),
  mode: $('#txn-mode'),
  modeLabel: $('#txn-mode-label'),
  transferHint: $('#txn-transfer-hint'),
  confirmDeleteText: $('#confirm-delete-text'),
  formError: $('#txn-error'),
  save: $('#save-txn'),
  deleteButton: $('#delete-txn'),
  confirmDelete: $('#confirm-delete'),
  cancelDelete: $('#cancel-delete'),
  confirmDeleteButton: $('#confirm-delete-btn'),
};

const session = await requireAuth();
if (session) start(session);

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

async function start(session) {
  document.body.dataset.auth = 'ready';
  state.userId = session.user.id;
  // The profile holds the defaults for new transactions. A missing or
  // unreadable profile just means "no defaults".
  const profilePromise = getProfile().catch((error) => {
    console.error(error);
    return null;
  });
  mountAccountMenu(ui.account, session.user, { profile: profilePromise });

  ui.prevMonth.addEventListener('click', () => goToMonth(shiftMonth(state.month, -1)));
  ui.nextMonth.addEventListener('click', () => goToMonth(shiftMonth(state.month, 1)));
  ui.thisMonth.addEventListener('click', () => goToMonth(currentMonthKey()));

  ui.typeFilter.addEventListener('change', (event) => {
    state.typeFilter = event.target.value;
    renderCategoryFilter();
    renderLedger();
  });
  ui.categoryFilter.addEventListener('change', () => {
    state.categoryFilter = ui.categoryFilter.value;
    renderLedger();
  });
  ui.accountFilter.addEventListener('change', () => {
    state.accountFilter = ui.accountFilter.value;
    renderLedger();
  });

  // A new number format, date format, time zone or language from the
  // profile (loaded just now, or changed in another tab) redraws the page.
  onPrefsChange((prefs, changed) => {
    if (changed.every((key) => key === 'language')) return; // redrawn once the language has loaded
    const onCurrentMonth = !new URLSearchParams(window.location.search).has('month');
    if (changed.includes('timezone') && onCurrentMonth && state.month !== currentMonthKey()) {
      goToMonth(currentMonthKey()); // "today" moved to another month
      return;
    }
    renderMonthNav();
    if (!state.loaded) return;
    renderSummary();
    renderInsights();
    renderLedger();
  });
  onLanguageChange(() => {
    state.categories = sortCategories(state.categories);
    ui.trendTableToggle.textContent = ui.trendTable.hidden ? t('Show as table') : t('Hide table');
    renderCategoryFilter();
    renderAccountFilter();
    renderMonthNav();
    if (!state.loaded) return;
    renderSummary();
    renderInsights();
    renderLedger();
  });

  ui.addButton.addEventListener('click', () => openDialog(null));
  wireDialog();
  ui.editOpening.addEventListener('click', openOpeningDialog);
  wireInsights();
  wireSearch();
  wireExport();

  try {
    [state.categories, state.settings, state.profile, state.accounts] = await Promise.all([
      listCategories(),
      getSettings(),
      profilePromise,
      listAccounts(),
    ]);
  } catch (error) {
    console.error(error);
    showLoadError(t('Couldn’t load your categories and settings.'), friendlyDbError(error));
    return;
  }
  renderCategoryFilter();
  applyLinkParams();
  renderAccountFilter();
  await loadMonth();
}

// Links from the Accounts page: ?account=<id> shows that account's entries,
// ?new=transfer opens the form ready for a transfer. Both are read once and
// dropped from the address, so a reload doesn't repeat them.
function applyLinkParams() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('account') && !url.searchParams.has('new')) return;
  const account = url.searchParams.get('account');
  if (account && state.accounts.some((a) => a.id === account)) state.accountFilter = account;
  const openTransfer = url.searchParams.get('new') === 'transfer';
  url.searchParams.delete('account');
  url.searchParams.delete('new');
  window.history.replaceState(null, '', url);
  if (openTransfer) openDialog(null, { type: 'transfer' });
}

function initialMonth() {
  const fromUrl = new URLSearchParams(window.location.search).get('month');
  return isValidMonthKey(fromUrl) ? fromUrl : currentMonthKey();
}

function goToMonth(key) {
  state.month = key;
  const url = new URL(window.location.href);
  if (key === currentMonthKey()) url.searchParams.delete('month');
  else url.searchParams.set('month', key);
  window.history.replaceState(null, '', url);
  loadMonth();
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

async function loadMonth() {
  const token = ++state.loadToken;
  renderMonthNav();
  ui.ledgerBody.setAttribute('aria-busy', 'true');
  ui.insights.classList.add('is-loading'); // keep the old charts, dimmed, until new data arrives

  try {
    const [transactions, monthlyTotals] = await Promise.all([
      listTransactions(monthRange(state.month)),
      listMonthlyTotals(),
    ]);
    if (token !== state.loadToken) return; // a newer month was requested
    state.transactions = transactions;
    state.monthlyTotals = monthlyTotals;
    state.loaded = true;
    renderSummary();
    renderInsights();
    renderLedger();
  } catch (error) {
    if (token !== state.loadToken) return;
    console.error(error);
    showLoadError(t('Couldn’t load transactions.'), friendlyDbError(error));
  } finally {
    if (token === state.loadToken) {
      ui.ledgerBody.setAttribute('aria-busy', 'false');
      ui.insights.classList.remove('is-loading');
    }
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderMonthNav() {
  ui.monthLabel.textContent = formatMonth(state.month);
  ui.thisMonth.hidden = state.month === currentMonthKey();
}

function totals(transactions) {
  let income = 0;
  let expense = 0;
  for (const txn of transactions) {
    if (txn.type === 'income') income += txn.amount_paise;
    else if (txn.type === 'expense') expense += txn.amount_paise;
    // transfers move money between your own accounts: neither in nor out
  }
  return { income, expense, balance: income - expense };
}

function renderSummary() {
  const { income, expense, balance: net } = totals(state.transactions);
  const carry = carryForward(state.month, state.monthlyTotals, carrySettings());
  const closing = carry.broughtForward + net;

  // Big number: what you have at the end of the month, carry forward included.
  // Before the tracking start month there is nothing to carry, so show the net.
  const shown = carry.tracked ? closing : net;
  ui.balance.textContent = formatPaise(shown);
  ui.balance.classList.toggle('is-negative', shown < 0);
  ui.balanceCaption.textContent = balanceCaption(carry.tracked);

  ui.carryItem.hidden = !carry.tracked;
  ui.carryLabel.textContent = carry.isStartMonth
    ? t('Starting balance')
    : t('Brought forward from {month}', { month: formatMonthName(shiftMonth(state.month, -1)) });
  ui.carryAmount.textContent = formatPaise(carry.broughtForward);
  ui.carryAmount.classList.toggle('is-negative', carry.broughtForward < 0);

  ui.totalIn.textContent = formatPaise(income);
  ui.totalOut.textContent = formatPaise(expense);
  renderOpeningNote();

  let ratio = 0;
  let caption;
  if (income === 0 && expense === 0) {
    caption = t('Nothing logged yet for this month.');
  } else if (income === 0) {
    ratio = 1;
    caption = t('No money in logged for this month yet.');
  } else if (expense > income) {
    ratio = 1;
    caption = t('Spending is {amount} over this month’s income.', { amount: formatPaise(expense - income) });
  } else {
    ratio = expense / income;
    caption = t('You’ve spent {percent}% of this month’s income.', { percent: Math.round(ratio * 100) });
  }
  ui.meterFill.style.width = `${(ratio * 100).toFixed(1)}%`;
  ui.meterFill.classList.toggle('is-over', expense > income);
  ui.meterCaption.textContent = caption;
}

function balanceCaption(tracked) {
  if (!tracked) {
    return t('This month’s money in minus money out. Tracking starts {month}.', { month: formatMonth(state.settings.start_month.slice(0, 7)) });
  }
  const current = currentMonthKey();
  if (state.month === current) return t('Balance now');
  if (state.month < current) return t('Closing balance for {month}', { month: formatMonth(state.month) });
  return t('Balance at the end of {month}', { month: formatMonth(state.month) });
}

// The tracking start month, and the accounts' starting balances added up:
// what carry forward starts from.
function carrySettings() {
  return {
    start_month: state.settings?.start_month || null,
    opening_balance_paise: openingTotal(state.accounts),
  };
}

function renderOpeningNote() {
  const s = state.settings;
  if (s) {
    ui.openingText.textContent =
      t('Starting balances {amount} from {month}.', {
        amount: formatPaise(openingTotal(state.accounts)),
        month: formatMonth(s.start_month.slice(0, 7)),
      });
    ui.editOpening.textContent = t('Change');
  } else {
    ui.openingText.textContent = t('Add what each account held when you started, so your balance matches your bank and cash.');
    ui.editOpening.textContent = t('Set starting balances');
  }
}

// ---------------------------------------------------------------------------
// Insights: where the money went + last 12 months
// ---------------------------------------------------------------------------

function trendMonths() {
  const byMonth = new Map(state.monthlyTotals.map((r) => [String(r.month).slice(0, 7), r]));
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const key = shiftMonth(state.month, -i);
    const row = byMonth.get(key);
    months.push({ key, income: Number(row?.income_paise || 0), expense: Number(row?.expense_paise || 0) });
  }
  return months;
}

function renderInsights() {
  const monthName = formatMonth(state.month);
  const rows = expenseByCategory(state.transactions);
  const spent = rows.reduce((sum, r) => sum + r.amount, 0);
  ui.breakdownSub.textContent = spent ? t('{amount} out in {month}', { amount: formatPaise(spent), month: monthName }) : monthName;
  setBreakdownExpanded(false);
  renderBreakdown(ui.breakdown, {
    rows,
    emptyText: t('No money out in {month} yet. Once you add some, you’ll see which categories it went to.', { month: monthName }),
    onPick: showCategoryTransactions,
    onToggle: setBreakdownExpanded,
  });

  const months = trendMonths();
  state.trendMonths = months;
  ui.trendRange.textContent = t('{from} to {to}', { from: formatMonth(months[0].key), to: formatMonth(months[11].key) });
  const top = months.reduce((a, b) => (b.expense > a.expense ? b : a), months[0]);
  ui.trendSummary.textContent =
    t('Money in and money out for each month from {from} to {to}.', { from: formatMonth(months[0].key), to: formatMonth(months[11].key) }) +
    (top.expense > 0 ? ` ${t('Highest money out: {month}, {amount}.', { month: formatMonth(top.key), amount: rupeesCompact(top.expense) })}` : '');
  drawTrend();
  if (!ui.trendTable.hidden) renderTrendTable(ui.trendTable, months);
}

// Showing every category makes the breakdown much taller than the chart.
// Keep the chart at the height it had instead of stretching it to match.
function setBreakdownExpanded(expanded) {
  ui.trend.style.height = expanded ? `${ui.trend.offsetHeight}px` : '';
  ui.insights.classList.toggle('is-expanded', expanded);
}

function drawTrend() {
  if (!state.trendMonths) return;
  const months = state.trendMonths;
  renderTrend(ui.trend, {
    months,
    selectedKey: state.month,
    onSelect: goToMonth,
    emptyText: t('No transactions in the 12 months up to {month}.', { month: formatMonth(months[months.length - 1].key) }),
  });
}

function wireInsights() {
  ui.trendTableToggle.addEventListener('click', () => {
    const open = ui.trendTable.hidden;
    ui.trendTable.hidden = !open;
    ui.trendTableToggle.setAttribute('aria-expanded', String(open));
    ui.trendTableToggle.textContent = open ? t('Hide table') : t('Show as table');
    if (open && state.trendMonths) renderTrendTable(ui.trendTable, state.trendMonths);
  });

  // Redraw the trend when its box changes size (window resize, rotation, or
  // the category card beside it growing). The chart is absolutely positioned
  // inside the box, so drawing it never changes the box: no resize loop.
  let last = '';
  let frame = 0;
  new ResizeObserver(([entry]) => {
    const size = `${Math.round(entry.contentRect.width)}x${Math.round(entry.contentRect.height)}`;
    if (size === last) return;
    last = size;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawTrend);
  }).observe(ui.trend);
}

// Clicking a category in "Where your money went" filters the list below to it.
function showCategoryTransactions(categoryId) {
  state.typeFilter = 'expense';
  state.categoryFilter = categoryId;
  state.accountFilter = 'all'; // the chart counts every account
  ui.typeFilter.querySelector('input[value="expense"]').checked = true;
  renderCategoryFilter();
  renderAccountFilter();
  renderLedger();
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#ledger').scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  $('#ledger').focus({ preventScroll: true });
}

function renderCategoryFilter() {
  const visible = state.categories.filter(
    (c) => state.typeFilter === 'all' || c.type === state.typeFilter,
  );
  if (!visible.some((c) => c.id === state.categoryFilter)) state.categoryFilter = 'all';

  ui.categoryFilter.replaceChildren(
    el('option', { value: 'all', text: t('All categories') }),
    ...categoryOptions(visible, state.typeFilter === 'all'),
  );
  ui.categoryFilter.value = state.categoryFilter;
  // Transfers have no category.
  ui.categoryFilter.disabled = state.typeFilter === 'transfer';
}

// Every account, archived ones last (their old entries can still be shown).
function renderAccountFilter() {
  if (state.accountFilter !== 'all' && !state.accounts.some((a) => a.id === state.accountFilter)) state.accountFilter = 'all';
  ui.accountFilter.replaceChildren(
    el('option', { value: 'all', text: t('All accounts') }),
    ...accountOptions(state.accounts),
  );
  ui.accountFilter.value = state.accountFilter;
}

// i18n: English keys, translated where shown
const ACCOUNT_GROUPS = [
  { title: 'Cash, bank and wallets', test: (a) => !isCard(a) && !isSavings(a) },
  { title: 'Savings & investments', test: isSavings },
  { title: 'Credit cards', test: isCard },
];

// <option>s for these accounts: open ones by kind (in groups when there is
// more than one kind), then archived ones.
function accountOptions(accounts) {
  const option = (a) => el('option', { value: a.id, text: accountName(a) });
  const open = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const groups = ACCOUNT_GROUPS
    .map((g) => ({ title: t(g.title), items: open.filter(g.test) }))
    .filter((g) => g.items.length);
  if (archived.length) groups.push({ title: t('Archived'), items: archived });
  if (groups.length === 1 && !archived.length) return groups[0].items.map(option);
  return groups.map((g) => el('optgroup', { label: g.title }, g.items.map(option)));
}

const accountById = (id) => state.accounts.find((a) => a.id === id) || null;

function categoryOptions(categories, groupByType) {
  const option = (c) => el('option', { value: c.id, text: categoryName(c) });
  if (!groupByType) return categories.map(option);
  return [
    el('optgroup', { label: t('Money out') }, categories.filter((c) => c.type === 'expense').map(option)),
    el('optgroup', { label: t('Money in') }, categories.filter((c) => c.type === 'income').map(option)),
  ];
}

function isSearching() {
  return state.search.results !== null;
}

function filteredTransactions() {
  const source = isSearching() ? state.search.results : state.transactions;
  const account = state.accountFilter;
  return source.filter(
    (txn) =>
      (state.typeFilter === 'all' || txn.type === state.typeFilter) &&
      (state.categoryFilter === 'all' || txn.category_id === state.categoryFilter) &&
      (account === 'all' || txn.account_id === account || txn.to_account_id === account),
  );
}

function renderLedger() {
  const monthName = formatMonth(state.month);
  renderSearchStatus();

  if (isSearching() && state.search.results.length === 0) {
    ui.ledgerBody.replaceChildren(
      el('div', { className: 'empty' },
        el('p', { className: 'empty-title', text: t('Nothing matches “{query}”.', { query: state.search.query }) }),
        el('p', { text: t('Search looks at notes, category names and amounts in every month. Try a shorter word or a different amount.') }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Clear search'), onclick: () => clearSearch({ focus: true }) }),
      ),
    );
    return;
  }

  if (!isSearching() && state.transactions.length === 0) {
    ui.ledgerBody.replaceChildren(
      el('div', { className: 'empty' },
        el('p', { className: 'empty-title', text: t('Nothing logged for {month}.', { month: monthName }) }),
        el('p', { text: t('Add your first transaction to start tracking where your money goes.') }),
        el('button', { type: 'button', className: 'btn btn-primary', text: t('Add transaction'), onclick: () => openDialog(null) }),
      ),
    );
    return;
  }

  const rows = filteredTransactions();
  if (rows.length === 0) {
    ui.ledgerBody.replaceChildren(
      el('div', { className: 'empty' },
        el('p', { className: 'empty-title', text: t('No transactions match these filters.') }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Clear filters'), onclick: clearFilters }),
      ),
    );
    return;
  }

  // Group by date (rows are already newest first).
  const groups = new Map();
  for (const txn of rows) {
    if (!groups.has(txn.date)) groups.set(txn.date, []);
    groups.get(txn.date).push(txn);
  }

  const sections = [];
  for (const [date, items] of groups) {
    // The day's money in minus money out; transfers don't count.
    const moves = items.filter((txn) => txn.type !== 'transfer');
    const net = moves.reduce((sum, txn) => sum + (txn.type === 'income' ? txn.amount_paise : -txn.amount_paise), 0);
    sections.push(
      el('section', { className: 'day' },
        el('h3', { className: 'day-head' },
          el('span', { text: formatDay(date) }),
          moves.length
            ? el('span', { className: `day-net ${net >= 0 ? 'is-in' : 'is-out'}`, text: formatSigned(net, net >= 0 ? 'income' : 'expense') })
            : null,
        ),
        el('ul', { className: 'txn-list' }, items.map(renderRow)),
      ),
    );
  }
  ui.ledgerBody.replaceChildren(...sections);
}

// A transfer between two of your own accounts: neither in nor out.
function renderTransferRow(txn) {
  const from = accountName(accountById(txn.account_id)) || '—';
  const to = accountName(accountById(txn.to_account_id)) || '—';
  const amount = formatPaise(txn.amount_paise);
  const icon = el('span', { className: 'txn-transfer-icon', 'aria-hidden': 'true' });
  icon.innerHTML = TRANSFER_ICON;
  const details = t('Transfer from {from} to {to}, {amount}', { from, to, amount }) + (txn.note ? `, ${txn.note}` : '');
  return el('li', {},
    el('button', {
      type: 'button',
      className: 'txn-row is-transfer',
      'aria-label': t('{details}. Edit', { details }),
      onclick: () => openDialog(txn),
    },
      icon,
      el('span', { className: 'txn-main' },
        el('span', { className: 'txn-category', text: `${from} → ${to}` }),
        txn.note ? el('span', { className: 'txn-sub' }, el('span', { className: 'txn-note' }, highlight(txn.note))) : null,
      ),
      el('span', { className: 'txn-mode', text: t('Transfer') }),
      el('span', { className: 'txn-amount is-transfer', text: amount }),
    ),
  );
}

const TRANSFER_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function renderRow(txn) {
  if (txn.type === 'transfer') return renderTransferRow(txn);
  const category = txn.category || { name: t('Uncategorised'), color: '#7A7486', user_id: 'none' };
  const name = categoryName(category);
  const dot = el('span', { className: 'txn-dot', 'aria-hidden': 'true' });
  if (/^#[0-9a-f]{6}$/i.test(category.color)) dot.style.setProperty('--dot', category.color);

  const amountLabel = `${txn.type === 'income' ? t('Money in') : t('Money out')} ${formatPaise(txn.amount_paise)}`;
  const account = accountName(accountById(txn.account_id));

  return el('li', {},
    el('button', {
      type: 'button',
      className: 'txn-row',
      'aria-label': t('{details}. Edit', { details: [name, txn.note, amountLabel, modeName(txn.payment_mode), account].filter(Boolean).join(', ') }),
      onclick: () => openDialog(txn),
    },
      dot,
      el('span', { className: 'txn-main' },
        el('span', { className: 'txn-category' }, highlight(name)),
        el('span', { className: 'txn-sub' },
          account ? el('span', { className: 'txn-account', text: account }) : null,
          txn.note ? el('span', { className: 'txn-note' }, highlight(txn.note)) : null,
        ),
      ),
      el('span', { className: 'txn-mode', text: modeName(txn.payment_mode) }),
      el('span', { className: `txn-amount ${txn.type === 'income' ? 'is-in' : 'is-out'}`, text: formatSigned(txn.amount_paise, txn.type) }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Search (all months)
// ---------------------------------------------------------------------------

// Wrap each case-insensitive match of the search query in <mark>. Built from
// text nodes, so user text is never parsed as HTML.
function highlight(text) {
  const query = isSearching() ? state.search.query.toLowerCase() : '';
  if (!query) return [text];
  const lower = text.toLowerCase();
  const parts = [];
  let from = 0;
  for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(el('mark', { text: text.slice(at, at + query.length) }));
    from = at + query.length;
  }
  parts.push(text.slice(from));
  return parts;
}

function setSearchStatus(text) {
  ui.searchStatusText.textContent = text;
  ui.searchStatus.hidden = !text;
}

function renderSearchStatus() {
  ui.ledgerTitle.textContent = isSearching() ? t('Search results') : t('Transactions');
  if (!isSearching()) {
    setSearchStatus('');
    return;
  }
  const { query, results, truncated } = state.search;
  const shown = filteredTransactions().length;
  let text;
  if (truncated) {
    text = t('Showing the {count} most recent matches for “{query}”. Add more to your search to narrow it down.', { count: formatCount(results.length), query });
  } else {
    text = tp(results.length, '{count} transaction in all months matches “{query}”.', '{count} transactions in all months match “{query}”.', { count: formatCount(results.length), query });
  }
  if (shown !== results.length) text += ` ${t('{count} shown with your filters.', { count: formatCount(shown) })}`;
  setSearchStatus(text);
}

function wireSearch() {
  let timer;
  ui.search.addEventListener('input', () => {
    clearTimeout(timer);
    if (!ui.search.value.trim()) {
      clearSearch();
      return;
    }
    timer = setTimeout(() => runSearch(ui.search.value), 300);
  });
  ui.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      clearTimeout(timer);
      runSearch(ui.search.value);
    } else if (event.key === 'Escape' && ui.search.value) {
      event.preventDefault();
      clearTimeout(timer);
      clearSearch({ focus: true });
    }
  });
  ui.searchClear.addEventListener('click', () => clearSearch({ focus: true }));

  // Press "/" anywhere on the page to jump to search.
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const active = document.activeElement;
    if (active?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    event.preventDefault();
    ui.search.focus();
    ui.search.select();
  });
}

async function runSearch(raw) {
  const query = raw.trim();
  if (!query) {
    clearSearch();
    return;
  }
  const token = ++state.search.token;
  ui.ledgerTitle.textContent = t('Search results');
  setSearchStatus(t('Searching all months for “{query}”…', { query }));
  ui.ledgerBody.setAttribute('aria-busy', 'true');
  try {
    const { rows, truncated } = await searchTransactions(query, undefined, translatedMatches(query));
    if (token !== state.search.token) return; // a newer search started
    state.search = { ...state.search, query, results: rows, truncated };
    renderLedger();
  } catch (err) {
    if (token !== state.search.token) return;
    console.error(err);
    setSearchStatus(`${t('Search didn’t work.')} ${friendlyDbError(err)}`);
  } finally {
    if (token === state.search.token) ui.ledgerBody.setAttribute('aria-busy', 'false');
  }
}

// Built-in categories are stored in English. In Hindi or Gujarati, also
// find the ones whose shown name matches what was typed.
function translatedMatches(query) {
  if (currentLanguage() === 'en') return [];
  const q = query.toLocaleLowerCase();
  return state.categories
    .filter((c) => !c.user_id && categoryName(c).toLocaleLowerCase().includes(q))
    .map((c) => c.id);
}

function clearSearch({ focus = false } = {}) {
  state.search = { query: '', results: null, truncated: false, token: state.search.token + 1 };
  ui.search.value = '';
  ui.ledgerBody.setAttribute('aria-busy', 'false');
  renderLedger();
  if (focus) ui.search.focus();
}

// After a change, show fresh results for the current search too.
async function refreshAfterChange() {
  await loadMonth();
  if (isSearching()) await runSearch(state.search.query);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function wireExport() {
  ui.exportOpen.addEventListener('click', openExportDialog);
  ui.exportDialog.querySelectorAll('[data-close]').forEach((button) =>
    button.addEventListener('click', () => ui.exportDialog.close()),
  );
  ui.exportDialog.addEventListener('click', (event) => {
    if (event.target === ui.exportDialog) ui.exportDialog.close();
  });
  ui.exportForm.addEventListener('change', () => {
    setFormError(ui.exportError, '');
    updateExportButton();
  });
  ui.exportForm.addEventListener('submit', onExport);
}

function exportChoice(name) {
  return ui.exportForm.querySelector(`input[name="${name}"]:checked`).value;
}

function updateExportButton() {
  ui.exportDownload.textContent = t('Download {format}', { format: exportChoice('format').toUpperCase() });
}

function openExportDialog() {
  setFormError(ui.exportError, '');
  setBusy(ui.exportDownload, false);
  const n = state.transactions.length;
  ui.exportMonthTitle.textContent = formatMonth(state.month);
  ui.exportMonthText.textContent = n
    ? tp(n, '{count} transaction from this month.', '{count} transactions from this month.', { count: formatCount(n) })
    : t('No transactions in this month yet.');
  updateExportButton();
  ui.exportDialog.showModal();
  ui.exportForm.querySelector('input[name="range"]:checked').focus();
}

function oldestFirst(a, b) {
  return a.date.localeCompare(b.date) || String(a.created_at).localeCompare(String(b.created_at));
}

async function onExport(event) {
  event.preventDefault();
  setFormError(ui.exportError, '');
  const range = exportChoice('range');
  const format = exportChoice('format');

  setBusy(ui.exportDownload, true, t('Preparing file…'));
  let transactions;
  try {
    transactions = range === 'month' ? state.transactions : await listAllTransactions();
  } catch (err) {
    console.error(err);
    setBusy(ui.exportDownload, false);
    setFormError(ui.exportError, friendlyDbError(err));
    return;
  }

  if (transactions.length === 0) {
    setBusy(ui.exportDownload, false);
    setFormError(ui.exportError, range === 'month'
      ? t('There’s nothing to export for {month}. Pick Everything or another month.', { month: formatMonth(state.month) })
      : t('There are no transactions to export yet.'));
    return;
  }

  const sorted = [...transactions].sort(oldestFirst);
  const base = range === 'month' ? `rupee-radar_${state.month}` : `rupee-radar_all_${todayISO()}`;
  const filename = `${base}.${format}`;
  if (format === 'csv') {
    downloadFile(filename, 'text/csv;charset=utf-8', transactionsToCsv(sorted, state.accounts));
  } else {
    downloadFile(filename, 'application/json', transactionsToJson({
      transactions: sorted,
      range: range === 'month' ? { type: 'month', month: state.month } : { type: 'all' },
      startMonth: state.settings?.start_month || null,
      accounts: state.accounts,
    }));
  }

  setBusy(ui.exportDownload, false);
  ui.exportDialog.close();
  showToast(tp(sorted.length, 'Exported {count} transaction to {file}', 'Exported {count} transactions to {file}', { count: formatCount(sorted.length), file: filename }));
}

function clearFilters() {
  state.typeFilter = 'all';
  state.categoryFilter = 'all';
  state.accountFilter = 'all';
  ui.typeFilter.querySelector('input[value="all"]').checked = true;
  renderCategoryFilter();
  renderAccountFilter();
  renderLedger();
}

function showLoadError(title, detail) {
  ui.ledgerBody.replaceChildren(
    el('div', { className: 'empty is-error', role: 'alert' },
      el('p', { className: 'empty-title', text: title }),
      el('p', { text: detail }),
      el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Starting balance dialog
// ---------------------------------------------------------------------------

function openOpeningDialog() {
  openStartingBalances({
    accounts: state.accounts,
    // Not set yet: suggest the earliest month with entries.
    startMonth: state.settings?.start_month || state.monthlyTotals[0]?.month || null,
    onSaved: ({ startMonth, accounts }) => {
      state.settings = { ...(state.settings || {}), start_month: startMonth };
      state.accounts = accounts;
      renderSummary();
      showToast(t('Starting balances saved'));
    },
  });
}

// ---------------------------------------------------------------------------
// Add / edit dialog
// ---------------------------------------------------------------------------

function wireDialog() {
  ui.dialog.querySelectorAll('[data-close]').forEach((button) =>
    button.addEventListener('click', () => ui.dialog.close()),
  );

  // Close when clicking the backdrop.
  ui.dialog.addEventListener('click', (event) => {
    if (event.target === ui.dialog) ui.dialog.close();
  });

  ui.form.addEventListener('change', (event) => {
    const { name } = event.target;
    if (name === 'type') onTypeChange(event.target.value);
    else if (name === 'account') onAccountChange();
    else if (name === 'payment_mode') onModeChange();
  });

  ui.form.addEventListener('submit', onSave);

  ui.deleteButton.addEventListener('click', () => {
    ui.confirmDelete.hidden = false;
    ui.deleteButton.hidden = true;
    ui.cancelDelete.focus();
  });
  ui.cancelDelete.addEventListener('click', () => {
    ui.confirmDelete.hidden = true;
    ui.deleteButton.hidden = false;
    ui.deleteButton.focus();
  });
  ui.confirmDeleteButton.addEventListener('click', onDelete);
}

function currentType() {
  return ui.form.querySelector('input[name="type"]:checked').value;
}

function onTypeChange(type) {
  if (type !== 'transfer') {
    const keep = state.categories.find((c) => c.id === ui.category.value)?.type === type;
    fillCategorySelect(type, keep ? ui.category.value : (state.editing ? null : defaultCategoryFor(type)));
  }
  showKind(type);
  if (type === 'transfer') fillToSelect(ui.toAccount.value);
  else syncModeToAccount();
}

// Money in / out: keep the payment mode in step with the account
// (cash account → cash, card account → card).
function onAccountChange() {
  if (currentType() === 'transfer') fillToSelect(ui.toAccount.value);
  else syncModeToAccount();
}

// And the account in step with the payment mode: paying in cash picks a
// cash account, paying any other way moves off it.
function onModeChange() {
  const mode = ui.mode.value;
  const current = accountById(ui.txnAccount.value);
  let next = null;
  if (mode === 'cash' && current?.type !== 'cash') next = openAccounts().find((a) => a.type === 'cash');
  else if (mode !== 'cash' && current?.type === 'cash') next = nonCashDefault();
  if (next) ui.txnAccount.value = next.id;
}

function syncModeToAccount() {
  const account = accountById(ui.txnAccount.value);
  if (!account) return;
  if (account.type === 'cash') ui.mode.value = 'cash';
  else if (account.type === 'credit_card') ui.mode.value = 'card';
  else if (ui.mode.value === 'cash') ui.mode.value = 'upi';
}

// Show the fields for money in / out or for a transfer, with matching words.
function showKind(type) {
  const transfer = type === 'transfer';
  ui.fields.dataset.kind = transfer ? 'transfer' : 'money';
  ui.transferHint.hidden = !transfer;
  ui.category.required = !transfer;
  ui.accountLabel.textContent = transfer ? t('From') : type === 'income' ? t('Received in') : t('Paid from');
  ui.modeLabel.textContent = type === 'income' ? t('Received via') : t('Paid with');
  const editing = Boolean(state.editing);
  ui.dialogTitle.textContent = editing
    ? (transfer ? t('Edit transfer') : t('Edit transaction'))
    : (transfer ? t('Add transfer') : t('Add transaction'));
  ui.save.textContent = editing ? t('Save changes') : (transfer ? t('Add transfer') : t('Add transaction'));
  const original = state.editing?.type === 'transfer';
  ui.confirmDeleteText.textContent = original ? t('Delete this transfer? This can’t be undone.') : t('Delete this transaction? This can’t be undone.');
  ui.confirmDeleteButton.textContent = original ? t('Delete transfer') : t('Delete transaction');
}

// The category picked for new transactions of this type on the profile page.
function defaultCategoryFor(type) {
  const p = state.profile;
  return type === 'income' ? p?.default_income_category_id : p?.default_expense_category_id;
}

function fillCategorySelect(type, selectedId) {
  const options = state.categories.filter((c) => c.type === type);
  ui.category.replaceChildren(
    el('option', { value: '', disabled: true, text: t('Choose a category') }),
    ...options.map((c) => el('option', { value: c.id, text: categoryName(c) })),
  );
  ui.category.value = options.some((c) => c.id === selectedId) ? selectedId : '';
}

const openAccounts = () => state.accounts.filter((a) => !a.archived);

// The account a new entry not paid in cash goes to: the default account
// from the profile (unless it is cash), else the first bank account.
function nonCashDefault() {
  const open = openAccounts();
  const preferred = open.find((a) => a.id === state.profile?.default_account_id);
  if (preferred && preferred.type !== 'cash') return preferred;
  return open.find((a) => a.type === 'bank') || open.find((a) => a.type !== 'cash') || null;
}

// Account for a new entry: the profile's default account, else the one
// that fits the payment mode.
function defaultAccountFor(mode) {
  const open = openAccounts();
  const preferred = open.find((a) => a.id === state.profile?.default_account_id);
  if (preferred) return preferred;
  if (mode === 'cash') return open.find((a) => a.type === 'cash') || open[0] || null;
  return nonCashDefault() || open[0] || null;
}

// The open accounts, plus the entry's own account if it was archived since.
function fillAccountSelect(select, selectedId, exclude = null) {
  const list = state.accounts.filter((a) => a.id !== exclude && (!a.archived || a.id === selectedId));
  select.replaceChildren(...accountOptions(list));
  if (list.some((a) => a.id === selectedId)) select.value = selectedId;
  else select.selectedIndex = list.length ? 0 : -1;
}

// "To": every account but the one the money leaves. Keeps the current
// choice when it still fits, else suggests the usual move: from a bank or
// card to cash (a withdrawal), from cash to a bank (a deposit).
function fillToSelect(selectedId) {
  const fromId = ui.txnAccount.value;
  const from = accountById(fromId);
  const open = openAccounts().filter((a) => a.id !== fromId);
  let pick = selectedId && selectedId !== fromId ? selectedId : null;
  if (!pick) {
    const usual = from?.type === 'cash'
      ? open.find((a) => a.type === 'bank')
      : open.find((a) => a.type === 'cash');
    pick = (usual || open[0])?.id || null;
  }
  fillAccountSelect(ui.toAccount, pick, fromId);
  if (!ui.toAccount.options.length) {
    ui.toAccount.append(el('option', { value: '', disabled: true, text: t('No other account') }));
    ui.toAccount.value = '';
  }
}

// type: start a new entry as 'expense', 'income' or 'transfer'.
function openDialog(transaction, { type: startType = 'expense' } = {}) {
  state.editing = transaction;
  const form = ui.form;
  form.reset();
  setFormError(ui.formError, '');
  ui.confirmDelete.hidden = true;
  setBusy(ui.save, false);
  setBusy(ui.confirmDeleteButton, false);

  const type = transaction?.type || startType;
  form.querySelector(`input[name="type"][value="${type}"]`).checked = true;
  const categoryType = type === 'transfer' ? 'expense' : type;
  fillCategorySelect(categoryType, transaction ? transaction.category_id : defaultCategoryFor(categoryType));

  if (transaction) {
    ui.deleteButton.hidden = false;
    form.amount.value = paiseToInput(transaction.amount_paise);
    form.date.value = transaction.date;
    form.note.value = transaction.note || '';
    fillAccountSelect(ui.txnAccount, transaction.account_id);
    if (transaction.payment_mode) ui.mode.value = transaction.payment_mode;
    else syncModeToAccount();
    if (type === 'transfer') fillToSelect(transaction.to_account_id);
  } else {
    ui.deleteButton.hidden = true;
    // Default the date to today, or the 1st when looking at another month.
    form.date.value = state.month === currentMonthKey() ? todayISO() : `${state.month}-01`;
    // Defaults chosen on the profile page; the account follows the payment
    // mode unless a default account was picked, and the other way round.
    const mode = state.profile?.default_payment_mode || null;
    const account = defaultAccountFor(mode);
    fillAccountSelect(ui.txnAccount, account?.id);
    if (mode) ui.mode.value = mode;
    else syncModeToAccount();
    if (type === 'transfer') fillToSelect(null);
  }
  showKind(type);

  if (state.categories.length === 0) {
    setFormError(ui.formError, t('No categories found. Run supabase/seed.sql in your Supabase project, then reload.'));
  }

  ui.dialog.showModal();
  form.amount.focus();
}

function readForm() {
  const form = ui.form;
  const type = currentType();
  const amount = parseRupeesToPaise(form.amount.value);
  const date = form.date.value;
  const note = form.note.value.trim();
  const accountId = ui.txnAccount.value;

  if (amount === null) return { error: t('Enter an amount greater than ₹0, like 250 or 1,299.50.'), field: form.amount };

  if (type === 'transfer') {
    const toId = ui.toAccount.value;
    if (!accountId) return { error: t('Pick the account the money leaves.'), field: ui.txnAccount };
    if (!toId) {
      return { error: t('Add a second account on the Accounts page to move money between them.'), field: ui.toAccount };
    }
    if (toId === accountId) return { error: t('Pick two different accounts.'), field: ui.toAccount };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: t('Pick a date.'), field: form.date };
    return {
      data: {
        type,
        amount_paise: amount,
        account_id: accountId,
        to_account_id: toId,
        category_id: null,
        payment_mode: null,
        date,
        note: note || null,
      },
    };
  }

  const category_id = ui.category.value;
  if (!category_id) return { error: t('Pick a category.'), field: ui.category };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: t('Pick a date.'), field: form.date };
  if (!accountId) return { error: t('Pick an account.'), field: ui.txnAccount };

  return {
    data: {
      type,
      amount_paise: amount,
      category_id,
      account_id: accountId,
      to_account_id: null,
      date,
      payment_mode: form.payment_mode.value,
      note: note || null,
    },
  };
}

async function onSave(event) {
  event.preventDefault();
  setFormError(ui.formError, '');

  const { data, error, field } = readForm();
  if (error) {
    setFormError(ui.formError, error);
    field?.focus();
    return;
  }

  const editing = state.editing;
  setBusy(ui.save, true, editing ? t('Saving…') : t('Adding…'));
  let saved;
  try {
    saved = editing ? await updateTransaction(editing.id, data) : await createTransaction(data);
  } catch (err) {
    console.error(err);
    setBusy(ui.save, false);
    setFormError(ui.formError, friendlyDbError(err));
    return;
  }

  ui.dialog.close();
  if (editing) replaceLocal(editing.id, saved);
  const month = formatMonth(data.date.slice(0, 7));
  const transfer = data.type === 'transfer';
  let message;
  if (data.date.startsWith(state.month)) {
    message = editing ? t('Changes saved') : transfer ? t('Transfer added') : t('Transaction added');
  } else if (editing) {
    message = t('Changes saved to {month}', { month });
  } else {
    message = transfer ? t('Transfer added to {month}', { month }) : t('Transaction added to {month}', { month });
  }
  showToast(message);
  await refreshAfterChange();
}

// Show an edit or a delete in the list straight away, so the row can't be
// opened again with its old values while the month reloads.
function replaceLocal(id, row) {
  const swap = (list) => list
    .map((txn) => (txn.id === id ? row : txn))
    .filter((txn) => txn && (list !== state.transactions || txn.date.startsWith(state.month)));
  state.transactions = swap(state.transactions);
  if (isSearching()) state.search = { ...state.search, results: swap(state.search.results) };
  renderLedger();
}

async function onDelete() {
  const editing = state.editing;
  if (!editing) return;
  setBusy(ui.confirmDeleteButton, true, t('Deleting…'));
  try {
    await deleteTransaction(editing.id);
  } catch (err) {
    console.error(err);
    setBusy(ui.confirmDeleteButton, false);
    setFormError(ui.formError, friendlyDbError(err));
    return;
  }
  ui.dialog.close();
  replaceLocal(editing.id, null);
  showToast(editing.type === 'transfer' ? t('Transfer deleted') : t('Transaction deleted'));
  await refreshAfterChange();
}
