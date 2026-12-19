// "Pay extra": a payment towards an instalment plan on top of its
// instalments (₹10,000 on a ₹5,000 EMI). The dates stay; fewer are needed,
// and the form says how many before it's sent.

import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { el, setBusy, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, paiseToInput, parseRupeesToPaise, todayISO } from '../utils/format.js?v=__ASSET_VERSION__';
import { payExtra } from '../services/recurring.js?v=__ASSET_VERSION__';
import { planLeft, planNotice, planSummary } from '../utils/recurring.js?v=__ASSET_VERSION__';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

let dialog = null;

// rule: the plan. onPaid(message): after the payment, with what to say.
export function openExtraDialog({ rule, onPaid }) {
  if (!dialog) {
    dialog = el('dialog', { className: 'sheet sheet-small', id: 'extra-dialog', 'aria-labelledby': 'extra-title' });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
  }

  const left = planLeft(rule);
  const amount = el('input', {
    id: 'extra-amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', required: true,
    'aria-describedby': 'extra-effect',
  });
  amount.value = paiseToInput(Math.min(Number(rule.amount_paise), left));
  const date = el('input', { id: 'extra-date', type: 'date', required: true });
  date.value = todayISO();
  const effect = el('p', { className: 'extra-effect', id: 'extra-effect', 'aria-live': 'polite' });
  const error = el('p', { className: 'form-error', role: 'alert', hidden: true });

  const close = el('button', { type: 'button', className: 'icon-btn', 'aria-label': t('Close') });
  close.innerHTML = CLOSE_ICON;
  close.addEventListener('click', () => dialog.close());
  const cancel = el('button', { type: 'button', className: 'btn btn-ghost', text: t('Cancel') });
  cancel.addEventListener('click', () => dialog.close());
  const save = el('button', { type: 'submit', className: 'btn btn-primary', id: 'save-extra', text: t('Pay extra') });

  const form = el('form', { novalidate: true },
    el('header', { className: 'sheet-head' },
      el('h2', { id: 'extra-title', text: t('Pay extra towards “{name}”', { name: rule.name }) }),
      close,
    ),
    el('div', { className: 'sheet-body stack' },
      el('p', { className: 'extra-plan', text: planSummary(rule) }),
      el('div', { className: 'field' },
        el('label', { for: 'extra-amount', text: t('Amount') }),
        el('div', { className: 'amount-input' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amount),
        el('button', {
          type: 'button',
          className: 'btn-text extra-all',
          text: t('Pay all that’s left ({amount})', { amount: formatPaise(left) }),
          onclick: () => {
            amount.value = paiseToInput(left);
            refresh();
            amount.focus();
          },
        }),
      ),
      el('div', { className: 'field' }, el('label', { for: 'extra-date', text: t('Date') }), date),
      effect,
      error,
    ),
    el('footer', { className: 'sheet-foot' }, el('span', { className: 'spacer' }), cancel, save),
  );
  dialog.replaceChildren(form);

  // What this payment does to the plan, as it's typed.
  function refresh() {
    const paise = parseRupeesToPaise(amount.value);
    if (paise === null || paise > left) {
      effect.textContent = paise > left ? t('Only {amount} is left to pay. Enter {amount} or less.', { amount: formatPaise(left) }) : '';
      effect.classList.toggle('is-warning', paise > left);
      return;
    }
    effect.classList.remove('is-warning');
    effect.textContent = planNotice(rule, paise, { scheduled: false })
      || t('The plan keeps its dates; its last instalment gets smaller.');
  }
  amount.addEventListener('input', refresh);
  refresh();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(error, '');
    const paise = parseRupeesToPaise(amount.value);
    if (paise === null) {
      setFormError(error, t('Enter an amount greater than ₹0, like 250 or 1,299.50.'));
      amount.focus();
      return;
    }
    if (paise > left) {
      setFormError(error, t('Only {amount} is left to pay. Enter {amount} or less.', { amount: formatPaise(left) }));
      amount.focus();
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) {
      setFormError(error, t('Pick a date.'));
      date.focus();
      return;
    }
    const message = planNotice(rule, paise, { scheduled: false })
      || t('{amount} paid towards “{name}”', { amount: formatPaise(paise), name: rule.name });
    setBusy(save, true, t('Saving…'));
    try {
      await payExtra(rule.id, paise, date.value);
      dialog.close();
      await onPaid?.(message);
    } catch (err) {
      console.error(err);
      setBusy(save, false);
      setFormError(error, friendlyDbError(err, {
        22023: t('That’s more than what’s left on this plan. Reload the page and try again.'),
        55000: t('This plan is already paid off. Reload the page.'),
        P0002: t('That recurring payment no longer exists. Reload the page.'),
      }));
    }
  });

  dialog.showModal();
  amount.focus();
  amount.select();
}
