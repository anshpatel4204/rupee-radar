// The budget sheet (v4.1): add a budget (the monthly total or a money-out
// category), change its limit, or remove it. Changes start this month;
// earlier months keep their limits.

import { t, categoryName } from '../i18n.js?v=__ASSET_VERSION__';
import { el, setBusy, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, formatMonthName, paiseToInput, parseRupeesToPaise } from '../utils/format.js?v=__ASSET_VERSION__';
import { setBudget } from '../services/budgets.js?v=__ASSET_VERSION__';
import { TOTAL } from '../utils/budgets.js?v=__ASSET_VERSION__';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

let dialog = null;

// target: TOTAL or a category id; null to pick one from `choices`.
// fresh: the target has no budget yet (it's being added, not changed).
// choices: [{ id: TOTAL | category id, category }] that have no budget yet
//          (the "What for" list when target is null).
// limits, spent, suggested: Maps by TOTAL or category id.
// month: 'YYYY-MM' (this month). onSaved(message) after a change.
export function openBudgetDialog({ target = null, fresh = false, choices = [], categories = [], limits, spent, suggested, month, onSaved }) {
  if (!dialog) {
    dialog = el('dialog', { className: 'sheet sheet-small', id: 'budget-dialog', 'aria-labelledby': 'budget-title' });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
  }

  const choosing = target === null;
  const adding = choosing || fresh;
  const byId = new Map(categories.map((c) => [c.id, c]));
  const nameOf = (k) => (k === TOTAL ? t('All money out') : categoryName(byId.get(k)));
  const title = choosing ? t('Add a budget') : target === TOTAL ? t('Monthly total') : t('{name} budget', { name: nameOf(target) });

  const what = el('select', { id: 'budget-what', 'aria-describedby': 'budget-facts' });
  for (const choice of choices) {
    what.append(el('option', {
      value: choice.id,
      text: choice.id === TOTAL ? t('All money out (monthly total)') : categoryName(choice.category),
    }));
  }
  const amount = el('input', {
    id: 'budget-amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', required: true,
    'aria-describedby': 'budget-facts',
  });
  const facts = el('div', { className: 'budget-facts', id: 'budget-facts', 'aria-live': 'polite' });
  const error = el('p', { className: 'form-error', role: 'alert', hidden: true });

  const close = el('button', { type: 'button', className: 'icon-btn', 'aria-label': t('Close') });
  close.innerHTML = CLOSE_ICON;
  close.addEventListener('click', () => dialog.close());
  const cancel = el('button', { type: 'button', className: 'btn btn-ghost', text: t('Cancel') });
  cancel.addEventListener('click', () => dialog.close());
  const save = el('button', { type: 'submit', className: 'btn btn-primary', id: 'save-budget', text: adding ? t('Add budget') : t('Save') });
  const remove = el('button', { type: 'button', className: 'btn btn-ghost btn-danger', id: 'remove-budget', text: t('Remove'), hidden: adding });

  const current = () => (choosing ? what.value : target);

  // Spent so far, and a suggestion from the last three months.
  function refresh() {
    const k = current();
    const spentNow = spent.get(k) || 0;
    const tip = suggested.get(k);
    const items = [el('p', { text: t('Spent so far in {month}: {amount}', { month: formatMonthName(month), amount: formatPaise(spentNow) }) })];
    if (tip) {
      items.push(el('p', { className: 'budget-tip' },
        el('span', { text: t('The last 3 months: about {amount} a month.', { amount: formatPaise(tip) }) }),
        ' ',
        el('button', {
          type: 'button',
          className: 'btn-text budget-use',
          text: t('Use {amount}', { amount: formatPaise(tip) }),
          onclick: () => {
            amount.value = paiseToInput(tip);
            amount.focus();
          },
        }),
      ));
    }
    facts.replaceChildren(...items);
  }

  const startsNote = el('p', { className: 'budget-starts', text: t('Starts in {month}. Earlier months keep their limits.', { month: formatMonthName(month) }) });

  const form = el('form', { novalidate: true },
    el('header', { className: 'sheet-head' }, el('h2', { id: 'budget-title', text: title }), close),
    el('div', { className: 'sheet-body stack' },
      choosing ? el('div', { className: 'field' }, el('label', { for: 'budget-what', text: t('What for') }), what) : null,
      el('div', { className: 'field' },
        el('label', { for: 'budget-amount', text: t('Limit for the month') }),
        el('div', { className: 'amount-input' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amount),
      ),
      facts,
      startsNote,
      error,
    ),
    el('footer', { className: 'sheet-foot' }, remove, el('span', { className: 'spacer' }), cancel, save),
  );
  dialog.replaceChildren(form);

  if (!adding && limits.has(target)) amount.value = paiseToInput(limits.get(target));
  what.addEventListener('change', refresh);
  refresh();

  async function send(paise, message) {
    setFormError(error, '');
    const button = paise === null ? remove : save;
    setBusy(button, true, paise === null ? t('Removing…') : t('Saving…'));
    try {
      const k = current();
      await setBudget(k === TOTAL ? null : k, paise);
      dialog.close();
      await onSaved?.(message(k));
    } catch (err) {
      console.error(err);
      setBusy(button, false);
      setFormError(error, friendlyDbError(err, {
        22023: t('Enter a limit greater than ₹0.'),
        42501: t('That category can’t have a budget. Pick a money-out category.'),
      }));
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (choosing && !what.value) return;
    const paise = parseRupeesToPaise(amount.value);
    if (paise === null) {
      setFormError(error, t('Enter a limit greater than ₹0, like 5000 or 12,500.'));
      amount.focus();
      return;
    }
    send(paise, (k) => t('{name}: {amount} a month from {month}.', {
      name: k === TOTAL ? t('Monthly total') : nameOf(k),
      amount: formatPaise(paise),
      month: formatMonthName(month),
    }));
  });
  remove.addEventListener('click', () => {
    send(null, (k) => t('{name} budget removed from {month}. Earlier months keep it.', {
      name: k === TOTAL ? t('Monthly total') : nameOf(k),
      month: formatMonthName(month),
    }));
  });

  dialog.showModal();
  if (choosing) what.focus();
  else {
    amount.focus();
    amount.select();
  }
}
