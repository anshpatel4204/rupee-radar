// Small line icons for the kinds of account, and the coloured badge that
// shows an account's icon in its colour.

const PATHS = {
  // a banknote
  cash: ['M4 7h16a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z', 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M6.5 10v.01M17.5 14v.01'],
  // a bank building
  bank: ['M3 10l9-6 9 6', 'M5.5 10v7.5M10 10v7.5M14 10v7.5M18.5 10v7.5', 'M3 20h18'],
  // a wallet
  wallet: ['M4 8h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8z', 'M4 8l11-3.5V8', 'M16 13.5h.01'],
  // money growing
  savings: ['M4 17l5-5 4 3 7-7', 'M15 8h5v5'],
  // a phone (UPI)
  upi: ['M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M11 18h2'],
  // a card
  credit_card: ['M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', 'M3 10h18', 'M7 15h4'],
};

const SVG = 'http://www.w3.org/2000/svg';

export function accountIcon(type, size = 18) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of PATHS[type] || PATHS.bank) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}

// The icon on a circle of the account's colour.
export function accountBadge(account, { size = 'md' } = {}) {
  const badge = document.createElement('span');
  badge.className = `acct-badge acct-badge-${size}`;
  badge.setAttribute('aria-hidden', 'true');
  if (/^#[0-9a-f]{6}$/i.test(account.color)) badge.style.setProperty('--badge', account.color);
  badge.append(accountIcon(account.type, size === 'sm' ? 14 : 18));
  return badge;
}

// Money moved between your own accounts (⇄), and a recurring entry (↻).
export const TRANSFER_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/></svg>';
export const REPEAT_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';
