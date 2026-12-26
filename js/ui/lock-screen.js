// The lock screen (v4.0).
//
// requireAuth() in js/auth.js waits on guardAppLock() before a signed-in page
// starts, so a page behind the lock only loads once it is unlocked. After
// that, this file watches for the app coming back from the background and
// locks it again when it was away longer than the person chose.
//
// The screen is a modal <dialog>, so it sits above any sheet that was open
// and the page behind it can't be reached. It can't be closed: only the
// right PIN, the fingerprint or face, or signing out takes it away.

import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { t, tp } from '../i18n.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { reduceMotion } from '../utils/motion.js?v=__ASSET_VERSION__';
import { displayNameOf, initialsOf, avatarColorFor, cachedName } from '../utils/person.js?v=__ASSET_VERSION__';
import { cachedAvatarUrl } from '../services/avatar.js?v=__ASSET_VERSION__';
import {
  readLock,
  removeLock,
  isLockDue,
  markUnlocked,
  markAway,
  markBack,
  markNav,
  forgetUnlock,
  checkPin,
  checkBio,
  MAX_TRIES,
} from '../services/app-lock.js?v=__ASSET_VERSION__';
import { createPinPad, waitText } from './pin-pad.js?v=__ASSET_VERSION__';

const root = document.documentElement;

let me = null; // the signed-in user
let screen = null; // the open lock screen
let waiting = null; // resolves when it is unlocked
let resolveWaiting = null;
let watching = false;

// Called once per signed-in page, before the page starts.
export function guardAppLock(user) {
  me = user;
  // A lock set up by someone else who used this browser before: theirs to
  // keep only while they are the one signed in.
  const found = readLock();
  if (found && found.user !== user.id) removeLock();
  watch();
  const lock = readLock();
  if (lock && isLockDue(lock, { onLoad: true })) return showLock();
  if (lock) markUnlocked(lock);
  root.removeAttribute('data-lock-pending');
  return Promise.resolve();
}

// "Lock now" from the account menu.
export function lockNow() {
  if (!me || !readLock()) return;
  forgetUnlock();
  showLock();
}

export function isLocked() {
  return Boolean(screen);
}

function showLock() {
  if (waiting) return waiting;
  const lock = readLock();
  if (!lock) {
    root.removeAttribute('data-lock-pending');
    return Promise.resolve();
  }
  waiting = new Promise((resolve) => {
    resolveWaiting = resolve;
  });
  open(lock);
  return waiting;
}

// ---------------------------------------------------------------------------
// Watching for the app leaving and coming back
// ---------------------------------------------------------------------------

function watch() {
  if (watching) return;
  watching = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') markAway();
    else comeBack(false);
  });
  window.addEventListener('pagehide', () => markAway());
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) comeBack(true);
  });
  // Following a link to another page of the app isn't leaving it.
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    markNav();
  }, true);
}

function comeBack(onLoad) {
  const lock = readLock();
  if (!lock) return;
  if (screen) {
    if (lock.bio) tryBio(false);
    return;
  }
  if (isLockDue(lock, { onLoad })) showLock();
  else markBack();
}

// ---------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------

function firstName(name) {
  return name.trim().split(/\s+/)[0] || name;
}

function face(name) {
  const node = el('span', { className: 'avatar lock-avatar', 'aria-hidden': 'true', text: initialsOf(name, me.email || '') });
  node.style.setProperty('--avatar', avatarColorFor(me.id));
  const photo = cachedAvatarUrl(me.id);
  if (photo) {
    const img = el('img', { src: photo, alt: '', decoding: 'async' });
    img.addEventListener('error', () => {
      node.classList.remove('has-photo');
      node.textContent = initialsOf(name, me.email || '');
    }, { once: true });
    node.classList.add('has-photo');
    node.replaceChildren(img);
  }
  return node;
}

function open(lock) {
  const name = cachedName(me.id) || displayNameOf(null, me);

  const dialog = el('dialog', {
    className: 'lock-screen',
    id: 'lock-screen',
    'aria-labelledby': 'lock-screen-title',
    'aria-describedby': 'lock-screen-hint',
    closedby: 'none',
  });
  const title = el('h1', {
    className: 'lock-title',
    id: 'lock-screen-title',
    text: name ? t('Welcome back, {name}', { name: firstName(name) }) : t('Welcome back'),
  });
  const hint = el('p', {
    className: 'lock-hint',
    id: 'lock-screen-hint',
    text: lock.bio ? t('Use your fingerprint or face, or enter your PIN.') : t('Enter your PIN to open Rupee Radar.'),
  });
  const pad = createPinPad({
    length: lock.len,
    onComplete: tryPin,
    onBio: lock.bio ? () => tryBio(true) : null,
  });
  const status = el('p', { className: 'lock-status', id: 'lock-status', role: 'status', 'aria-live': 'polite' });
  const forgot = el('button', { type: 'button', className: 'btn-text lock-forgot', id: 'lock-forgot', text: t('Forgot PIN?') });

  const signOutButton = el('button', { type: 'button', className: 'btn btn-primary', id: 'lock-sign-out', text: t('Sign out') });
  const backButton = el('button', { type: 'button', className: 'btn btn-ghost', id: 'lock-back', text: t('Back') });
  const forgotPanel = el('div', { className: 'lock-forgot-panel', id: 'lock-forgot-panel', hidden: true },
    el('p', { text: t('Sign out on this device, then sign in again with your password. You can set a new PIN in Profile.') }),
    el('div', { className: 'lock-forgot-actions' }, backButton, signOutButton),
  );

  const inner = el('div', { className: 'lock-inner', tabindex: '-1' },
    el('div', { className: 'lock-mark', 'aria-hidden': 'true' }, el('span', { className: 'lock-radar' }), face(name)),
    title,
    hint,
    pad.node,
    status,
    el('div', { className: 'lock-foot' }, forgot),
    forgotPanel,
  );
  dialog.append(inner);

  screen = { dialog, inner, pad, status, forgot, forgotPanel, timer: 0, bioBusy: false };

  forgot.addEventListener('click', () => showForgot(true));
  backButton.addEventListener('click', () => showForgot(false));
  signOutButton.addEventListener('click', () => signOutHere('forgot'));

  dialog.addEventListener('cancel', (event) => event.preventDefault());
  dialog.addEventListener('close', () => {
    // Closed by the browser (Escape, the back gesture): still locked.
    if (screen?.dialog === dialog) dialog.showModal();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !forgotPanel.hidden) {
      event.preventDefault();
      showForgot(false);
      return;
    }
    if (forgotPanel.hidden && event.target.tagName !== 'INPUT') pad.handleKey(event);
  });

  document.body.append(dialog);
  root.setAttribute('data-locked', '');
  dialog.showModal();
  root.removeAttribute('data-lock-pending');
  inner.focus({ preventScroll: true });

  if (lock.wait > Date.now()) startWait(lock.wait, Math.max(0, MAX_TRIES - (lock.fails || 0)));

  // Ask for the fingerprint or face straight away; the PIN is there if
  // the person cancels.
  if (lock.bio && document.visibilityState === 'visible') {
    window.setTimeout(() => tryBio(false), reduceMotion() ? 0 : 320);
  }
}

function showForgot(show) {
  if (!screen) return;
  screen.forgotPanel.hidden = !show;
  screen.inner.classList.toggle('is-forgot', show);
  if (show) screen.forgotPanel.querySelector('.btn-primary').focus();
  else screen.forgot.focus();
}

function say(message, { live = true } = {}) {
  if (!screen) return;
  screen.status.setAttribute('aria-live', live ? 'polite' : 'off');
  screen.status.textContent = message;
}

// Too many wrong PINs: the keys rest until `until`, with the time counting
// down. It is read out once, not every second.
function startWait(until, left) {
  if (!screen) return;
  const s = screen;
  window.clearInterval(s.timer);
  s.pad.setDisabled(true);
  const tick = (live) => say(t('Too many wrong tries. Try again in {time}.', { time: waitText(until - Date.now()) }), { live });
  tick(true);
  s.timer = window.setInterval(() => {
    if (screen !== s) return window.clearInterval(s.timer);
    if (Date.now() >= until) {
      window.clearInterval(s.timer);
      s.pad.setDisabled(false);
      say(tp(left, '{count} try left before you’re signed out.', '{count} tries left before you’re signed out.'));
      return;
    }
    tick(false);
  }, 1000);
}

async function tryPin(pin) {
  if (!screen) return;
  let result;
  try {
    result = await checkPin(pin);
  } catch {
    result = { ok: false, error: true };
  }
  if (!screen) return;
  if (result.ok || result.gone) {
    unlock();
    return;
  }
  if (result.out) {
    screen.pad.fail();
    signOutHere('signed-out');
    return;
  }
  screen.pad.fail();
  if (result.error) say(t('Something went wrong. Try again.'));
  else if (result.wait > Date.now()) startWait(result.wait, result.left);
  else say(t('Wrong PIN. Try again.'));
}

async function tryBio(asked) {
  const s = screen;
  if (!s || s.bioBusy || !readLock()?.bio) return;
  s.bioBusy = true;
  try {
    if (await checkBio()) {
      unlock();
      return;
    }
    if (asked) say(t('That didn’t work. Enter your PIN instead.'));
  } catch (error) {
    // NotAllowedError: cancelled, timed out, or the page wasn't in front.
    // Asked for on purpose, anything else gets a short note.
    if (asked && error?.name !== 'NotAllowedError' && error?.name !== 'AbortError') {
      say(t('Fingerprint or face isn’t available right now. Enter your PIN instead.'));
    }
  } finally {
    s.bioBusy = false;
  }
}

function unlock() {
  const s = screen;
  if (!s) return;
  screen = null;
  window.clearInterval(s.timer);
  markUnlocked();
  s.pad.succeed();
  // The page comes back underneath while the screen fades.
  root.removeAttribute('data-locked');
  root.removeAttribute('data-lock-pending');
  const finish = () => {
    s.dialog.close();
    s.dialog.remove();
    const resolve = resolveWaiting;
    waiting = null;
    resolveWaiting = null;
    resolve?.();
  };
  if (reduceMotion()) {
    finish();
  } else {
    s.dialog.classList.add('is-leaving');
    window.setTimeout(finish, 260);
  }
}

// "Forgot PIN?", and the tenth wrong PIN. Signing out also removes the
// lock, so the next sign-in starts without one.
async function signOutHere(reason) {
  if (screen) {
    screen.pad.setDisabled(true);
    if (reason === 'signed-out') say(t('Too many wrong tries. Signing you out…'));
  }
  root.setAttribute('data-signing-out', '');
  removeLock();
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    /* the session is cleared on this device either way */
  }
  window.location.replace(`login.html?lock=${reason}`);
}
