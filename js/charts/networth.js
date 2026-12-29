// Net worth over time: what all your accounts add up to at the end of each
// month (cash, bank and wallets + savings − what's owed on cards), as one
// line with a soft area under it. Months before you started tracking have
// no point.
//
// Hover, or focus and use the arrow keys, to read any month; the tooltip
// splits the total into its parts.

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, formatMonth, formatMonthShort, formatCompactPaise } from '../utils/format.js?v=__ASSET_VERSION__';
import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { svg, niceScale, tooltip, reduceMotion } from './kit.js?v=__ASSET_VERSION__';

const signed = (paise) => `${paise < 0 ? '−' : ''}${formatPaise(Math.abs(paise))}`;
const compact = (paise) => (paise === 0 ? '₹0' : `${paise < 0 ? '−' : ''}${formatCompactPaise(Math.abs(paise))}`);

// points: [{ key: '2026-12', total, available, savings, cardDues } | { key, total: null }]
export function renderNetWorth(container, { points, hasCards, hasSavings, label }) {
  const width = Math.max(container.clientWidth || 600, 280);
  const height = 240;
  const m = { top: 18, right: 16, bottom: 30, left: 56 };
  const plotW = width - m.left - m.right;
  const plotH = height - m.top - m.bottom;
  const n = points.length;
  const band = plotW / n;
  const x = (i) => m.left + band * i + band / 2;

  const values = points.filter((p) => p.total !== null).map((p) => p.total);
  const hi = Math.max(...values, 0);
  const lo = Math.min(...values, 0);
  // A scale that always includes ₹0, with room above and below. The step
  // comes from the bigger side: sized from the top alone, a net worth below
  // ₹0 in every month gave a step of a fraction of a paisa, and millions of
  // grid lines froze the page (v4.4).
  const { step } = niceScale(Math.max(hi, -lo, 1), 4);
  const top = hi > 0 ? Math.ceil(hi / step) * step : 0;
  const min = lo < 0 ? -Math.ceil(-lo / step) * step : 0;
  const max = top === min ? min + step : top;
  const y = (v) => m.top + ((max - v) / (max - min)) * plotH;

  const root = svg('svg', { class: 'nw-svg', width, height, viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': label });

  const grid = svg('g', { class: 'trend-grid', 'aria-hidden': 'true' });
  for (let v = min; v <= max + step / 2; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: yy, y2: yy, class: v === 0 ? 'baseline' : '' }));
    const text = svg('text', { x: m.left - 8, y: yy, 'text-anchor': 'end', 'dominant-baseline': 'middle' });
    text.textContent = compact(v);
    grid.append(text);
  }
  root.append(grid);

  const xAxis = svg('g', { class: 'trend-x', 'aria-hidden': 'true' });
  const every = band < 26 ? 3 : band < 40 ? 2 : 1;
  points.forEach((p, i) => {
    if ((n - 1 - i) % every) return;
    const text = svg('text', { x: x(i), y: height - 8, 'text-anchor': 'middle' });
    text.textContent = formatMonthShort(p.key);
    xAxis.append(text);
  });
  root.append(xAxis);

  // Runs of tracked months, each drawn as its own line and area.
  const runs = [];
  let run = [];
  points.forEach((p, i) => {
    if (p.total === null) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push(i);
  });
  if (run.length) runs.push(run);

  const animate = !reduceMotion();
  for (const r of runs) {
    const line = r.map((i, j) => `${j ? 'L' : 'M'}${x(i).toFixed(1)},${y(points[i].total).toFixed(1)}`).join(' ');
    const base = y(Math.max(min, Math.min(0, max)));
    const area = `${line} L${x(r[r.length - 1]).toFixed(1)},${base.toFixed(1)} L${x(r[0]).toFixed(1)},${base.toFixed(1)} Z`;
    root.append(svg('path', { d: area, class: 'nw-area', 'aria-hidden': 'true' }));
    const path = svg('path', { d: line, class: 'nw-line', 'aria-hidden': 'true' });
    root.append(path);
    if (animate) {
      requestAnimationFrame(() => {
        const len = path.getTotalLength();
        path.style.strokeDasharray = `${len}`;
        path.style.strokeDashoffset = `${len}`;
        path.getBoundingClientRect();
        path.style.transition = 'stroke-dashoffset 900ms cubic-bezier(.2,.7,.2,1)';
        path.style.strokeDashoffset = '0';
      });
    }
    if (r.length <= 3) r.forEach((i) => root.append(svg('circle', { cx: x(i), cy: y(points[i].total), r: 4, class: 'nw-dot', 'aria-hidden': 'true' })));
  }
  const lastIndex = runs.length ? runs[runs.length - 1][runs[runs.length - 1].length - 1] : -1;
  if (lastIndex >= 0) root.append(svg('circle', { cx: x(lastIndex), cy: y(points[lastIndex].total), r: 4.5, class: 'nw-dot', 'aria-hidden': 'true' }));

  const hover = svg('g', { class: 'trend-hover', 'aria-hidden': 'true' });
  const cross = svg('line', { y1: m.top, y2: m.top + plotH, class: 'trend-cross' });
  const dot = svg('circle', { r: 5.5, class: 'nw-dot' });
  hover.append(cross, dot);
  root.append(hover);

  const hit = svg('rect', {
    x: m.left, y: m.top, width: plotW, height: plotH, class: 'trend-hit', tabindex: 0, focusable: 'true', role: 'slider',
    'aria-label': t('Months. Use the left and right arrow keys to read each month.'),
    'aria-valuemin': 1, 'aria-valuemax': n,
  });
  root.append(hit);

  const wrap = el('div', { className: 'nw-wrap' }, root);
  const tip = tooltip(wrap);
  let current = lastIndex >= 0 ? lastIndex : n - 1;

  const describe = (p) => (p.total === null
    ? t('{month}: before you started tracking', { month: formatMonth(p.key) })
    : t('{month}: {amount}', { month: formatMonth(p.key), amount: signed(p.total) }));

  const show = (i) => {
    current = Math.min(Math.max(i, 0), n - 1);
    const p = points[current];
    const cx = x(current);
    cross.setAttribute('x1', cx);
    cross.setAttribute('x2', cx);
    hover.classList.add('is-visible');
    hit.setAttribute('aria-valuenow', current + 1);
    hit.setAttribute('aria-valuetext', describe(p));
    if (p.total === null) {
      dot.setAttribute('cy', -20);
      tip.show([
        el('p', { className: 'tip-title', text: formatMonth(p.key) }),
        el('p', { className: 'tip-label', text: t('Before you started tracking') }),
      ], cx, m.top + 40);
      return;
    }
    dot.setAttribute('cx', cx);
    dot.setAttribute('cy', y(p.total));
    const row = (text, amount) => el('p', { className: 'tip-row' }, el('span', { className: 'tip-label', text }), el('strong', { text: signed(amount) }));
    tip.show([
      el('p', { className: 'tip-title', text: formatMonth(p.key) }),
      el('p', { className: 'tip-row nw-tip-total' }, el('span', { text: t('Net worth') }), el('strong', { text: signed(p.total) })),
      row(t('Cash, bank and wallets'), p.available),
      hasSavings ? row(t('Savings & investments'), p.savings) : null,
      hasCards ? row(t('Owed on cards'), -p.cardDues) : null,
    ].filter(Boolean), cx, y(p.total));
  };
  const hide = () => {
    hover.classList.remove('is-visible');
    tip.hide();
  };
  const indexAt = (clientX) => Math.floor((clientX - root.getBoundingClientRect().left - m.left) / band);
  hit.addEventListener('pointermove', (e) => show(indexAt(e.clientX)));
  hit.addEventListener('pointerdown', (e) => show(indexAt(e.clientX)));
  hit.addEventListener('pointerleave', () => { if (document.activeElement !== hit) hide(); });
  hit.addEventListener('focus', () => show(current));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
    if (step) {
      e.preventDefault();
      show(current + step);
    } else if (e.key === 'Escape') hit.blur();
  });

  container.replaceChildren(wrap);
}
