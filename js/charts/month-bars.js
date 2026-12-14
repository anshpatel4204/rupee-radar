// One category, month by month: a column per month, the months of the
// period being looked at in full colour, the rest lighter, and a dashed
// line at the monthly average.
//
// Each column can be hovered, or focused and stepped through with the
// arrow keys; both show the month's amount and number of entries.

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, formatMonth, formatMonthShort, formatCompactPaise, formatCount } from '../utils/format.js?v=__ASSET_VERSION__';
import { t, tp } from '../i18n.js?v=__ASSET_VERSION__';
import { svg, niceScale, tooltip } from './kit.js?v=__ASSET_VERSION__';

// months: [{ key: '2026-12', amount, count }] oldest → newest
// highlight: Set of month keys inside the period
// average: paise per month (drawn as a dashed line) or null
export function renderMonthBars(container, { months, highlight, color, average = null, label }) {
  const width = Math.max(container.clientWidth || 560, 280);
  const height = 210;
  const m = { top: 16, right: 8, bottom: 28, left: 48 };
  const plotW = width - m.left - m.right;
  const plotH = height - m.top - m.bottom;
  const n = months.length;
  const band = plotW / n;
  const gap = Math.min(Math.max(band * 0.22, 2), 10);
  const barW = Math.max(band - gap, 2);
  const { max, step } = niceScale(Math.max(...months.map((d) => d.amount), average || 0, 1), 3);
  const y = (v) => m.top + plotH - (v / max) * plotH;

  const root = svg('svg', { class: 'mbars-svg', width, height, viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': label });
  root.style.setProperty('--bar', color);

  const grid = svg('g', { class: 'trend-grid', 'aria-hidden': 'true' });
  for (let v = 0; v <= max + step / 2; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: yy, y2: yy, class: v === 0 ? 'baseline' : '' }));
    const text = svg('text', { x: m.left - 8, y: yy, 'text-anchor': 'end', 'dominant-baseline': 'middle' });
    text.textContent = v === 0 ? '₹0' : formatCompactPaise(v);
    grid.append(text);
  }
  root.append(grid);

  const xAxis = svg('g', { class: 'trend-x', 'aria-hidden': 'true' });
  const sparse = band < 34;
  months.forEach((d, i) => {
    if (sparse && (n - 1 - i) % 2) return;
    const text = svg('text', { x: m.left + band * i + band / 2, y: height - 8, 'text-anchor': 'middle', class: highlight.has(d.key) ? 'is-selected' : '' });
    text.textContent = formatMonthShort(d.key);
    xAxis.append(text);
  });
  root.append(xAxis);

  const wrap = el('div', { className: 'mbars-wrap' }, root);
  const tip = tooltip(wrap);
  const bars = [];

  const describe = (d) => (d.amount
    ? t('{month}: {amount}, {count}', {
      month: formatMonth(d.key),
      amount: formatPaise(d.amount),
      count: tp(d.count, '{count} entry', '{count} entries', { count: formatCount(d.count) }),
    })
    : t('{month}: nothing', { month: formatMonth(d.key) }));

  months.forEach((d, i) => {
    const x = m.left + band * i + gap / 2;
    const h = d.amount ? Math.max(plotH - (y(d.amount) - m.top), 2) : 0;
    const g = svg('g', {
      class: `mbar${highlight.has(d.key) ? ' is-in' : ''}`,
      tabindex: -1,
      role: 'img',
      'aria-label': describe(d),
    });
    // A tall clear target, so short columns are easy to point at.
    g.append(svg('rect', { class: 'mbar-hit', x, y: m.top, width: barW, height: plotH }));
    if (h) {
      const r = Math.min(4, barW / 2, h);
      const top = m.top + plotH - h;
      // Rounded at the top, square on the baseline.
      g.append(svg('path', {
        class: 'mbar-fill',
        d: `M${x},${m.top + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${m.top + plotH} Z`,
      }));
    }
    const show = () => {
      bars.forEach((b) => b.classList.remove('is-hover'));
      g.classList.add('is-hover');
      tip.show([
        el('p', { className: 'tip-title', text: formatMonth(d.key) }),
        el('p', { className: 'tip-row' }, el('strong', { text: formatPaise(d.amount) })),
        el('p', { className: 'tip-label', text: tp(d.count, '{count} entry', '{count} entries', { count: formatCount(d.count) }) }),
      ], x + barW / 2, m.top + plotH - h);
    };
    const hide = () => {
      g.classList.remove('is-hover');
      tip.hide();
    };
    g.addEventListener('pointerenter', show);
    g.addEventListener('pointerleave', () => { if (document.activeElement !== g) hide(); });
    g.addEventListener('focus', show);
    g.addEventListener('blur', hide);
    g.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = bars[Math.min(Math.max(i + step, 0), n - 1)];
      g.setAttribute('tabindex', -1);
      next.setAttribute('tabindex', 0);
      next.focus();
    });
    bars.push(g);
    root.append(g);
  });
  // One stop in the tab order: the last month; arrows move from there.
  bars[n - 1]?.setAttribute('tabindex', 0);

  if (average) {
    const ya = Math.round(y(average)) + 0.5;
    const avg = svg('g', { class: 'mbars-avg', 'aria-hidden': 'true' });
    avg.append(svg('line', { x1: m.left, x2: width - m.right, y1: ya, y2: ya }));
    // At the left, where the oldest (often smallest) months are, with a halo
    // so it stays readable over a column.
    const text = svg('text', { x: m.left + 4, y: ya - 6, 'text-anchor': 'start' });
    text.textContent = t('Average {amount}', { amount: formatCompactPaise(average) });
    avg.append(text);
    root.append(avg);
  }

  container.replaceChildren(wrap);
}
