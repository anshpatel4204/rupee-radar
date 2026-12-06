// "Where your money went": one month's money out, split by category.
//
//   ┌ thin strip: each category's share, in the category's own colour ┐
//   ● Rent           ₹12,000.00   71%
//   ████████████████████████████████
//   ● Education       ₹2,500.00   15%
//   ██████
//
// Ranked bars (one hue) compare the categories precisely; the strip shows
// the split at a glance, and each row's dot is its key. Hovering a row or a
// strip segment highlights both. Clicking a row calls onPick(categoryId).

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, formatCount } from '../utils/format.js?v=__ASSET_VERSION__';
import { t, tp, categoryName, compareText } from '../i18n.js?v=__ASSET_VERSION__';

const VISIBLE_ROWS = 6;
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');

// transactions → [{ id, name, color, amount, count }] for money out, largest first
export function expenseByCategory(transactions) {
  const map = new Map();
  for (const txn of transactions) {
    if (txn.type !== 'expense') continue;
    const key = txn.category_id;
    const row = map.get(key) || {
      id: key,
      name: txn.category ? categoryName(txn.category) : t('Uncategorised'),
      color: isHex(txn.category?.color) ? txn.category.color : '#7A7486',
      amount: 0,
      count: 0,
    };
    row.amount += txn.amount_paise;
    row.count += 1;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || compareText(a.name, b.name));
}

const moreText = (n) => tp(n, 'Show {count} more category', 'Show {count} more categories');

function shareText(amount, total) {
  const pct = (amount / total) * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}

export function renderBreakdown(container, { rows, emptyText, onPick, onToggle }) {
  if (!rows.length) {
    container.replaceChildren(
      el('div', { className: 'chart-empty' },
        el('p', { text: emptyText }),
      ),
    );
    return;
  }

  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  const max = rows[0].amount;

  const strip = el('div', { className: 'breakdown-strip', 'aria-hidden': 'true' });
  const segments = new Map();
  const items = new Map();

  const highlight = (id) => {
    container.classList.toggle('has-focus', id !== null);
    for (const [key, seg] of segments) seg.classList.toggle('is-active', key === id);
    for (const [key, item] of items) item.classList.toggle('is-active', key === id);
  };

  for (const r of rows) {
    const seg = el('span', { className: 'breakdown-seg', title: `${r.name}: ${formatPaise(r.amount)}` });
    seg.style.setProperty('--seg', r.color);
    seg.style.flexGrow = String(r.amount);
    seg.addEventListener('pointerenter', () => highlight(r.id));
    seg.addEventListener('pointerleave', () => highlight(null));
    segments.set(r.id, seg);
    strip.append(seg);
  }

  const list = el('ul', { className: 'breakdown-list' });
  for (const r of rows) {
    const dot = el('span', { className: 'breakdown-dot', 'aria-hidden': 'true' });
    dot.style.setProperty('--dot', r.color);

    const fill = el('span', { className: 'breakdown-fill' });
    fill.style.setProperty('--w', `${Math.max((r.amount / max) * 100, 1.5).toFixed(2)}%`);

    const count = tp(r.count, '{count} transaction', '{count} transactions', { count: formatCount(r.count) });
    const button = el('button', {
      type: 'button',
      className: 'breakdown-row',
      'aria-label': t('{name}: {amount}, {share} of money out, {count}. Show these transactions', {
        name: r.name,
        amount: formatPaise(r.amount),
        share: shareText(r.amount, total),
        count,
      }),
      onclick: () => onPick?.(r.id),
    },
      dot,
      el('span', { className: 'breakdown-name', text: r.name }),
      el('span', { className: 'breakdown-amount', text: formatPaise(r.amount) }),
      el('span', { className: 'breakdown-share', text: shareText(r.amount, total) }),
      el('span', { className: 'breakdown-bar', 'aria-hidden': 'true' }, fill),
    );
    button.addEventListener('pointerenter', () => highlight(r.id));
    button.addEventListener('pointerleave', () => highlight(null));
    button.addEventListener('focus', () => highlight(r.id));
    button.addEventListener('blur', () => highlight(null));

    const item = el('li', {}, button);
    if (list.children.length >= VISIBLE_ROWS) item.hidden = true;
    items.set(r.id, item);
    list.append(item);
  }

  const parts = [strip, list];
  const hiddenCount = rows.length - VISIBLE_ROWS;
  if (hiddenCount > 0) {
    const toggle = el('button', {
      type: 'button',
      className: 'btn-text breakdown-more',
      'aria-expanded': 'false',
      text: moreText(hiddenCount),
    });
    toggle.addEventListener('click', () => {
      const expand = toggle.getAttribute('aria-expanded') === 'false';
      onToggle?.(expand); // before the list changes, so the page can measure the layout first
      [...list.children].slice(VISIBLE_ROWS).forEach((li) => { li.hidden = !expand; });
      toggle.setAttribute('aria-expanded', String(expand));
      toggle.textContent = expand ? t('Show fewer') : moreText(hiddenCount);
    });
    parts.push(toggle);
  }

  container.replaceChildren(...parts);
}
