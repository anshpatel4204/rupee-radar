// App lock (v4.0): a PIN, and if the person wants it the device's own
// fingerprint or face, asked when Rupee Radar opens on this device.
//
// It belongs to this device only. The account and its data are protected by
// the password on the server; the lock keeps out someone who picks up an
// unlocked phone or laptop. The PIN never leaves the device and is never
// stored: only a PBKDF2 hash of it, with a random salt.
//
// localStorage 'rr-lock' (one per device, for the person who set it):
//   { v, id, user, salt, hash, iter, len, after, bio, fails, wait }
//   id     changes each time the lock is set up, so old unlocks don't count
//   after  seconds the app may stay in the background before it locks
//   bio    the passkey id used for fingerprint or face, or null
//   fails  wrong PINs in a row; wait: time until the next try is allowed
//
// sessionStorage, which each tab has its own of and loses when it closes:
//   rr-unlocked  the lock id once unlocked in this tab
//   rr-away      when the tab was last hidden
//   rr-nav       when a link inside the app was followed, so moving between
//                pages doesn't count as being away
// js/lock-init.js repeats isLockDue() in <head> so a locked page never paints.

const KEY = 'rr-lock';
const UNLOCKED = 'rr-unlocked';
const AWAY = 'rr-away';
const NAV = 'rr-nav';
const ITERATIONS = 150000;

export const LOCK_AFTER = [0, 60, 300, 900];
export const DEFAULT_AFTER = 60;
export const PIN_LENGTHS = [4, 6];
export const FREE_TRIES = 5; // wrong PINs before the first wait
export const MAX_TRIES = 10; // wrong PINs before this device is signed out

// Grace for page loads (the next page can take a moment to arrive) and for
// a tab coming back into view, when "Right away" is picked.
const LOAD_GRACE = 5000;
const SHOW_GRACE = 1500;

function store(kind) {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null; // storage blocked: the lock can't be used here
  }
}

function changed() {
  window.dispatchEvent(new Event('rr-lock-change'));
}

export function readLock() {
  try {
    const lock = JSON.parse(store('local')?.getItem(KEY) || 'null');
    return lock && lock.v === 1 && lock.hash && lock.id ? lock : null;
  } catch {
    return null;
  }
}

function writeLock(lock) {
  store('local')?.setItem(KEY, JSON.stringify(lock));
  changed();
}

// Turning the lock off, and every sign-out on this device. The passkey for
// fingerprint or face is no longer needed, so the browser is told to drop it
// where it supports that.
export function removeLock() {
  const lock = readLock();
  try {
    store('local')?.removeItem(KEY);
    const session = store('session');
    session?.removeItem(UNLOCKED);
    session?.removeItem(AWAY);
    session?.removeItem(NAV);
  } catch {
    /* nothing more to do */
  }
  if (lock?.bio) forgetBio(lock.bio);
  if (lock) changed();
}

export function lockAvailable() {
  return !!(store('local') && store('session') && window.crypto?.subtle);
}

// ---------------------------------------------------------------------------
// The PIN
// ---------------------------------------------------------------------------

function randomBytes(n) {
  return window.crypto.getRandomValues(new Uint8Array(n));
}

function toB64(bytes) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64(text) {
  const plain = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

async function derive(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

// '1111', '1234', '9876', '123456': easy to guess, so they aren't allowed.
export function isWeakPin(pin) {
  const digits = [...pin].map(Number);
  if (digits.every((d) => d === digits[0])) return true;
  const steps = digits.slice(1).map((d, i) => d - digits[i]);
  return steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

async function hashed(pin) {
  const salt = randomBytes(16);
  const hash = await derive(pin, salt, ITERATIONS);
  return { salt: toB64(salt), hash: toB64(hash), iter: ITERATIONS, len: pin.length };
}

// A new lock for this user, already unlocked in this tab.
export async function createLock(userId, pin, after = DEFAULT_AFTER) {
  const lock = {
    v: 1,
    id: toB64(randomBytes(12)),
    user: userId,
    ...(await hashed(pin)),
    after: LOCK_AFTER.includes(after) ? after : DEFAULT_AFTER,
    bio: null,
    fails: 0,
    wait: 0,
  };
  writeLock(lock);
  markUnlocked(lock);
  return lock;
}

export async function changePin(pin) {
  const lock = readLock();
  if (!lock) return null;
  const next = { ...lock, ...(await hashed(pin)), fails: 0, wait: 0 };
  writeLock(next);
  return next;
}

export function setLockAfter(seconds) {
  const lock = readLock();
  if (!lock || !LOCK_AFTER.includes(seconds)) return;
  writeLock({ ...lock, after: seconds });
}

// How long to wait after each wrong PIN past the free tries:
// 30 seconds, then 1, 2, 4 and 8 minutes.
function waitFor(fails) {
  return fails < FREE_TRIES ? 0 : 30000 * 2 ** (fails - FREE_TRIES);
}

// { ok } when the PIN is right (the count of wrong tries starts again).
// Otherwise { ok: false, fails, left, wait } where left is the tries before
// this device is signed out, and wait is when the next try is allowed;
// { ok: false, out: true } once there are none left.
export async function checkPin(pin) {
  const lock = readLock();
  if (!lock) return { ok: false, gone: true };
  if (lock.wait > Date.now()) return { ok: false, fails: lock.fails, left: MAX_TRIES - lock.fails, wait: lock.wait };
  const hash = await derive(pin, fromB64(lock.salt), lock.iter || ITERATIONS);
  if (sameBytes(hash, fromB64(lock.hash))) {
    if (lock.fails || lock.wait) writeLock({ ...lock, fails: 0, wait: 0 });
    return { ok: true };
  }
  const fails = (lock.fails || 0) + 1;
  if (fails >= MAX_TRIES) return { ok: false, out: true, fails, left: 0 };
  const pause = waitFor(fails);
  const next = { ...lock, fails, wait: pause ? Date.now() + pause : 0 };
  writeLock(next);
  return { ok: false, fails, left: MAX_TRIES - fails, wait: next.wait };
}

// ---------------------------------------------------------------------------
// When the lock shows
// ---------------------------------------------------------------------------

function sessionNumber(name) {
  return Number(store('session')?.getItem(name)) || 0;
}

// onLoad: a page is opening (or coming back from the back/forward cache).
// Otherwise the tab has just come back into view.
export function isLockDue(lock = readLock(), { onLoad = false } = {}) {
  if (!lock) return false;
  const session = store('session');
  if (!session || session.getItem(UNLOCKED) !== lock.id) return true;
  if (lock.wait > Date.now()) return true;
  const away = sessionNumber(AWAY);
  if (!away) return false;
  const now = Date.now();
  if (onLoad) {
    const nav = sessionNumber(NAV);
    const moving = nav && away >= nav && away - nav < 3000 && now - away < 60000;
    if (moving) return false;
  }
  const limit = Math.max((lock.after || 0) * 1000, onLoad ? LOAD_GRACE : SHOW_GRACE);
  return now - away > limit;
}

export function markUnlocked(lock = readLock()) {
  const session = store('session');
  if (!lock || !session) return;
  try {
    session.setItem(UNLOCKED, lock.id);
    session.removeItem(AWAY);
    session.removeItem(NAV);
  } catch {
    /* storage full: the lock simply shows again next time */
  }
}

export function markBack() {
  try {
    store('session')?.removeItem(AWAY);
    store('session')?.removeItem(NAV);
  } catch {
    /* ignore */
  }
}

export function markAway() {
  if (!readLock()) return;
  try {
    store('session')?.setItem(AWAY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function markNav() {
  if (!readLock()) return;
  try {
    store('session')?.setItem(NAV, String(Date.now()));
  } catch {
    /* ignore */
  }
}

// "Lock now": the next check finds this tab locked.
export function forgetUnlock() {
  try {
    store('session')?.removeItem(UNLOCKED);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Fingerprint or face: a passkey kept by the device, asked for with
// "user verification", so the device checks the person before it answers.
// Like the PIN, this only opens the app on this device.
// ---------------------------------------------------------------------------

export async function bioAvailable() {
  try {
    return !!window.PublicKeyCredential
      && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function setUpBio(user, label) {
  const lock = readLock();
  if (!lock) return null;
  const credential = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Rupee Radar' }, // i18n-ignore: the app's name, shown by the device
      user: { id: randomBytes(16), name: user.email || 'Rupee Radar', displayName: label || user.email || 'Rupee Radar' }, // i18n-ignore
      challenge: randomBytes(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000,
      attestation: 'none',
    },
  });
  if (!credential) return null;
  const id = toB64(new Uint8Array(credential.rawId));
  writeLock({ ...readLock(), bio: id });
  return id;
}

export function turnOffBio() {
  const lock = readLock();
  if (!lock?.bio) return;
  writeLock({ ...lock, bio: null });
  forgetBio(lock.bio);
}

// true when the device checked the person. Throws when they cancel or the
// device can't do it (the caller decides whether to say so).
export async function checkBio() {
  const lock = readLock();
  if (!lock?.bio) return false;
  const result = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [{ type: 'public-key', id: fromB64(lock.bio) }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  if (!result || toB64(new Uint8Array(result.rawId)) !== lock.bio) return false;
  // Byte 32 of the authenticator data holds the flags; 0x04 means the
  // person was verified (fingerprint, face or the device's own screen lock).
  const data = new Uint8Array(result.response.authenticatorData);
  const verified = (data[32] & 0x04) !== 0;
  if (verified && (lock.fails || lock.wait)) writeLock({ ...readLock(), fails: 0, wait: 0 });
  return verified;
}

function forgetBio(id) {
  try {
    window.PublicKeyCredential?.signalUnknownCredential?.({ rpId: window.location.hostname, credentialId: id })
      ?.catch?.(() => {});
  } catch {
    /* older browsers: the passkey just stays unused */
  }
}
