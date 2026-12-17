// A small line of the 12 months up to the one shown, for the dashboard's
// money in / money out / left over cards. No axes or labels: the 12-month
// chart below has the figures. The month shown is the dot at the end.

import { svg } from './kit.js?v=__ASSET_VERSION__';

const W = 120;
const H = 40;
const PAD = 5;

// tone: 'in', 'out' or 'left' (only picks the colour, in CSS)
export function renderSpark(container, values, tone) {
  if (!values.length || values.every((v) => v === 0)) {
    container.replaceChildren();
    return;
  }
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const range = max - min || 1;
  const x = (i) => PAD + (i * (W - 2 * PAD)) / (values.length - 1);
  const y = (v) => H - PAD - ((v - min) / range) * (H - 2 * PAD);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = values.length - 1;

  const chart = svg('svg', { class: `spark spark-${tone}`, viewBox: `0 0 ${W} ${H}`, width: W, height: H, focusable: 'false' });
  // Below zero (left over went negative): a faint line marks zero.
  if (min < 0) chart.append(svg('line', { class: 'spark-zero', x1: PAD, x2: W - PAD, y1: y(0), y2: y(0) }));
  chart.append(
    // pathLength 1 lets the CSS draw the line in, whatever its real length.
    svg('polyline', { class: 'spark-line', points, pathLength: 1 }),
    svg('circle', { class: 'spark-dot', cx: x(last), cy: y(values[last]), r: 3.5 }),
  );
  container.replaceChildren(chart);
}
