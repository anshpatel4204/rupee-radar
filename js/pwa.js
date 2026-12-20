// Installing Rupee Radar as an app (v3.5), on every page.
//
// - Registers the service worker (sw.js), which Chrome needs before it
//   offers to install, and which shows the offline page.
// - Pops up "Install Rupee Radar" by itself: on Android and desktop Chrome
//   (and Edge) when the browser says it can be installed, with an Install
//   button that opens the browser's own install prompt; on an iPhone or
//   iPad, where there's no such prompt, with the steps (Share, then Add to
//   Home Screen).
// - "Not now" (or Escape) puts it away for 14 days. It never shows in the
//   installed app, or once the app is installed.

import { t, onLanguageChange } from './i18n.js?v=__ASSET_VERSION__';
import { el } from './utils/dom.js?v=__ASSET_VERSION__';

const LATER_KEY = 'rr-install-later';
const INSTALLED_KEY = 'rr-installed';
const LATER_DAYS = 14;
const SHOW_AFTER_MS = 1500;

const SHARE_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4l4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Already the app: opened from the home screen or its own window.
export function isInstalledApp() {
  return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
}

// iPhone and iPad (an iPad reports itself as a Mac with a touch screen).
function isAppleMobile() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private browsing without storage: it may ask again next time.
  }
}

// Not in the app, not installed, and not put away in the last 14 days.
function mayAsk() {
  if (isInstalledApp() || read(INSTALLED_KEY) === '1') return false;
  const later = Number(read(LATER_KEY));
  return !later || Date.now() - later > LATER_DAYS * 86_400_000;
}

// ---------------------------------------------------------------------------
// The pop-up
// ---------------------------------------------------------------------------

let card = null;
let deferredPrompt = null; // Chrome's install prompt, kept for the Install button
let kind = null; // 'prompt' (Chrome, Edge) or 'apple' (iPhone, iPad)

function render() {
  if (!card) return;
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  const text = kind === 'apple'
    ? el('p', { id: 'install-text', className: 'install-text' })
    : el('p', {
      id: 'install-text',
      className: 'install-text',
      text: phone
        ? t('Open it from your home screen like an app: full screen, no browser bar.')
        : t('Open it in its own window, like an app on this computer.'),
    });
  if (kind === 'apple') {
    // "Tap [share icon] Share, then “Add to Home Screen”."
    const [before, after] = t('Tap {share} Share, then “Add to Home Screen”.').split('{share}');
    const icon = el('span', { className: 'install-share' });
    icon.innerHTML = SHARE_ICON;
    text.append(before, icon, after ?? '');
  }
  const actions = kind === 'apple'
    ? [el('button', { type: 'button', className: 'btn btn-primary', id: 'install-ok', text: t('Got it'), onclick: () => later() })]
    : [
      el('button', { type: 'button', className: 'btn btn-primary', id: 'install-yes', text: t('Install'), onclick: install }),
      el('button', { type: 'button', className: 'btn btn-ghost', id: 'install-later', text: t('Not now'), onclick: () => later() }),
    ];
  card.replaceChildren(
    el('img', { className: 'install-icon', src: 'assets/icon-192.png', alt: '', width: 48, height: 48 }),
    el('div', { className: 'install-body' },
      el('h2', { id: 'install-title', className: 'install-title', text: t('Install Rupee Radar') }),
      text,
      el('div', { className: 'install-actions' }, ...actions),
    ),
  );
}

function show() {
  if (card || !mayAsk() || !document.body) return;
  card = el('aside', {
    className: 'install-card',
    id: 'install-card',
    role: 'dialog',
    'aria-modal': 'false',
    'aria-labelledby': 'install-title',
    'aria-describedby': 'install-text',
  });
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') later();
  });
  render();
  document.body.append(card);
}

function hide() {
  card?.remove();
  card = null;
}

// "Not now", "Got it", Escape, or saying no in Chrome's own prompt.
function later() {
  write(LATER_KEY, String(Date.now()));
  hide();
}

async function install() {
  const prompt = deferredPrompt;
  if (!prompt) {
    hide();
    return;
  }
  deferredPrompt = null;
  hide();
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice?.outcome === 'accepted') write(INSTALLED_KEY, '1');
    else write(LATER_KEY, String(Date.now()));
  } catch {
    // The prompt can only be used once; Chrome will offer it again later.
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

// Chrome and Edge: they say when the app can be installed. Their own small
// bar is kept back, and our pop-up shows instead.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  if (!mayAsk()) return;
  kind = 'prompt';
  setTimeout(show, SHOW_AFTER_MS);
});

window.addEventListener('appinstalled', () => {
  write(INSTALLED_KEY, '1');
  deferredPrompt = null;
  hide();
});

// iPhone and iPad: no prompt to wait for, so the steps show by themselves.
if (isAppleMobile() && mayAsk()) {
  kind = 'apple';
  setTimeout(show, SHOW_AFTER_MS);
}

onLanguageChange(render);

// The service worker: on https (and on localhost while developing). Its file
// is always checked for a new release, never taken from the browser cache.
if ('serviceWorker' in navigator && (window.isSecureContext || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((err) => {
      console.warn('The offline helper could not start:', err?.message || err);
    });
  });
}
