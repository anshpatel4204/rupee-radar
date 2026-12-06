// Last 12 months: money in vs money out, as two lines on one ₹ axis.
//
// Hover (or focus + arrow keys) moves a crosshair that snaps to a month and
// shows both values and what was left over. Click / Enter opens that month.
// The month being viewed on the dashboard is shaded.
//
// Colours were checked for colour-blind separation against the card surface:
// money in #008C7A (teal), money out #D9483B (red-orange).

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, formatMonth, formatMonthShort, formatCompactPaise } from '../utils/format.js?v=__ASSET_VERSION__';
import { t } from '../i18n.js?v=__ASSET_VERSION__';

const SVG = 'http://www.w3.org/2000/svg';
// i18n: English keys, translated where shown
const SERIES = [
  { key: 'income', label: 'Money in', className: 'line-in' },
  { key: 'expense', label: 'Money out', className: 'line-out' },
];

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let animatedOnce = false;

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

// ₹50K / ₹1.5L (Indian) or ₹150K / ₹2M (international), from the profile
export function rupeesCompact(paise) {
  return formatCompactPaise(paise);
}

// A round axis maximum with ~4 steps: 0 / 10K / 20K / 30K / 40K
function niceScale(maxValue) {
  if (maxValue <= 0) return { max: 1, step: 1 };
  const raw = maxValue / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  const step = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
  return { max: Math.ceil(maxValue / step) * step, step };
}

function monthName(key) {
  return formatMonthShort(key);
}

const yearOf = (key) => `’${key.slice(2, 4)}`;

// months: [{ key: '2026-01', income, expense }] oldest → newest (paise)
export function renderTrend(container, { months, selectedKey, onSelect, emptyText }) {
  const hasData = months.some((m) => m.income > 0 || m.expense > 0);
  if (!hasData) {
    container.replaceChildren(
      el('div', { className: 'chart-empty' }, el('p', { text: emptyText })),
    );
    return;
  }

  const width = Math.max(container.clientWidth || 600, 280);
  const wide = width >= 640; // room for value labels at the line ends
  // Fill the space the card gives the chart (it can be taller beside a long
  // category list), within sensible limits.
  const height = Math.min(Math.max(container.clientHeight || 0, 220), 420);
  const m = { top: 14, right: wide ? 64 : 14, bottom: 30, left: 52 };
  const plotW = width - m.left - m.right;
  const plotH = height - m.top - m.bottom;
  const n = months.length;
  const band = plotW / n;
  const x = (i) => m.left + band * i + band / 2;

  const { max, step } = niceScale(Math.max(...months.flatMap((d) => [d.income, d.expense])));
  const y = (v) => m.top + plotH - (v / max) * plotH;

  const root = svg('svg', {
    class: 'trend-svg',
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'group',
    'aria-labelledby': 'trend-title trend-summary',
  });

  // Viewed month: soft band behind the plot.
  const selIndex = months.findIndex((d) => d.key === selectedKey);
  if (selIndex >= 0) {
    root.append(svg('rect', {
      class: 'trend-selected', x: m.left + band * selIndex + 2, y: m.top - 6,
      width: Math.max(band - 4, 2), height: plotH + 6, rx: 6,
    }));
  }

  // Grid + y ticks
  const grid = svg('g', { class: 'trend-grid', 'aria-hidden': 'true' });
  for (let v = 0; v <= max + step / 2; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    grid.append(svg('line', { x1: m.left, x2: width - m.right, y1: yy, y2: yy, class: v === 0 ? 'baseline' : '' }));
    const label = svg('text', { x: m.left - 10, y: yy, 'text-anchor': 'end', 'dominant-baseline': 'middle' });
    label.textContent = v === 0 ? '₹0' : rupeesCompact(v);
    grid.append(label);
  }
  root.append(grid);

  // X labels: every month when there's room (every other one when tight,
  // always including the month being viewed). The panel subtitle names the range.
  const anchorIndex = selIndex >= 0 ? selIndex : n - 1;
  const sparse = band < 30;
  const withYears = band >= 44;
  const xAxis = svg('g', { class: 'trend-x', 'aria-hidden': 'true' });
  months.forEach((d, i) => {
    if (sparse && (i - anchorIndex) % 2 !== 0) return;
    // Years only when there's room: on the first month and on each January.
    const showYear = withYears && (i === 0 || d.key.endsWith('-01'));
    const label = svg('text', { x: x(i), y: height - 8, 'text-anchor': 'middle' });
    label.textContent = showYear ? `${monthName(d.key)} ${yearOf(d.key)}` : monthName(d.key);
    if (i === selIndex) label.setAttribute('class', 'is-selected');
    xAxis.append(label);
  });
  root.append(xAxis);

  // Lines start at the first month with any transactions: earlier months
  // weren't tracked, so drawing them as ₹0 would misstate them.
  const first = months.findIndex((d) => d.income > 0 || d.expense > 0);
  const tracked = months.slice(first);
  const animate = !animatedOnce && !reduceMotion();
  for (const s of SERIES) {
    const dPath = tracked
      .map((d, j) => `${j ? 'L' : 'M'}${x(first + j).toFixed(1)},${y(d[s.key]).toFixed(1)}`)
      .join(' ');
    const path = svg('path', { d: dPath, class: `trend-line ${s.className}`, 'aria-hidden': 'true' });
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
  }
  animatedOnce = true;

  // With only a few months, mark each point so short lines stay readable.
  if (tracked.length <= 3) {
    tracked.slice(0, -1).forEach((d, j) => {
      SERIES.forEach((s) => root.append(svg('circle', {
        cx: x(first + j), cy: y(d[s.key]), r: 4, class: `trend-dot ${s.className}`, 'aria-hidden': 'true',
      })));
    });
  }

  // End dots + direct end labels (skipped when they would collide)
  const last = months[n - 1];
  const endY = SERIES.map((s) => y(last[s.key]));
  const labelsFit = wide && Math.abs(endY[0] - endY[1]) >= 16;
  SERIES.forEach((s, k) => {
    root.append(svg('circle', { cx: x(n - 1), cy: endY[k], r: 4, class: `trend-dot ${s.className}`, 'aria-hidden': 'true' }));
    if (labelsFit) {
      const label = svg('text', { x: x(n - 1) + 10, y: endY[k], 'dominant-baseline': 'middle', class: 'trend-end', 'aria-hidden': 'true' });
      label.textContent = rupeesCompact(last[s.key]);
      root.append(label);
    }
  });

  // Hover layer: crosshair + dots that follow the pointer
  const hover = svg('g', { class: 'trend-hover', 'aria-hidden': 'true' });
  const cross = svg('line', { y1: m.top - 6, y2: m.top + plotH, class: 'trend-cross' });
  const hoverDots = SERIES.map((s) => svg('circle', { r: 5, class: `trend-dot ${s.className}` }));
  hover.append(cross, ...hoverDots);
  root.append(hover);

  const hit = svg('rect', {
    x: m.left, y: m.top - 6, width: plotW, height: plotH + 6,
    class: 'trend-hit', tabindex: 0, focusable: 'true', role: 'slider',
    'aria-label': t('Months. Use the left and right arrow keys to read each month, Enter to open it.'),
    'aria-valuemin': 1, 'aria-valuemax': n,
  });
  root.append(hit);

  // Visual only: screen readers get the same values from the slider's aria-valuetext.
  const tip = el('div', { className: 'chart-tooltip', 'aria-hidden': 'true' });
  tip.hidden = true;

  let current = selIndex >= 0 ? selIndex : n - 1;

  const show = (i) => {
    current = Math.min(Math.max(i, 0), n - 1);
    const d = months[current];
    const cx = x(current);
    cross.setAttribute('x1', cx);
    cross.setAttribute('x2', cx);
    SERIES.forEach((s, k) => {
      hoverDots[k].setAttribute('cx', cx);
      hoverDots[k].setAttribute('cy', y(d[s.key]));
    });
    hover.classList.add('is-visible');

    if (current < first) {
      hoverDots.forEach((dot) => dot.setAttribute('cy', -20));
      tip.replaceChildren(
        el('p', { className: 'tip-title', text: formatMonth(d.key) }),
        el('p', { className: 'tip-label', text: t('Nothing logged this month') }),
        el('p', { className: 'tip-hint', text: t('Click to open this month') }),
      );
      placeTip(cx);
      hit.setAttribute('aria-valuenow', current + 1);
      hit.setAttribute('aria-valuetext', t('{month}: nothing logged', { month: formatMonth(d.key) }));
      return;
    }

    const net = d.income - d.expense;
    tip.replaceChildren(
      el('p', { className: 'tip-title', text: formatMonth(d.key) }),
      ...SERIES.map((s) =>
        el('p', { className: 'tip-row' },
          el('span', { className: `tip-key ${s.className}`, 'aria-hidden': 'true' }),
          el('strong', { text: formatPaise(d[s.key]) }),
          el('span', { className: 'tip-label', text: t(s.label) }),
        ),
      ),
      el('p', { className: 'tip-net' },
        el('span', { text: net >= 0 ? t('Left over') : t('Overspent') }),
        el('strong', { text: formatPaise(Math.abs(net)) }),
      ),
      el('p', { className: 'tip-hint', text: d.key === selectedKey ? t('Showing this month') : t('Click to open this month') }),
    );
    placeTip(cx);

    hit.setAttribute('aria-valuenow', current + 1);
    hit.setAttribute('aria-valuetext',
      t('{month}: money in {income}, money out {expense}', {
        month: formatMonth(d.key),
        income: formatPaise(d.income),
        expense: formatPaise(d.expense),
      }));
  };

  function placeTip(cx) {
    tip.hidden = false;
    const tipW = tip.offsetWidth || 190;
    const left = cx + 14 + tipW > width ? cx - 14 - tipW : cx + 14;
    tip.style.left = `${Math.max(left, 0)}px`;
    tip.style.top = `${m.top}px`;
  }

  const hide = () => {
    hover.classList.remove('is-visible');
    tip.hidden = true;
  };

  const indexAt = (clientX) => {
    const rect = root.getBoundingClientRect();
    return Math.floor((clientX - rect.left - m.left) / band);
  };

  hit.addEventListener('pointermove', (e) => show(indexAt(e.clientX)));
  hit.addEventListener('pointerdown', (e) => show(indexAt(e.clientX)));
  hit.addEventListener('pointerleave', () => { if (document.activeElement !== hit) hide(); });
  hit.addEventListener('click', (e) => onSelect?.(months[Math.min(Math.max(indexAt(e.clientX), 0), n - 1)].key));
  hit.addEventListener('focus', () => show(current));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(current + 1); }
    else if (e.key === 'Home') { e.preventDefault(); show(0); }
    else if (e.key === 'End') { e.preventDefault(); show(n - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(months[current].key); }
    else if (e.key === 'Escape') { hit.blur(); }
  });

  const wrap = el('div', { className: 'trend-wrap' }, root, tip);
  container.replaceChildren(wrap);
}

// Plain table with the same numbers, for screen readers and for reading exact values.
export function renderTrendTable(container, months) {
  const rows = [...months].reverse().map((d) => {
    const net = d.income - d.expense;
    return el('tr', {},
      el('th', { scope: 'row', text: formatMonth(d.key) }),
      el('td', { text: formatPaise(d.income) }),
      el('td', { text: formatPaise(d.expense) }),
      el('td', { className: net < 0 ? 'is-out' : '', text: `${net < 0 ? '−' : ''}${formatPaise(Math.abs(net))}` }),
    );
  });
  container.replaceChildren(
    el('table', { className: 'data-table' },
      el('caption', { className: 'visually-hidden', text: t('Money in and money out for the last 12 months') }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', text: t('Month') }),
        el('th', { scope: 'col', text: t('Money in') }),
        el('th', { scope: 'col', text: t('Money out') }),
        el('th', { scope: 'col', text: t('Left over') }),
      )),
      el('tbody', {}, rows),
    ),
  );
}
