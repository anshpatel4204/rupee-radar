// Money flow: where the period's money came from (left), all of it together
// (the bar in the middle), and where it went (right), each band as thick as
// its amount. Bands take the colour of their category.
//
//   Salary ━━━━━━━┓        ┏━━━━━━ Rent
//                 ┣━━━━━━━━┫
//   Freelance ━━━━┛        ┗━━━━━━ Left over
//
// Hover or focus a band to light it up and read its amount; the same words
// are listed for screen readers under the drawing.

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { formatPaise, formatCompactPaise, formatCount } from '../utils/format.js?v=__ASSET_VERSION__';
import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { svg, tooltip } from './kit.js?v=__ASSET_VERSION__';

const share = (amount, total) => {
  const pct = (amount / total) * 100;
  return pct > 0 && pct < 1 ? '<1%' : `${formatCount(Math.round(pct))}%`;
};

// Cut a name to fit about `max` characters.
const fit = (name, max) => (name.length > max ? `${name.slice(0, Math.max(max - 1, 3)).trimEnd()}…` : name);

// flow: { sources, uses, total, income, expense } from moneyFlow()
export function renderFlow(container, flow, { label }) {
  const { sources, uses, total } = flow;
  const width = Math.max(container.clientWidth || 640, 280);
  const narrow = width < 560;
  const labelW = narrow ? Math.round(width * 0.3) : Math.min(190, Math.round(width * 0.24));
  const nodeW = narrow ? 8 : 12;
  const gap = narrow ? 8 : 10;
  const rows = Math.max(sources.length, uses.length);
  const height = Math.max(narrow ? 240 : 300, rows * (narrow ? 40 : 46) + 40);
  const pad = { top: 26, bottom: 10 };
  const usable = height - pad.top - pad.bottom;
  // One scale for every column, so a band is equally thick at both ends.
  const k = Math.min(
    (usable - gap * (sources.length - 1)) / total,
    (usable - gap * (uses.length - 1)) / total,
  );

  const xLeft = labelW;
  const xRight = width - labelW - nodeW;
  const xMid = Math.round(width / 2 - nodeW / 2);

  // Stack a column's nodes, centred.
  const place = (nodes) => {
    const stack = nodes.reduce((sum, n) => sum + Math.max(n.amount * k, 2), 0) + gap * (nodes.length - 1);
    let yy = pad.top + (usable - stack) / 2;
    return nodes.map((n) => {
      const h = Math.max(n.amount * k, 2);
      const node = { ...n, y0: yy, y1: yy + h };
      yy += h + gap;
      return node;
    });
  };
  const left = place(sources);
  const right = place(uses);
  const midH = total * k;
  const midY = pad.top + (usable - midH) / 2;

  const root = svg('svg', { class: 'flow-svg', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label });
  const bands = svg('g', { class: 'flow-bands' });
  const nodesG = svg('g', { class: 'flow-nodes', 'aria-hidden': 'true' });
  const labels = svg('g', { class: 'flow-labels', 'aria-hidden': 'true' });
  root.append(bands, nodesG, labels);

  const wrap = el('div', { className: 'flow-wrap' }, root);
  const tip = tooltip(wrap);
  const all = [];

  const colourOf = (n) => (n.kind === 'saved' ? 'var(--income)' : n.kind === 'balance' ? 'var(--ink-soft)' : `color-mix(in oklab, ${n.color}, #fff var(--cat-lift))`);

  const band = (x1, a0, a1, x2, b0, b1, node, side) => {
    const xm = (x1 + x2) / 2;
    const d = `M${x1},${a0} C${xm},${a0} ${xm},${b0} ${x2},${b0} L${x2},${b1} C${xm},${b1} ${xm},${a1} ${x1},${a1} Z`;
    const ofIn = side === 'in' || node.kind === 'saved';
    const note = ofIn
      ? t('{share} of the money in', { share: share(node.amount, flow.income || total) })
      : t('{share} of the money out', { share: share(node.amount, flow.expense || total) });
    const words = t('{name}: {amount}, {note}', { name: node.name, amount: formatPaise(node.amount), note });
    const path = svg('path', { d, class: `flow-band is-${node.kind}`, tabindex: 0, role: 'img', 'aria-label': words });
    path.style.setProperty('--band', colourOf(node));
    const show = () => {
      wrap.classList.add('has-focus');
      all.forEach((p) => p.classList.toggle('is-active', p === path));
      tip.show([
        el('p', { className: 'tip-title', text: node.name }),
        el('p', { className: 'tip-row' }, el('strong', { text: formatPaise(node.amount) })),
        el('p', { className: 'tip-label', text: note }),
      ], (x1 + x2) / 2, Math.min(a0, b0));
    };
    const hide = () => {
      wrap.classList.remove('has-focus');
      path.classList.remove('is-active');
      tip.hide();
    };
    path.addEventListener('pointerenter', show);
    path.addEventListener('pointerleave', () => { if (document.activeElement !== path) hide(); });
    path.addEventListener('focus', show);
    path.addEventListener('blur', hide);
    all.push(path);
    bands.append(path);
  };

  // Left → middle
  let at = midY;
  for (const n of left) {
    const h = n.amount * k;
    band(xLeft + nodeW, n.y0, n.y0 + h, xMid, at, at + h, n, 'in');
    at += h;
  }
  // Middle → right
  at = midY;
  for (const n of right) {
    const h = n.amount * k;
    band(xMid + nodeW, at, at + h, xRight, n.y0, n.y0 + h, n, 'out');
    at += h;
  }

  const nodeRect = (x, n) => {
    const r = svg('rect', { x, y: n.y0, width: nodeW, height: n.y1 - n.y0, rx: Math.min(3, nodeW / 2), class: `flow-node is-${n.kind}` });
    r.style.setProperty('--band', colourOf(n));
    nodesG.append(r);
  };
  left.forEach((n) => nodeRect(xLeft, n));
  right.forEach((n) => nodeRect(xRight, n));
  nodesG.append(svg('rect', { x: xMid, y: midY, width: nodeW, height: midH, rx: Math.min(3, nodeW / 2), class: 'flow-node is-middle' }));

  const chars = Math.max(Math.floor(labelW / (narrow ? 6.6 : 7.6)) - 1, 6);
  // Each label (name over amount) sits beside its node; thin nodes close
  // together push their labels apart, with a short line back to the node.
  const lineH = narrow ? 26 : 30;
  const spread = (nodes) => {
    const ys = nodes.map((n) => (n.y0 + n.y1) / 2);
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + lineH);
    const bottom = height - pad.bottom - lineH / 2 + 6;
    for (let i = ys.length - 1; i >= 0; i--) {
      const limit = i === ys.length - 1 ? bottom : ys[i + 1] - lineH;
      if (ys[i] > limit) ys[i] = limit;
    }
    return ys;
  };
  const nodeLabel = (n, cy, xNode, anchor) => {
    const x = anchor === 'end' ? xNode - 8 : xNode + 8;
    const mid = (n.y0 + n.y1) / 2;
    if (Math.abs(cy - mid) > 4) {
      const tick = anchor === 'end' ? -6 : 6;
      labels.append(svg('path', { d: `M${xNode},${mid} L${xNode + tick / 2},${mid} L${xNode + tick},${cy}`, class: 'flow-leader' }));
    }
    const name = svg('text', { x: x + (anchor === 'end' ? -2 : 2), y: cy - 2, 'text-anchor': anchor, class: 'flow-name' });
    name.textContent = fit(n.name, chars);
    const amount = svg('text', { x: x + (anchor === 'end' ? -2 : 2), y: cy + (narrow ? 11 : 13), 'text-anchor': anchor, class: 'flow-amount' });
    amount.textContent = narrow ? formatCompactPaise(n.amount) : formatPaise(n.amount);
    labels.append(name, amount);
  };
  const leftYs = spread(left);
  const rightYs = spread(right);
  left.forEach((n, i) => nodeLabel(n, leftYs[i], xLeft, 'end'));
  right.forEach((n, i) => nodeLabel(n, rightYs[i], xRight + nodeW, 'start'));
  const mid = svg('text', { x: xMid + nodeW / 2, y: midY - 9, 'text-anchor': 'middle', class: 'flow-mid' });
  mid.textContent = narrow ? formatCompactPaise(total) : formatPaise(total);
  labels.append(mid);

  container.replaceChildren(wrap);
}
