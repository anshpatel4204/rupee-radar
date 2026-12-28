// Pay a card's bill (v4.3): the whole bill, the minimum or another amount,
// from a bank, cash or wallet account. Saved as a transfer to the card.

import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { el, setBusy, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatPaise, paiseToInput, parseRupeesToPaise, todayISO } from '../utils/format.js?v=__ASSET_VERSION__';
import { accountName, isCard, sortAccounts } from '../services/accounts.js?v=__ASSET_VERSION__';
import { createTransaction } from '../services/transactions.js?v=__ASSET_VERSION__';
import { billPayers } from '../services/cards.js?v=__ASSET_VERSION__';
import { shortDate } from './card-view.js?v=__ASSET_VERSION__';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

let dialog = null;

// The account a bill is usually paid from: the card's recurring bill
// payment, else the last payment into it, else the first bank account.
export function usualPayer(card, { accounts, rules = [], txns = [] }) {
  const open = accounts.filter((a) => !a.archived && !isCard(a));
  const has = (id) => open.some((a) => a.id === id);
  const rule = billPayers(rules, card.id).find((r) => has(r.account_id));
  if (rule) return rule.account_id;
  const last = txns
    .filter((x) => x.type === 'transfer' && x.to_account_id === card.id && has(x.account_id))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (last) return last.account_id;
  return (open.find((a) => a.type === 'bank') || open[0])?.id || null;
}

// What paying `paise` does to this bill, in a sentence.
export function payEffect(cycle, paise) {
  if (!cycle || cycle.status === 'none' || cycle.status === 'paid') {
    return { tone: 'plain', text: t('Counts towards the next bill.') };
  }
  if (paise >= cycle.left) {
    return paise > cycle.left
      ? { tone: 'good', text: t('Clears the bill. The extra {amount} counts towards the next one.', { amount: formatPaise(paise - cycle.left) }) }
      : { tone: 'good', text: t('Clears the bill. No interest.') };
  }
  if (paise >= cycle.minimumLeft) {
    return { tone: 'warn', text: t('Covers the minimum, so no late fee. Interest is charged on the bill until it’s cleared.') };
  }
  return { tone: 'bad', text: t('Less than the minimum: the bank may add a late fee as well as interest.') };
}

// card, summary (utils/cards.js), accounts, rules, txns: the card entries.
// onPaid({ amount, entry }) after it's saved.
export function openPayBill({ card, summary, accounts, rules = [], txns = [], onPaid }) {
  if (!dialog) {
    dialog = el('dialog', { className: 'sheet sheet-small', id: 'pay-bill', 'aria-labelledby': 'pay-bill-title' });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
  }
  const cycle = summary.cycle;
  const billed = cycle && (cycle.status === 'due' || cycle.status === 'overdue');
  const name = accountName(card);

  // Choices: the bill, the minimum (when it's less), or what's owed.
  const choices = [];
  if (billed) {
    choices.push({ key: 'full', label: t('Full bill'), amount: cycle.left });
    if (cycle.minimumLeft > 0 && cycle.minimumLeft < cycle.left) choices.push({ key: 'min', label: t('Minimum'), amount: cycle.minimumLeft });
  }
  if (summary.owed > 0 && (!billed || summary.owed !== cycle.left)) {
    choices.push({ key: 'owed', label: t('All owed now'), amount: summary.owed });
  }
  choices.push({ key: 'other', label: t('Other amount'), amount: null });

  const amount = el('input', {
    id: 'pay-amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', 'aria-describedby': 'pay-effect',
  });
  const effect = el('p', { className: 'pay-effect', id: 'pay-effect', 'aria-live': 'polite' });
  const radios = choices.map((choice, i) => {
    const input = el('input', { type: 'radio', name: 'pay-choice', value: choice.key, checked: i === 0 });
    input.addEventListener('change', () => {
      if (choice.amount !== null) amount.value = paiseToInput(choice.amount);
      else {
        amount.value = '';
        amount.focus();
      }
      showEffect();
    });
    return el('label', { className: 'pay-choice' },
      input,
      el('span', { className: 'pay-choice-label', text: choice.label }),
      choice.amount !== null ? el('span', { className: 'pay-choice-amount', text: formatPaise(choice.amount) }) : null,
    );
  });
  const first = choices[0];
  amount.value = first.amount !== null ? paiseToInput(first.amount) : '';

  const payers = sortAccounts(accounts.filter((a) => !a.archived && !isCard(a)));
  const from = el('select', { id: 'pay-from' },
    payers.map((a) => el('option', { value: a.id, text: accountName(a) })),
  );
  const usual = usualPayer(card, { accounts, rules, txns });
  if (usual) from.value = usual;
  const date = el('input', { id: 'pay-date', type: 'date', value: todayISO(), max: todayISO(), required: true });
  const error = el('p', { className: 'form-error', role: 'alert', hidden: true });

  function showEffect() {
    const paise = parseRupeesToPaise(amount.value);
    if (paise === null) {
      effect.textContent = '';
      effect.className = 'pay-effect';
      return;
    }
    const { tone, text } = payEffect(cycle, paise);
    effect.textContent = text;
    effect.className = `pay-effect is-${tone}`;
  }
  amount.addEventListener('input', () => {
    const paise = parseRupeesToPaise(amount.value);
    const match = choices.find((c) => c.amount !== null && c.amount === paise);
    const pick = match ? match.key : 'other';
    radios.forEach((label) => {
      const input = label.querySelector('input');
      input.checked = input.value === pick;
    });
    showEffect();
  });

  const close = el('button', { type: 'button', className: 'icon-btn', 'aria-label': t('Close') });
  close.innerHTML = CLOSE_ICON;
  close.addEventListener('click', () => dialog.close());
  const save = el('button', { type: 'submit', className: 'btn btn-primary', id: 'save-pay', text: t('Pay bill') });

  const lede = billed
    ? t('{name}: {amount} to pay by {date}.', { name, amount: formatPaise(cycle.left), date: shortDate(cycle.due) })
    : summary.owed > 0
      ? t('{name}: {amount} owed. Nothing is billed yet.', { name, amount: formatPaise(summary.owed) })
      : t('{name}: nothing owed.', { name });

  const form = el('form', { novalidate: true },
    el('header', { className: 'sheet-head' }, el('h2', { id: 'pay-bill-title', text: t('Pay card bill') }), close),
    el('div', { className: 'sheet-body stack' },
      el('p', { className: 'sheet-lede', text: lede }),
      el('fieldset', { className: 'pay-choices' },
        el('legend', { className: 'visually-hidden', text: t('How much') }),
        radios,
      ),
      el('div', { className: 'field' },
        el('label', { for: 'pay-amount', text: t('Amount') }),
        el('div', { className: 'amount-input' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amount),
        effect,
      ),
      el('div', { className: 'field-row' },
        el('div', { className: 'field' }, el('label', { for: 'pay-from', text: t('Pay from') }), from),
        el('div', { className: 'field' }, el('label', { for: 'pay-date', text: t('Date') }), date),
      ),
      error,
    ),
    el('footer', { className: 'sheet-foot' },
      el('span', { className: 'spacer' }),
      el('button', { type: 'button', className: 'btn btn-ghost', text: t('Cancel'), onclick: () => dialog.close() }),
      save,
    ),
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(error, '');
    const paise = parseRupeesToPaise(amount.value);
    if (paise === null) {
      setFormError(error, t('Enter an amount greater than ₹0, like 250 or 1,299.50.'));
      amount.focus();
      return;
    }
    if (!from.value) {
      setFormError(error, t('Add a bank, cash or wallet account to pay from.'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || date.value > todayISO()) {
      setFormError(error, t('Pick a date up to today.'));
      date.focus();
      return;
    }
    setBusy(save, true, t('Saving…'));
    try {
      const entry = await createTransaction({
        type: 'transfer',
        amount_paise: paise,
        account_id: from.value,
        to_account_id: card.id,
        category_id: null,
        payment_mode: null,
        date: date.value,
        note: t('{name} bill', { name }),
      });
      dialog.close();
      await onPaid?.({ amount: paise, entry });
    } catch (err) {
      console.error(err);
      setBusy(save, false);
      setFormError(error, friendlyDbError(err));
    }
  });

  dialog.replaceChildren(form);
  showEffect();
  if (!payers.length) {
    save.disabled = true;
    setFormError(error, t('Add a bank, cash or wallet account to pay from.'));
  }
  if (!dialog.open) dialog.showModal();
  amount.focus();
  amount.select();
}
