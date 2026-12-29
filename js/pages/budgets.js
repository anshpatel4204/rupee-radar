// Budgets page (v4.1): the monthly total and the category budgets for one
// month, with what's left, a daily allowance, the pace, and the recurring
// payments still to come. Earlier months show how each budget ended.

import { requireAuth } from '../auth.js?v=__ASSET_VERSION__';
import { mountAccountMenu } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { listCategories, sortCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { listTransactions } from '../services/transactions.js?v=__ASSET_VERSION__';
import { listRules, postDueRecurring } from '../services/recurring.js?v=__ASSET_VERSION__';
import { listBudgets } from '../services/budgets.js?v=__ASSET_VERSION__';
import { openBudgetDialog } from '../ui/budget-dialog.js?v=__ASSET_VERSION__';
import { budgetBar, verdict, verdictTone, rowLine, categoryDot, percent, LEVEL_LABEL } from '../ui/budget-view.js?v=__ASSET_VERSION__';
import { el, $, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import {
  formatPaise,
  formatCount,
  formatMonth,
  formatMonthName,
  currentMonthKey,
  isValidMonthKey,
  shiftMonth,
  monthRange,
  todayISO,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { TOTAL, limitsFor, spending, committedUntil, averages, status, byConcern } from '../utils/budgets.js?v=__ASSET_VERSION__';
import { onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { t, tp, categoryName, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';

const HISTORY_MONTHS = 24; // how far back the month arrows go

const ui = {
  account: $('#account'),
  add: $('#add-budget'),
  prev: $('#prev-month'),
  next: $('#next-month'),
  thisMonth: $('#this-month'),
  label: $('#month-label'),
  content: $('#bud-content'),
};

const state = {
  month: currentMonthKey(),
  rows: [],
  categories: [],
  rules: [],
  transactions: [],
  past: [], // the three months before this one, for suggestions
  loaded: false,
  animate: true, // the bars grow in when a month is first shown, not on every redraw
};

const session = await requireAuth();
if (session) start(session);

async function start(session) {
  document.body.dataset.auth = 'ready';
  mountAccountMenu(ui.account, session.user);
  const asked = new URLSearchParams(window.location.search).get('m');
  if (isValidMonthKey(asked) && asked <= currentMonthKey() && asked >= shiftMonth(currentMonthKey(), -HISTORY_MONTHS)) {
    state.month = asked;
  }
  ui.prev.addEventListener('click', () => goTo(shiftMonth(state.month, -1)));
  ui.next.addEventListener('click', () => goTo(shiftMonth(state.month, 1)));
  ui.thisMonth.addEventListener('click', () => goTo(currentMonthKey()));
  ui.add.addEventListener('click', () => openAdd());
  onLanguageChange(() => {
    state.categories = sortCategories(state.categories);
    render();
  });
  onPrefsChange(() => render());
  await load();
}

const isCurrent = () => state.month === currentMonthKey();

async function load() {
  ui.content.setAttribute('aria-busy', 'true');
  try {
    // Automatic recurring entries that are due are added in the background;
    // when any were, the month is loaded again so they count.
    const posted = postDueRecurring().catch((error) => {
      console.error(error);
      return 0;
    });
    const now = currentMonthKey();
    const [rows, categories, rules, past, transactions] = await Promise.all([
      listBudgets(),
      listCategories(),
      listRules(),
      listTransactions({ from: `${shiftMonth(now, -3)}-01`, to: `${now}-01` }),
      listTransactions(monthRange(state.month)),
    ]);
    Object.assign(state, { rows, categories: sortCategories(categories), rules, past, transactions, loaded: true });
    render();
    if ((await posted) > 0) {
      const month = state.month;
      const [fresh, freshRules] = await Promise.all([listTransactions(monthRange(month)), listRules()]);
      if (month === state.month) {
        Object.assign(state, { transactions: fresh, rules: freshRules });
        render();
      }
    }
  } catch (error) {
    console.error(error);
    showLoadError(error);
  } finally {
    ui.content.setAttribute('aria-busy', 'false');
  }
}

function showLoadError(error) {
  ui.content.replaceChildren(
    el('div', { className: 'empty is-error', role: 'alert' },
      el('p', { className: 'empty-title', text: t('Couldn’t load your budgets.') }),
      el('p', { text: friendlyDbError(error) }),
      el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
    ),
  );
}

async function goTo(month) {
  const now = currentMonthKey();
  if (month > now || month < shiftMonth(now, -HISTORY_MONTHS)) return;
  state.month = month;
  const url = new URL(window.location.href);
  if (month === now) url.searchParams.delete('m');
  else url.searchParams.set('m', month);
  window.history.replaceState(null, '', url);
  renderMonthNav();
  ui.content.setAttribute('aria-busy', 'true');
  ui.content.classList.add('is-loading');
  try {
    const transactions = await listTransactions(monthRange(month));
    if (state.month !== month) return;
    state.transactions = transactions;
    state.animate = true;
    render();
  } catch (error) {
    console.error(error);
    showToast(friendlyDbError(error));
  } finally {
    ui.content.classList.remove('is-loading');
    ui.content.setAttribute('aria-busy', 'false');
  }
}

// After a budget is added, changed or removed.
async function reload(message) {
  try {
    state.rows = await listBudgets();
    render();
    if (message) showToast(message);
  } catch (error) {
    console.error(error);
    showToast(friendlyDbError(error));
  }
}

// ---------------------------------------------------------------------------
// What the month adds up to
// ---------------------------------------------------------------------------

function model() {
  const current = isCurrent();
  const limits = limitsFor(state.rows, state.month);
  const spent = spending(state.transactions);
  const committed = current ? committedUntil(state.rules, state.month) : new Map();
  const today = current ? todayISO() : null;
  const byId = new Map(state.categories.map((c) => [c.id, c]));
  const spentOf = (k) => (k === TOTAL ? spent.total : spent.byCategory.get(k) || 0);
  const make = (k) => status({
    limit: limits.get(k),
    spent: spentOf(k),
    committed: committed.get(k) || 0,
    fixed: spent.fixed.get(k) || 0,
    monthKey: state.month,
    today,
  });

  const total = limits.has(TOTAL) ? make(TOTAL) : null;
  const budgeted = [];
  for (const k of limits.keys()) {
    if (k === TOTAL || !byId.has(k)) continue;
    budgeted.push({ id: k, category: byId.get(k), status: make(k) });
  }
  budgeted.sort(byConcern);

  // Money-out categories spent on this month with no budget.
  const loose = state.categories
    .filter((c) => c.type === 'expense' && !limits.has(c.id) && (spent.byCategory.get(c.id) || 0) > 0)
    .map((c) => ({ id: c.id, category: c, spent: spent.byCategory.get(c.id) }))
    .sort((a, b) => b.spent - a.spent);

  const spentMap = new Map([[TOTAL, spent.total], ...spent.byCategory]);
  return { current, limits, total, budgeted, loose, spent, spentMap, byId };
}

function suggestions() {
  return averages(state.past, 3);
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function render() {
  if (!state.loaded) return;
  renderMonthNav();
  const m = model();
  ui.add.hidden = !m.current;
  ui.add.disabled = !choicesFor(m).length;

  ui.content.classList.toggle('no-anim', !state.animate);
  state.animate = false;

  const parts = [];
  if (!state.rows.length && m.current) {
    parts.push(renderWelcome(m));
  } else {
    parts.push(renderTotal(m));
    parts.push(renderCategories(m));
  }
  if (m.loose.length) parts.push(renderLoose(m));
  if (!m.current) {
    parts.push(el('p', { className: 'bud-past-note', text: t('Earlier months can’t be changed. A budget you set or change starts in the current month.') }));
  }
  ui.content.replaceChildren(...parts.filter(Boolean));
}

function renderMonthNav() {
  const now = currentMonthKey();
  ui.label.textContent = state.month === now ? t('This month') : formatMonth(state.month);
  ui.next.disabled = state.month >= now;
  ui.prev.disabled = state.month <= shiftMonth(now, -HISTORY_MONTHS);
  ui.thisMonth.hidden = state.month === now;
  document.title = `${t('Budgets')} · Rupee Radar`;
}

function renderTotal(m) {
  const heading = () => el('h2', {
    className: 'bud-hero-title',
    id: 'bud-total-title',
    text: m.current ? t('Monthly total') : t('Total for {month}', { month: formatMonthName(state.month) }),
  });
  if (!m.total) {
    const head = el('div', { className: 'bud-hero-head' }, heading());
    const tip = m.current ? suggestions().get(TOTAL) : null;
    const section = el('section', { className: 'bud-hero is-empty', 'aria-labelledby': 'bud-total-title' }, head,
      el('p', { className: 'bud-figure' },
        el('span', { className: 'bud-spent', text: formatPaise(m.spent.total) }),
        ' ',
        el('span', { className: 'bud-of', text: m.current ? t('spent so far, no monthly total set') : t('spent, no monthly total') }),
      ),
    );
    if (m.current) {
      section.append(
        el('p', { className: 'bud-hero-hint', text: tip
          ? t('A monthly total puts a limit on all money out together. The last 3 months: about {amount} a month.', { amount: formatPaise(tip) })
          : t('A monthly total puts a limit on all money out together.') }),
        el('button', { type: 'button', className: 'btn btn-primary', id: 'set-total', text: t('Set a monthly total'), onclick: () => openEdit(TOTAL, true) }),
      );
    }
    return section;
  }

  const s = m.total;
  const facts = el('dl', { className: 'bud-facts' });
  const fact = (term, value, extra = '') => facts.append(el('div', { className: extra }, el('dt', { text: term }), el('dd', { text: value })));
  if (s.level === 'over') fact(t('Over by'), formatPaise(s.over), 'is-bad');
  else fact(t('Left'), formatPaise(s.left));
  if (s.current && s.perDay > 0) fact(tp(s.daysLeft, 'A day, for {count} day', 'A day, for {count} days', { count: formatCount(s.daysLeft) }), formatPaise(s.perDay));
  if (s.committed) fact(t('Recurring still to come'), formatPaise(s.committed));

  const note = verdict(s);
  const section = el('section', { className: `bud-hero lvl-${s.level}`, 'aria-labelledby': 'bud-total-title' },
    el('div', { className: 'bud-hero-head' },
      heading(),
      el('span', { className: 'bud-pill', text: `${percent(s.used)} · ${t(LEVEL_LABEL[s.level])}` }),
    ),
    el('p', { className: 'bud-figure' },
      el('span', { className: 'bud-spent', text: formatPaise(s.spent) }),
      ' ',
      el('span', { className: 'bud-of', text: t('of {amount}', { amount: formatPaise(s.limit) }) }),
    ),
    budgetBar(s, { name: t('Monthly total') }),
    s.current ? legend(s) : null,
    facts,
    note ? el('p', { className: `bud-verdict ${verdictTone(s)}`, text: note }) : null,
    m.current ? el('button', { type: 'button', className: 'btn btn-ghost btn-small bud-edit', id: 'edit-total', text: t('Change limit'), onclick: () => openEdit(TOTAL) }) : null,
  );
  return section;
}

function legend(s) {
  const items = [
    el('span', { className: 'bud-key bud-key-spent', text: t('Spent') }),
  ];
  if (s.committed) items.push(el('span', { className: 'bud-key bud-key-ahead', text: t('Still to come') }));
  items.push(el('span', { className: 'bud-key bud-key-today', text: t('Today') }));
  return el('p', { className: 'bud-legend', 'aria-hidden': 'true' }, ...items);
}

function renderCategories(m) {
  const section = el('section', { className: 'bud-section', 'aria-labelledby': 'bud-cats-title' },
    el('div', { className: 'bud-section-head' },
      el('h2', { id: 'bud-cats-title', text: t('Category budgets') }),
      m.budgeted.length ? el('p', { className: 'bud-count', text: tp(m.budgeted.length, '{count} budget', '{count} budgets', { count: formatCount(m.budgeted.length) }) }) : null,
    ),
  );
  if (!m.budgeted.length) {
    section.append(el('p', { className: 'bud-none', text: m.current
      ? t('No category budgets yet. Add one for a category you want to keep an eye on, like Food or Shopping.')
      : t('No category budgets in {month}.', { month: formatMonthName(state.month) }) }));
    return section;
  }
  const list = el('ul', { className: 'bud-list', role: 'list' });
  for (const item of m.budgeted) {
    const s = item.status;
    const name = categoryName(item.category);
    const body = [
      el('span', { className: 'bud-row-top' },
        el('span', { className: 'bud-cat' }, categoryDot(item.category), el('span', { className: 'bud-name', text: name })),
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
    ];
    const row = m.current
      ? el('button', {
        type: 'button',
        className: 'bud-row-btn',
        // The name says what the card shows, then what the button does.
        'aria-label': `${name}: ${t('{spent} of {limit} spent, {percent}', { spent: formatPaise(s.spent), limit: formatPaise(s.limit), percent: percent(s.used) })}. ${rowLine(s)}. ${t('Change the {name} budget', { name })}`,
        onclick: () => openEdit(item.id),
      }, ...body)
      : el('div', { className: 'bud-row-btn is-static' }, ...body);
    list.append(el('li', { className: `bud-row lvl-${s.level}`, dataset: { id: item.id } }, row));
  }
  section.append(list);
  return section;
}

function renderLoose(m) {
  const tips = suggestions();
  const list = el('ul', { className: 'bud-loose', role: 'list' });
  for (const item of m.loose) {
    const name = categoryName(item.category);
    list.append(el('li', { dataset: { id: item.id } },
      el('span', { className: 'bud-cat' }, categoryDot(item.category), el('span', { className: 'bud-name', text: name })),
      el('span', { className: 'bud-loose-amount', text: formatPaise(item.spent) }),
      m.current
        ? el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-small',
          text: t('Set budget'),
          'aria-label': t('Set a budget for {name}', { name }),
          title: tips.get(item.id) ? t('The last 3 months: about {amount} a month.', { amount: formatPaise(tips.get(item.id)) }) : null,
          onclick: () => openEdit(item.id, true),
        })
        : null,
    ));
  }
  return el('section', { className: 'bud-section', 'aria-labelledby': 'bud-loose-title' },
    el('div', { className: 'bud-section-head' },
      el('h2', { id: 'bud-loose-title', text: m.current ? t('No budget yet') : t('Without a budget') }),
      el('p', { className: 'bud-count', text: m.current ? t('Spent on this month') : t('Spent on in {month}', { month: formatMonthName(state.month) }) }),
    ),
    list,
  );
}

function renderWelcome(m) {
  const tips = suggestions();
  const tip = tips.get(TOTAL);
  return el('section', { className: 'bud-welcome', 'aria-labelledby': 'bud-welcome-title' },
    el('div', { className: 'bud-welcome-art', 'aria-hidden': 'true' },
      el('span', { className: 'bud-welcome-bar' }, el('span')),
      el('span', { className: 'bud-welcome-bar' }, el('span')),
      el('span', { className: 'bud-welcome-bar' }, el('span')),
    ),
    el('h2', { id: 'bud-welcome-title', text: t('Give your money a plan') }),
    el('p', { text: t('Set a limit for the whole month, and for the categories you want to watch. Rupee Radar shows what’s left, a daily amount to stay within it, and whether you’re on pace.') }),
    tip ? el('p', { className: 'bud-welcome-tip', text: t('The last 3 months: about {amount} a month on everything.', { amount: formatPaise(tip) }) }) : null,
    el('div', { className: 'bud-welcome-actions' },
      el('button', { type: 'button', className: 'btn btn-primary', id: 'set-total', text: t('Set a monthly total'), onclick: () => openEdit(TOTAL, true) }),
      el('button', { type: 'button', className: 'btn btn-ghost', text: t('Add a category budget'), onclick: () => openAdd({ categoriesOnly: true }) }),
    ),
    m.spent.total ? el('p', { className: 'bud-welcome-spent', text: t('Spent so far in {month}: {amount}', { month: formatMonthName(state.month), amount: formatPaise(m.spent.total) }) }) : null,
  );
}

// ---------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------

function choicesFor(m, { categoriesOnly = false } = {}) {
  const list = [];
  if (!categoriesOnly && !m.limits.has(TOTAL)) list.push({ id: TOTAL });
  for (const c of state.categories) {
    if (c.type === 'expense' && !m.limits.has(c.id)) list.push({ id: c.id, category: c });
  }
  return list;
}

function sheetArgs(m) {
  return {
    categories: state.categories,
    limits: m.limits,
    spent: m.spentMap,
    suggested: suggestions(),
    month: state.month,
    onSaved: (message) => reload(message),
  };
}

function openAdd(options = {}) {
  if (!isCurrent()) return;
  const m = model();
  const choices = choicesFor(m, options);
  if (!choices.length) return;
  openBudgetDialog({ ...sheetArgs(m), target: null, choices });
}

// fresh: a budget that doesn't exist yet, for one chosen target.
function openEdit(id, fresh = false) {
  if (!isCurrent()) return;
  const m = model();
  openBudgetDialog({ ...sheetArgs(m), target: id, fresh });
}
