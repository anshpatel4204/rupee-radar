// How a budget is drawn and described (v4.1), shared by the Budgets page,
// the Budgets card on the dashboard and the alerts after saving an entry.

import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, formatCount } from '../utils/format.js?v=__ASSET_VERSION__';

export const percent = (used) => `${formatCount(Math.round(used * 100))}%`;

// i18n: English keys, translated where shown
export const LEVEL_LABEL = { ok: 'On track', warn: 'Getting close', over: 'Over budget' };

// The bar: what's spent, then the recurring payments still to come
// (striped), and a mark for today: where spending at an even pace would be.
export function budgetBar(s, { name }) {
  const fill = Math.min(s.spent / s.limit, 1);
  const ahead = s.committed ? Math.min(s.committed / s.limit, 1 - fill) : 0;
  const parts = [t('{spent} of {limit} spent, {percent}', { spent: formatPaise(s.spent), limit: formatPaise(s.limit), percent: percent(s.used) })];
  if (s.committed) parts.push(t('{amount} of recurring payments still to come', { amount: formatPaise(s.committed) }));
  const node = el('div', { className: 'bud-bar', role: 'img', 'aria-label': `${name}: ${parts.join('; ')}` });
  const fillNode = el('span', { className: 'bud-fill' });
  fillNode.style.setProperty('--w', `${(fill * 100).toFixed(2)}%`);
  node.append(fillNode);
  if (ahead > 0.001) {
    const stripe = el('span', { className: 'bud-ahead' });
    stripe.style.setProperty('--x', `${(fill * 100).toFixed(2)}%`);
    stripe.style.setProperty('--w', `${(ahead * 100).toFixed(2)}%`);
    node.append(stripe);
  }
  if (s.current) {
    const mark = el('span', { className: 'bud-today' });
    mark.style.setProperty('--x', `${(s.elapsed * 100).toFixed(2)}%`);
    node.append(mark);
  }
  return node;
}

// One line saying what matters most about a budget right now.
export function verdict(s) {
  if (s.level === 'over') return t('Over by {amount}.', { amount: formatPaise(s.over) });
  if (!s.current) return t('Under by {amount}.', { amount: formatPaise(s.left) });
  if (s.free < 0) return t('Recurring payments still to come will take it over by {amount}.', { amount: formatPaise(-s.free) });
  if (s.projected === null) return '';
  if (s.projected > s.limit) {
    return t('At this pace, about {amount} by the month’s end: {over} over.', { amount: formatPaise(s.projected), over: formatPaise(s.projected - s.limit) });
  }
  return t('On pace: about {amount} by the month’s end.', { amount: formatPaise(s.projected) });
}

export function verdictTone(s) {
  if (s.level === 'over' || s.free < 0 || (s.projected !== null && s.projected > s.limit)) return 'is-bad';
  if (!s.current || s.level === 'ok') return 'is-good';
  return '';
}

// "₹1,800 left · ₹150 a day · ₹1,500 still to come", or "Over by ₹300".
export function rowLine(s) {
  if (s.level === 'over') return t('Over by {amount}', { amount: formatPaise(s.over) });
  const bits = [t('{amount} left', { amount: formatPaise(s.left) })];
  if (s.current && s.perDay > 0) bits.push(t('{amount} a day', { amount: formatPaise(s.perDay) }));
  if (s.committed) bits.push(t('{amount} still to come', { amount: formatPaise(s.committed) }));
  return bits.join(' · ');
}

export function categoryDot(category) {
  const node = el('span', { className: 'bud-dot', 'aria-hidden': 'true' });
  if (/^#[0-9a-f]{6}$/i.test(category?.color || '')) node.style.setProperty('--dot', category.color);
  return node;
}
