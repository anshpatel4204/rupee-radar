// Add / edit a recurring payment or income: what it is, how often, until
// when, and whether a due one is added automatically or asked about first.
// Used by the Recurring page, and by "Repeat this" on the dashboard.

import { t, tp, categoryName } from '../i18n.js?v=__ASSET_VERSION__';
import { el, setBusy, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import {
  formatDate,
  formatCount,
  formatPaise,
  paiseToInput,
  parseRupeesToPaise,
  todayISO,
  shiftDay,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { accountName, isCard, isSavings } from '../services/accounts.js?v=__ASSET_VERSION__';
import { createRule, updateRule, deleteRule } from '../services/recurring.js?v=__ASSET_VERSION__';
import { scheduleText, nextAfter, isLastDayOfMonth, planOutlook } from '../utils/recurring.js?v=__ASSET_VERSION__';
import { dayIn, nextDueDay } from '../utils/cards.js?v=__ASSET_VERSION__';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

// i18n: English keys, translated where shown
const MODES = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
];

const UNITS = ['day', 'week', 'month', 'year'];
// "day" / "days"... for a count of n.
function unitLabel(unit, n) {
  switch (unit) {
    case 'day': return tp(n, 'day', 'days');
    case 'week': return tp(n, 'week', 'weeks');
    case 'month': return tp(n, 'month', 'months');
    default: return tp(n, 'year', 'years');
  }
}
const MAX_EVERY = { day: 366, week: 52, month: 24, year: 10 };

// i18n: English keys, translated where shown
const ACCOUNT_GROUPS = [
  { title: 'Cash, bank and wallets', test: (a) => !isCard(a) && !isSavings(a) },
  { title: 'Savings & investments', test: isSavings },
  { title: 'Credit cards', test: isCard },
];

// Database errors, as they apply to recurring rules.
const ruleErrors = () => ({
  23503: t('That category or account no longer exists. Reload the page and pick another one.'),
  23514: t('Check the amount, the dates and the accounts, then try again.'),
  42501: t('You don’t have permission to do that. Check the category and accounts and try again.'),
  P0002: t('That recurring payment no longer exists. Reload the page.'),
});

let dialog = null;

function accountOptions(accounts, selectedId, exclude = null) {
  const list = accounts.filter((a) => a.id !== exclude && (!a.archived || a.id === selectedId));
  const option = (a) => el('option', { value: a.id, text: accountName(a) });
  const groups = ACCOUNT_GROUPS
    .map((g) => ({ title: t(g.title), items: list.filter((a) => !a.archived && g.test(a)) }))
    .filter((g) => g.items.length);
  const archived = list.filter((a) => a.archived);
  if (archived.length) groups.push({ title: t('Archived'), items: archived });
  if (groups.length === 1) return groups[0].items.map(option);
  return groups.map((g) => el('optgroup', { label: g.title }, g.items.map(option)));
}

const field = (cls, label, control, extra = null) =>
  el('div', { className: `field ${cls}` }, el('label', { for: control.id, text: label }), control, extra);

// rule: the rule to edit, or null to add one.
// prefill: starting values for a new rule. From an entry ("Repeat this"),
//   repeat_from is its date: the next date follows the schedule from it
//   until it's changed by hand.
// accounts, categories (sorted), profile: the user's.
// onSaved(rule) / onDeleted(id): after a save or a delete.
export function openRuleDialog({ rule = null, prefill = {}, accounts, categories, profile, onSaved, onDeleted }) {
  if (!dialog) {
    dialog = el('dialog', { className: 'sheet', id: 'rule-dialog', 'aria-labelledby': 'rule-dialog-title' });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
  }

  const values = { ...prefill, ...(rule || {}) };
  const open = accounts.filter((a) => !a.archived);
  const today = todayISO();

  // ---- Controls
  const typeInput = (value, label, cls) =>
    el('label', { className: cls },
      el('input', { type: 'radio', name: 'rule-type', value, checked: (values.type || 'expense') === value }),
      el('span', { text: label }),
    );
  const typeSwitch = el('fieldset', { className: 'segmented segmented-fill' },
    el('legend', { className: 'visually-hidden', text: t('Type') }),
    typeInput('expense', t('Money out'), 'seg-out'),
    typeInput('income', t('Money in'), 'seg-in'),
    typeInput('transfer', t('Transfer'), 'seg-move'),
  );

  const name = el('input', { id: 'rule-name', type: 'text', maxLength: 60, autocomplete: 'off' });
  name.value = values.name || '';

  const amount = el('input', {
    id: 'rule-amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', required: true,
  });
  amount.value = values.amount_paise ? paiseToInput(Number(values.amount_paise)) : '';
  const varies = el('input', { type: 'checkbox', id: 'rule-varies', checked: Boolean(values.amount_varies) });

  const category = el('select', { id: 'rule-category' });
  const account = el('select', { id: 'rule-account' });
  const toAccount = el('select', { id: 'rule-to-account' });
  const mode = el('select', { id: 'rule-mode' }, MODES.map((m) => el('option', { value: m.value, text: t(m.label) })));
  const accountLabel = el('label', { for: 'rule-account' });
  const modeLabel = el('label', { for: 'rule-mode' });

  const every = el('input', { id: 'rule-every', type: 'number', min: 1, max: 366, step: 1, inputmode: 'numeric' });
  every.value = String(values.every || 1);
  const unit = el('select', { id: 'rule-unit', 'aria-label': t('How often') });
  const next = el('input', { id: 'rule-next', type: 'date', required: true, 'aria-describedby': 'rule-next-hint' });
  next.value = rule ? rule.next_due : values.start_date || today;
  const lastDay = el('input', { type: 'checkbox', id: 'rule-last-day', checked: Boolean(values.last_day) });
  const lastDayRow = el('label', { className: 'check-row', for: 'rule-last-day' }, lastDay, el('span', { text: t('Always on the last day of the month') }));
  const nextHint = el('p', { className: 'field-hint', id: 'rule-next-hint' });
  const preview = el('p', { className: 'rule-preview', 'aria-live': 'polite' });

  const endsValue = values.total_paise != null ? 'total' : values.end_date ? 'date' : values.max_count ? 'count' : 'never';
  const endRadio = (value, label) =>
    el('label', { className: 'rule-end-option' },
      el('input', { type: 'radio', name: 'rule-ends', value, checked: endsValue === value }),
      el('span', { text: label }),
    );
  const endDate = el('input', { id: 'rule-end-date', type: 'date', 'aria-label': t('End date') });
  endDate.value = values.end_date || '';
  const endCount = el('input', { id: 'rule-end-count', type: 'number', min: 1, max: 1000, step: 1, inputmode: 'numeric', 'aria-label': t('Number of times') });
  endCount.value = values.max_count ? String(values.max_count) : '';

  // An instalment plan: ends when a total is paid (₹5,000 × 6 = ₹30,000).
  const planCount = el('input', { id: 'rule-plan-count', type: 'number', min: 1, max: 1000, step: 1, inputmode: 'numeric' });
  const planTotal = el('input', { id: 'rule-plan-total', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00' });
  const planAlready = el('input', { id: 'rule-plan-already', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00' });
  if (values.total_paise != null) {
    planTotal.value = paiseToInput(Number(values.total_paise));
    if (Number(values.already_paid_paise)) planAlready.value = paiseToInput(Number(values.already_paid_paise));
    if (values.amount_paise) planCount.value = String(Math.ceil(Number(values.total_paise) / Number(values.amount_paise)));
  }
  const planPreview = el('p', { className: 'plan-preview', id: 'rule-plan-preview', 'aria-live': 'polite' });
  const money = (input) => el('div', { className: 'amount-input amount-input-sm' }, el('span', { 'aria-hidden': 'true', text: '₹' }), input);
  const planFields = el('div', { className: 'plan-fields' },
    el('div', { className: 'field plan-f-count' }, el('label', { for: 'rule-plan-count', text: t('Instalments') }), planCount),
    el('div', { className: 'field plan-f-total' }, el('label', { for: 'rule-plan-total', text: t('Total to pay') }), money(planTotal)),
    el('div', { className: 'field plan-f-already' },
      el('label', { for: 'rule-plan-already' }, t('Paid before'), ' ', el('span', { className: 'optional', text: t('(optional)') })),
      money(planAlready),
    ),
    planPreview,
  );
  const endsField = el('fieldset', { className: 'rule-ends' },
    el('legend', { text: t('Ends') }),
    el('div', { className: 'rule-end-options' },
      endRadio('never', t('Never')),
      el('div', { className: 'rule-end-with' }, endRadio('date', t('On')), endDate),
      el('div', { className: 'rule-end-with' }, endRadio('count', t('After')), endCount, el('span', { className: 'rule-end-unit', text: t('times') })),
      endRadio('total', t('When a total is paid')),
    ),
    planFields,
  );

  const choice = (value, title, text) =>
    el('label', { className: 'choice' },
      el('input', { type: 'radio', name: 'rule-when', value, checked: (values.auto_add ? 'auto' : 'ask') === value }),
      el('span', { className: 'choice-body' },
        el('span', { className: 'choice-title', text: title }),
        el('span', { className: 'choice-text', text }),
      ),
    );
  const autoChoice = choice('auto', t('Add it automatically'), t('Added on its date, even when the app is closed.'));
  const when = el('fieldset', { className: 'choice-group' },
    el('legend', { text: t('When it’s due') }),
    el('div', { className: 'choices' },
      choice('ask', t('Ask me first'), t('Shows on your dashboard to add, skip or change the amount.')),
      autoChoice,
    ),
  );

  const note = el('input', { id: 'rule-note', type: 'text', maxLength: 200, autocomplete: 'off' });
  note.value = values.note || '';

  const error = el('p', { className: 'form-error', id: 'rule-error', role: 'alert', hidden: true });

  // ---- Delete, confirmed in place
  const confirmText = el('p', { text: t('Delete “{name}”? Entries it already added stay.', { name: rule?.name || '' }) });
  const confirmDelete = el('button', { type: 'button', className: 'btn btn-danger', text: t('Delete') });
  const keep = el('button', { type: 'button', className: 'btn btn-ghost', text: t('Keep it') });
  const confirmBox = el('div', { className: 'rule-confirm', role: 'group', hidden: true },
    confirmText, el('div', { className: 'rule-confirm-actions' }, keep, confirmDelete),
  );

  const title = el('h2', { id: 'rule-dialog-title', text: rule ? t('Edit recurring') : t('Add recurring') });
  const closeButton = el('button', { type: 'button', className: 'icon-btn', 'aria-label': t('Close') });
  closeButton.innerHTML = CLOSE_ICON;
  closeButton.addEventListener('click', () => dialog.close());
  const removeButton = el('button', { type: 'button', className: 'btn btn-ghost btn-ghost-danger', text: t('Delete'), hidden: !rule });
  const pauseButton = el('button', { type: 'button', className: 'btn btn-ghost', hidden: !rule, text: rule?.paused ? t('Resume') : t('Pause') });
  const cancel = el('button', { type: 'button', className: 'btn btn-ghost', text: t('Cancel') });
  cancel.addEventListener('click', () => dialog.close());
  const save = el('button', { type: 'submit', className: 'btn btn-primary', id: 'save-rule', text: rule ? t('Save changes') : t('Add recurring') });

  // Paying a card's bill (v4.3): offer the card's due day, and an amount
  // that follows each bill.
  const billHint = el('div', { className: 'rule-bill-hint', id: 'rule-bill-hint', 'aria-live': 'polite', hidden: true });
  const fields = el('div', { className: 'rule-fields', 'data-kind': 'money' },
    field('rule-f-category', t('Category'), category),
    el('div', { className: 'field rule-f-account' }, accountLabel, account),
    field('rule-f-to', t('To'), toAccount, billHint),
    el('div', { className: 'field rule-f-mode' }, modeLabel, mode),
  );

  const form = el('form', { novalidate: true },
    el('header', { className: 'sheet-head' }, title, closeButton),
    el('div', { className: 'sheet-body stack' },
      typeSwitch,
      el('div', { className: 'field' },
        el('label', { for: 'rule-name' }, t('Name'), ' ', el('span', { className: 'optional', text: t('(optional)') })),
        name,
      ),
      el('div', { className: 'field' },
        el('label', { for: 'rule-amount', text: t('Amount') }),
        el('div', { className: 'amount-input' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amount),
        el('label', { className: 'check-row', for: 'rule-varies' }, varies, el('span', { text: t('The amount changes each time') })),
      ),
      fields,
      el('fieldset', { className: 'rule-schedule' },
        el('legend', { text: t('How often') }),
        el('div', { className: 'rule-every' },
          el('span', { className: 'rule-every-word', text: t('Every') }),
          el('label', { className: 'visually-hidden', for: 'rule-every', text: t('Number') }),
          every,
          unit,
        ),
        el('div', { className: 'field' }, el('label', { for: 'rule-next', text: t('Next date') }), next, nextHint),
        lastDayRow,
        preview,
      ),
      endsField,
      when,
      el('div', { className: 'field' },
        el('label', { for: 'rule-note' }, t('Note'), ' ', el('span', { className: 'optional', text: t('(optional)') })),
        note,
      ),
      confirmBox,
      error,
    ),
    el('footer', { className: 'sheet-foot' }, removeButton, pauseButton, el('span', { className: 'spacer' }), cancel, save),
  );
  dialog.replaceChildren(form);

  // ---- Behaviour
  const type = () => form.querySelector('input[name="rule-type"]:checked').value;
  const byId = (id) => accounts.find((a) => a.id === id) || null;

  function fillCategories(selected) {
    const kind = type() === 'income' ? 'income' : 'expense';
    const list = categories.filter((c) => c.type === kind);
    category.replaceChildren(
      el('option', { value: '', disabled: true, text: t('Choose a category') }),
      ...list.map((c) => el('option', { value: c.id, text: categoryName(c) })),
    );
    category.value = list.some((c) => c.id === selected) ? selected : '';
  }

  function nonCashDefault() {
    const preferred = open.find((a) => a.id === profile?.default_account_id);
    if (preferred && preferred.type !== 'cash') return preferred;
    return open.find((a) => a.type === 'bank') || open.find((a) => a.type !== 'cash') || open[0] || null;
  }

  function fillAccounts(selected) {
    account.replaceChildren(...accountOptions(accounts, selected));
    if ([...account.options].some((o) => o.value === selected)) account.value = selected;
  }

  function fillTo(selected) {
    const from = byId(account.value);
    let pick = selected && selected !== account.value ? selected : null;
    if (!pick) {
      const others = open.filter((a) => a.id !== account.value);
      const usual = from?.type === 'cash' ? others.find((a) => a.type === 'bank') : others.find((a) => a.type === 'savings') || others.find((a) => a.type === 'cash');
      pick = (usual || others[0])?.id || null;
    }
    toAccount.replaceChildren(...accountOptions(accounts, pick, account.value));
    if (!toAccount.options.length) toAccount.append(el('option', { value: '', disabled: true, text: t('No other account') }));
    toAccount.value = pick && [...toAccount.options].some((o) => o.value === pick) ? pick : toAccount.options[0]?.value || '';
  }

  // The payment mode that fits the account, and the other way round.
  function syncModeToAccount() {
    const a = byId(account.value);
    if (a?.type === 'cash') mode.value = 'cash';
    else if (a?.type === 'credit_card') mode.value = 'card';
    else if (a && mode.value === 'cash') mode.value = 'upi';
  }
  function syncAccountToMode() {
    const current = byId(account.value);
    let nextAccount = null;
    if (mode.value === 'cash' && current?.type !== 'cash') nextAccount = open.find((a) => a.type === 'cash');
    else if (mode.value !== 'cash' && current?.type === 'cash') nextAccount = nonCashDefault();
    if (nextAccount) account.value = nextAccount.id;
  }

  function fillUnits() {
    const n = Number(every.value) || 1;
    const selected = unit.value || values.unit || 'month';
    unit.replaceChildren(...UNITS.map((u) => el('option', { value: u, text: unitLabel(u, n) })));
    unit.value = selected;
  }

  // Labels and fields for money out / in / transfer.
  function showKind() {
    const kind = type();
    const transfer = kind === 'transfer';
    fields.dataset.kind = transfer ? 'transfer' : 'money';
    accountLabel.textContent = transfer ? t('From') : kind === 'income' ? t('Received in') : t('Paid from');
    modeLabel.textContent = kind === 'income' ? t('Received via') : t('Paid with');
    if (transfer) fillTo(toAccount.value);
    name.placeholder = suggestedName();
    refreshBillHint();
  }

  function billCard() {
    if (type() !== 'transfer') return null;
    const to = byId(toAccount.value);
    return to && isCard(to) && to.due_day ? to : null;
  }

  function followsBill(card) {
    return unit.value === 'month' && Number(every.value) === 1 && varies.checked
      && /^\d{4}-\d{2}-\d{2}$/.test(next.value) && dayIn(next.value.slice(0, 7), card.due_day) === next.value;
  }

  function refreshBillHint() {
    const card = billCard();
    billHint.hidden = !card;
    if (!card) {
      billHint.replaceChildren();
      return;
    }
    const cardName = accountName(card);
    if (followsBill(card)) {
      billHint.replaceChildren(el('p', { text: t('Pays the {name} bill on its due day. When it asks, the amount is that bill.', { name: cardName }) }));
      return;
    }
    const match = el('button', { type: 'button', className: 'btn btn-ghost btn-small', id: 'rule-match-bill', text: t('Match the bill') });
    match.addEventListener('click', () => {
      every.value = '1';
      fillUnits();
      unit.value = 'month';
      lastDay.checked = false;
      anchorFollowed = false;
      next.value = nextDueDay(card, today);
      varies.checked = true;
      if (!name.value.trim()) name.value = t('{name} bill', { name: cardName });
      refreshWhen();
      refreshSchedule();
      refreshPlan();
      refreshBillHint();
      // It still needs a usual amount, for the coming-up list.
      if (!amount.value.trim()) amount.focus();
    });
    billHint.replaceChildren(
      el('p', { text: t('The {name} bill is due on day {day} each month.', { name: cardName, day: card.due_day }) }),
      match,
    );
  }

  function suggestedName() {
    if (type() === 'transfer') {
      const from = byId(account.value);
      const to = byId(toAccount.value);
      return from && to ? `${accountName(from)} → ${accountName(to)}` : t('Transfer');
    }
    const c = categories.find((x) => x.id === category.value);
    return c ? categoryName(c) : t('Rent, Netflix, Salary…');
  }

  // "Always on the last day" is offered for a monthly rule whose date is a
  // month's last day before the 31st (the 31st already moves to the 30th
  // or 28th in shorter months, and back).
  const lastDayApplies = () =>
    unit.value === 'month' && /^\d{4}-\d{2}-\d{2}$/.test(next.value) && isLastDayOfMonth(next.value) && Number(next.value.slice(8)) < 31;

  // A rule as the form describes it (for the preview and for saving).
  function scheduleFromForm() {
    const n = Math.round(Number(every.value));
    return {
      unit: unit.value,
      every: Number.isFinite(n) && n >= 1 ? n : 1,
      last_day: lastDayApplies() && lastDay.checked,
      start_date: next.value || today,
    };
  }

  function refreshSchedule() {
    const s = scheduleFromForm();
    lastDayRow.hidden = !lastDayApplies();
    if (!next.value) {
      preview.textContent = '';
      return;
    }
    const after = nextAfter(s, s.start_date);
    preview.textContent = t('{schedule}. First on {first}, then {second}.', {
      schedule: scheduleText(s),
      first: formatDate(s.start_date),
      second: formatDate(after),
    });
    nextHint.textContent = next.value < today
      ? t('Dates before today are added, or asked about, straight away.')
      : '';
  }

  function refreshWhen() {
    const auto = form.querySelector('input[name="rule-when"][value="auto"]');
    auto.disabled = varies.checked;
    autoChoice.classList.toggle('is-disabled', varies.checked);
    if (varies.checked && auto.checked) form.querySelector('input[name="rule-when"][value="ask"]').checked = true;
  }

  function refreshEnds() {
    const ends = form.querySelector('input[name="rule-ends"]:checked').value;
    endDate.disabled = ends !== 'date';
    endCount.disabled = ends !== 'count';
    planFields.hidden = ends !== 'total';
    for (const input of [planCount, planTotal, planAlready]) input.disabled = ends !== 'total';
    refreshPlan();
  }

  // ---- Instalment plan: instalments × amount = total, and what that means
  let totalTyped = values.total_paise != null && values.amount_paise
    && Number(values.total_paise) % Number(values.amount_paise) !== 0;
  function totalFromCount() {
    const per = parseRupeesToPaise(amount.value);
    const n = Number(planCount.value);
    if (totalTyped || per === null || !Number.isInteger(n) || n < 1) return;
    planTotal.value = paiseToInput(per * n);
  }
  function countFromTotal() {
    const per = parseRupeesToPaise(amount.value);
    const total = parseRupeesToPaise(planTotal.value);
    if (per !== null && total !== null) planCount.value = String(Math.ceil(total / per));
  }
  // "4 instalments to go, the last ₹3,000, ending on 20 May 2027."
  function refreshPlan() {
    if (planFields.hidden) return;
    const per = parseRupeesToPaise(amount.value);
    const total = parseRupeesToPaise(planTotal.value);
    const already = planAlready.value.trim() ? parseRupeesToPaise(planAlready.value) : 0;
    const paid = Number(rule?.paid_paise || 0);
    if (per === null || total === null || already === null || !/^\d{4}-\d{2}-\d{2}$/.test(next.value)) {
      planPreview.textContent = t('Enter the amount of each instalment and how many there are.');
      return;
    }
    const draft = { ...scheduleFromForm(), amount_paise: per, total_paise: total, already_paid_paise: already, paid_paise: paid };
    const o = planOutlook(draft, next.value);
    const sofar = o.paid ? t('{amount} paid so far.', { amount: formatPaise(o.paid) }) + ' ' : '';
    if (!o.left) {
      planPreview.textContent = sofar + t('Nothing is left to pay: raise the total, or lower what was paid before.');
      return;
    }
    const ends = formatDate(o.end, { weekday: false });
    planPreview.textContent = sofar + (o.last === per
      ? tp(o.count, '{count} instalment of {amount} to go, on {date}.', '{count} instalments of {amount} to go, the last on {date}.',
        { count: formatCount(o.count), amount: formatPaise(per), date: ends })
      : tp(o.count, '{count} instalment to go: {last} on {date}.', '{count} instalments to go, the last one {last} on {date}.',
        { count: formatCount(o.count), last: formatPaise(o.last), date: ends }));
  }
  planCount.addEventListener('input', () => {
    totalTyped = false;
    totalFromCount();
    refreshPlan();
  });
  planTotal.addEventListener('input', () => {
    totalTyped = true;
    countFromTotal();
    refreshPlan();
  });
  planAlready.addEventListener('input', refreshPlan);
  amount.addEventListener('input', () => {
    if (totalTyped) countFromTotal();
    else totalFromCount();
    refreshPlan();
  });

  form.addEventListener('change', (event) => {
    const target = event.target;
    if (target.name === 'rule-type') {
      if (type() !== 'transfer') fillCategories(category.value);
      showKind();
      if (type() !== 'transfer') syncModeToAccount();
    } else if (target === account) {
      if (type() === 'transfer') fillTo(toAccount.value);
      else syncModeToAccount();
      name.placeholder = suggestedName();
    } else if (target === toAccount || target === category) {
      name.placeholder = suggestedName();
    } else if (target === mode) {
      syncAccountToMode();
    } else if (target === varies) {
      refreshWhen();
    } else if (target.name === 'rule-ends') {
      // Picking a plan after "After 6 times": 6 instalments.
      if (target.value === 'total' && !planCount.value && endCount.value) {
        planCount.value = endCount.value;
        totalFromCount();
      }
      refreshEnds();
      (target.value === 'date' ? endDate : target.value === 'count' ? endCount : target.value === 'total' ? planCount : null)?.focus();
    }
      if (target === unit) followAnchor();
    if ([unit, next, lastDay].includes(target)) refreshSchedule();
    if ([unit, next, lastDay].includes(target)) refreshPlan();
    refreshBillHint();
  });
  every.addEventListener('input', () => {
    fillUnits();
    followAnchor();
    refreshSchedule();
    refreshPlan();
    refreshBillHint();
  });
  next.addEventListener('input', () => {
    anchorFollowed = false;
    refreshBillHint();
  });

  // From an entry: the first date of the schedule, counted from the
  // entry's date, that is today or later (after the entry itself).
  const anchor = !rule && /^\d{4}-\d{2}-\d{2}$/.test(values.repeat_from || '') ? values.repeat_from : null;
  let anchorFollowed = Boolean(anchor);
  function followAnchor() {
    if (!anchorFollowed) return;
    const yesterday = shiftDay(today, -1);
    const s = { ...scheduleFromForm(), start_date: anchor, last_day: false };
    next.value = nextAfter(s, anchor > yesterday ? anchor : yesterday);
  }

  // ---- Fill in
  fillCategories(values.category_id);
  const startMode = values.payment_mode || profile?.default_payment_mode || null;
  const startAccount = values.account_id
    || open.find((a) => a.id === profile?.default_account_id)?.id
    || (startMode === 'cash' ? open.find((a) => a.type === 'cash') : nonCashDefault())?.id
    || open[0]?.id;
  fillAccounts(startAccount);
  if (startMode) mode.value = startMode;
  else syncModeToAccount();
  fillUnits();
  unit.value = values.unit || 'month';
  if (values.to_account_id) fillTo(values.to_account_id);
  showKind();
  followAnchor();
  refreshSchedule();
  refreshWhen();
  refreshEnds();
  if (rule?.handled_through) next.min = shiftDay(rule.handled_through, 1);

  // ---- Save
  function read() {
    const kind = type();
    const paise = parseRupeesToPaise(amount.value);
    if (paise === null) return { error: t('Enter an amount greater than ₹0, like 250 or 1,299.50.'), field: amount };
    const s = scheduleFromForm();
    const n = Number(every.value);
    if (!Number.isInteger(n) || n < 1 || n > MAX_EVERY[s.unit]) {
      return { error: t('Repeat every 1 to {max} {unit}.', { max: formatCount(MAX_EVERY[s.unit]), unit: unitLabel(s.unit, MAX_EVERY[s.unit]) }), field: every };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next.value)) return { error: t('Pick the next date.'), field: next };
    if (rule?.handled_through && next.value <= rule.handled_through) {
      return { error: t('Pick a date after {date}, the last one already handled.', { date: formatDate(rule.handled_through) }), field: next };
    }
    const ends = form.querySelector('input[name="rule-ends"]:checked').value;
    let end_date = null;
    let max_count = null;
    let total_paise = null;
    let already_paid_paise = 0;
    if (ends === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate.value)) return { error: t('Pick the end date.'), field: endDate };
      if (endDate.value < next.value) return { error: t('The end date can’t be before the next date.'), field: endDate };
      end_date = endDate.value;
    } else if (ends === 'count') {
      const count = Number(endCount.value);
      if (!Number.isInteger(count) || count < 1 || count > 1000) return { error: t('Enter how many times, from 1 to 1,000.'), field: endCount };
      max_count = count;
    } else if (ends === 'total') {
      total_paise = parseRupeesToPaise(planTotal.value);
      if (total_paise === null) return { error: t('Enter the total to pay, like 30,000.'), field: planTotal.value ? planTotal : planCount };
      already_paid_paise = planAlready.value.trim() ? parseRupeesToPaise(planAlready.value) : 0;
      if (already_paid_paise === null) return { error: t('Enter what was paid before, like 10,000, or leave it empty.'), field: planAlready };
      const paid = already_paid_paise + Number(rule?.paid_paise || 0);
      if (paid >= total_paise) {
        return { error: t('The total has to be more than what’s paid already ({amount}).', { amount: formatPaise(paid) }), field: planTotal };
      }
    }
    if (!account.value) return { error: t('Pick an account.'), field: account };

    const data = {
      type: kind,
      amount_paise: paise,
      amount_varies: varies.checked,
      account_id: account.value,
      every: n,
      unit: s.unit,
      last_day: s.last_day,
      end_date,
      max_count,
      total_paise,
      already_paid_paise,
      auto_add: !varies.checked && form.querySelector('input[name="rule-when"]:checked').value === 'auto',
      note: note.value.trim() || null,
    };
    if (kind === 'transfer') {
      if (!toAccount.value) return { error: t('Add a second account on the Accounts page to move money between them.'), field: toAccount };
      if (toAccount.value === account.value) return { error: t('Pick two different accounts.'), field: toAccount };
      Object.assign(data, { to_account_id: toAccount.value, category_id: null, payment_mode: null });
    } else {
      if (!category.value) return { error: t('Pick a category.'), field: category };
      Object.assign(data, { to_account_id: null, category_id: category.value, payment_mode: mode.value });
    }
    data.name = (name.value.trim().replace(/\s+/g, ' ') || suggestedName()).slice(0, 60);

    // A new rule starts on the date picked. An edited one keeps its own
    // start (so "the 31st" stays the 31st) unless its date or schedule
    // changed.
    const scheduleChanged = !rule || next.value !== rule.next_due || s.unit !== rule.unit || n !== rule.every || s.last_day !== rule.last_day;
    if (scheduleChanged) data.start_date = next.value;
    return { data };
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(error, '');
    const { data, error: message, field: bad } = read();
    if (message) {
      setFormError(error, message);
      bad?.focus();
      return;
    }
    setBusy(save, true, rule ? t('Saving…') : t('Adding…'));
    try {
      const saved = rule ? await updateRule(rule.id, data) : await createRule(data);
      dialog.close();
      onSaved?.(saved, { created: !rule });
    } catch (err) {
      console.error(err);
      setBusy(save, false);
      setFormError(error, friendlyDbError(err, ruleErrors()));
    }
  });

  pauseButton.addEventListener('click', async () => {
    setFormError(error, '');
    setBusy(pauseButton, true);
    try {
      const saved = await updateRule(rule.id, { paused: !rule.paused });
      dialog.close();
      onSaved?.(saved, { paused: saved.paused, resumed: !saved.paused });
    } catch (err) {
      console.error(err);
      setBusy(pauseButton, false);
      setFormError(error, friendlyDbError(err, ruleErrors()));
    }
  });

  removeButton.addEventListener('click', () => {
    confirmBox.hidden = false;
    removeButton.hidden = true;
    keep.focus();
  });
  keep.addEventListener('click', () => {
    confirmBox.hidden = true;
    removeButton.hidden = false;
    removeButton.focus();
  });
  confirmDelete.addEventListener('click', async () => {
    setBusy(confirmDelete, true, t('Deleting…'));
    try {
      await deleteRule(rule.id);
      dialog.close();
      onDeleted?.(rule.id);
    } catch (err) {
      console.error(err);
      setBusy(confirmDelete, false);
      setFormError(error, friendlyDbError(err, ruleErrors()));
    }
  });

  dialog.showModal();
  (rule ? name : amount).focus();
}
