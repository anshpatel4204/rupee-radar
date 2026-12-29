import { supabase, isConfigured } from './supabaseClient.js?v=__ASSET_VERSION__';
import { t } from './i18n.js?v=__ASSET_VERSION__';
import { removeLock } from './services/app-lock.js?v=__ASSET_VERSION__';
import { guardAppLock } from './ui/lock-screen.js?v=__ASSET_VERSION__';
import { clearSnapshots } from './utils/snapshot.js?v=__ASSET_VERSION__';

// Absolute URL of a page next to the current one. Works on localhost and on
// GitHub Pages (https://<user>.github.io/rupee-radar/).
export function pageUrl(file) {
  return new URL(file, window.location.href).href;
}

function showConfigError() {
  const banner = document.createElement('div');
  banner.className = 'config-banner';
  banner.setAttribute('role', 'alert');
  banner.textContent =
    t('Supabase is not connected yet. Add your project URL and publishable key in js/config.js, then reload.');
  document.body.prepend(banner);
  document.querySelectorAll('form button, form input').forEach((n) => (n.disabled = true));
}

// For pages that need a signed-in user. Returns the session, or null after
// redirecting. When this device has an app lock that is due, it waits until
// the person has unlocked it (js/ui/lock-screen.js).
export async function requireAuth() {
  if (!isConfigured) {
    showConfigError();
    return null;
  }
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    clearSnapshots();
    window.location.replace('login.html');
    return null;
  }
  await guardAppLock(data.session.user);
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') clearSnapshots();
    // A sign-out started on this page goes to its own page (with its note).
    if (event === 'SIGNED_OUT' && !document.documentElement.hasAttribute('data-signing-out')) {
      window.location.replace('login.html');
    }
  });
  return data.session;
}

// For login / register / forgot pages. Returns true when the page should run.
export async function guestOnly() {
  if (!isConfigured) {
    showConfigError();
    return false;
  }
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    window.location.replace('index.html');
    return false;
  }
  return true;
}

// For the reset page. Returns true when the client is ready to use.
export function ensureConfigured() {
  if (!isConfigured) {
    showConfigError();
    return false;
  }
  return true;
}

// scope 'global' signs out every device; 'local' only clears this browser
// (used after the account is deleted, when the server has nothing left).
// The app lock goes with it: the next sign-in on this device starts without one.
export async function signOut({ scope = 'local', redirect = 'login.html' } = {}) {
  removeLock();
  clearSnapshots();
  // This page picks where to go next (with its note), not the listener above.
  document.documentElement.setAttribute('data-signing-out', '');
  try {
    await supabase.auth.signOut({ scope });
  } catch {
    /* the session is cleared locally either way */
  }
  window.location.replace(redirect);
}

// The same rules as the Supabase project: 8+ characters, letters and digits.
export function passwordProblem(password) {
  if (password.length < 8) return t('Use at least 8 characters for your password.');
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return t('Use both letters and numbers in your password.');
  }
  return '';
}

// Checks the current password before a sensitive change. Signing in again
// also gives Supabase a fresh session, which it wants for these changes.
// Returns '' when it matches, otherwise a message to show.
export async function confirmPassword(email, password) {
  if (!password) return t('Enter your current password.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) return '';
  if (error.code === 'invalid_credentials') return t('That password isn’t right. Try again.');
  return friendlyAuthError(error);
}

export function friendlyAuthError(error) {
  if (!error) return '';
  const code = error.code || '';
  const messages = {
    invalid_credentials: t('Email or password is incorrect.'),
    email_not_confirmed: t('Confirm your email first. Open the link we sent to your inbox.'),
    user_already_exists: t('An account with this email already exists. Sign in instead.'),
    weak_password: t('Choose a stronger password: at least 8 characters with letters and numbers.'),
    same_password: t('The new password must be different from your current one.'),
    over_email_send_rate_limit: t('Too many emails sent. Wait a few minutes and try again.'),
    over_request_rate_limit: t('Too many attempts. Wait a few minutes and try again.'),
  };
  if (messages[code]) return messages[code];
  if (error.status === 0 || error.name === 'AuthRetryableFetchError') {
    return t('Can’t reach the server. Check your internet connection and try again.');
  }
  return error.message || t('Something went wrong. Try again.');
}
