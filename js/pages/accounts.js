import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import {
  ACCOUNT_TYPES,
  typeInfo,
  accountName,
  sortAccounts,
  isCard,
  isSavings,
  listAccounts,
  listAccountMonthly,
  createAccount,
  updateAccount,
  removeAccount,
  balancesAt,
  entryCounts,
  summarize,
} from '../services/accounts.js?v=__ASSET_VERSION__';
import { CATEGORY_COLORS } from '../services/categories.js?v=__ASSET_VERSION__';
import { getSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listRules } from '../services/recurring.js?v=__ASSET_VERSION__';
import { listCardEntries, summarizeCards } from '../services/cards.js?v=__ASSET_VERSION__';
import { readSnapshot } from '../utils/snapshot.js?v=__ASSET_VERSION__';
import { openCardSheet, openCardId } from '../ui/card-sheet.js?v=__ASSET_VERSION__';
import { openPayBill } from '../ui/pay-bill.js?v=__ASSET_VERSION__';
import { billLine, billState, shortDate } from '../ui/card-view.js?v=__ASSET_VERSION__';
import { bestCard, cardsTotal } from '../utils/cards.js?v=__ASSET_VERSION__';
import { accountBadge, accountIcon } from '../ui/account-icons.js?v=__ASSET_VERSION__';
import { openStartingBalances } from '../ui/starting-balances.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import {
  formatPaise,
  formatCount,
  formatMonth,
  currentMonthKey,
  todayISO,
  paiseToInput,
  parseRupeesToPaise,
  parseSignedRupeesToPaise,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { t, tp, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

// i18n: English keys, translated where shown
const GROUPS = [
  { key: 'everyday', title: 'Cash, bank and wallets', test: (a) => !a.archived && !isCard(a) && !isSavings(a) },
  { key: 'savings', title: 'Savings & investments', test: (a) => !a.archived && isSavings(a) },
  { key: 'cards', title: 'Credit cards', test: (a) => !a.archived && isCard(a) },
  { key: 'archived', title: 'Archived', test: (a) => a.archived },
];

// i18n: English keys, translated where shown
const NAME_HINTS = {
  cash: 'Cash in hand',
  bank: 'SBI savings, HDFC salary…',
  wallet: 'Paytm, Amazon Pay…',
  savings: 'Fixed deposit, PPF, mutual funds…',
  credit_card: 'HDFC Millennia, SBI SimplyCLICK…',
};

// Database errors, as they apply to accounts.
const accountErrors = () => ({
  42501: t('You don’t have permission to do that. Check the account and try again.'),
  23503: t('That account still has entries. Move them to another account first.'),
  23505: t('You already have an account with that name.'),
  P0002: t('That account no longer exists. Reload the page.'),
  22023: t('Pick a different account to move the entries to.'),
});

const state = {
  accounts: [],
  monthly: [],
  settings: null,
  rules: [], // recurring rules, to say which use an account
  entries: null, // card entries since the statement before last: { from, txns }
  cards: new Map(), // card bill summaries by account id
  editing: null, // account being edited, or null when adding
  removing: null,
  loaded: false,
};

const ui = {
  account: $('#account'),
  addButton: $('#add-account'),
  lists: $('#account-lists'),
  total: $('#acct-total'),
  available: $('#acct-available'),
  savings: $('#acct-savings'),
  savingsItem: $('#acct-savings-item'),
  dues: $('#acct-dues'),
  duesItem: $('#acct-dues-item'),
  openingText: $('#acct-opening-text'),
  editOpening: $('#acct-edit-opening'),
  dialog: $('#account-dialog'),
  form: $('#account-form'),
  dialogTitle: $('#account-dialog-title'),
  typeOptions: $('#account-type-options'),
  nameInput: $('#account-name'),
  openingLabel: $('#account-opening-label'),
  openingInput: $('#account-opening'),
  openingHint: $('#account-opening-hint'),
  limitField: $('#limit-field'),
  limitInput: $('#account-limit'),
  billField: $('#card-bill-field'),
  statementDay: $('#card-statement-day'),
  dueDay: $('#card-due-day'),
  minInput: $('#card-min'),
  interestInput: $('#card-interest'),
  swatches: $('#account-swatches'),
  error: $('#account-error'),
  save: $('#save-account'),
  deleteButton: $('#account-delete'),
  archiveButton: $('#account-archive'),
  entriesWrap: $('#account-entries-wrap'),
  entriesLink: $('#account-entries'),
  moveMoney: $('#move-money'),
  removeDialog: $('#remove-dialog'),
  removeForm: $('#remove-form'),
  removeMessage: $('#remove-message'),
  moveField: $('#remove-move-field'),
  moveTo: $('#remove-move-to'),
  removeError: $('#remove-error'),
  confirmRemove: $('#confirm-remove'),
};

const session = await requireAuth();
if (session) start(session);

// ---------------------------------------------------------------------------
// Setup + data
// ---------------------------------------------------------------------------

async function start(session) {
  document.body.dataset.auth = 'ready';
  state.userId = session.user.id;
  mountAccountMenu(ui.account, session.user);

  buildTypeOptions();
  buildSwatches();
  buildDayOptions();
  wireDialog(ui.dialog);
  wireDialog(ui.removeDialog);
  ui.addButton.addEventListener('click', () => openAccountDialog(null));
  ui.form.addEventListener('submit', onSaveAccount);
  ui.form.addEventListener('change', (event) => {
    if (event.target.name === 'type') onTypeChange(event.target.value);
  });
  ui.deleteButton.addEventListener('click', () => {
    const account = state.editing;
    ui.dialog.close();
    openRemoveDialog(account);
  });
  ui.archiveButton.addEventListener('click', onToggleArchive);
  ui.removeForm.addEventListener('submit', onConfirmRemove);
  ui.editOpening.addEventListener('click', () =>
    openStartingBalances({
      accounts: state.accounts,
      startMonth: state.settings?.start_month,
      onSaved: ({ startMonth, accounts }) => {
        state.settings = { ...(state.settings || {}), start_month: startMonth };
        state.accounts = accounts;
        render();
        showToast(t('Starting balances saved'));
      },
    }),
  );

  onLanguageChange(() => {
    buildTypeOptions();
    buildSwatches();
    buildDayOptions();
    state.accounts = sortAccounts(state.accounts);
    render();
  });
  onPrefsChange(() => render());

  await load();
}

async function load() {
  ui.lists.setAttribute('aria-busy', 'true');
  try {
    // Card entries at the same time when this device knows there are cards.
    const knownCards = (readSnapshot(state.userId, 'home')?.accounts || []).some((a) => isCard(a) && !a.archived);
    const early = knownCards ? listCardEntries(null).catch(() => null) : null;
    [state.accounts, state.monthly, state.settings, state.rules] = await Promise.all([
      listAccounts(),
      listAccountMonthly(),
      getSettings(),
      listRules().catch(() => []),
    ]);
    await loadCardEntries(early);
    state.loaded = true;
    render();
  } catch (error) {
    console.error(error);
    ui.lists.replaceChildren(
      el('div', { className: 'empty is-error', role: 'alert' },
        el('p', { className: 'empty-title', text: t('Couldn’t load your accounts.') }),
        el('p', { text: friendlyDbError(error) }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
      ),
    );
  } finally {
    ui.lists.setAttribute('aria-busy', 'false');
  }
}

const startMonth = () => state.settings?.start_month || null;

// Entries the card bills need, once there's a card. A failure only hides
// the bills: the rest of the page still works.
async function loadCardEntries(early = null) {
  if (!state.accounts.some((a) => isCard(a) && !a.archived)) return;
  try {
    state.entries = (early && await early) || await listCardEntries(null);
  } catch (error) {
    console.error(error);
    state.entries = null;
  }
}

function balances() {
  return balancesAt(currentMonthKey(), state.accounts, state.monthly, startMonth());
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function render() {
  if (!state.loaded) return;
  const current = balances();
  state.cards = summarizeCards({
    accounts: state.accounts,
    monthly: state.monthly,
    startMonth: startMonth(),
    entries: state.entries,
    rules: state.rules,
  });
  renderTotals(current);
  // A transfer needs two open accounts.
  ui.moveMoney.hidden = state.accounts.filter((a) => !a.archived).length < 2;
  const counts = entryCounts(state.monthly);
  const groups = GROUPS
    .map((group) => ({ ...group, items: state.accounts.filter(group.test) }))
    .filter((group) => group.items.length);
  ui.lists.replaceChildren(...groups.map((group) => renderGroup(group, current, counts)));
  // Keep an open card sheet in step with what changed.
  const open = openCardId();
  const card = open && state.accounts.find((a) => a.id === open);
  if (card && state.cards.has(card.id)) showCard(card);
}

function showCard(card) {
  openCardSheet({
    card,
    summary: state.cards.get(card.id),
    accounts: state.accounts,
    onEdit: ({ focus } = {}) => openAccountDialog(card, { focus }),
    onPay: () => payBill(card),
  });
}

// Pay a card's bill, then show the card again with the payment counted.
function payBill(card) {
  openPayBill({
    card,
    summary: state.cards.get(card.id),
    accounts: state.accounts,
    rules: state.rules,
    txns: state.entries?.txns || [],
    onPaid: async ({ amount }) => {
      try {
        state.monthly = await listAccountMonthly();
        await loadCardEntries();
      } catch (error) {
        console.error(error);
      }
      render();
      // render() also refreshes the card sheet underneath.
      showToast(t('{amount} paid towards {name}', { amount: formatPaise(amount), name: accountName(card) }));
    },
  });
}

function renderTotals(current) {
  const totals = summarize(state.accounts, current);
  const hasSavings = state.accounts.some((a) => isSavings(a));
  const hasCards = state.accounts.some((a) => isCard(a));
  ui.total.textContent = formatPaise(totals.total);
  ui.total.classList.toggle('is-negative', totals.total < 0);
  ui.available.textContent = formatPaise(totals.available);
  ui.available.classList.toggle('is-negative', totals.available < 0);
  ui.savingsItem.hidden = !hasSavings;
  ui.savings.textContent = formatPaise(totals.savings);
  ui.duesItem.hidden = !hasCards;
  ui.dues.textContent = formatPaise(Math.max(totals.cardDues, 0));
  ui.dues.classList.toggle('is-zero', totals.cardDues <= 0);

  const start = startMonth();
  if (start) {
    ui.openingText.textContent = t('Balances count from {month}, starting from what each account held then.', {
      month: formatMonth(start.slice(0, 7)),
    });
    ui.editOpening.textContent = t('Change starting balances');
  } else {
    ui.openingText.textContent = t('Add what each account held when you started, so these match your bank and cash.');
    ui.editOpening.textContent = t('Set starting balances');
  }
}

function renderGroup(group, current, counts) {
  const headingId = `group-${group.key}`;
  return el('section', { className: `acct-group acct-group-${group.key}`, 'aria-labelledby': headingId },
    el('h2', { className: 'cat-group-title', id: headingId, text: t(group.title) }),
    group.key === 'cards' ? cardsOverview(group.items) : null,
    group.key === 'archived'
      ? el('p', { className: 'acct-group-note', text: t('Hidden when you add entries. Their balances still count in your totals.') })
      : null,
    el('ul', { className: 'acct-list' },
      group.items.map((account) => el('li', {}, renderRow(account, current.get(account.id) || 0, counts.get(account.id) || 0))),
    ),
  );
}

// Two or more cards: what's owed and to pay across them, the limit used,
// and which card to spend on today.
function cardsOverview(cards) {
  const items = cards.map((card) => ({ card, summary: state.cards.get(card.id) })).filter((x) => x.summary);
  if (items.length < 2) return null;
  const total = cardsTotal(items.map((x) => x.summary));
  const best = bestCard(items, todayISO());
  const item = (term, value, sub = null) =>
    el('div', { className: 'card-fact' }, el('dt', { text: term }), el('dd', { text: value }), sub ? el('dd', { className: 'cards-sub', text: sub }) : null);
  return el('div', { className: 'cards-overview' },
    el('dl', { className: 'card-facts cards-totals' },
      item(t('Owed on cards'), formatPaise(total.owed)),
      item(t('Bills to pay'), formatPaise(total.toPay), total.nextDue ? t('First due {date}', { date: shortDate(total.nextDue) }) : t('None due')),
      total.limit
        ? item(t('Limit used'), `${Math.round(total.share * 100)}%`, t('of {amount}', { amount: formatPaise(total.limit) }))
        : null,
    ),
    best
      ? el('p', { className: 'card-best' },
          el('strong', { text: t('Best card to use today: {name}.', { name: accountName(best.card) }) }),
          ' ',
          t('Spend on it and you have until {date} ({days} days) to pay without interest.', { date: shortDate(best.until), days: best.days }),
        )
      : null,
  );
}

function entriesText(count) {
  if (!count) return t('No entries yet');
  return tp(count, '{count} entry', '{count} entries', { count: formatCount(count) });
}

// "Wallet · 12 entries", or just "12 entries" when the name already says
// what kind of account it is.
function metaText(account, name, count) {
  const kind = t(typeInfo(account.type).label);
  return name.toLocaleLowerCase() === kind.toLocaleLowerCase() ? entriesText(count) : `${kind} · ${entriesText(count)}`;
}

function renderRow(account, balance, count) {
  const card = isCard(account);
  const name = accountName(account);
  const owed = card ? -balance : 0;

  const amount = card
    ? el('span', { className: `acct-balance${owed > 0 ? ' is-owed' : ''}` },
        formatPaise(Math.abs(balance)),
        el('span', { className: 'acct-balance-sub', text: owed > 0 ? t('owed') : owed < 0 ? t('in credit') : t('nothing owed') }),
      )
    : el('span', { className: `acct-balance${balance < 0 ? ' is-negative' : ''}`, text: formatPaise(balance) });

  // How much of the limit is used, for cards with a limit.
  let limitBar = null;
  if (card && account.credit_limit_paise) {
    const limit = Number(account.credit_limit_paise);
    const used = Math.max(0, Math.min(owed / limit, 1));
    const fill = el('span', { className: `acct-limit-fill${used >= 0.8 ? ' is-warn' : used > 0.3 ? ' is-high' : ''}` });
    fill.style.setProperty('--used', `${(used * 100).toFixed(1)}%`);
    limitBar = el('span', { className: 'acct-limit' },
      el('span', { className: 'acct-limit-track', 'aria-hidden': 'true' }, fill),
      el('span', {
        className: 'acct-limit-text',
        text: t('{used} of {limit} limit used', { used: formatPaise(Math.max(owed, 0)), limit: formatPaise(limit) }),
      }),
    );
  }

  // The bill, for open cards (the sheet has the rest).
  const summary = card ? state.cards.get(account.id) : null;
  let bill = null;
  if (summary) {
    const { tone } = billState(summary.cycle);
    bill = el('span', { className: `acct-bill is-${summary.cycle ? tone : 'setup'}`, text: billLine(summary) });
  }

  const label = summary
    ? t('{name}, {type}: {amount} owed. {bill}. Open', {
        name, type: t(typeInfo(account.type).label), amount: formatPaise(Math.max(owed, 0)), bill: billLine(summary),
      })
    : card
      ? t('{name}, {type}: {amount} owed. Edit', { name, type: t(typeInfo(account.type).label), amount: formatPaise(Math.max(owed, 0)) })
      : t('{name}, {type}: balance {amount}. Edit', { name, type: t(typeInfo(account.type).label), amount: formatPaise(balance) });

  const open = summary ? () => showCard(account) : () => openAccountDialog(account);
  return el('button', { type: 'button', className: 'acct-row', 'aria-label': label, onclick: open },
    accountBadge(account),
    el('span', { className: 'acct-main' },
      el('span', { className: 'acct-name', text: name }),
      el('span', { className: 'acct-meta', text: metaText(account, name, count) }),
      bill,
      limitBar,
    ),
    amount,
  );
}

// ---------------------------------------------------------------------------
// Add / edit dialog
// ---------------------------------------------------------------------------

function wireDialog(dialog) {
  dialog.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function buildTypeOptions() {
  const checked = ui.typeOptions.querySelector('input:checked')?.value || 'bank';
  ui.typeOptions.replaceChildren(
    ...ACCOUNT_TYPES.map(({ type, label }) =>
      el('label', { className: 'acct-type' },
        el('input', { type: 'radio', name: 'type', value: type, checked: type === checked }),
        el('span', { className: 'acct-type-icon' }, accountIcon(type, 20)),
        el('span', { className: 'acct-type-name', text: t(label) }),
      ),
    ),
  );
}

function buildSwatches() {
  const checked = ui.swatches.querySelector('input:checked')?.value;
  ui.swatches.replaceChildren(
    ...CATEGORY_COLORS.map(({ value, name }) => {
      const chip = el('span', { className: 'swatch-chip', 'aria-hidden': 'true' });
      chip.style.setProperty('--swatch', value);
      return el('label', { className: 'swatch', title: t(name) },
        el('input', { type: 'radio', name: 'color', value, 'aria-label': t(name), checked: value === checked }),
        chip,
      );
    }),
  );
}

const selectedType = () => ui.form.elements.namedItem('type').value || 'bank';

function setColor(value) {
  const input = [...ui.swatches.querySelectorAll('input')].find((i) => i.value.toLowerCase() === String(value).toLowerCase());
  if (input) input.checked = true;
}

// Labels and hints that depend on the kind of account.
function onTypeChange(type, { keepColor = false } = {}) {
  const card = type === 'credit_card';
  ui.limitField.hidden = !card;
  ui.billField.hidden = !card;
  ui.nameInput.placeholder = t(NAME_HINTS[type]);
  ui.openingLabel.textContent = card ? t('Amount owed at the start') : t('Starting balance');
  const start = startMonth();
  const month = start ? formatMonth(start.slice(0, 7)) : null;
  ui.openingHint.textContent = card
    ? month
      ? t('What you owed on this card on 1 {month}. Leave empty if nothing.', { month })
      : t('What you owe on this card now. Leave empty if nothing.')
    : month
      ? t('What it held on 1 {month}, when your tracking starts. Opened later? Use 0 and add a transfer.', { month })
      : t('What it holds now. Put a minus sign in front if it’s overdrawn.');
  if (!keepColor && !state.editing) setColor(typeInfo(type).color);
}

function buildDayOptions() {
  for (const select of [ui.statementDay, ui.dueDay]) {
    const value = select.value;
    select.replaceChildren(
      el('option', { value: '', text: t('Not set') }),
      ...Array.from({ length: 31 }, (_, i) => el('option', { value: String(i + 1), text: String(i + 1) })),
    );
    select.value = value;
  }
}

// "5", "3.75%" → number; '' → null; anything else → NaN.
function parsePercent(raw) {
  const text = raw.trim().replace(/%$/, '').trim();
  if (text === '') return null;
  return /^\d{1,3}(\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
}

const percentText = (value) => (value === null || value === undefined ? '' : String(Number(value)));

function openAccountDialog(account, { focus } = {}) {
  state.editing = account;
  ui.form.reset();
  setFormError(ui.error, '');
  setBusy(ui.save, false);

  const type = account?.type || 'bank';
  ui.form.querySelector(`input[name="type"][value="${type}"]`).checked = true;
  ui.dialogTitle.textContent = account ? t('Edit account') : t('Add account');
  ui.save.textContent = account ? t('Save changes') : t('Add account');
  ui.deleteButton.hidden = !account;
  ui.archiveButton.hidden = !account;
  if (account) ui.archiveButton.textContent = account.archived ? t('Unarchive') : t('Archive');
  ui.entriesWrap.hidden = !account;
  if (account) ui.entriesLink.href = `index.html?account=${encodeURIComponent(account.id)}`;

  onTypeChange(type, { keepColor: Boolean(account) });
  if (account) {
    ui.nameInput.value = account.name;
    const stored = Number(account.opening_balance_paise || 0);
    ui.openingInput.value = stored ? paiseToInput(isCard(account) ? -stored : stored) : '';
    ui.limitInput.value = account.credit_limit_paise ? paiseToInput(Number(account.credit_limit_paise)) : '';
    ui.statementDay.value = account.statement_day ? String(account.statement_day) : '';
    ui.dueDay.value = account.due_day ? String(account.due_day) : '';
    ui.minInput.value = percentText(account.min_due_percent);
    ui.interestInput.value = percentText(account.interest_percent);
    setColor(account.color);
  } else {
    setColor(typeInfo(type).color);
  }

  ui.dialog.showModal();
  if (focus === 'statement' && !ui.billField.hidden) {
    ui.statementDay.focus();
    ui.billField.scrollIntoView({ block: 'nearest' });
  } else {
    ui.nameInput.focus();
  }
}

async function onSaveAccount(event) {
  event.preventDefault();
  setFormError(ui.error, '');

  const type = selectedType();
  const card = type === 'credit_card';
  const name = ui.nameInput.value.trim().replace(/\s+/g, ' ');
  const color = ui.form.elements.namedItem('color').value;
  const openingRaw = ui.openingInput.value.trim();
  const opening = openingRaw === '' ? 0 : parseSignedRupeesToPaise(openingRaw);
  const limitRaw = ui.limitInput.value.trim();
  const limit = card && limitRaw !== '' ? parseRupeesToPaise(limitRaw) : null;
  const statementDay = card && ui.statementDay.value ? Number(ui.statementDay.value) : null;
  const dueDay = card && ui.dueDay.value ? Number(ui.dueDay.value) : null;
  const minPercent = card ? parsePercent(ui.minInput.value) : null;
  const interest = card ? parsePercent(ui.interestInput.value) : null;

  if (!name) {
    setFormError(ui.error, t('Give the account a name.'));
    ui.nameInput.focus();
    return;
  }
  const editing = state.editing;
  const taken = state.accounts.some(
    (a) => a.id !== editing?.id && [a.name, accountName(a)].some((n) => n.toLocaleLowerCase() === name.toLocaleLowerCase()),
  );
  if (taken) {
    setFormError(ui.error, t('You already have an account called “{name}”. Pick another name.', { name }));
    ui.nameInput.focus();
    return;
  }
  if (opening === null) {
    setFormError(ui.error, t('Enter an amount like 25000 or -5,000.50, or leave it empty for ₹0.'));
    ui.openingInput.focus();
    return;
  }
  if (card && limitRaw !== '' && limit === null) {
    setFormError(ui.error, t('Enter the credit limit as an amount like 1,00,000, or leave it empty.'));
    ui.limitInput.focus();
    return;
  }
  if (card && (statementDay === null) !== (dueDay === null)) {
    setFormError(ui.error, t('Pick both the statement day and the due day, or neither.'));
    (statementDay === null ? ui.statementDay : ui.dueDay).focus();
    return;
  }
  if (card && (Number.isNaN(minPercent) || (minPercent !== null && (minPercent <= 0 || minPercent > 100)))) {
    setFormError(ui.error, t('Enter the minimum due as a percent like 5, or leave it empty.'));
    ui.minInput.focus();
    return;
  }
  if (card && (Number.isNaN(interest) || (interest !== null && interest > 10))) {
    setFormError(ui.error, t('Enter the interest a month as a percent like 3.5 (up to 10), or leave it empty.'));
    ui.interestInput.focus();
    return;
  }
  if (!color) {
    setFormError(ui.error, t('Pick a colour.'));
    return;
  }

  const input = {
    name,
    type,
    color,
    opening_balance_paise: card ? -opening : opening,
    credit_limit_paise: card ? limit : null,
    statement_day: statementDay,
    due_day: dueDay,
    min_due_percent: minPercent,
    interest_percent: interest,
  };

  setBusy(ui.save, true, editing ? t('Saving…') : t('Adding…'));
  try {
    if (editing) {
      const saved = await updateAccount(editing.id, input);
      state.accounts = sortAccounts(state.accounts.map((a) => (a.id === saved.id ? saved : a)));
    } else {
      const saved = await createAccount(input);
      state.accounts = sortAccounts([...state.accounts, saved]);
    }
  } catch (error) {
    console.error(error);
    setBusy(ui.save, false);
    setFormError(ui.error, friendlyDbError(error, accountErrors()));
    return;
  }
  ui.dialog.close();
  if (card && !state.entries) await loadCardEntries();
  render();
  showToast(editing ? t('Changes saved') : t('Account added'));
}

async function onToggleArchive() {
  const account = state.editing;
  if (!account) return;
  const archived = !account.archived;
  if (archived && state.accounts.filter((a) => !a.archived).length <= 1) {
    setFormError(ui.error, t('Keep at least one account open.'));
    return;
  }
  setBusy(ui.archiveButton, true, t('Saving…'));
  try {
    const saved = await updateAccount(account.id, { archived });
    state.accounts = sortAccounts(state.accounts.map((a) => (a.id === saved.id ? saved : a)));
  } catch (error) {
    console.error(error);
    setBusy(ui.archiveButton, false);
    setFormError(ui.error, friendlyDbError(error, accountErrors()));
    return;
  }
  setBusy(ui.archiveButton, false);
  ui.dialog.close();
  render();
  showToast(archived ? t('Account archived') : t('Account back in use'));
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

function openRemoveDialog(account) {
  state.removing = account;
  setFormError(ui.removeError, '');
  setBusy(ui.confirmRemove, false);
  const name = accountName(account);
  const count = entryCounts(state.monthly).get(account.id) || 0;
  const others = state.accounts.filter((a) => a.id !== account.id);
  // Recurring payments from or to it move with its entries.
  const rules = state.rules.filter((r) => r.account_id === account.id || r.to_account_id === account.id).length;
  const rulesText = tp(rules, '{count} recurring payment', '{count} recurring payments', { count: formatCount(rules) });

  if (!others.length) {
    ui.removeMessage.textContent = t('“{name}” is your only account. Add another one before deleting it.', { name });
    ui.moveField.hidden = true;
    ui.confirmRemove.disabled = true;
  } else if (count || rules) {
    ui.removeMessage.textContent = count
      ? t('“{name}” has {entries}. They’ll move to the account you pick, then “{name}” is deleted. Transfers between the two are removed.', {
        name,
        entries: entriesText(count),
      }) + (rules ? ` ${t('Its {rules} move too.', { rules: rulesText })}` : '')
      : t('“{name}” is used by {rules}. They’ll move to the account you pick, then “{name}” is deleted.', { name, rules: rulesText });
    ui.moveTo.replaceChildren(...others.map((a) => el('option', { value: a.id, text: accountName(a) })));
    ui.moveField.hidden = false;
    ui.confirmRemove.disabled = false;
  } else {
    ui.removeMessage.textContent = t('Delete “{name}”? This can’t be undone.', { name });
    ui.moveField.hidden = true;
    ui.confirmRemove.disabled = false;
  }
  ui.removeDialog.showModal();
}

async function onConfirmRemove(event) {
  event.preventDefault();
  const account = state.removing;
  if (!account) return;
  const moveTo = ui.moveField.hidden ? null : ui.moveTo.value;
  setBusy(ui.confirmRemove, true, t('Deleting…'));
  try {
    await removeAccount(account.id, moveTo);
    [state.accounts, state.monthly, state.rules] = await Promise.all([listAccounts(), listAccountMonthly(), listRules().catch(() => [])]);
  } catch (error) {
    console.error(error);
    setBusy(ui.confirmRemove, false);
    setFormError(ui.removeError, friendlyDbError(error, accountErrors()));
    return;
  }
  ui.removeDialog.close();
  render();
  showToast(t('Account deleted'));
}
