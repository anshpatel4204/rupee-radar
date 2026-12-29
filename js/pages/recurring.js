import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { listAccounts, listAccountMonthly, accountName, isCard } from '../services/accounts.js?v=__ASSET_VERSION__';
import { getSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listCardEntries, summarizeCards } from '../services/cards.js?v=__ASSET_VERSION__';
import { billSuggestion } from '../ui/card-view.js?v=__ASSET_VERSION__';
import { listCategories, sortCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { getProfile } from '../services/profile.js?v=__ASSET_VERSION__';
import { listRules, postDueRecurring } from '../services/recurring.js?v=__ASSET_VERSION__';
import { openRuleDialog } from '../ui/recurring-dialog.js?v=__ASSET_VERSION__';
import { renderDueList } from '../ui/due-list.js?v=__ASSET_VERSION__';
import { REPEAT_ICON, TRANSFER_ICON } from '../ui/account-icons.js?v=__ASSET_VERSION__';
import { el, $, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, formatDate, formatCount, todayISO, shiftDay, dateLocale } from '../utils/format.js?v=__ASSET_VERSION__';
import {
  scheduleText,
  isEnded,
  monthlyAmount,
  plannedEntries,
  isPlan,
  isPaidOff,
  nextAmount,
  planOutlook,
  planSummary,
} from '../utils/recurring.js?v=__ASSET_VERSION__';
import { openExtraDialog } from '../ui/extra-dialog.js?v=__ASSET_VERSION__';
import { budgetNote } from '../ui/budget-alerts.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { t, tp, categoryName, compareText, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';


// i18n: English keys, translated where shown
const GROUPS = [
  { key: 'expense', title: 'Money out', test: (r) => r.type === 'expense' && !r.paused && !isEnded(r) },
  { key: 'income', title: 'Money in', test: (r) => r.type === 'income' && !r.paused && !isEnded(r) },
  { key: 'transfer', title: 'Transfers', test: (r) => r.type === 'transfer' && !r.paused && !isEnded(r) },
  { key: 'paused', title: 'Paused', test: (r) => r.paused && !isEnded(r) },
  { key: 'ended', title: 'Finished', test: (r) => isEnded(r) },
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
  cards: new Map(), // bills of the cards that recurring payments pay (v4.3)
  loaded: false,
  showAllUpcoming: false,
};

// How far ahead "Coming up" looks, and how many entries show before
// "Show more".
const UPCOMING_DAYS = 30;
const UPCOMING_SHOWN = 8;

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
  due: $('#rec-due'),
  dueCount: $('#rec-due-count'),
  upcoming: $('#upcoming'),
  upcomingSub: $('#upcoming-sub'),
  upIn: $('#up-in'),
  upInItem: $('#up-in-item'),
  upOut: $('#up-out'),
  upOutItem: $('#up-out-item'),
  upDays: $('#up-days'),
  upMore: $('#up-more'),
};

const session = await requireAuth();
if (session) start(session);

async function start(session) {
  document.body.dataset.auth = 'ready';
  state.profilePromise = getProfile().catch(() => null);
  mountAccountMenu(ui.account, session.user, { profile: state.profilePromise });
  ui.addButton.addEventListener('click', () => openDialog(null));
  ui.upMore.addEventListener('click', () => {
    state.showAllUpcoming = !state.showAllUpcoming;
    renderUpcoming();
    if (!state.showAllUpcoming) ui.upcoming.focus({ preventScroll: false });
  });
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
    // Automatic rules add what's due in the background; when they added
    // anything, the rules are listed again (their next dates moved on).
    const posted = postDueRecurring().catch((error) => {
      console.error(error);
      return 0;
    });
    const [rules, accounts, categories, profile] = await Promise.all([
      listRules(),
      listAccounts(),
      listCategories(),
      state.profilePromise,
    ]);
    Object.assign(state, { rules, accounts, categories: sortCategories(categories), profile, loaded: true });
    await loadCards();
    render();
    if ((await posted) > 0) await reload();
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

// The bills of cards that a recurring payment pays, so its amount can
// follow the bill. Without them the payments just keep their amounts.
async function loadCards() {
  const paid = new Set(state.rules.filter((r) => r.type === 'transfer').map((r) => r.to_account_id));
  if (!state.accounts.some((a) => isCard(a) && !a.archived && paid.has(a.id))) {
    state.cards = new Map();
    return;
  }
  try {
    const [monthly, settings, entries] = await Promise.all([listAccountMonthly(), getSettings(), listCardEntries(null)]);
    const startMonth = settings?.start_month || null;
    state.cards = summarizeCards({ accounts: state.accounts, monthly, startMonth, entries, rules: state.rules });
  } catch (error) {
    console.warn(error);
    state.cards = new Map();
  }
}

async function reload() {
  try {
    state.rules = await listRules();
    await loadCards();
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
  const due = renderDueList(ui.dueSlot, {
    rules: state.rules,
    accounts: state.accounts,
    categories: state.categories,
    variant: 'tickets',
    amountFor: (rule) => billSuggestion(rule, state.cards),
    onToast: showToast,
    onHandled: async ({ rule, action, date, amount, message } = {}) => {
      await reload();
      // Adding a due payment can take a budget past 80% or over (v4.1).
      if (action === 'add' && rule?.type === 'expense' && amount) {
        const note = await budgetNote({ categories: state.categories, added: [{ date, category_id: rule.category_id, amount }] });
        if (note) showToast(`${message || ''} ${note}`.trim());
      }
    },
  });
  ui.due.hidden = !due;
  ui.dueCount.textContent = due ? formatCount(due) : '';
  renderUpcoming();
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
    amount: formatPaise(nextAmount(soonest)),
    date: formatDate(soonest.next_due, { sameYearShort: true }),
  });
}

// ---------------------------------------------------------------------------
// Coming up: every date in the next 30 days, by day
// ---------------------------------------------------------------------------

function renderUpcoming() {
  const today = todayISO();
  const active = state.rules.filter((r) => !r.paused && !isEnded(r));
  ui.upcoming.hidden = !active.length;
  if (!active.length) return;

  // Ask-first dates that have come are in the Due card above.
  const entries = plannedEntries(active, shiftDay(today, UPCOMING_DAYS))
    .filter(({ rule, date }) => date > today || rule.auto_add);

  const sum = (type) => entries.filter((e) => e.rule.type === type).reduce((total, e) => total + e.amount, 0);
  const incoming = sum('income');
  const outgoing = sum('expense');
  ui.upInItem.hidden = !incoming;
  ui.upOutItem.hidden = !outgoing;
  ui.upIn.textContent = `+${formatPaise(incoming)}`;
  ui.upOut.textContent = `−${formatPaise(outgoing)}`;
  ui.upcomingSub.textContent = entries.length
    ? tp(entries.length, '{count} entry, up to {date}', '{count} entries, up to {date}', {
      count: formatCount(entries.length),
      date: formatDate(shiftDay(today, UPCOMING_DAYS), { sameYearShort: true, weekday: false }),
    })
    : t('Nothing due in the next 30 days.');

  // Group by day; when collapsed, show whole days until about 8 entries.
  const days = [];
  for (const entry of entries) {
    const last = days[days.length - 1];
    if (last?.date === entry.date) last.entries.push(entry);
    else days.push({ date: entry.date, entries: [entry] });
  }
  let shown = days;
  if (!state.showAllUpcoming) {
    shown = [];
    let count = 0;
    for (const day of days) {
      if (count >= UPCOMING_SHOWN) break;
      shown.push(day);
      count += day.entries.length;
    }
  }
  const hiddenCount = entries.length - shown.reduce((n, d) => n + d.entries.length, 0);
  ui.upDays.replaceChildren(...shown.map((day) => renderUpcomingDay(day, today)));
  ui.upMore.hidden = !hiddenCount && !state.showAllUpcoming;
  ui.upMore.setAttribute('aria-expanded', String(state.showAllUpcoming));
  ui.upMore.textContent = state.showAllUpcoming
    ? t('Show fewer')
    : tp(hiddenCount, 'Show {count} more', 'Show {count} more', { count: formatCount(hiddenCount) });
}

function renderUpcomingDay(day, today) {
  const [y, m, d] = day.date.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const locale = dateLocale();
  const tomorrow = day.date === shiftDay(today, 1);
  const dayLabel = tomorrow
    ? t('Tomorrow')
    : new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
  return el('li', { className: `up-day${tomorrow ? ' is-tomorrow' : ''}` },
    el('time', { className: 'up-date', dateTime: day.date, 'aria-label': formatDate(day.date) },
      el('span', { className: 'up-dnum', text: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(date) }),
      el('span', { className: 'up-dmonth', text: new Intl.DateTimeFormat(locale, { month: 'short' }).format(date) }),
      el('span', { className: 'up-dweek', text: dayLabel }),
    ),
    el('ul', { className: 'up-entries' }, day.entries.map(({ rule, amount }) => el('li', {}, renderUpcomingEntry(rule, day.date, amount)))),
  );
}

function renderUpcomingEntry(rule, date, paise) {
  const { where } = metaParts(rule);
  const sign = rule.type === 'income' ? '+' : rule.type === 'expense' ? '−' : '';
  const amount = `${sign}${formatPaise(paise)}`;
  const shownAmount = rule.amount_varies ? t('about {amount}', { amount }) : amount;
  return el('button', {
    type: 'button',
    className: 'up-entry',
    'aria-label': t('{details}. Edit', { details: [rule.name, shownAmount, formatDate(date), where].join(', ') }),
    onclick: () => openDialog(rule),
  },
    ruleIcon(rule),
    el('span', { className: 'up-main' },
      el('span', { className: 'up-name', text: rule.name }),
      el('span', { className: 'up-where', text: where }),
    ),
    el('span', { className: `rule-amount up-amount is-${rule.type}` },
      rule.amount_varies ? el('span', { className: 'rule-about', text: t('about') }) : null,
      amount,
    ),
  );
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
    el('ul', { className: 'acct-list' }, items.map((rule) => el('li', { className: isPlan(rule) ? 'is-plan' : null }, renderRow(rule), isPlan(rule) ? renderPlan(rule) : null))),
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
  if (isPaidOff(rule)) return t('Paid off');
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
  const label = [rule.name, rule.amount_varies ? t('about {amount}', { amount }) : amount, schedule, where, how, status, isPlan(rule) ? planSummary(rule) : null]
    .filter(Boolean).join(', ');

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

// Under an instalment plan's row: how much is paid, what's left and when
// it ends, and a way to pay extra.
function renderPlan(rule) {
  const o = planOutlook(rule);
  const share = o.total ? Math.min(o.paid / o.total, 1) : 0;
  const done = isPaidOff(rule);
  const bar = el('div', {
    className: 'plan-bar',
    role: 'progressbar',
    'aria-label': t('Paid so far'),
    'aria-valuemin': '0',
    'aria-valuemax': String(o.total),
    'aria-valuenow': String(Math.min(o.paid, o.total)),
    'aria-valuetext': planSummary(rule),
  }, el('span', { className: 'plan-fill' }));
  bar.firstChild.style.setProperty('--share', String(share));
  return el('div', { className: `plan-strip${done ? ' is-done' : ''}` },
    bar,
    el('div', { className: 'plan-line' },
      el('p', { className: 'plan-text', text: planSummary(rule) }),
      done ? null : el('button', {
        type: 'button',
        className: 'btn-text plan-extra',
        text: t('Pay extra'),
        'aria-label': t('Pay extra towards “{name}”', { name: rule.name }),
        onclick: () => openExtraDialog({
          rule,
          onPaid: async (message) => {
            showToast(message);
            await reload();
          },
        }),
      }),
    ),
  );
}
