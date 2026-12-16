// Spending calendar: one square per day, darker for more money out.
//
//   A month   → a month grid (Monday first) with the day numbers
//   Up to 400 days → columns of weeks, one row per weekday
//   Longer    → nothing (the page says to pick a shorter period)
//
// Shades are one hue, light to dark, in four steps set by how the period's
// own spending days spread out (quartiles), so a calm month still shows its
// busier days. Every day is a button: arrow keys move between days, Enter
// or a click picks one (onPick).

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { dateLocale, formatDate, formatPaise, formatCompactPaise, formatCount, shiftDay } from '../utils/format.js?v=__ASSET_VERSION__';
import { t, tp } from '../i18n.js?v=__ASSET_VERSION__';
import { weekdayIndex } from '../utils/insights.js?v=__ASSET_VERSION__';
import { daysIn } from '../utils/period.js?v=__ASSET_VERSION__';

export const MAX_CALENDAR_DAYS = 400;

const asDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

// Monday … Sunday, short, in the page's language.
export function weekdayNames(style = 'short') {
  const fmt = new Intl.DateTimeFormat(dateLocale(), { weekday: style });
  // 5 Jan 2026 is a Monday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2026, 0, 5 + i)));
}

// The four limits between shades, from the days that had any spending.
function levelsFor(amounts) {
  const values = amounts.filter((v) => v > 0).sort((a, b) => a - b);
  if (!values.length) return () => 0;
  if (values.length < 4) {
    const max = values[values.length - 1];
    return (v) => (v > 0 ? Math.max(1, Math.ceil((v / max) * 4)) : 0);
  }
  const q = (p) => values[Math.min(values.length - 1, Math.floor(p * (values.length - 1)))];
  const [a, b, c] = [q(0.25), q(0.5), q(0.75)];
  return (v) => (v <= 0 ? 0 : v <= a ? 1 : v <= b ? 2 : v <= c ? 3 : 4);
}

function dayLabel(date, day, today) {
  const when = formatDate(date);
  if (date > today) return t('{date}: still to come', { date: when });
  if (!day?.amount) return t('{date}: nothing spent', { date: when });
  return t('{date}: {amount} in {count}', {
    date: when,
    amount: formatPaise(day.amount),
    count: tp(day.count, '{count} payment', '{count} payments', { count: formatCount(day.count) }),
  });
}

// daily: Map(date → { amount, count })
export function renderCalendar(container, { from, to, today, daily, selected, onPick, monthGrid }) {
  const days = daysIn(from, to);
  if (days > MAX_CALENDAR_DAYS) {
    container.replaceChildren(el('div', { className: 'chart-empty' },
      el('p', { text: t('Pick a year or less to see each day.') })));
    return { focusDay: () => {} };
  }

  const level = levelsFor([...daily.values()].map((d) => d.amount));
  const cells = new Map();
  const dates = [];
  for (let i = 0, date = from; i < days; i++, date = shiftDay(date, 1)) dates.push(date);

  const makeCell = (date) => {
    const day = daily.get(date);
    const future = date > today;
    const lv = future ? 0 : level(day?.amount || 0);
    const button = el('button', {
      type: 'button',
      className: `cal-day lv${lv}${future ? ' is-future' : ''}${date === today ? ' is-today' : ''}${date === selected ? ' is-selected' : ''}`,
      tabindex: date === selected ? 0 : -1,
      'aria-label': dayLabel(date, day, today),
      'aria-pressed': String(date === selected),
      dataset: { date },
      onclick: () => onPick(date),
    });
    if (monthGrid) {
      button.append(el('span', { className: 'cal-num', text: formatCount(Number(date.slice(8))) }));
      if (day?.amount && !future) button.append(el('span', { className: 'cal-amt', text: formatCompactPaise(day.amount) }));
    }
    button.title = dayLabel(date, day, today);
    cells.set(date, button);
    return button;
  };

  let grid;
  if (monthGrid) {
    grid = el('div', { className: 'cal-month', role: 'grid', 'aria-label': t('Spending calendar') });
    grid.append(el('div', { className: 'cal-head', role: 'row' },
      weekdayNames('short').map((name) => el('span', { role: 'columnheader', text: name }))));
    let row = el('div', { className: 'cal-row', role: 'row' });
    for (let i = 0; i < weekdayIndex(from); i++) row.append(el('span', { className: 'cal-blank', 'aria-hidden': 'true' }));
    for (const date of dates) {
      if (weekdayIndex(date) === 0 && row.children.length) {
        grid.append(row);
        row = el('div', { className: 'cal-row', role: 'row' });
      }
      const cell = el('span', { role: 'gridcell' }, makeCell(date));
      row.append(cell);
    }
    grid.append(row);
  } else {
    // Weeks as columns, Monday at the top; month names above.
    const start = shiftDay(from, -weekdayIndex(from));
    const weeks = Math.ceil((daysIn(start, to)) / 7);
    grid = el('div', { className: 'cal-weeks', role: 'grid', 'aria-label': t('Spending calendar') });
    grid.style.setProperty('--weeks', weeks);
    // Squares sized to fit the width (8–16px); narrower screens scroll.
    const avail = (container.clientWidth || 600) - 44;
    grid.style.setProperty('--cell', `${Math.max(8, Math.min(16, Math.floor(avail / weeks) - 3))}px`);
    const months = el('div', { className: 'cal-months', 'aria-hidden': 'true' });
    const fmt = new Intl.DateTimeFormat(dateLocale(), { month: 'short' });
    let lastMonth = '';
    for (let w = 0; w < weeks; w++) {
      const first = shiftDay(start, w * 7);
      const inRange = first < from ? from : first;
      const key = inRange.slice(0, 7);
      const label = el('span', { text: key !== lastMonth && inRange.slice(8) <= '07' || w === 0 ? fmt.format(asDate(inRange)) : '' });
      if (label.textContent) lastMonth = key;
      months.append(label);
    }
    const names = weekdayNames('short');
    const body = el('div', { className: 'cal-weeks-body' });
    body.append(el('div', { className: 'cal-weeknames', 'aria-hidden': 'true' },
      names.map((name, i) => el('span', { text: i % 2 === 0 ? name : '' }))));
    const columns = el('div', { className: 'cal-columns' });
    for (let w = 0; w < weeks; w++) {
      const col = el('div', { className: 'cal-col', role: 'row' });
      for (let d = 0; d < 7; d++) {
        const date = shiftDay(start, w * 7 + d);
        col.append(date < from || date > to
          ? el('span', { className: 'cal-blank', 'aria-hidden': 'true' })
          : el('span', { role: 'gridcell' }, makeCell(date)));
      }
      columns.append(col);
    }
    body.append(columns);
    grid.append(months, body);
  }

  // Arrow keys: a day either way; a week up / down in the month grid, or
  // left / right in the weeks view.
  grid.addEventListener('keydown', (event) => {
    const date = event.target.dataset?.date;
    if (!date) return;
    const week = monthGrid ? { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
    const step = week[event.key] ?? { Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    let next;
    if (step === -Infinity) next = from;
    else if (step === Infinity) next = to;
    else next = shiftDay(date, step);
    if (next < from) next = from;
    if (next > to) next = to;
    focusDay(next);
  });

  function focusDay(date) {
    const cell = cells.get(date);
    if (!cell) return;
    for (const c of cells.values()) c.setAttribute('tabindex', -1);
    cell.setAttribute('tabindex', 0);
    cell.focus();
  }

  // Keep one day in the tab order even when the picked day isn't shown.
  if (![...cells.values()].some((c) => c.getAttribute('tabindex') === '0')) {
    const first = cells.get(today <= to && today >= from ? today : from);
    first?.setAttribute('tabindex', 0);
  }

  const legend = el('div', { className: 'cal-legend', 'aria-hidden': 'true' },
    el('span', { text: t('Spent less') }),
    [0, 1, 2, 3, 4].map((lv) => el('span', { className: `cal-swatch lv${lv}` })),
    el('span', { text: t('Spent more') }),
  );
  container.replaceChildren(grid, legend);
  return { focusDay };
}
