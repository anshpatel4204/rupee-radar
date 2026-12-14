import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { listAccounts, accountName } from '../services/accounts.js?v=__ASSET_VERSION__';
import { listCategories, sortCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { getProfile } from '../services/profile.js?v=__ASSET_VERSION__';
import { listRules, postDueRecurring } from '../services/recurring.js?v=__ASSET_VERSION__';
import { openRuleDialog } from '../ui/recurring-dialog.js?v=__ASSET_VERSION__';
import { renderDueList } from '../ui/due-list.js?v=__ASSET_VERSION__';
import { REPEAT_ICON, TRANSFER_ICON } from '../ui/account-icons.js?v=__ASSET_VERSION__';
import { el, $, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, formatDate, formatCount, todayISO } from '../utils/format.js?v=__ASSET_VERSION__';
import { scheduleText, isEnded, monthlyAmount } from '../utils/recurring.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { t, categoryName, compareText, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';


// i18n: English keys, translated where shown
const GROUPS = [
  { key: 'expense', title: 'Money out', test: (r) => r.type === 'expense' && !r.paused && !isEnded(r) },
  { key: 'income', title: 'Money in', test: (r) => r.type === 'income' && !r.paused && !isEnded(r) },
  { key: 'transfer', title: 'Transfers', test: (r) => r.type === 'transfer' && !r.paused && !isEnded(r) },
  { key: 'paused', title: 'Paused', test: (r) => r.paused && !isEnded(r) },
  { key: 'ended', title: 'Ended', test: (r) => isEnded(r) },
];

// Ideas to start from when there are none yet.
// i18n: English keys, translated where shown
const STARTERS = [
  { name: 'Rent', type: 'expense', category: 'Rent' },
  { name: 'Salary', type: 'income', category: 'Salary' },
  { name: 'Subscription', type: 'expense', category: 'Subscriptions' },
  { name: 'SIP', type: 'transfer' },
];

const state = {
  rules: [],
  accounts: [],
  categories: [],
  profile: null,
  loaded: false,
};

const ui = {
  account: $('#account'),
  addButton: $('#add-rule'),
  lists: $('#rule-lists'),
  hero: $('#rec-hero'),
  monthIn: $('#rec-in'),
  monthOut: $('#rec-out'),
  moved: $('#rec-moved'),
  movedItem: $('#rec-moved-item'),
  next: $('#rec-next'),
  dueSlot: $('#rec-due-slot'),
};

const session = await requireAuth();
if (session) start(session);

async function start(session) {
  document.body.dataset.auth = 'ready';
  mountAccountMenu(ui.account, session.user);
  ui.addButton.addEventListener('click', () => openDialog(null));
  onLanguageChange(() => {
    state.categories = sortCategories(state.categories);
    render();
  });
  onPrefsChange(() => render());
  await load();
}

async function load() {
  ui.lists.setAttribute('aria-busy', 'true');
  try {
    // Catch up first: automatic rules add what's due before we list them.
    await postDueRecurring().catch((error) => console.error(error));
    const [rules, accounts, categories, profile] = await Promise.all([
      listRules(),
      listAccounts(),
      listCategories(),
      getProfile().catch(() => null),
    ]);
    Object.assign(state, { rules, accounts, categories: sortCategories(categories), profile, loaded: true });
    render();
  } catch (error) {
    console.error(error);
    ui.lists.replaceChildren(
      el('div', { className: 'empty is-error', role: 'alert' },
        el('p', { className: 'empty-title', text: t('Couldn’t load your recurring payments.') }),
        el('p', { text: friendlyDbError(error) }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
      ),
    );
  } finally {
    ui.lists.setAttribute('aria-busy', 'false');
  }
}

async function reload() {
  try {
    state.rules = await listRules();
    render();
  } catch (error) {
    console.error(error);
    showToast(friendlyDbError(error));
  }
}

function openDialog(rule, prefill = {}) {
  openRuleDialog({
    rule,
    prefill,
    accounts: state.accounts,
    categories: state.categories,
    profile: state.profile,
    onSaved: async (saved, info = {}) => {
      if (info.paused) showToast(t('“{name}” paused', { name: saved.name }));
      else if (info.resumed) showToast(t('“{name}” resumed', { name: saved.name }));
      else showToast(info.created ? t('“{name}” added', { name: saved.name }) : t('Changes saved'));
      // A new automatic rule may be due already.
      if (saved.auto_add) await postDueRecurring().catch((error) => console.error(error));
      reload();
    },
    onDeleted: () => {
      showToast(t('Recurring payment deleted'));
      reload();
    },
  });
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function render() {
  if (!state.loaded) return;
  renderHero();
  renderDueList(ui.dueSlot, {
    rules: state.rules,
    accounts: state.accounts,
    categories: state.categories,
    onToast: showToast,
    onHandled: reload,
  });
  if (!state.rules.length) {
    ui.lists.replaceChildren(renderEmpty());
    return;
  }
  const groups = GROUPS
    .map((g) => ({ ...g, items: state.rules.filter(g.test) }))
    .filter((g) => g.items.length);
  ui.lists.replaceChildren(...groups.map(renderGroup));
}

// What the active rules come to in a month, and what's next.
function renderHero() {
  const active = state.rules.filter((r) => !r.paused && !isEnded(r));
  ui.hero.hidden = !active.length;
  if (!active.length) return;
  const sum = (type) => active.filter((r) => r.type === type).reduce((total, r) => total + monthlyAmount(r), 0);
  ui.monthIn.textContent = formatPaise(sum('income'));
  ui.monthOut.textContent = formatPaise(sum('expense'));
  const moved = sum('transfer');
  ui.movedItem.hidden = !moved;
  ui.moved.textContent = formatPaise(moved);
  const soonest = [...active].sort((a, b) => a.next_due.localeCompare(b.next_due))[0];
  ui.next.textContent = t('Next: {name}, {amount} on {date}', {
    name: soonest.name,
    amount: formatPaise(soonest.amount_paise),
    date: formatDate(soonest.next_due, { sameYearShort: true }),
  });
}

function renderEmpty() {
  const byName = (name, type) => state.categories.find((c) => c.user_id === null && c.name === name && c.type === type);
  const starter = (s) => {
    const prefill = { name: t(s.name), type: s.type };
    if (s.category) prefill.category_id = byName(s.category, s.type)?.id;
    if (s.type === 'transfer') {
      const open = state.accounts.filter((a) => !a.archived);
      const from = open.find((a) => a.type === 'bank') || open[0];
      const to = open.find((a) => a.type === 'savings') || open.find((a) => a.id !== from?.id);
      Object.assign(prefill, { account_id: from?.id, to_account_id: to?.id });
    }
    return el('button', { type: 'button', className: 'chip-btn', text: t(s.name), onclick: () => openDialog(null, prefill) });
  };
  return el('div', { className: 'empty rec-empty' },
    el('p', { className: 'empty-title', text: t('Nothing recurring yet') }),
    el('p', { text: t('Add the payments and income that come back every week, month or year. Start with one of these, or add your own.') }),
    el('div', { className: 'chip-row' }, STARTERS.map(starter)),
    el('button', { type: 'button', className: 'btn btn-primary', text: t('Add recurring'), onclick: () => openDialog(null) }),
  );
}

function renderGroup(group) {
  const headingId = `rules-${group.key}`;
  const items = [...group.items].sort((a, b) => a.next_due.localeCompare(b.next_due) || compareText(a.name, b.name));
  return el('section', { className: `acct-group rule-group rule-group-${group.key}`, 'aria-labelledby': headingId },
    el('h2', { className: 'cat-group-title', id: headingId },
      t(group.title), ' ', el('span', { className: 'cat-group-count', text: formatCount(items.length) }),
    ),
    el('ul', { className: 'acct-list' }, items.map((rule) => el('li', {}, renderRow(rule)))),
  );
}

function ruleIcon(rule) {
  if (rule.type === 'transfer') {
    const icon = el('span', { className: 'rule-icon is-transfer', 'aria-hidden': 'true' });
    icon.innerHTML = TRANSFER_ICON;
    return icon;
  }
  const category = state.categories.find((c) => c.id === rule.category_id);
  const icon = el('span', { className: 'rule-icon', 'aria-hidden': 'true' });
  icon.innerHTML = REPEAT_ICON;
  if (category && /^#[0-9a-f]{6}$/i.test(category.color)) icon.style.setProperty('--dot', category.color);
  return icon;
}

// "Bank account" or "Bank account → Cash"; then "Ask first" / "Automatic"
function metaParts(rule) {
  const account = (id) => accountName(state.accounts.find((a) => a.id === id)) || '—';
  const category = state.categories.find((c) => c.id === rule.category_id);
  const where = rule.type === 'transfer'
    ? `${account(rule.account_id)} → ${account(rule.to_account_id)}`
    : [category ? categoryName(category) : null, account(rule.account_id)].filter(Boolean).join(', ');
  return { schedule: scheduleText(rule), where, how: rule.auto_add ? t('Automatic') : t('Ask first') };
}

function statusText(rule) {
  if (isEnded(rule)) return t('Ended');
  if (rule.paused) return t('Paused');
  const today = todayISO();
  if (rule.next_due <= today && !rule.auto_add) return rule.next_due === today ? t('Due today') : t('Due since {date}', { date: formatDate(rule.next_due, { sameYearShort: true, weekday: false }) });
  return t('Next on {date}', { date: formatDate(rule.next_due, { sameYearShort: true }) });
}

function renderRow(rule) {
  const { schedule, where, how } = metaParts(rule);
  const status = statusText(rule);
  const sign = rule.type === 'income' ? '+' : rule.type === 'expense' ? '−' : '';
  const amount = `${sign}${formatPaise(rule.amount_paise)}`;
  const due = !rule.paused && !isEnded(rule) && !rule.auto_add && rule.next_due <= todayISO();
  const label = [rule.name, rule.amount_varies ? t('about {amount}', { amount }) : amount, schedule, where, how, status].join(', ');

  return el('button', {
    type: 'button',
    className: `acct-row rule-row${rule.paused || isEnded(rule) ? ' is-inactive' : ''}`,
    'aria-label': t('{details}. Edit', { details: label }),
    onclick: () => openDialog(rule),
  },
    ruleIcon(rule),
    el('span', { className: 'acct-main' },
      el('span', { className: 'acct-name', text: rule.name }),
      el('span', { className: 'rule-schedule-text', text: schedule }),
      el('span', { className: 'acct-meta' },
        el('span', { text: where }),
        el('span', { className: `rule-how${rule.auto_add ? ' is-auto' : ''}`, text: how }),
      ),
    ),
    el('span', { className: `rule-side` },
      el('span', { className: `rule-amount is-${rule.type}` },
        rule.amount_varies ? el('span', { className: 'rule-about', text: t('about') }) : null,
        amount,
      ),
      el('span', { className: `rule-status${due ? ' is-due' : ''}`, text: status }),
    ),
  );
}
