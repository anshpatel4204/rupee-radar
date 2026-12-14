// Small shared pieces for the hand-drawn SVG charts.

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';

const SVG = 'http://www.w3.org/2000/svg';

export function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

// A round axis maximum with about four steps: 0 / 10K / 20K / 30K / 40K.
export function niceScale(maxValue, steps = 4) {
  if (maxValue <= 0) return { max: 1, step: 1 };
  const raw = maxValue / steps;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  const step = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
  return { max: Math.ceil(maxValue / step) * step, step };
}

// A tooltip that follows a mark inside a positioned wrapper. It is for the
// eye only: every mark also carries the same words for screen readers.
export function tooltip(wrap) {
  const tip = el('div', { className: 'chart-tooltip', 'aria-hidden': 'true' });
  tip.hidden = true;
  wrap.append(tip);
  return {
    show(children, x, y) {
      tip.replaceChildren(...children);
      tip.hidden = false;
      const width = wrap.clientWidth;
      const tipW = tip.offsetWidth;
      const tipH = tip.offsetHeight;
      let left = x + 14;
      if (left + tipW > width) left = x - 14 - tipW;
      tip.style.left = `${Math.max(left, 0)}px`;
      tip.style.top = `${Math.max(y - tipH - 10, 0)}px`;
    },
    hide() {
      tip.hidden = true;
    },
  };
}

export const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
