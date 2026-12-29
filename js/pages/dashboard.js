import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { getProfile } from '../services/profile.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { listCategories, sortCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { getSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listAccounts, listAccountMonthly, balancesAt, openingTotal, accountName, isCard, isSavings } from '../services/accounts.js?v=__ASSET_VERSION__';
import { listRules, postDueRecurring } from '../services/recurring.js?v=__ASSET_VERSION__';
import { renderDueList, dueRules, ticketStub } from '../ui/due-list.js?v=__ASSET_VERSION__';
import { openRuleDialog } from '../ui/recurring-dialog.js?v=__ASSET_VERSION__';
import { plannedEntries, plannedChange, isPlan } from '../utils/recurring.js?v=__ASSET_VERSION__';
import { REPEAT_ICON } from '../ui/account-icons.js?v=__ASSET_VERSION__';
import { openStartingBalances } from '../ui/starting-balances.js?v=__ASSET_VERSION__';
import {
  listTransactions,
  listAllTransactions,
  searchTransactions,
  listMonthlyTotals,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  saveEntries,
  deleteSplit,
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
  formatDate,
  shiftDay,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { carryForward } from '../utils/balance.js?v=__ASSET_VERSION__';
import { transactionsToCsv, transactionsToJson, downloadFile } from '../utils/export.js?v=__ASSET_VERSION__';
import { expenseByCategory, renderBreakdown } from '../charts/breakdown.js?v=__ASSET_VERSION__';
import { renderTrend, renderTrendTable, rupeesCompact } from '../charts/trend.js?v=__ASSET_VERSION__';
import { renderSpark } from '../charts/spark.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError as dbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { listBudgets } from '../services/budgets.js?v=__ASSET_VERSION__';
import { TOTAL, limitsFor, spending, committedUntil, status as budgetStatus, byConcern } from '../utils/budgets.js?v=__ASSET_VERSION__';
import { budgetBar, rowLine, verdict, verdictTone, categoryDot, percent, LEVEL_LABEL } from '../ui/budget-view.js?v=__ASSET_VERSION__';
import { budgetNote, outgoings } from '../ui/budget-alerts.js?v=__ASSET_VERSION__';
import { listCardEntries, summarizeCards, billPayers } from '../services/cards.js?v=__ASSET_VERSION__';
import { readSnapshot, writeSnapshot } from '../utils/snapshot.js?v=__ASSET_VERSION__';
import { billTicket, billSuggestion, limitNote, shortDate } from '../ui/card-view.js?v=__ASSET_VERSION__';
import { interestFreeUntil, daysBetween } from '../utils/cards.js?v=__ASSET_VERSION__';
import { openPayBill } from '../ui/pay-bill.js?v=__ASSET_VERSION__';
import { t, tp, tParts, categoryName, currentLanguage, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

// On this page a foreign-key error means the chosen category or account
// was deleted.
const friendlyDbError = (error) =>
  dbError(error, { 23503: t('That category or account no longer exists. Reload the page and pick another one.') });

// i18n: English keys, translated where shown
const PAYMENT_MODES = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer' };
const modeName = (mode) => (PAYMENT_MODES[mode] ? t(PAYMENT_MODES[mode]) : '');

// Split payment: at most this many parts.
const MAX_PARTS = 5;

// Labels of each part's fields for screen readers.
// i18n: English keys, translated where shown
const PART_LABELS = {
  amount: 'Amount, part {n}',
  account: 'Account, part {n}',
  paid: 'Paid with, part {n}',
  received: 'Received via, part {n}',
  remove: 'Remove part {n}',
};

const state = {
  month: initialMonth(),
  typeFilter: 'all', // all, income, expense, transfer
  categoryFilter: 'all',
  accountFilter: 'all',
  rules: [], // recurring rules, for the Due card
  budgets: [], // budget rows (v4.1), for the Budgets card and alerts
  justSaved: null, // id of the entry just saved, marked once in the list
  categories: [],
  transactions: [],
  monthlyTotals: [], // [{ month, income_paise, expense_paise }] for carry forward
  settings: null, // { start_month } or null (no tracking start month set yet)
  accounts: [],
  accountMonthly: [], // each account's change per month, for the balances on the card
  cardEntries: null, // card entries since the statement before last (v4.3)
  cards: new Map(), // card bill summaries by account id
  profile: null, // name and defaults for new transactions, or null
  userId: null,
  editing: null, // transaction being edited, or null when adding
  editingSnapshot: '', // the form as it opened, to tell whether it was changed
  loadToken: 0,
  loaded: false, // true once the first month has been shown
  fresh: false, // true once the server's data has replaced the last-seen copy
  // Search across all months. results is null when not searching.
  search: { query: '', results: null, truncated: false, token: 0 },
};

const ui = {
  budgets: $('#bud-home'),
  account: $('#account'),
  monthLabel: $('#month-label'),
  prevMonth: $('#prev-month'),
  nextMonth: $('#next-month'),
  thisMonth: $('#this-month'),
  balance: $('#balance'),
  balanceCaption: $('#balance-caption'),
  expected: $('#expected'),
  expectedText: $('#expected-text'),
  expectedLink: $('#expected-link'),
  totalIn: $('#total-in'),
  totalOut: $('#total-out'),
  meterFill: $('#meter-fill'),
  meterCaption: $('#meter-caption'),
  meterToday: $('#meter-today'),
  paceDay: $('#pace-day'),
  paceNote: $('#pace-note'),
  acctChips: $('#acct-chips'),
  totalLeft: $('#total-left'),
  statInSub: $('#stat-in-sub'),
  statOutSub: $('#stat-out-sub'),
  statLeftSub: $('#stat-left-sub'),
  sparkIn: $('#spark-in'),
  sparkOut: $('#spark-out'),
  sparkLeft: $('#spark-left'),
  soonList: $('#soon-list'),
  soonFoot: $('#soon-foot'),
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
  insightsLink: $('#insights-link'),
  insightsLinkText: $('#insights-link-text'),
  trendTableToggle: $('#trend-table-toggle'),
  trendTable: $('#trend-table'),
  addButton: $('#add-txn'),
  typeFilter: $('#type-filter'),
  categoryFilter: $('#category-filter'),
  accountFilter: $('#account-filter'),
  dueSlot: $('#due-slot'),
  billSlot: $('#bill-slot'),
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
  cardHint: $('#txn-card-hint'),
  accountLabel: $('#txn-account-label'),
  toAccount: $('#txn-to-account'),
  mode: $('#txn-mode'),
  modeLabel: $('#txn-mode-label'),
  transferHint: $('#txn-transfer-hint'),
  splitToggle: $('#split-toggle'),
  splitBox: $('#split-box'),
  splitLegend: $('#split-legend'),
  splitParts: $('#split-parts'),
  splitAdd: $('#split-add'),
  splitStatus: $('#split-status'),
  confirmDeleteText: $('#confirm-delete-text'),
  repeatRow: $('#repeat-row'),
  repeatText: $('#repeat-text'),
  repeatButton: $('#repeat-txn'),
  formError: $('#txn-error'),
  save: $('#save-txn'),
  deleteButton: $('#delete-txn'),
  confirmDelete: $('#confirm-delete'),
  cancelDelete: $('#cancel-delete'),
  confirmDeleteButton: $('#confirm-delete-btn'),
};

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
    renderAccountChips(state.tracked);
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
    renderDue();
    if (!state.loaded) return;
    renderSummary();
    renderBudgets();
    renderInsights();
    renderLedger();
  });
  onLanguageChange(() => {
    state.categories = sortCategories(state.categories);
    ui.trendTableToggle.textContent = ui.trendTable.hidden ? t('Show as table') : t('Hide table');
    renderCategoryFilter();
    renderAccountFilter();
    renderMonthNav();
    renderDue();
    if (!state.loaded) return;
    renderSummary();
    renderBudgets();
    renderInsights();
    renderLedger();
  });

  ui.addButton.addEventListener('click', () => openDialog(null));
  // The tab bar's add button links here from every page; on this page it
  // opens the form straight away.
  document.querySelector('.tab-add')?.addEventListener('click', (event) => {
    event.preventDefault();
    openDialog(null);
  });
  wireDialog();
  ui.editOpening.addEventListener('click', openOpeningDialog);
  wireInsights();
  wireSearch();
  wireExport();

  // Instant start (v4.4): this month as it was last seen on this device,
  // drawn at once; then everything is fetched together and drawn again.
  const snapshot = state.month === currentMonthKey() ? readSnapshot(state.userId, 'home') : null;
  if (snapshot?.month === state.month) showSnapshot(snapshot);

  // Automatic recurring entries that are due are added in the background
  // (the server job does this every hour too); when any were, the page
  // loads again once it's drawn.
  const posted = postDueRecurring().catch((error) => {
    console.error(error);
    return 0;
  });
  const monthData = fetchMonth(state.month);
  monthData.catch(() => {}); // when the rest fails first, nobody waits for it
  // Card entries straight away when this device knows there are cards.
  const cardData = (snapshot?.accounts || []).some((a) => isCard(a) && !a.archived) ? listCardEntries(null).catch(() => null) : null;

  try {
    [state.categories, state.settings, state.profile, state.accounts, state.rules, state.budgets] = await Promise.all([
      listCategories(),
      getSettings(),
      profilePromise,
      listAccounts(),
      listRules().catch((error) => {
        console.error(error);
        return [];
      }),
      // Only for the Budgets card and alerts: without them those just stay away.
      listBudgets().catch((error) => {
        console.warn(error);
        return [];
      }),
    ]);
  } catch (error) {
    console.error(error);
    if (state.loaded) {
      offlineNotice(error);
    } else {
      showLoadError(t('Couldn’t load your categories and settings.'), friendlyDbError(error));
      ui.ledgerBody.setAttribute('aria-busy', 'false');
      ui.insights.classList.remove('is-loading');
    }
    return;
  }
  renderCategoryFilter();
  applyLinkParams();
  renderAccountFilter();
  renderDue();
  await Promise.all([loadMonth(monthData), loadCards(cardData)]);
  if (state.cardEntries) renderDue();
  state.fresh = true;
  document.body.classList.remove('is-refreshing');
  saveSnapshot();

  if ((await posted) > 0) await reloadAll();
  watchComeBack();
}

// Everything again, quietly, with the bar along the top: after recurring
// entries were added, or when the app comes back after a while.
async function reloadAll() {
  document.body.classList.add('is-refreshing');
  try {
    const [categories, settings, accounts, rules, budgets] = await Promise.all([
      listCategories(),
      getSettings(),
      listAccounts(),
      listRules(),
      listBudgets().catch(() => state.budgets),
    ]);
    Object.assign(state, { categories: sortCategories(categories), settings, accounts, rules, budgets });
    renderCategoryFilter();
    renderAccountFilter();
    await refreshAfterChange();
    renderDue();
  } catch (error) {
    console.warn(error); // the page keeps what it shows
  } finally {
    document.body.classList.remove('is-refreshing');
  }
}

// Back to the app after 5 minutes away (another app, the phone locked), or
// back to this page from the browser's history: fetch what changed. A
// new month since then moves to it.
const COME_BACK_MS = 5 * 60 * 1000;
function watchComeBack() {
  let hiddenAt = 0;
  const comeBack = () => {
    if (ui.dialog.open || state.saving) return;
    const onCurrent = !new URLSearchParams(window.location.search).has('month');
    if (onCurrent && state.month !== currentMonthKey()) goToMonth(currentMonthKey());
    reloadAll();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
    } else if (hiddenAt && Date.now() - hiddenAt > COME_BACK_MS) {
      hiddenAt = 0;
      comeBack();
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) comeBack();
  });
}

// The last-seen copy of this month: drawn as if loaded, while the list
// says it's still busy (it is: the server's copy is on its way).
function showSnapshot(snapshot) {
  Object.assign(state, {
    categories: snapshot.categories || [],
    settings: snapshot.settings || null,
    profile: snapshot.profile || null,
    accounts: snapshot.accounts || [],
    rules: snapshot.rules || [],
    budgets: snapshot.budgets || [],
    transactions: snapshot.transactions || [],
    monthlyTotals: snapshot.monthlyTotals || [],
    accountMonthly: snapshot.accountMonthly || null,
    cardEntries: snapshot.cardEntries || null,
    loaded: true,
  });
  try {
    document.body.classList.add('is-refreshing');
    renderCategoryFilter();
    renderAccountFilter();
    renderDue();
    renderSummary();
    renderBudgets();
    renderInsights();
    renderLedger();
    ui.ledgerBody.setAttribute('aria-busy', 'true');
  } catch (error) {
    // A copy from an older release that no longer fits: just wait.
    console.warn(error);
  }
}

// This month, kept for next time (only the current month, and only data
// fetched from the server).
function saveSnapshot() {
  if (!state.fresh || state.month !== currentMonthKey()) return;
  writeSnapshot(state.userId, 'home', {
    month: state.month,
    categories: state.categories,
    settings: state.settings,
    profile: state.profile,
    accounts: state.accounts,
    rules: state.rules,
    budgets: state.budgets,
    transactions: state.transactions,
    monthlyTotals: state.monthlyTotals,
    accountMonthly: state.accountMonthly,
    cardEntries: state.cardEntries,
  });
}

// Showing the last-seen copy and the server can't be reached.
function offlineNotice(error) {
  document.body.classList.remove('is-refreshing');
  ui.ledgerBody.setAttribute('aria-busy', 'false');
  ui.insights.classList.remove('is-loading');
  showToast(navigator.onLine === false
    ? t('You’re offline. Showing what you saw last.')
    : t('Couldn’t update. Showing what you saw last. {reason}', { reason: friendlyDbError(error) }));
}

// ---------------------------------------------------------------------------
// Card bills (v4.3): due within a week or overdue, in Due soon
// ---------------------------------------------------------------------------

const BILL_DAYS = 7;

// early: card entries already asked for, or null.
async function loadCards(early = null) {
  if (!state.accounts.some((a) => isCard(a) && !a.archived)) {
    state.cardEntries = null;
    return;
  }
  const entries = early ? await early : null;
  state.cardEntries = entries || await listCardEntries(null).catch((error) => {
    console.warn(error);
    return null;
  });
}

function computeCards() {
  state.cards = state.accountMonthly && state.cardEntries
    ? summarizeCards({
        accounts: state.accounts,
        monthly: state.accountMonthly,
        startMonth: state.settings?.start_month || null,
        entries: state.cardEntries,
        rules: state.rules,
      })
    : new Map();
}

// Bills to pay soon, as tickets. A recurring payment that's asking for a
// card's bill stands in for it. Returns how many.
function renderCardBills(today) {
  if (!ui.billSlot) return 0;
  const asking = new Set(dueRules(state.rules, today).map((r) => r.id));
  const tickets = [];
  for (const card of state.accounts) {
    const summary = state.cards.get(card.id);
    const c = summary?.cycle;
    if (!c || (c.status !== 'due' && c.status !== 'overdue')) continue;
    if (c.status === 'due' && c.daysToDue > BILL_DAYS) continue;
    if (billPayers(state.rules, card.id).some((r) => asking.has(r.id))) continue;
    tickets.push(billTicket(card, summary, { onPay: () => payBill(card) }));
  }
  ui.billSlot.replaceChildren(...(tickets.length ? [el('ul', { className: 'ticket-list', 'aria-label': t('Card bills') }, tickets)] : []));
  return tickets.length;
}

// After a change: the bills again, without redrawing what's due (an
// amount may be half typed there), unless a payment asking for a card's
// bill would now suggest another amount.
function refreshCards() {
  const before = state.cards;
  computeCards();
  const today = todayISO();
  const asking = dueRules(state.rules, today).filter((r) => r.type === 'transfer' && state.cards.has(r.to_account_id));
  const changed = asking.some((r) => before.get(r.to_account_id)?.cycle?.left !== state.cards.get(r.to_account_id)?.cycle?.left);
  if (changed) renderDue();
  else renderCardBills(today);
}

function payBill(card) {
  openPayBill({
    card,
    summary: state.cards.get(card.id),
    accounts: state.accounts,
    rules: state.rules,
    txns: state.cardEntries?.txns || [],
    onPaid: async ({ amount }) => {
      showToast(t('{amount} paid towards {name}', { amount: formatPaise(amount), name: accountName(card) }));
      await refreshAfterChange();
    },
  });
}

// Ask-first recurring payments whose date has come.
// "Due soon": what's due now (ask-first dates that have come, with Add and
// Skip), then what's coming in the next 30 days, as tickets. Always about
// today, whichever month is shown.
const SOON_DAYS = 30;
function renderDue() {
  if (!state.categories.length && !state.rules.length) return;
  const today = todayISO();
  computeCards();
  const bills = renderCardBills(today);
  const due = bills + renderDueList(ui.dueSlot, {
    rules: state.rules,
    accounts: state.accounts,
    categories: state.categories,
    variant: 'tickets',
    amountFor: (rule) => billSuggestion(rule, state.cards),
    onToast: showToast,
    onHandled: async ({ rule, action, date, amount, message } = {}) => {
      state.rules = await listRules().catch(() => state.rules);
      renderDue();
      await refreshAfterChange();
      if (action === 'add' && rule?.type === 'expense' && amount) {
        const note = await budgetNote({
          rows: state.budgets,
          categories: state.categories,
          added: [{ date, category_id: rule.category_id, amount }],
          known: { month: state.month, transactions: state.transactions },
        });
        if (note) showToast(`${message || ''} ${note}`.trim());
      }
    },
  });

  // Ask-first dates already due are above; the rest of the next 30 days here.
  const dueNow = new Set(dueRules(state.rules, today).map((r) => r.id));
  const coming = plannedEntries(state.rules, shiftDay(today, SOON_DAYS), 200)
    .filter((e) => e.date > today || (!e.rule.auto_add && !dueNow.has(e.rule.id) && e.date === today));
  const room = due >= 3 ? 1 : 3;
  ui.soonList.replaceChildren(...coming.slice(0, room).map((entry) => soonTicket(entry, today)));

  const more = coming.length - Math.min(room, coming.length);
  if (more > 0) {
    ui.soonFoot.replaceChildren(el('a', {
      className: 'btn-text',
      href: 'recurring.html#upcoming',
      text: tp(more, '{count} more in the next 30 days', '{count} more in the next 30 days', { count: formatCount(more) }),
    }));
  } else if (!due && !coming.length) {
    ui.soonFoot.replaceChildren(state.rules.length
      ? el('p', { className: 'soon-empty', text: t('Nothing due in the next 30 days.') })
      : el('div', { className: 'soon-empty' },
          el('p', { text: t('Rent, salary, subscriptions, SIPs: set them up once and they show here before they’re due.') }),
          el('a', { className: 'btn btn-ghost btn-small', href: 'recurring.html', text: t('Add recurring') }),
        ));
  } else {
    ui.soonFoot.replaceChildren();
  }
}

// A date to come: the day on the stub, then the name, amount and whether
// it adds itself or asks first.
function soonTicket({ rule, date, amount: paise }, today) {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  const when = days === 0 ? t('Today') : days === 1 ? t('Tomorrow') : tp(days, 'In {count} day', 'In {count} days', { count: formatCount(days) });
  // A payment that follows a card's bill (v4.3): before that bill is due,
  // it's the bill, not an "about".
  const bill = rule.type === 'transfer' && rule.amount_varies ? state.cards.get(rule.to_account_id)?.cycle : null;
  const paysBill = bill && (bill.status === 'due' || bill.status === 'overdue') && bill.left > 0 && date <= bill.due;
  const value = paysBill ? bill.left : paise;
  const base = rule.type === 'transfer' ? formatPaise(value) : formatSigned(value, rule.type);
  const amount = rule.amount_varies && !paysBill ? t('about {amount}', { amount: base }) : base;
  const how = paysBill ? t('Card bill') : rule.auto_add ? t('Added for you') : t('Asks you first');
  return el('li', { className: `ticket is-${rule.type}` },
    ticketStub(date),
    el('div', { className: 'ticket-body' },
      el('div', { className: 'ticket-top' },
        el('span', { className: 'ticket-name', text: rule.name }),
        el('span', { className: 'ticket-amount', text: amount }),
      ),
      el('p', { className: 'ticket-meta' }, el('span', { text: when }), el('span', { text: how })),
    ),
  );
}

// ---------------------------------------------------------------------------
// "Repeat this": a recurring payment from an entry
// ---------------------------------------------------------------------------

// Under the form when editing: "Does this come back regularly? Repeat this",
// or, for an entry a recurring payment added, a way to that payment.
function renderRepeatRow(txn, justAdded = null) {
  const rule = justAdded || (txn?.recurring_id ? state.rules.find((r) => r.id === txn.recurring_id) : null);
  ui.repeatRow.hidden = !txn;
  if (!txn) return;
  ui.repeatRow.classList.toggle('is-linked', Boolean(rule));
  if (justAdded) {
    ui.repeatText.textContent = t('“{name}” repeats from {date}.', { name: rule.name, date: formatDate(rule.next_due, { sameYearShort: true }) });
  } else if (rule) {
    ui.repeatText.textContent = t('Added by “{name}”, a recurring payment.', { name: rule.name });
  } else {
    ui.repeatText.textContent = txn.type === 'transfer'
      ? t('Do you move this regularly?')
      : t('Does this come back regularly?');
  }
  ui.repeatButton.textContent = rule ? t('Edit recurring') : t('Repeat this');
  ui.repeatButton.onclick = () => (rule ? openRule(rule) : openRule(null, repeatPrefill(txn)));
}

// A new recurring payment like this entry: monthly, from its next date.
// A split payment's total is paid from its biggest part's account.
function repeatPrefill(txn) {
  const main = txn.parts ? [...txn.parts].sort((a, b) => b.amount_paise - a.amount_paise)[0] : txn;
  const note = (txn.note || '').trim();
  const name = note.length <= 60 ? note : '';
  return {
    type: txn.type,
    amount_paise: txn.amount_paise,
    category_id: txn.category_id,
    account_id: main.account_id,
    to_account_id: txn.to_account_id,
    payment_mode: main.payment_mode,
    name,
    note: name ? '' : note,
    unit: 'month',
    every: 1,
    repeat_from: txn.date,
  };
}

// The recurring form opens over the entry. Once saved, an unchanged entry
// form closes; one with changes stays open so nothing typed is lost.
function openRule(rule, prefill = {}) {
  openRuleDialog({
    rule,
    prefill,
    accounts: state.accounts,
    categories: state.categories,
    profile: state.profile,
    onSaved: async (saved, info = {}) => {
      if (info.created) showToast(t('“{name}” added to Recurring', { name: saved.name }));
      else if (info.paused) showToast(t('“{name}” paused', { name: saved.name }));
      else if (info.resumed) showToast(t('“{name}” resumed', { name: saved.name }));
      else showToast(t('Changes saved'));
      if (ui.dialog.open) {
        if (formSnapshot() === state.editingSnapshot) ui.dialog.close();
        else renderRepeatRow(state.editing, info.created ? saved : null);
      }
      await afterRulesChange(saved.auto_add);
    },
    onDeleted: async () => {
      showToast(t('Recurring payment deleted'));
      if (ui.dialog.open) renderRepeatRow(state.editing ? { ...state.editing, recurring_id: null } : null);
      await afterRulesChange(false);
    },
  });
}

async function afterRulesChange(maybeDue) {
  if (maybeDue) await postDueRecurring().catch((error) => console.error(error));
  state.rules = await listRules().catch(() => state.rules);
  renderDue();
  await refreshAfterChange();
}

// Every field of the entry form, to tell whether anything was changed.
function formSnapshot() {
  return [...ui.form.querySelectorAll('input, select')]
    .map((field) => (field.type === 'radio' || field.type === 'checkbox' ? field.checked : field.value))
    .join('\u0001') + (splitOn() ? '|split' : '');
}

// Links from other pages: ?account=<id> shows that account's entries,
// ?new=transfer opens the form ready for a transfer and ?new=expense (the
// tab bar's add button) opens it as usual. Both are read once and dropped
// from the address, so a reload doesn't repeat them.
function applyLinkParams() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('account') && !url.searchParams.has('new')) return;
  const account = url.searchParams.get('account');
  if (account && state.accounts.some((a) => a.id === account)) state.accountFilter = account;
  const openNew = url.searchParams.get('new');
  url.searchParams.delete('account');
  url.searchParams.delete('new');
  window.history.replaceState(null, '', url);
  if (openNew === 'transfer') openDialog(null, { type: 'transfer' });
  else if (openNew === 'expense') openDialog(null);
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

// A month's entries, the monthly totals and the account balances.
function fetchMonth(month) {
  return Promise.all([
    listTransactions(monthRange(month)),
    listMonthlyTotals(),
    // Only for the account balances on the card: without them the card just leaves them out.
    listAccountMonthly().catch((error) => {
      console.warn(error);
      return null;
    }),
  ]);
}

// prefetched: fetchMonth(state.month), already asked for.
async function loadMonth(prefetched = null) {
  const token = ++state.loadToken;
  renderMonthNav();
  ui.ledgerBody.setAttribute('aria-busy', 'true');
  if (!document.body.classList.contains('is-refreshing')) {
    ui.insights.classList.add('is-loading'); // keep the old charts, dimmed, until new data arrives
  }

  try {
    const [transactions, monthlyTotals, accountMonthly] = await (prefetched || fetchMonth(state.month));
    if (token !== state.loadToken) return; // a newer month was requested
    state.transactions = transactions;
    state.monthlyTotals = monthlyTotals;
    state.accountMonthly = accountMonthly;
    state.loaded = true;
    renderSummary();
    renderBudgets();
    renderInsights();
    renderLedger();
  } catch (error) {
    if (token !== state.loadToken) return;
    console.error(error);
    if (document.body.classList.contains('is-refreshing')) offlineNotice(error);
    else showLoadError(t('Couldn’t load transactions.'), friendlyDbError(error));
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
  state.tracked = carry.tracked;

  ui.carryItem.hidden = !carry.tracked;
  ui.carryLabel.textContent = carry.isStartMonth
    ? t('Starting balance')
    : t('Brought forward from {month}', { month: formatMonthName(shiftMonth(state.month, -1)) });
  ui.carryAmount.textContent = formatPaise(carry.broughtForward);
  ui.carryAmount.classList.toggle('is-negative', carry.broughtForward < 0);

  renderOpeningNote();
  renderExpected(shown, carry.tracked);
  renderPace(income, expense);
  renderAccountChips(carry.tracked);
  renderStats(income, expense);
}

// How much of the month's income has gone, and, for the month we're in,
// how much of the month has: the white mark on the bar is today.
function renderPace(income, expense) {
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

  const isCurrent = state.month === currentMonthKey();
  ui.paceDay.hidden = !isCurrent;
  ui.meterToday.hidden = !isCurrent;
  ui.paceNote.hidden = true;
  if (!isCurrent) return;
  const day = Number(todayISO().slice(8, 10));
  const days = Number(shiftDay(monthRange(state.month).to, -1).slice(8, 10));
  const gone = day / days;
  ui.paceDay.textContent = t('Day {day} of {days}', { day: formatCount(day), days: formatCount(days) });
  ui.meterToday.style.left = `${(gone * 100).toFixed(1)}%`;
  if (income > 0 && expense > 0 && expense <= income) {
    const ahead = ratio - gone;
    ui.paceNote.textContent = ahead < -0.05
      ? t('You’re spending slower than the month is passing.')
      : ahead > 0.05
        ? t('You’re spending faster than the month is passing.')
        : t('You’re spending about as fast as the month is passing.');
    ui.paceNote.hidden = false;
  }
}

// Each open account's balance at the end of the month, on the card. A tap
// shows that account's entries in the list below (tap again for all).
function renderAccountChips(tracked) {
  const open = state.accounts.filter((a) => !a.archived);
  if (!tracked || !open.length || !state.accountMonthly) {
    ui.acctChips.hidden = true;
    ui.acctChips.replaceChildren();
    return;
  }
  const balances = balancesAt(state.month, state.accounts, state.accountMonthly, state.settings?.start_month || null);
  ui.acctChips.replaceChildren(...open.map((account) => {
    const balance = balances.get(account.id) || 0;
    const card = isCard(account);
    const owed = card ? -balance : 0;
    const name = accountName(account);
    const active = state.accountFilter === account.id;
    const amount = card ? formatPaise(Math.abs(balance)) : formatPaise(balance);
    const note = card ? (owed > 0 ? t('owed') : owed < 0 ? t('in credit') : t('nothing owed')) : null;
    return el('li', {},
      el('button', {
        type: 'button',
        className: `acct-chip${active ? ' is-active' : ''}${!card && balance < 0 ? ' is-negative' : ''}`,
        'aria-pressed': String(active),
        'aria-label': t('{name}: {amount}. Show its entries', { name, amount: note ? `${amount} ${note}` : amount }),
        onclick: () => showAccountEntries(account.id),
      },
        el('span', { className: 'acct-chip-name', text: name }),
        el('span', { className: 'acct-chip-amount' }, amount, note ? el('span', { className: 'acct-chip-note', text: ` ${note}` }) : null),
      ),
    );
  }));
  ui.acctChips.hidden = false;
}

function showAccountEntries(accountId) {
  state.accountFilter = state.accountFilter === accountId ? 'all' : accountId;
  ui.accountFilter.value = state.accountFilter;
  renderAccountChips(true);
  renderLedger();
  if (state.accountFilter !== 'all') {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('ledger').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
}

// Money in, money out and what was left over, each with last month's
// figure and a small line of the 12 months up to this one.
function renderStats(income, expense) {
  const left = income - expense;
  ui.totalIn.textContent = formatPaise(income);
  ui.totalOut.textContent = formatPaise(expense);
  ui.totalLeft.textContent = formatPaise(left);
  ui.totalLeft.classList.toggle('is-negative', left < 0);

  const months = trendMonths();
  const before = months[months.length - 2];
  const beforeName = formatMonthName(before.key);
  ui.statInSub.textContent = t('{month}: {amount}', { month: beforeName, amount: formatPaise(before.income) });
  ui.statOutSub.textContent = t('{month}: {amount}', { month: beforeName, amount: formatPaise(before.expense) });
  if (left < 0) ui.statLeftSub.textContent = t('More went out than came in');
  else if (income > 0) ui.statLeftSub.textContent = t('{percent}% of money in kept', { percent: Math.round((left / income) * 100) });
  else ui.statLeftSub.textContent = '';

  renderSpark(ui.sparkIn, months.map((m) => m.income), 'in');
  renderSpark(ui.sparkOut, months.map((m) => m.expense), 'out');
  renderSpark(ui.sparkLeft, months.map((m) => m.income - m.expense), 'left');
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

// "Expected by 31 December: ₹42,500.00": the balance once the recurring
// entries still to come this month are in. With a running balance (a
// tracking start month) this works for months ahead too, up to a year.
const EXPECTED_MONTHS_AHEAD = 12;
function renderExpected(shown, tracked) {
  const current = currentMonthKey();
  const ahead = state.month >= current && state.month <= shiftMonth(current, EXPECTED_MONTHS_AHEAD);
  if (!ahead || (!tracked && state.month !== current)) {
    ui.expected.hidden = true;
    return;
  }
  const monthEnd = shiftDay(monthRange(state.month).to, -1);
  let entries = plannedEntries(state.rules, monthEnd, 400);
  // Without a running balance the big number is this month's alone.
  if (!tracked) entries = entries.filter((e) => e.date.startsWith(state.month));
  const counted = entries.filter((e) => e.rule.type !== 'transfer');
  if (!counted.length) {
    ui.expected.hidden = true;
    return;
  }
  const expected = shown + plannedChange(counted);
  const amount = el('strong', { className: `expected-amount${expected < 0 ? ' is-negative' : ''}`, text: formatPaise(expected) });
  ui.expectedText.replaceChildren(...tParts('Expected by {date}: {amount}', { amount }, {
    date: formatDate(monthEnd, { weekday: false, sameYearShort: true }),
  }));
  ui.expectedLink.textContent = tp(counted.length,
    '{count} recurring entry to come', '{count} recurring entries to come',
    { count: formatCount(counted.length) });
  ui.expected.hidden = false;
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
  ui.insightsLink.href = `insights.html?p=month:${state.month}`;
  ui.insightsLinkText.textContent = t('More about {month} in Insights', { month: monthName });
  const rows = expenseByCategory(state.transactions);
  const spent = rows.reduce((sum, r) => sum + r.amount, 0);
  ui.breakdownSub.textContent = spent ? t('{amount} out in {month}', { amount: formatPaise(spent), month: monthName }) : monthName;
  setBreakdownExpanded(false);
  renderBreakdown(ui.breakdown, {
    rows,
    emptyText: t('No money out in {month} yet. Once you add some, you’ll see which categories it went to.', { month: monthName }),
    onPick: showCategoryTransactions,
    onToggle: setBreakdownExpanded,
    ring: true,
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
  const usesAccount = (item) =>
    (item.parts || [item]).some((txn) => txn.account_id === account || txn.to_account_id === account);
  return collapseSplits(source).filter(
    (item) =>
      (state.typeFilter === 'all' || item.type === state.typeFilter) &&
      (state.categoryFilter === 'all' || item.category_id === state.categoryFilter) &&
      (account === 'all' || usesAccount(item)),
  );
}

// The parts of a split payment become one item: the total, with the parts
// (oldest first) in item.parts. Everything else stays as it is, in order.
function collapseSplits(rows) {
  const items = [];
  const splits = new Map();
  for (const txn of rows) {
    if (!txn.split_id) {
      items.push(txn);
      continue;
    }
    let item = splits.get(txn.split_id);
    if (!item) {
      item = { ...txn, amount_paise: 0, parts: [] };
      splits.set(txn.split_id, item);
      items.push(item);
    }
    item.parts.push(txn);
    item.amount_paise += txn.amount_paise;
  }
  for (const item of splits.values()) {
    item.parts.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const first = item.parts[0];
    Object.assign(item, { id: first.id, account_id: first.account_id, payment_mode: first.payment_mode });
  }
  return items;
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

// A small ↻ after the category of an entry made by a recurring rule.
function repeatMark(txn) {
  if (!txn.recurring_id) return null;
  const mark = el('span', { className: 'txn-repeat', title: t('Recurring'), 'aria-hidden': 'true' });
  mark.innerHTML = REPEAT_ICON;
  return mark;
}

// A transfer between two of your own accounts: neither in nor out.
function renderTransferRow(txn) {
  const from = accountName(accountById(txn.account_id)) || '—';
  const to = accountName(accountById(txn.to_account_id)) || '—';
  const amount = formatPaise(txn.amount_paise);
  const icon = el('span', { className: 'txn-transfer-icon', 'aria-hidden': 'true' });
  icon.innerHTML = TRANSFER_ICON;
  const details = t('Transfer from {from} to {to}, {amount}', { from, to, amount }) + (txn.note ? `, ${txn.note}` : '') + (txn.recurring_id ? `, ${t('Recurring')}` : '');
  return el('li', {},
    el('button', {
      type: 'button',
      className: 'txn-row is-transfer',
      'aria-label': t('{details}. Edit', { details }),
      onclick: () => openDialog(txn),
    },
      icon,
      el('span', { className: 'txn-main' },
        el('span', { className: 'txn-category' }, `${from} → ${to}`, repeatMark(txn)),
        txn.note ? el('span', { className: 'txn-sub' }, el('span', { className: 'txn-note' }, highlight(txn.note))) : null,
      ),
      el('span', { className: 'txn-mode', text: t('Transfer') }),
      el('span', { className: 'txn-amount is-transfer', text: amount }),
    ),
  );
}

const TRANSFER_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// The entry just added or changed glows once, so it's easy to find.
function renderRow(txn) {
  const row = buildRow(txn);
  if (state.justSaved && txn.id === state.justSaved) row.firstElementChild?.classList.add('is-new');
  return row;
}

function buildRow(txn) {
  if (txn.type === 'transfer') return renderTransferRow(txn);
  if (txn.parts) return renderSplitRow(txn);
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
      'aria-label': t('{details}. Edit', { details: [name, txn.note, amountLabel, modeName(txn.payment_mode), account, txn.recurring_id ? t('Recurring') : null].filter(Boolean).join(', ') }),
      onclick: () => openDialog(txn),
    },
      dot,
      el('span', { className: 'txn-main' },
        el('span', { className: 'txn-category' }, highlight(name), repeatMark(txn)),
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

// One purchase paid several ways (or money received several ways): one row,
// the parts under the category, like "Cash ₹200 + UPI ₹300".
function renderSplitRow(item) {
  const category = item.category || { name: t('Uncategorised'), color: '#7A7486', user_id: 'none' };
  const name = categoryName(category);
  const dot = el('span', { className: 'txn-dot', 'aria-hidden': 'true' });
  if (/^#[0-9a-f]{6}$/i.test(category.color)) dot.style.setProperty('--dot', category.color);
  const parts = splitPartsText(item.parts);
  const amountLabel = `${item.type === 'income' ? t('Money in') : t('Money out')} ${formatPaise(item.amount_paise)}`;

  return el('li', {},
    el('button', {
      type: 'button',
      className: 'txn-row is-split',
      'aria-label': t('{details}. Edit', { details: [name, item.note, amountLabel, t('Split: {parts}', { parts })].filter(Boolean).join(', ') }),
      onclick: () => openDialog(item),
    },
      dot,
      el('span', { className: 'txn-main' },
        el('span', { className: 'txn-category' }, highlight(name)),
        el('span', { className: 'txn-sub' },
          el('span', { className: 'txn-parts', text: parts }),
          item.note ? el('span', { className: 'txn-note' }, highlight(item.note)) : null,
        ),
      ),
      el('span', { className: 'txn-mode is-split', text: t('Split') }),
      el('span', { className: `txn-amount ${item.type === 'income' ? 'is-in' : 'is-out'}`, text: formatSigned(item.amount_paise, item.type) }),
    ),
  );
}

// Each part by its payment mode ("Cash ₹200 + UPI ₹300"), or by its
// account when two parts were paid the same way.
function splitPartsText(parts) {
  const byMode = new Set(parts.map((p) => p.payment_mode)).size === parts.length;
  return parts
    .map((p) => `${byMode ? modeName(p.payment_mode) : accountName(accountById(p.account_id))} ${formatPaise(p.amount_paise)}`)
    .join(' + ');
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
  const total = collapseSplits(results).length; // a split payment counts once
  const shown = filteredTransactions().length;
  let text;
  if (truncated) {
    text = t('Showing the {count} most recent matches for “{query}”. Add more to your search to narrow it down.', { count: formatCount(total), query });
  } else {
    text = tp(total, '{count} transaction in all months matches “{query}”.', '{count} transactions in all months match “{query}”.', { count: formatCount(total), query });
  }
  if (shown !== total) text += ` ${t('{count} shown with your filters.', { count: formatCount(shown) })}`;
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
  // A plan's paid amount follows its entries: an entry changed or deleted
  // here can change what's left, or open a paid-off plan again.
  const rules = state.rules.some(isPlan) ? listRules().catch(() => state.rules) : null;
  // Card bills follow their entries too.
  await Promise.all([loadMonth(), loadCards()]);
  if (rules) {
    state.rules = await rules;
    renderDue();
  } else if (state.cardEntries) {
    refreshCards();
  }
  saveSnapshot();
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
  const n = collapseSplits(state.transactions).length; // a split payment counts once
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
      // A full backup carries the recurring payments and budgets too.
      rules: range === 'all' ? await listRules().catch(() => state.rules) : null,
      budgets: range === 'all' ? await listBudgets().catch(() => state.budgets) : null,
      categories: state.categories,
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
  renderAccountChips(state.tracked);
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
    renderCardHint();
  });
  ui.form.date.addEventListener('input', renderCardHint);

  ui.form.addEventListener('submit', onSave);

  ui.splitToggle.addEventListener('click', () => {
    setSplit(!splitOn());
    if (splitOn()) ui.splitParts.querySelector('input')?.focus();
    else ui.txnAccount.focus();
  });
  // The new part becomes the one that takes what's left; the part that did
  // so until now is cleared for you to type its amount.
  ui.splitAdd.addEventListener('click', () => {
    const previous = readParts().find((p) => p.amountInput.dataset.auto === '1');
    if (previous) {
      previous.amountInput.dataset.auto = '';
      previous.amountInput.value = '';
    }
    addPart({ ...nextPartDefaults(), auto: true });
    refreshSplit();
    (previous?.amountInput || [...ui.splitParts.querySelectorAll('input')].pop())?.focus();
  });
  ui.form.amount.addEventListener('input', () => {
    if (splitOn()) refreshSplit();
  });

  // Deleting is straight away, with Undo in the message after (v4.4).
  ui.deleteButton.addEventListener('click', onDelete);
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
  if (type === 'transfer' && splitOn()) setSplit(false); // transfers can't be split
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
  const next = accountForMode(ui.mode.value, accountById(ui.txnAccount.value));
  if (next) ui.txnAccount.value = next.id;
}

// Money out on a card with bill dates: until when it's interest-free
// (v4.3). Not for a split: its parts can be on different cards.
function renderCardHint() {
  const card = accountById(ui.txnAccount.value);
  const date = ui.form.date.value;
  const show = currentType() === 'expense' && !splitOn() && card && isCard(card) && card.statement_day && card.due_day
    && /^\d{4}-\d{2}-\d{2}$/.test(date);
  ui.cardHint.hidden = !show;
  if (!show) return;
  const until = interestFreeUntil(card, date);
  const today = todayISO();
  ui.cardHint.textContent = until < today
    ? t('This was on the bill due {date}.', { date: shortDate(until) })
    : t('Interest-free until {date} ({days} days), if that bill is paid in full.', { date: shortDate(until), days: daysBetween(today, until) });
}

function syncModeToAccount() {
  ui.mode.value = modeForAccount(accountById(ui.txnAccount.value), ui.mode.value);
}

// The payment mode that fits an account: cash for a cash account, card for
// a credit card, anything but cash for the rest.
function modeForAccount(account, mode) {
  if (account?.type === 'cash') return 'cash';
  if (account?.type === 'credit_card') return 'card';
  return account && mode === 'cash' ? 'upi' : mode;
}

// The account to move to when the payment mode no longer fits the current
// one (null: keep it).
function accountForMode(mode, current) {
  if (mode === 'cash' && current?.type !== 'cash') return openAccounts().find((a) => a.type === 'cash') || null;
  if (mode !== 'cash' && current?.type === 'cash') return nonCashDefault();
  return null;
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
  const parts = state.editing?.parts?.length || 0;
  ui.confirmDeleteText.textContent = original
    ? t('Delete this transfer? This can’t be undone.')
    : parts
      ? t('Delete this transaction? All {count} parts go with it. This can’t be undone.', { count: formatCount(parts) })
      : t('Delete this transaction? This can’t be undone.');
  ui.confirmDeleteButton.textContent = original ? t('Delete transfer') : t('Delete transaction');
  // Money in / out can be split; a transfer can't.
  ui.splitToggle.hidden = transfer;
  ui.splitLegend.textContent = type === 'income' ? t('How you received it') : t('How you paid');
  if (splitOn()) {
    ui.fields.dataset.kind = 'split';
    for (const select of ui.splitParts.querySelectorAll('.split-mode')) select.setAttribute('aria-label', partLabel(select, type === 'income' ? PART_LABELS.received : PART_LABELS.paid));
  }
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
  state.saving = false;
  setBusy(ui.save, false);
  setBusy(ui.confirmDeleteButton, false);

  ui.splitParts.replaceChildren();
  setSplit(false);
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
    if (transaction.parts) {
      setSplit(true, transaction.parts.map((p) => ({ amount: p.amount_paise, accountId: p.account_id, mode: p.payment_mode })));
    }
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

  renderRepeatRow(transaction);
  renderCardHint();
  ui.dialog.showModal();
  form.amount.focus();
  state.editingSnapshot = formSnapshot();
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

  if (splitOn()) {
    const rows = [];
    for (const part of readParts()) {
      if (part.amount === null) return { error: t('Enter an amount for each part, like 200.'), field: part.amountInput };
      if (!part.accountId) return { error: t('Pick an account for each part.'), field: part.accountSelect };
      rows.push({
        type,
        amount_paise: part.amount,
        category_id,
        account_id: part.accountId,
        to_account_id: null,
        payment_mode: part.mode,
        date,
        note: note || null,
      });
    }
    const sum = rows.reduce((total, row) => total + row.amount_paise, 0);
    if (sum !== amount) {
      return {
        error: t('The parts add up to {sum}, not {total}. Change a part or the amount.', { sum: formatPaise(sum), total: formatPaise(amount) }),
        field: ui.splitParts.querySelector('input'),
      };
    }
    return { rows, data: { type, date, amount_paise: amount } };
  }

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
  // Already saving: a second tap or Enter mustn't add it twice.
  if (state.saving) return;
  setFormError(ui.formError, '');

  const { data, rows, error, field } = readForm();
  if (error) {
    setFormError(ui.formError, error);
    field?.focus();
    return;
  }

  const editing = state.editing;
  state.saving = true;
  setBusy(ui.save, true, editing ? t('Saving…') : t('Adding…'));
  // A split, or an edit that adds or removes one, is saved in one go on the
  // server (all parts or nothing). Other entries are a plain insert / update.
  const viaSplit = Boolean(rows || editing?.split_id);
  let saved = null;
  try {
    if (viaSplit) {
      await saveEntries(rows || [data], {
        replaceSplit: editing?.split_id || null,
        replaceId: editing && !editing.split_id ? editing.id : null,
      });
    } else {
      saved = editing ? await updateTransaction(editing.id, data) : await createTransaction(data);
    }
  } catch (err) {
    console.error(err);
    state.saving = false;
    setBusy(ui.save, false);
    setFormError(ui.formError, friendlyDbError(err));
    return;
  }

  state.saving = false;
  ui.dialog.close();
  if (editing) replaceLocal(editing, viaSplit ? null : saved);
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
  state.justSaved = viaSplit ? null : saved?.id || null;
  // What this entry brings to its month's budgets, against what it replaced.
  const added = outgoings(rows ? { ...data, parts: rows } : data);
  const removed = editing ? outgoings(editing) : [];
  // Cards this entry spends from, to say when one nears its limit.
  const cardsBefore = state.cards;
  const spentFrom = new Set((rows || [data]).map((row) => row.account_id).filter(Boolean));
  try {
    await refreshAfterChange();
    const note = await budgetNote({
      rows: state.budgets,
      categories: state.categories,
      added,
      removed,
      known: { month: state.month, transactions: state.transactions },
    });
    const limits = state.accounts
      .filter((a) => spentFrom.has(a.id) && isCard(a))
      .map((a) => limitNote(a, cardsBefore.get(a.id), state.cards.get(a.id)))
      .filter(Boolean);
    const notes = [note, ...limits].filter(Boolean).join(' ');
    if (notes) showToast(`${message} ${notes}`);
  } finally {
    state.justSaved = null;
  }
}

// ---------------------------------------------------------------------------
// Budgets card (v4.1): the month's total and the three budgets closest to
// their limit. With no budgets yet, a short invitation on this month; in a
// month without any, nothing.
// ---------------------------------------------------------------------------

function renderBudgets() {
  const card = ui.budgets;
  const month = state.month;
  const current = month === currentMonthKey();
  const limits = limitsFor(state.budgets, month);
  const link = (text) => el('a', { className: 'btn-text bud-home-link', href: current ? 'budgets.html' : `budgets.html?m=${month}`, text });
  const head = (sub, linkText) => el('div', { className: 'panel-head' },
    el('div', {},
      el('h2', { id: 'bud-home-title', text: t('Budgets') }),
      sub ? el('p', { className: 'panel-sub', text: sub }) : null,
    ),
    link(linkText),
  );

  if (!limits.size) {
    card.hidden = !(current && !state.budgets.length);
    card.classList.add('is-invite');
    if (!card.hidden) {
      card.replaceChildren(
        head('', t('Set up budgets')),
        el('p', { className: 'bud-home-invite', text: t('Set a limit for the month, or for a category, and see what’s left as you spend.') }),
      );
    }
    return;
  }
  card.hidden = false;
  card.classList.remove('is-invite');

  const spent = spending(state.transactions);
  const committed = current ? committedUntil(state.rules, month) : new Map();
  const today = current ? todayISO() : null;
  const make = (k) => budgetStatus({
    limit: limits.get(k),
    spent: k === TOTAL ? spent.total : spent.byCategory.get(k) || 0,
    committed: committed.get(k) || 0,
    fixed: spent.fixed.get(k) || 0,
    monthKey: month,
    today,
  });
  const byId = new Map(state.categories.map((c) => [c.id, c]));
  const items = [...limits.keys()]
    .filter((k) => k !== TOTAL && byId.has(k))
    .map((k) => ({ id: k, category: byId.get(k), status: make(k) }))
    .sort(byConcern);

  const count = items.length + (limits.has(TOTAL) ? 1 : 0);
  const block = (name, s, dot = null, extra = '') => el('div', { className: `bud-home-item lvl-${s.level} ${extra}` },
    el('span', { className: 'bud-row-top' },
      el('span', { className: 'bud-cat' }, dot, el('span', { className: 'bud-name', text: name })),
      el('span', { className: 'bud-amounts' },
        el('strong', { text: formatPaise(s.spent) }),
        ' ',
        el('span', { className: 'bud-of', text: t('of {amount}', { amount: formatPaise(s.limit) }) }),
      ),
    ),
    budgetBar(s, { name }),
    el('span', { className: 'bud-row-foot' },
      el('span', { className: 'bud-line', text: rowLine(s) }),
      el('span', { className: 'bud-pct', text: percent(s.used) }),
    ),
  );

  const parts = [head(
    tp(count, '{count} budget', '{count} budgets', { count: formatCount(count) }),
    items.length > 3 ? t('All budgets ({count})', { count: formatCount(count) }) : t('All budgets'),
  )];
  if (limits.has(TOTAL)) {
    const s = make(TOTAL);
    const note = verdict(s);
    parts.push(block(t('Monthly total'), s, null, 'is-total'));
    if (note) parts.push(el('p', { className: `bud-home-verdict ${verdictTone(s)}`, text: note }));
  }
  if (items.length) {
    parts.push(el('ul', { className: 'bud-home-list', role: 'list' },
      ...items.slice(0, 3).map((item) => el('li', {}, block(categoryName(item.category), item.status, categoryDot(item.category)))),
    ));
  }
  card.replaceChildren(...parts);
}

// Show an edit or a delete in the list straight away, so the row can't be
// opened again with its old values while the month reloads. A split's
// parts are all taken out (row is null) until the reload brings them back.
function replaceLocal(original, row) {
  const old = (txn) => (original.split_id ? txn.split_id === original.split_id : txn.id === original.id);
  const swap = (list) => list
    .map((txn) => (old(txn) ? row : txn))
    .filter((txn) => txn && (list !== state.transactions || txn.date.startsWith(state.month)));
  state.transactions = swap(state.transactions);
  if (isSearching()) state.search = { ...state.search, results: swap(state.search.results) };
  renderLedger();
}

async function onDelete() {
  const editing = state.editing;
  if (!editing || state.saving) return;
  state.saving = true;
  setBusy(ui.deleteButton, true, t('Deleting…'));
  try {
    if (editing.split_id) await deleteSplit(editing.split_id);
    else await deleteTransaction(editing.id);
  } catch (err) {
    console.error(err);
    state.saving = false;
    setBusy(ui.deleteButton, false);
    setFormError(ui.formError, friendlyDbError(err));
    return;
  }
  state.saving = false;
  setBusy(ui.deleteButton, false);
  ui.dialog.close();
  replaceLocal(editing, null);
  showToast(editing.type === 'transfer' ? t('Transfer deleted') : t('Transaction deleted'), {
    action: { label: t('Undo'), onClick: () => undoDelete(editing) },
  });
  await refreshAfterChange();
}

// Undo: the entry (or every part of a split) again, as it was.
async function undoDelete(entry) {
  const row = (txn) => ({
    type: txn.type,
    amount_paise: txn.amount_paise,
    category_id: txn.category_id || null,
    account_id: txn.account_id,
    to_account_id: txn.to_account_id || null,
    payment_mode: txn.payment_mode || null,
    date: txn.date,
    note: txn.note || null,
  });
  try {
    if (entry.split_id && entry.parts?.length) {
      await saveEntries(entry.parts.map(row));
    } else {
      // A recurring payment's entry stays its entry for that date.
      await createTransaction({ ...row(entry), recurring_id: entry.recurring_id || null, recurring_date: entry.recurring_date || null });
    }
    showToast(entry.type === 'transfer' ? t('Transfer restored') : t('Transaction restored'));
    await refreshAfterChange();
  } catch (err) {
    console.error(err);
    showToast(`${t('Couldn’t undo.')} ${friendlyDbError(err)}`);
  }
}

// ---------------------------------------------------------------------------
// Split payment in the form
// ---------------------------------------------------------------------------


function splitOn() {
  return !ui.splitBox.hidden;
}

// The type picked in the form (money out until one is picked).
function currentTypeSafe() {
  return ui.form.querySelector('input[name="type"]:checked')?.value || 'expense';
}

// Turn splitting on (with these parts, or the current account and mode
// plus a second way to pay that takes what's left) or off (the first
// part's account and mode stay).
function setSplit(on, parts = null) {
  if (on) {
    ui.splitParts.replaceChildren();
    const first = { accountId: ui.txnAccount.value, mode: ui.mode.value };
    for (const part of parts || [first, { ...secondPartFor(first), auto: true }]) addPart(part);
  } else {
    const first = readParts()[0];
    if (first?.accountId) {
      if (![...ui.txnAccount.options].some((o) => o.value === first.accountId)) fillAccountSelect(ui.txnAccount, first.accountId);
      ui.txnAccount.value = first.accountId;
      ui.mode.value = first.mode;
    }
    ui.splitParts.replaceChildren();
  }
  ui.splitBox.hidden = !on;
  ui.splitToggle.textContent = on ? t('Pay one way') : t('Split payment');
  ui.splitToggle.setAttribute('aria-expanded', String(on));
  ui.fields.dataset.kind = on ? 'split' : currentTypeSafe() === 'transfer' ? 'transfer' : 'money';
  ui.txnAccount.required = !on;
  if (on) refreshSplit();
  if (ui.form.date) renderCardHint();
}


// The usual second way: UPI from the bank after cash, cash after anything else.
function secondPartFor(first) {
  const account = accountById(first.accountId);
  if (account?.type === 'cash' || first.mode === 'cash') {
    const other = nonCashDefault();
    return { accountId: other?.id || null, mode: modeForAccount(other, 'upi') };
  }
  const cash = openAccounts().find((a) => a.type === 'cash');
  return cash ? { accountId: cash.id, mode: 'cash' } : { accountId: first.accountId, mode: 'upi' };
}

// A new part: an account no other part uses yet, if there is one.
function nextPartDefaults() {
  const used = new Set(readParts().map((p) => p.accountId));
  const account = openAccounts().find((a) => !used.has(a.id)) || accountById(ui.txnAccount.value);
  return { accountId: account?.id || null, mode: modeForAccount(account, 'upi') };
}

function partLabel(node, key) {
  const n = [...ui.splitParts.children].indexOf(node.closest('.split-part')) + 1;
  return t(key, { n: formatCount(n) });
}

// One part: amount, account, payment mode, remove. auto: the amount is
// whatever the other parts leave (once they all have one), until it is
// typed in.
function addPart({ amount = null, accountId = null, mode = 'upi', auto = false }) {
  const amountInput = el('input', {
    type: 'text',
    inputMode: 'decimal',
    autocomplete: 'off',
    placeholder: '0.00',
    className: 'split-amount',
    value: amount ? paiseToInput(amount) : '',
  });
  amountInput.dataset.auto = auto ? '1' : '';
  const accountSelect = el('select', { className: 'split-account' });
  fillAccountSelect(accountSelect, accountId);
  const modeSelect = el('select', { className: 'split-mode' },
    [...ui.mode.options].map((o) => el('option', { value: o.value, text: o.textContent })),
  );
  modeSelect.value = mode || modeForAccount(accountById(accountSelect.value), 'upi');
  const remove = el('button', { type: 'button', className: 'icon-btn split-remove' });
  remove.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  const row = el('li', { className: 'split-part' },
    el('div', { className: 'amount-input amount-input-sm' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amountInput),
    accountSelect,
    modeSelect,
    remove,
  );
  ui.splitParts.append(row);

  amountInput.addEventListener('input', () => {
    amountInput.dataset.auto = '';
    refreshSplit();
  });
  accountSelect.addEventListener('change', () => {
    modeSelect.value = modeForAccount(accountById(accountSelect.value), modeSelect.value);
  });
  modeSelect.addEventListener('change', () => {
    const next = accountForMode(modeSelect.value, accountById(accountSelect.value));
    if (next) accountSelect.value = next.id;
  });
  remove.addEventListener('click', () => {
    const rows = [...ui.splitParts.children];
    const at = rows.indexOf(row);
    row.remove();
    refreshSplit();
    const focus = ui.splitParts.children[Math.min(at, ui.splitParts.children.length - 1)];
    focus?.querySelector('input')?.focus();
  });
}

function readParts() {
  return [...ui.splitParts.children].map((row) => {
    const amountInput = row.querySelector('.split-amount');
    const accountSelect = row.querySelector('.split-account');
    return {
      amountInput,
      accountSelect,
      amount: parseRupeesToPaise(amountInput.value),
      accountId: accountSelect.value,
      mode: row.querySelector('.split-mode').value,
    };
  });
}

// After any change: fill the automatic part, update the labels, the
// remove / add buttons, and the "left to assign" line.
function refreshSplit() {
  const total = parseRupeesToPaise(ui.form.amount.value);
  const parts = readParts();
  const auto = parts.find((p) => p.amountInput.dataset.auto === '1');
  if (auto) {
    const others = parts.filter((p) => p !== auto);
    const ready = total !== null && others.every((p) => p.amount !== null);
    const rest = ready ? total - others.reduce((sum, p) => sum + p.amount, 0) : 0;
    auto.amountInput.value = rest > 0 ? paiseToInput(rest) : '';
    auto.amount = rest > 0 ? rest : null;
  }

  const type = currentTypeSafe();
  for (const row of ui.splitParts.children) {
    row.querySelector('.split-amount').setAttribute('aria-label', partLabel(row, PART_LABELS.amount));
    row.querySelector('.split-account').setAttribute('aria-label', partLabel(row, PART_LABELS.account));
    row.querySelector('.split-mode').setAttribute('aria-label', partLabel(row, type === 'income' ? PART_LABELS.received : PART_LABELS.paid));
    const remove = row.querySelector('.split-remove');
    remove.setAttribute('aria-label', partLabel(row, PART_LABELS.remove));
    remove.disabled = parts.length <= 2;
  }
  ui.splitAdd.hidden = parts.length >= MAX_PARTS;

  const sum = parts.reduce((total2, p) => total2 + (p.amount || 0), 0);
  let text = '';
  let tone = '';
  if (total !== null) {
    const diff = total - sum;
    if (diff > 0) [text, tone] = [t('{amount} left to assign', { amount: formatPaise(diff) }), 'is-left'];
    else if (diff < 0) [text, tone] = [t('{amount} more than the total', { amount: formatPaise(-diff) }), 'is-over'];
    else [text, tone] = [t('Adds up to {amount}', { amount: formatPaise(total) }), 'is-ok'];
  }
  ui.splitStatus.textContent = text;
  ui.splitStatus.className = `split-status ${tone}`.trim();
}

// ---------------------------------------------------------------------------
// Go. Last, so everything above is defined before the first drawing (the
// last-seen copy is drawn straight away).
// ---------------------------------------------------------------------------

const session = await requireAuth();
if (session) start(session);
