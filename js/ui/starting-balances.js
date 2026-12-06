// "Starting balances": the month tracking starts, and what each account
// held then. Used by the dashboard and the profile page. Everything is saved
// in one go (set_starting_balances), so the totals never go half-updated.

import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { el, setBusy, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, paiseToInput, parseSignedRupeesToPaise, currentMonthKey, isValidMonthKey } from '../utils/format.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { accountName, isCard, setStartingBalances } from '../services/accounts.js?v=__ASSET_VERSION__';
import { accountBadge } from './account-icons.js?v=__ASSET_VERSION__';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

let dialog = null;

// accounts: the user's accounts
// startMonth: '2026-11-01' or null
// onSaved({ startMonth, accounts }): called with the saved values
export function openStartingBalances({ accounts, startMonth, onSaved }) {
  if (!dialog) {
    dialog = el('dialog', { className: 'sheet', id: 'opening-dialog', 'aria-labelledby': 'opening-dialog-title' });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.body.append(dialog);
  }

  // Archived accounts come last: their balances still count in the totals.
  const shown = [...accounts.filter((a) => !a.archived), ...accounts.filter((a) => a.archived)];
  const closeButton = el('button', { type: 'button', className: 'icon-btn', 'aria-label': t('Close') });
  closeButton.innerHTML = CLOSE_ICON;
  closeButton.addEventListener('click', () => dialog.close());

  const month = el('input', {
    id: 'opening-month', name: 'month', type: 'month', required: true,
    'aria-describedby': 'opening-month-hint',
  });
  month.value = (startMonth || '').slice(0, 7) || currentMonthKey();

  // One amount per account. Cards ask for what was owed, as a positive
  // number; it is stored negative (money you owe).
  const rows = shown.map((account) => {
    const card = isCard(account);
    const id = `opening-${account.id}`;
    const stored = Number(account.opening_balance_paise || 0);
    const input = el('input', {
      id, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00',
      dataset: { account: account.id, card: card ? '1' : '' },
    });
    input.value = stored ? paiseToInput(card ? -stored : stored) : '';
    return el('div', { className: 'opening-row' },
      accountBadge(account, { size: 'sm' }),
      el('label', { for: id, className: 'opening-name' },
        accountName(account),
        card ? el('span', { className: 'opening-sub', text: t('Amount owed') }) : null,
        account.archived ? el('span', { className: 'opening-sub', text: t('Archived') }) : null,
      ),
      el('div', { className: 'amount-input amount-input-sm' }, el('span', { 'aria-hidden': 'true', text: '₹' }), input),
    );
  });

  const total = el('output', { className: 'opening-total-value', 'aria-live': 'polite' });
  const error = el('p', { className: 'form-error', id: 'opening-error', role: 'alert', hidden: true });
  const save = el('button', { type: 'submit', className: 'btn btn-primary', id: 'save-opening', text: t('Save starting balances') });
  const cancel = el('button', { type: 'button', className: 'btn btn-ghost', text: t('Cancel') });
  cancel.addEventListener('click', () => dialog.close());

  // Reads every amount; returns { balances, total } or { error }.
  const read = () => {
    const balances = [];
    let sum = 0;
    for (const input of dialog.querySelectorAll('input[data-account]')) {
      const raw = input.value.trim();
      const parsed = raw === '' ? 0 : parseSignedRupeesToPaise(raw);
      if (parsed === null) return { error: input };
      const paise = input.dataset.card ? -parsed : parsed;
      balances.push({ account_id: input.dataset.account, opening_balance_paise: paise });
      sum += paise;
    }
    return { balances, total: sum };
  };

  const showTotal = () => {
    const result = read();
    total.textContent = result.error ? '—' : formatPaise(result.total);
  };

  const form = el('form', { novalidate: true },
    el('header', { className: 'sheet-head' },
      el('h2', { id: 'opening-dialog-title', text: t('Starting balances') }),
      closeButton,
    ),
    el('div', { className: 'sheet-body stack' },
      el('p', { className: 'sheet-lede', text: t('What each account held when you started tracking. Every month carries forward from here.') }),
      el('div', { className: 'field' },
        el('label', { for: 'opening-month', text: t('Tracking since') }),
        month,
        el('p', { className: 'field-hint', id: 'opening-month-hint', text: t("Months before this one aren't carried forward.") }),
      ),
      el('fieldset', { className: 'opening-accounts' },
        el('legend', { text: t('Balance on the 1st of that month') }),
        ...rows,
        el('p', { className: 'field-hint', text: t('Put a minus sign in front if an account was overdrawn, like -5000.') }),
      ),
      el('p', { className: 'opening-total' }, el('span', { text: t('Total') }), total),
      el('p', { className: 'field-hint' },
        el('a', { href: 'accounts.html', text: t('Add or rename accounts') }),
      ),
      error,
    ),
    el('footer', { className: 'sheet-foot' }, el('span', { className: 'spacer' }), cancel, save),
  );

  form.addEventListener('input', showTotal);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(error, '');
    const monthKey = month.value;
    if (!isValidMonthKey(monthKey)) {
      setFormError(error, t('Pick the month you started tracking from.'));
      month.focus();
      return;
    }
    const result = read();
    if (result.error) {
      setFormError(error, t('Enter amounts like 25000 or -5,000.50. Leave an account empty for ₹0.'));
      result.error.focus();
      return;
    }
    setBusy(save, true, t('Saving…'));
    try {
      await setStartingBalances(`${monthKey}-01`, result.balances);
    } catch (err) {
      console.error(err);
      setBusy(save, false);
      setFormError(error, friendlyDbError(err));
      return;
    }
    setBusy(save, false);
    dialog.close();
    const byId = new Map(result.balances.map((b) => [b.account_id, b.opening_balance_paise]));
    onSaved?.({
      startMonth: `${monthKey}-01`,
      accounts: accounts.map((a) => (byId.has(a.id) ? { ...a, opening_balance_paise: byId.get(a.id) } : a)),
    });
  });

  dialog.replaceChildren(form);
  showTotal();
  dialog.showModal();
  (rows.length ? dialog.querySelector('input[data-account]') : month).focus();
}
