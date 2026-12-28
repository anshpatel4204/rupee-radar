// "Due now": the dates of ask-first recurring rules that have come, each
// with its amount (change it if this time is different), Add and Skip.
// A card on the Recurring page; tickets in the dashboard's Due soon card.

import { t, tp, categoryName } from '../i18n.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { formatDate, formatCount, formatPaise, paiseToInput, parseRupeesToPaise, todayISO, dateLocale } from '../utils/format.js?v=__ASSET_VERSION__';
import { accountName } from '../services/accounts.js?v=__ASSET_VERSION__';
import { handleDue } from '../services/recurring.js?v=__ASSET_VERSION__';
import { datesUntil, isEnded, isPlan, planLeft, nextAmount, planNotice } from '../utils/recurring.js?v=__ASSET_VERSION__';
import { REPEAT_ICON, TRANSFER_ICON } from './account-icons.js?v=__ASSET_VERSION__';
import { leave } from '../utils/motion.js?v=__ASSET_VERSION__';

// The ask-first rules with a date that has come, oldest first.
export function dueRules(rules, today = todayISO()) {
  return rules
    .filter((r) => !r.auto_add && !r.paused && !isEnded(r) && r.next_due <= today)
    .sort((a, b) => a.next_due.localeCompare(b.next_due) || a.name.localeCompare(b.name));
}

// container: where the card goes (emptied when nothing is due).
// rules, accounts, categories: the user's.
// onHandled({ rule, action, date, amount, message }): after an Add or a Skip
// (amount: what was added; message: what was said).
// onToast(message): to say what happened.
// link: show "All recurring payments".
// variant: 'card' (a card with its own heading) or 'tickets' (just the
// tickets, for a card that has its heading already).
// amountFor(rule): { amount, note } to put in instead of the usual amount
// (a card's bill for the payment that pays it), or null.
// Returns how many are due.
export function renderDueList(container, { rules, accounts, categories, onHandled, onToast, link = false, variant = 'card', amountFor = null }) {
  const today = todayISO();
  const due = dueRules(rules, today);
  if (!due.length) {
    container.replaceChildren();
    return 0;
  }

  const rows = due.map((rule) => dueRow(rule, { today, accounts, categories, onHandled, onToast, variant, suggested: amountFor?.(rule) || null }));
  if (variant === 'tickets') {
    container.replaceChildren(el('ul', { className: 'ticket-list', 'aria-label': t('Due now') }, rows));
    return due.length;
  }
  const titleId = 'due-title';
  container.replaceChildren(
    el('section', { className: 'due-card', 'aria-labelledby': titleId },
      el('div', { className: 'due-head' },
        el('h2', { id: titleId },
          t('Due now'), ' ',
          el('span', { className: 'due-count', text: formatCount(due.length) }),
        ),
        link ? el('a', { className: 'btn-text', href: 'recurring.html', text: t('All recurring payments') }) : null,
      ),
      el('p', { className: 'due-hint', text: t('These ask before they’re added. Change the amount if this time is different, or skip it.') }),
      el('ul', { className: 'due-list' }, rows),
    ),
  );
  return due.length;
}

// The stub of a ticket: the day of the month, and the weekday under it.
const weekdayFormats = new Map();
export function ticketStub(iso) {
  const locale = dateLocale();
  if (!weekdayFormats.has(locale)) weekdayFormats.set(locale, new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }));
  const weekday = weekdayFormats.get(locale).format(new Date(`${iso}T00:00:00Z`));
  return el('span', { className: 'ticket-stub', 'aria-hidden': 'true' },
    el('strong', { text: String(Number(iso.slice(8, 10))) }),
    el('span', { text: weekday }),
  );
}

function dueRow(rule, { today, accounts, categories, onHandled, onToast, variant, suggested }) {
  const more = datesUntil(rule, today).length - 1;
  const account = (id) => accountName(accounts.find((a) => a.id === id)) || '—';
  const category = categories.find((c) => c.id === rule.category_id);
  const where = rule.type === 'transfer'
    ? `${account(rule.account_id)} → ${account(rule.to_account_id)}`
    : [category ? categoryName(category) : null, account(rule.account_id)].filter(Boolean).join(', ');
  const when = rule.next_due === today
    ? t('Due today')
    : t('Due since {date}', { date: formatDate(rule.next_due, { sameYearShort: true }) });
  // A plan says what's left, rather than how many dates.
  const left = planLeft(rule);
  const progress = suggested?.note
    || (isPlan(rule)
      ? t('{amount} left to pay', { amount: formatPaise(left) })
      : more > 0 ? tp(more, '{count} more after this', '{count} more after this', { count: formatCount(more) }) : null);

  const icon = el('span', { className: `rule-icon${rule.type === 'transfer' ? ' is-transfer' : ''}`, 'aria-hidden': 'true' });
  icon.innerHTML = rule.type === 'transfer' ? TRANSFER_ICON : REPEAT_ICON;
  if (category && /^#[0-9a-f]{6}$/i.test(category.color)) icon.style.setProperty('--dot', category.color);

  const inputId = `due-amount-${rule.id}`;
  const amount = el('input', {
    id: inputId, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00',
    'aria-label': t('Amount for {name}', { name: rule.name }),
  });
  amount.value = paiseToInput(suggested?.amount ?? nextAmount(rule));
  const add = el('button', { type: 'button', className: 'btn btn-primary btn-small due-add', text: t('Add') });
  const skip = el('button', { type: 'button', className: 'btn btn-ghost btn-small due-skip', text: t('Skip') });
  const error = el('p', { className: 'due-error', role: 'alert', hidden: true });

  const sign = rule.type === 'income' ? 'is-income' : rule.type === 'expense' ? 'is-expense' : 'is-transfer';
  const row = variant === 'tickets'
    ? el('li', { className: `ticket is-due ${sign}` },
        ticketStub(rule.next_due),
        el('div', { className: 'ticket-body' },
          el('div', { className: 'ticket-top' },
            el('span', { className: 'ticket-name', text: rule.name }),
            el('div', { className: 'amount-input amount-input-sm ticket-input' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amount),
          ),
          el('p', { className: 'ticket-meta' },
            el('span', { className: 'ticket-when', text: when }),
            progress ? el('span', { className: isPlan(rule) ? 'ticket-left' : null, text: progress }) : null,
            el('span', { text: where }),
          ),
          el('div', { className: 'ticket-actions' }, add, skip),
          error,
        ),
      )
    : el('li', { className: `due-row ${sign}` },
        icon,
        el('div', { className: 'due-main' },
          el('span', { className: 'due-name', text: rule.name }),
          el('span', { className: 'due-meta' },
            el('span', { className: 'due-when', text: when }),
            progress ? el('span', { className: isPlan(rule) ? 'due-left' : 'due-more', text: progress }) : null,
            el('span', { text: where }),
          ),
        ),
        el('div', { className: 'due-controls' },
          el('div', { className: 'amount-input amount-input-sm' }, el('span', { 'aria-hidden': 'true', text: '₹' }), amount),
          add,
          skip,
        ),
        error,
      );

  const busy = (on) => {
    for (const b of [add, skip]) b.disabled = on;
    amount.disabled = on;
    row.classList.toggle('is-busy', on);
  };

  async function act(action) {
    error.hidden = true;
    let paise = null;
    if (action === 'add') {
      paise = parseRupeesToPaise(amount.value);
      if (paise === null) {
        error.textContent = t('Enter an amount greater than ₹0, like 250 or 1,299.50.');
        error.hidden = false;
        amount.focus();
        return;
      }
      // Not more than what's left on a plan.
      if (isPlan(rule) && paise > left) {
        error.textContent = t('Only {amount} is left to pay. Enter {amount} or less.', { amount: formatPaise(left) });
        error.hidden = false;
        amount.value = paiseToInput(left);
        amount.focus();
        return;
      }
    }
    // Worked out before: the rule changes once this is handled.
    const notice = planNotice(rule, action === 'add' ? paise : 0);
    busy(true);
    try {
      await handleDue(rule.id, rule.next_due, action, action === 'add' ? paise : null);
      await leave(row);
      const message = notice || (action === 'add'
        ? t('“{name}” added for {date}', { name: rule.name, date: formatDate(rule.next_due, { sameYearShort: true }) })
        : t('“{name}” skipped for {date}', { name: rule.name, date: formatDate(rule.next_due, { sameYearShort: true }) }));
      onToast?.(message);
      // amount and message: so the page can add a budget alert (v4.1).
      await onHandled?.({ rule, action, date: rule.next_due, amount: action === 'add' ? paise : null, message });
    } catch (err) {
      busy(false);
      if (err?.code === '55000' || (err?.code === '22023' && err?.hint === 'plan_left')) {
        // Another tab or device handled this date first.
        onToast?.(t('That one was already handled. Showing the latest.'));
        await onHandled?.({ rule, action: 'refresh', date: rule.next_due });
        return;
      }
      console.error(err);
      error.textContent = friendlyDbError(err);
      error.hidden = false;
    }
  }

  add.addEventListener('click', () => act('add'));
  skip.addEventListener('click', () => act('skip'));
  amount.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      act('add');
    }
  });
  return row;
}
