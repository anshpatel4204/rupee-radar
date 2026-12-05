import { requireAuth, signOut } from '../auth.js';
import { listCategories } from '../services/categories.js';
import {
  listTransactions,
  createTransaction,
  updateTransaction,
  deleteTransaction,
} from '../services/transactions.js';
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
  formatDay,
} from '../utils/format.js';
import { el, $, setBusy, setFormError, showToast } from '../utils/dom.js';

const PAYMENT_MODES = { upi: 'UPI', cash: 'Cash', card: 'Card', bank: 'Bank transfer' };

const state = {
  month: initialMonth(),
  typeFilter: 'all',
  categoryFilter: 'all',
  categories: [],
  transactions: [],
  editing: null, // transaction being edited, or null when adding
  loadToken: 0,
};

const ui = {
  email: $('#account-email'),
  signOut: $('#sign-out'),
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
  addButton: $('#add-txn'),
  typeFilter: $('#type-filter'),
  categoryFilter: $('#category-filter'),
  ledgerBody: $('#ledger-body'),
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
  ui.email.textContent = session.user.email;

  ui.signOut.addEventListener('click', async () => {
    setBusy(ui.signOut, true, 'Signing out…');
    await signOut();
  });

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

  ui.addButton.addEventListener('click', () => openDialog(null));
  wireDialog();

  try {
    state.categories = await listCategories();
  } catch (error) {
    console.error(error);
    showLoadError('Couldn’t load your categories.', friendlyDbError(error));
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

  try {
    const transactions = await listTransactions(monthRange(state.month));
    if (token !== state.loadToken) return; // a newer month was requested
    state.transactions = transactions;
    renderSummary();
    renderLedger();
  } catch (error) {
    if (token !== state.loadToken) return;
    console.error(error);
    showLoadError('Couldn’t load transactions.', friendlyDbError(error));
  } finally {
    if (token === state.loadToken) ui.ledgerBody.setAttribute('aria-busy', 'false');
  }
}

function friendlyDbError(error) {
  const code = error?.code || '';
  if (code === '42501') return 'You don’t have permission to do that. Check the category and try again.';
  if (code === '23503') return 'That category no longer exists. Pick another one.';
  if (code === '23514') return 'One of the values is out of range. Check the amount and note.';
  if (code === 'PGRST301' || code === 'PGRST303') return 'Your session has expired. Sign in again.';
  if (error?.message?.includes('Failed to fetch')) {
    return 'Can’t reach the server. Check your internet connection and try again.';
  }
  return error?.message || 'Something went wrong. Try again.';
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderMonthNav() {
  ui.monthLabel.textContent = formatMonth(state.month);
  const isCurrent = state.month === currentMonthKey();
  ui.thisMonth.hidden = isCurrent;
  ui.balanceCaption.textContent = isCurrent ? 'Balance this month' : `Balance for ${formatMonth(state.month)}`;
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
  const { income, expense, balance } = totals(state.transactions);

  ui.balance.textContent = formatPaise(balance);
  ui.balance.classList.toggle('is-negative', balance < 0);
  ui.totalIn.textContent = formatPaise(income);
  ui.totalOut.textContent = formatPaise(expense);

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

function filteredTransactions() {
  return state.transactions.filter(
    (t) =>
      (state.typeFilter === 'all' || t.type === state.typeFilter) &&
      (state.categoryFilter === 'all' || t.category_id === state.categoryFilter),
  );
}

function renderLedger() {
  const monthName = formatMonth(state.month);

  if (state.transactions.length === 0) {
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
        el('span', { className: 'txn-category', text: category.name }),
        t.note ? el('span', { className: 'txn-note', text: t.note }) : null,
      ),
      el('span', { className: 'txn-mode', text: PAYMENT_MODES[t.payment_mode] || '' }),
      el('span', { className: `txn-amount ${t.type === 'income' ? 'is-in' : 'is-out'}`, text: formatSigned(t.amount_paise, t.type) }),
    ),
  );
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
      fillCategorySelect(event.target.value, ui.category.value);
      updateModeLabel(event.target.value);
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
  fillCategorySelect(type, transaction?.category_id);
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
  await loadMonth();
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
  await loadMonth();
}
