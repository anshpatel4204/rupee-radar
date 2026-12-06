import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { getProfile } from '../services/profile.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { listCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { getSettings, saveSettings } from '../services/settings.js?v=__ASSET_VERSION__';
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
  parseSignedRupeesToPaise,
  paiseToInput,
  todayISO,
  currentMonthKey,
  isValidMonthKey,
  shiftMonth,
  monthRange,
  formatMonth,
  formatDay,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { carryForward } from '../utils/balance.js?v=__ASSET_VERSION__';
import { transactionsToCsv, transactionsToJson, downloadFile } from '../utils/export.js?v=__ASSET_VERSION__';
import { expenseByCategory, renderBreakdown } from '../charts/breakdown.js?v=__ASSET_VERSION__';
import { renderTrend, renderTrendTable, rupeesCompact } from '../charts/trend.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError as dbError } from '../utils/errors.js?v=__ASSET_VERSION__';

// On this page a foreign-key error means the chosen category was deleted.
const friendlyDbError = (error) =>
  dbError(error, { 23503: 'That category no longer exists. Reload the page and pick another one.' });

const PAYMENT_MODES = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer' };

const state = {
  month: initialMonth(),
  typeFilter: 'all',
  categoryFilter: 'all',
  categories: [],
  transactions: [],
  monthlyTotals: [], // [{ month, income_paise, expense_paise }] for carry forward
  settings: null, // { opening_balance_paise, start_month } or null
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
  openingDialog: $('#opening-dialog'),
  openingForm: $('#opening-form'),
  openingError: $('#opening-error'),
  saveOpening: $('#save-opening'),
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
  modeLabel: $('#txn-mode-label'),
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

  // A new number format, date format, time zone or language from the
  // profile (loaded just now, or changed in another tab) redraws the page.
  onPrefsChange((prefs, changed) => {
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

  ui.addButton.addEventListener('click', () => openDialog(null));
  wireDialog();
  wireOpeningDialog();
  wireInsights();
  wireSearch();
  wireExport();

  try {
    [state.categories, state.settings, state.profile] = await Promise.all([listCategories(), getSettings(), profilePromise]);
  } catch (error) {
    console.error(error);
    showLoadError('Couldn’t load your categories and settings.', friendlyDbError(error));
    return;
  }
  renderCategoryFilter();
  await loadMonth();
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
    showLoadError('Couldn’t load transactions.', friendlyDbError(error));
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
  for (const t of transactions) {
    if (t.type === 'income') income += t.amount_paise;
    else expense += t.amount_paise;
  }
  return { income, expense, balance: income - expense };
}

function renderSummary() {
  const { income, expense, balance: net } = totals(state.transactions);
  const carry = carryForward(state.month, state.monthlyTotals, state.settings);
  const closing = carry.broughtForward + net;

  // Big number: what you have at the end of the month, carry forward included.
  // Before the tracking start month there is nothing to carry, so show the net.
  const shown = carry.tracked ? closing : net;
  ui.balance.textContent = formatPaise(shown);
  ui.balance.classList.toggle('is-negative', shown < 0);
  ui.balanceCaption.textContent = balanceCaption(carry.tracked);

  ui.carryItem.hidden = !carry.tracked;
  ui.carryLabel.textContent = carry.isStartMonth
    ? 'Starting balance'
    : `Brought forward from ${formatMonth(shiftMonth(state.month, -1)).split(' ')[0]}`;
  ui.carryAmount.textContent = formatPaise(carry.broughtForward);
  ui.carryAmount.classList.toggle('is-negative', carry.broughtForward < 0);

  ui.totalIn.textContent = formatPaise(income);
  ui.totalOut.textContent = formatPaise(expense);
  renderOpeningNote();

  let ratio = 0;
  let caption;
  if (income === 0 && expense === 0) {
    caption = 'Nothing logged yet for this month.';
  } else if (income === 0) {
    ratio = 1;
    caption = 'No money in logged for this month yet.';
  } else if (expense > income) {
    ratio = 1;
    caption = `Spending is ${formatPaise(expense - income)} over this month’s income.`;
  } else {
    ratio = expense / income;
    caption = `You’ve spent ${Math.round(ratio * 100)}% of this month’s income.`;
  }
  ui.meterFill.style.width = `${(ratio * 100).toFixed(1)}%`;
  ui.meterFill.classList.toggle('is-over', expense > income);
  ui.meterCaption.textContent = caption;
}

function balanceCaption(tracked) {
  if (!tracked) {
    return `This month's money in minus money out. Tracking starts ${formatMonth(state.settings.start_month.slice(0, 7))}.`;
  }
  const current = currentMonthKey();
  if (state.month === current) return 'Balance now';
  if (state.month < current) return `Closing balance for ${formatMonth(state.month)}`;
  return `Balance at the end of ${formatMonth(state.month)}`;
}

function renderOpeningNote() {
  const s = state.settings;
  if (s) {
    ui.openingText.textContent =
      `Starting balance ${formatPaise(Number(s.opening_balance_paise))} from ${formatMonth(s.start_month.slice(0, 7))}.`;
    ui.editOpening.textContent = 'Change';
  } else {
    ui.openingText.textContent = 'Add the money you had before you started tracking so your balance matches your bank and cash.';
    ui.editOpening.textContent = 'Set starting balance';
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
  ui.breakdownSub.textContent = spent ? `${formatPaise(spent)} out in ${monthName}` : monthName;
  setBreakdownExpanded(false);
  renderBreakdown(ui.breakdown, {
    rows,
    emptyText: `No money out in ${monthName} yet. Once you add some, you'll see which categories it went to.`,
    onPick: showCategoryTransactions,
    onToggle: setBreakdownExpanded,
  });

  const months = trendMonths();
  state.trendMonths = months;
  ui.trendRange.textContent = `${formatMonth(months[0].key)} to ${formatMonth(months[11].key)}`;
  const top = months.reduce((a, b) => (b.expense > a.expense ? b : a), months[0]);
  ui.trendSummary.textContent =
    `Money in and money out for each month from ${formatMonth(months[0].key)} to ${formatMonth(months[11].key)}.` +
    (top.expense > 0 ? ` Highest money out: ${formatMonth(top.key)}, ${rupeesCompact(top.expense)}.` : '');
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
    emptyText: `No transactions in the 12 months up to ${formatMonth(months[months.length - 1].key)}.`,
  });
}

function wireInsights() {
  ui.trendTableToggle.addEventListener('click', () => {
    const open = ui.trendTable.hidden;
    ui.trendTable.hidden = !open;
    ui.trendTableToggle.setAttribute('aria-expanded', String(open));
    ui.trendTableToggle.textContent = open ? 'Hide table' : 'Show as table';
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
  ui.typeFilter.querySelector('input[value="expense"]').checked = true;
  renderCategoryFilter();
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
    el('option', { value: 'all', text: 'All categories' }),
    ...categoryOptions(visible, state.typeFilter === 'all'),
  );
  ui.categoryFilter.value = state.categoryFilter;
}

function categoryOptions(categories, groupByType) {
  const option = (c) => el('option', { value: c.id, text: c.name });
  if (!groupByType) return categories.map(option);
  return [
    el('optgroup', { label: 'Money out' }, categories.filter((c) => c.type === 'expense').map(option)),
    el('optgroup', { label: 'Money in' }, categories.filter((c) => c.type === 'income').map(option)),
  ];
}

function isSearching() {
  return state.search.results !== null;
}

function filteredTransactions() {
  const source = isSearching() ? state.search.results : state.transactions;
  return source.filter(
    (t) =>
      (state.typeFilter === 'all' || t.type === state.typeFilter) &&
      (state.categoryFilter === 'all' || t.category_id === state.categoryFilter),
  );
}

function renderLedger() {
  const monthName = formatMonth(state.month);
  renderSearchStatus();

  if (isSearching() && state.search.results.length === 0) {
    ui.ledgerBody.replaceChildren(
      el('div', { className: 'empty' },
        el('p', { className: 'empty-title', text: `Nothing matches “${state.search.query}”.` }),
        el('p', { text: 'Search looks at notes, category names and amounts in every month. Try a shorter word or a different amount.' }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: 'Clear search', onclick: () => clearSearch({ focus: true }) }),
      ),
    );
    return;
  }

  if (!isSearching() && state.transactions.length === 0) {
    ui.ledgerBody.replaceChildren(
      el('div', { className: 'empty' },
        el('p', { className: 'empty-title', text: `Nothing logged for ${monthName}.` }),
        el('p', { text: 'Add your first transaction to start tracking where your money goes.' }),
        el('button', { type: 'button', className: 'btn btn-primary', text: 'Add transaction', onclick: () => openDialog(null) }),
      ),
    );
    return;
  }

  const rows = filteredTransactions();
  if (rows.length === 0) {
    ui.ledgerBody.replaceChildren(
      el('div', { className: 'empty' },
        el('p', { className: 'empty-title', text: 'No transactions match these filters.' }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: 'Clear filters', onclick: clearFilters }),
      ),
    );
    return;
  }

  // Group by date (rows are already newest first).
  const groups = new Map();
  for (const t of rows) {
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }

  const sections = [];
  for (const [date, items] of groups) {
    const net = items.reduce((sum, t) => sum + (t.type === 'income' ? t.amount_paise : -t.amount_paise), 0);
    sections.push(
      el('section', { className: 'day' },
        el('h3', { className: 'day-head' },
          el('span', { text: formatDay(date) }),
          el('span', { className: `day-net ${net >= 0 ? 'is-in' : 'is-out'}`, text: formatSigned(net, net >= 0 ? 'income' : 'expense') }),
        ),
        el('ul', { className: 'txn-list' }, items.map(renderRow)),
      ),
    );
  }
  ui.ledgerBody.replaceChildren(...sections);
}

function renderRow(t) {
  const category = t.category || { name: 'Uncategorised', color: '#7A7486' };
  const dot = el('span', { className: 'txn-dot', 'aria-hidden': 'true' });
  if (/^#[0-9a-f]{6}$/i.test(category.color)) dot.style.setProperty('--dot', category.color);

  const amountLabel = `${t.type === 'income' ? 'Money in' : 'Money out'} ${formatPaise(t.amount_paise)}`;

  return el('li', {},
    el('button', {
      type: 'button',
      className: 'txn-row',
      'aria-label': `${category.name}${t.note ? `, ${t.note}` : ''}, ${amountLabel}, ${PAYMENT_MODES[t.payment_mode] || ''}. Edit`,
      onclick: () => openDialog(t),
    },
      dot,
      el('span', { className: 'txn-main' },
        el('span', { className: 'txn-category' }, highlight(category.name)),
        t.note ? el('span', { className: 'txn-note' }, highlight(t.note)) : null,
      ),
      el('span', { className: 'txn-mode', text: PAYMENT_MODES[t.payment_mode] || '' }),
      el('span', { className: `txn-amount ${t.type === 'income' ? 'is-in' : 'is-out'}`, text: formatSigned(t.amount_paise, t.type) }),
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
  ui.ledgerTitle.textContent = isSearching() ? 'Search results' : 'Transactions';
  if (!isSearching()) {
    setSearchStatus('');
    return;
  }
  const { query, results, truncated } = state.search;
  const shown = filteredTransactions().length;
  const count = (n) => (n === 1 ? '1 transaction' : `${n} transactions`);
  let text;
  if (truncated) text = `Showing the ${results.length} most recent matches for “${query}”. Add more to your search to narrow it down.`;
  else text = `${count(results.length)} in all months ${results.length === 1 ? 'matches' : 'match'} “${query}”.`;
  if (shown !== results.length) text += ` ${shown} shown with your filters.`;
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
  ui.ledgerTitle.textContent = 'Search results';
  setSearchStatus(`Searching all months for “${query}”…`);
  ui.ledgerBody.setAttribute('aria-busy', 'true');
  try {
    const { rows, truncated } = await searchTransactions(query);
    if (token !== state.search.token) return; // a newer search started
    state.search = { ...state.search, query, results: rows, truncated };
    renderLedger();
  } catch (err) {
    if (token !== state.search.token) return;
    console.error(err);
    setSearchStatus(`Search didn’t work. ${friendlyDbError(err)}`);
  } finally {
    if (token === state.search.token) ui.ledgerBody.setAttribute('aria-busy', 'false');
  }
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
  ui.exportDownload.textContent = `Download ${exportChoice('format').toUpperCase()}`;
}

function openExportDialog() {
  setFormError(ui.exportError, '');
  setBusy(ui.exportDownload, false);
  const n = state.transactions.length;
  ui.exportMonthTitle.textContent = formatMonth(state.month);
  ui.exportMonthText.textContent = n
    ? `${n === 1 ? '1 transaction' : `${n} transactions`} from this month.`
    : 'No transactions in this month yet.';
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

  setBusy(ui.exportDownload, true, 'Preparing file…');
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
      ? `There’s nothing to export for ${formatMonth(state.month)}. Pick Everything or another month.`
      : 'There are no transactions to export yet.');
    return;
  }

  const sorted = [...transactions].sort(oldestFirst);
  const base = range === 'month' ? `rupee-radar_${state.month}` : `rupee-radar_all_${todayISO()}`;
  const filename = `${base}.${format}`;
  if (format === 'csv') {
    downloadFile(filename, 'text/csv;charset=utf-8', transactionsToCsv(sorted));
  } else {
    downloadFile(filename, 'application/json', transactionsToJson({
      transactions: sorted,
      range: range === 'month' ? { type: 'month', month: state.month } : { type: 'all' },
      settings: state.settings,
    }));
  }

  setBusy(ui.exportDownload, false);
  ui.exportDialog.close();
  showToast(`Exported ${sorted.length === 1 ? '1 transaction' : `${sorted.length} transactions`} to ${filename}`);
}

function clearFilters() {
  state.typeFilter = 'all';
  state.categoryFilter = 'all';
  ui.typeFilter.querySelector('input[value="all"]').checked = true;
  renderCategoryFilter();
  renderLedger();
}

function showLoadError(title, detail) {
  ui.ledgerBody.replaceChildren(
    el('div', { className: 'empty is-error', role: 'alert' },
      el('p', { className: 'empty-title', text: title }),
      el('p', { text: detail }),
      el('button', { type: 'button', className: 'btn btn-ghost', text: 'Try again', onclick: () => window.location.reload() }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Starting balance dialog
// ---------------------------------------------------------------------------

function wireOpeningDialog() {
  ui.openingDialog.querySelectorAll('[data-close]').forEach((button) =>
    button.addEventListener('click', () => ui.openingDialog.close()),
  );
  ui.openingDialog.addEventListener('click', (event) => {
    if (event.target === ui.openingDialog) ui.openingDialog.close();
  });
  ui.editOpening.addEventListener('click', openOpeningDialog);
  ui.openingForm.addEventListener('submit', onSaveOpening);
}

function openOpeningDialog() {
  const form = ui.openingForm;
  form.reset();
  setFormError(ui.openingError, '');
  setBusy(ui.saveOpening, false);

  const s = state.settings;
  // Default "tracking since" to the earliest month that has transactions.
  const firstMonth = state.monthlyTotals[0]?.month?.slice(0, 7) || currentMonthKey();
  form.amount.value = s ? paiseToInput(Number(s.opening_balance_paise)) : '';
  form.month.value = s ? s.start_month.slice(0, 7) : firstMonth;

  ui.openingDialog.showModal();
  form.amount.focus();
}

async function onSaveOpening(event) {
  event.preventDefault();
  setFormError(ui.openingError, '');
  const form = ui.openingForm;

  const amount = parseSignedRupeesToPaise(form.amount.value);
  if (amount === null) {
    setFormError(ui.openingError, 'Enter an amount like 25000 or -5,000.50. Use 0 if you started with nothing.');
    form.amount.focus();
    return;
  }
  if (!isValidMonthKey(form.month.value)) {
    setFormError(ui.openingError, 'Pick the month you started tracking from.');
    form.month.focus();
    return;
  }

  setBusy(ui.saveOpening, true, 'Saving…');
  try {
    state.settings = await saveSettings(state.userId, {
      opening_balance_paise: amount,
      start_month: `${form.month.value}-01`,
    });
  } catch (err) {
    console.error(err);
    setBusy(ui.saveOpening, false);
    setFormError(ui.openingError, friendlyDbError(err));
    return;
  }

  ui.openingDialog.close();
  showToast('Starting balance saved');
  renderSummary();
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
    if (event.target.name === 'type') {
      const type = event.target.value;
      const keep = state.categories.find((c) => c.id === ui.category.value)?.type === type;
      fillCategorySelect(type, keep ? ui.category.value : (state.editing ? null : defaultCategoryFor(type)));
      updateModeLabel(type);
    }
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

// The category picked for new transactions of this type on the profile page.
function defaultCategoryFor(type) {
  const p = state.profile;
  return type === 'income' ? p?.default_income_category_id : p?.default_expense_category_id;
}

function fillCategorySelect(type, selectedId) {
  const options = state.categories.filter((c) => c.type === type);
  ui.category.replaceChildren(
    el('option', { value: '', disabled: true, text: 'Choose a category' }),
    ...options.map((c) => el('option', { value: c.id, text: c.name })),
  );
  ui.category.value = options.some((c) => c.id === selectedId) ? selectedId : '';
}

function updateModeLabel(type) {
  ui.modeLabel.textContent = type === 'income' ? 'Received via' : 'Paid with';
}

function openDialog(transaction) {
  state.editing = transaction;
  const form = ui.form;
  form.reset();
  setFormError(ui.formError, '');
  ui.confirmDelete.hidden = true;
  setBusy(ui.save, false);
  setBusy(ui.confirmDeleteButton, false);

  const type = transaction?.type || 'expense';
  form.querySelector(`input[name="type"][value="${type}"]`).checked = true;
  fillCategorySelect(type, transaction ? transaction.category_id : defaultCategoryFor(type));
  updateModeLabel(type);

  if (transaction) {
    ui.dialogTitle.textContent = 'Edit transaction';
    ui.save.textContent = 'Save changes';
    ui.deleteButton.hidden = false;
    form.amount.value = paiseToInput(transaction.amount_paise);
    form.date.value = transaction.date;
    form.payment_mode.value = transaction.payment_mode;
    form.note.value = transaction.note || '';
  } else {
    ui.dialogTitle.textContent = 'Add transaction';
    ui.save.textContent = 'Add transaction';
    ui.deleteButton.hidden = true;
    // Default the date to today, or the 1st when looking at another month.
    form.date.value = state.month === currentMonthKey() ? todayISO() : `${state.month}-01`;
    // Defaults chosen on the profile page.
    if (state.profile?.default_payment_mode) form.payment_mode.value = state.profile.default_payment_mode;
  }

  if (state.categories.length === 0) {
    setFormError(ui.formError, 'No categories found. Run supabase/seed.sql in your Supabase project, then reload.');
  }

  ui.dialog.showModal();
  form.amount.focus();
}

function readForm() {
  const form = ui.form;
  const type = form.querySelector('input[name="type"]:checked').value;
  const amount = parseRupeesToPaise(form.amount.value);
  const date = form.date.value;
  const category_id = ui.category.value;
  const note = form.note.value.trim();

  if (amount === null) return { error: 'Enter an amount greater than ₹0, like 250 or 1,299.50.', field: form.amount };
  if (!category_id) return { error: 'Pick a category.', field: ui.category };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Pick a date.', field: form.date };

  return {
    data: {
      type,
      amount_paise: amount,
      category_id,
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
  setBusy(ui.save, true, editing ? 'Saving…' : 'Adding…');
  try {
    if (editing) await updateTransaction(editing.id, data);
    else await createTransaction(data);
  } catch (err) {
    console.error(err);
    setBusy(ui.save, false);
    setFormError(ui.formError, friendlyDbError(err));
    return;
  }

  ui.dialog.close();
  const otherMonth = !data.date.startsWith(state.month);
  showToast(
    (editing ? 'Changes saved' : 'Transaction added') +
      (otherMonth ? ` to ${formatMonth(data.date.slice(0, 7))}` : ''),
  );
  await refreshAfterChange();
}

async function onDelete() {
  const editing = state.editing;
  if (!editing) return;
  setBusy(ui.confirmDeleteButton, true, 'Deleting…');
  try {
    await deleteTransaction(editing.id);
  } catch (err) {
    console.error(err);
    setBusy(ui.confirmDeleteButton, false);
    setFormError(ui.formError, friendlyDbError(err));
    return;
  }
  ui.dialog.close();
  showToast('Transaction deleted');
  await refreshAfterChange();
}
