import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import {
  requireAuth,
  signOut,
  pageUrl,
  passwordProblem,
  confirmPassword,
  friendlyAuthError,
} from '../auth.js?v=__ASSET_VERSION__';
import { getProfile, saveProfile, getProfileStats, startFresh, deleteMyAccount } from '../services/profile.js?v=__ASSET_VERSION__';
import { getSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listAccounts, openingTotal, accountName } from '../services/accounts.js?v=__ASSET_VERSION__';
import { openStartingBalances } from '../ui/starting-balances.js?v=__ASSET_VERSION__';
import { listCategories, sortCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { listAllTransactions } from '../services/transactions.js?v=__ASSET_VERSION__';
import { listRules } from '../services/recurring.js?v=__ASSET_VERSION__';
import { mountAccountMenu, avatar } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { mountLockSettings } from '../ui/lock-settings.js?v=__ASSET_VERSION__';
import { displayNameOf, cacheName } from '../utils/person.js?v=__ASSET_VERSION__';
import {
  PREF_KEYS,
  getPrefs,
  applyPrefs,
  onPrefsChange,
  listTimeZones,
  utcOffsetLabel,
  cityOf,
  regionOf,
  deviceTimeZone,
} from '../prefs.js?v=__ASSET_VERSION__';
import {
  formatPaise,
  formatPaiseAs,
  formatCount,
  formatDate,
  formatMonth,
  isValidMonthKey,
  todayISO,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { transactionsToCsv, transactionsToJson, downloadFile } from '../utils/export.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';
import { t, tp, categoryName, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';
import { APP_VERSION, BUILD } from '../version.js?v=__ASSET_VERSION__';
import { avatarUrl, cachedAvatarUrl, squarePhoto, uploadAvatar, removeAvatarFiles, removeAllAvatarFiles, forgetAvatar } from '../services/avatar.js?v=__ASSET_VERSION__';

const state = {
  user: null,
  profile: null,
  settings: null,
  accounts: [],
  categories: [],
  stats: { transactions: 0, months: 0, firstMonth: null },
  menu: null,
  loaded: false, // the profile, settings and stats have loaded
};

const ui = {
  account: $('#account'),
  appVersion: $('#app-version'),
  heroAvatar: $('#profile-avatar'),
  avatarFile: $('#avatar-file'),
  avatarPickText: $('#avatar-pick-text'),
  avatarRemove: $('#avatar-remove'),
  photoDialog: $('#photo-dialog'),
  photoForm: $('#photo-form'),
  photoPreview: $('#photo-preview'),
  photoError: $('#photo-error'),
  savePhoto: $('#save-photo'),
  heroName: $('#profile-name'),
  heroEmail: $('#profile-email'),
  statSince: $('#stat-since'),
  statTransactions: $('#stat-transactions'),
  statMonths: $('#stat-months'),
  nameForm: $('#name-form'),
  nameInput: $('#display-name'),
  saveName: $('#save-name'),
  nameError: $('#name-error'),
  emailValue: $('#email-value'),
  emailPending: $('#email-pending'),
  openingValue: $('#opening-value'),
  accountsValue: $('#accounts-value'),
  defaultAccount: $('#default-account'),
  defaultMode: $('#default-mode'),
  defaultExpense: $('#default-expense'),
  defaultIncome: $('#default-income'),
  freshHint: $('#fresh-hint'),
  languagePicker: $('#language-picker'),
  themePicker: $('#theme-picker'),
  prefNumber: $('#pref-number'),
  prefDate: $('#pref-date'),
  prefTimezone: $('#pref-timezone'),
  tzSuggest: $('#tz-suggest'),
  tzSuggestText: $('#tz-suggest-text'),
  tzUseDevice: $('#tz-use-device'),
};

// Display & region (declared before the top-level await below uses them)
// i18n: English keys, translated where shown
const REGION_NAMES = {
  Africa: 'Africa',
  America: 'Americas',
  Antarctica: 'Antarctica',
  Arctic: 'Arctic',
  Asia: 'Asia',
  Atlantic: 'Atlantic Ocean',
  Australia: 'Australia',
  Europe: 'Europe',
  Indian: 'Indian Ocean',
  Pacific: 'Pacific',
  Other: 'Other',
};

const EXAMPLE_PAISE = 123_456_700; // ₹12,34,567.00

let zonesBuilt = false;
// One save in flight per preference; only the newest result counts.
const prefSaves = {};

initPasswordToggles();

const session = await requireAuth();
if (session) start(session);

async function start(session) {
  state.user = session.user;
  state.photo = cachedAvatarUrl(state.user.id);
  const profilePromise = getProfile();
  state.menu = mountAccountMenu(ui.account, state.user, { profile: profilePromise.catch(() => null), current: 'profile' });
  document.body.dataset.auth = 'ready';

  renderVersion();
  renderIdentity();
  ui.emailValue.textContent = state.user.email;
  renderPendingEmail();

  wireName();
  wirePhoto();
  wirePreferences();
  renderPreferences();
  wireEmail();
  wirePassword();
  mountLockSettings(state.user, currentName);
  wireSignOutEverywhere();
  wireOpening();
  wireDefaults();
  wireExport();
  wireStartFresh();
  wireDeleteAccount();

  try {
    const [profile, settings, categories, stats, accounts] = await Promise.all([
      profilePromise,
      getSettings(),
      listCategories(),
      getProfileStats(),
      listAccounts(),
    ]);
    state.profile = profile;
    state.settings = settings;
    state.accounts = accounts;
    state.categories = categories;
    state.stats = stats;
    state.loaded = true;
  } catch (error) {
    console.error(error);
    // Said at the top, with Try again; the settings kept on this device
    // (theme, language and the rest) still work below.
    document.querySelector('#profile-main')?.prepend(
      el('div', { className: 'empty is-error profile-load-error', role: 'alert' },
        el('p', { className: 'empty-title', text: t('Couldn’t load your profile.') }),
        el('p', { text: friendlyDbError(error) }),
        el('button', { type: 'button', className: 'btn btn-ghost', text: t('Try again'), onclick: () => window.location.reload() }),
      ),
    );
    return;
  }

  ui.nameInput.value = displayNameOf(state.profile, state.user);
  renderIdentity();
  avatarUrl(state.user.id, state.profile?.avatar_path || null)
    .then((url) => {
      state.photo = url;
      renderIdentity();
    })
    .catch((error) => console.warn(error));
  renderStats();
  renderOpening();
  renderDefaults();
  renderPreferences();

  // Amounts, counts and dates on this page follow the display preferences.
  onPrefsChange(() => {
    renderStats();
    renderOpening();
    renderPreferences();
  });

  // Everything this script wrote, again in the new language.
  onLanguageChange(() => {
    zonesBuilt = false;
    state.categories = sortCategories(state.categories);
    renderVersion();
    renderIdentity();
    renderPendingEmail();
    renderStats();
    renderOpening();
    renderDefaults();
    renderPreferences();
  });
}

// The first save creates the profile row. It takes this device's display
// preferences with it, so the database defaults don't replace the theme or
// language the person is already using.
function saveChanges(changes) {
  const firstSave = state.loaded && !state.profile;
  const prefs = getPrefs();
  const carried = firstSave ? Object.fromEntries(PREF_KEYS.map((key) => [key, prefs[key]])) : {};
  return saveProfile(state.user.id, { ...carried, ...changes });
}

// ---------------------------------------------------------------------------
// Header of the page: avatar, name, email, stats
// ---------------------------------------------------------------------------

function currentName() {
  return displayNameOf(state.profile, state.user);
}

// The end of the page: which version this is. Just the number, like any
// app; the build (the commit) rides along unseen, for support.
function renderVersion() {
  ui.appVersion.textContent = t('Version {version}', { version: APP_VERSION });
  ui.appVersion.dataset.build = BUILD;
}

function renderIdentity() {
  const name = currentName();
  ui.heroAvatar.replaceWith((ui.heroAvatar = avatar(name, state.user.email, state.user.id, 'xl', state.photo)));
  ui.heroAvatar.id = 'profile-avatar';
  const hasPhoto = Boolean(state.profile?.avatar_path);
  ui.avatarPickText.textContent = hasPhoto ? t('Change photo') : t('Add photo');
  ui.avatarRemove.hidden = !hasPhoto;
  ui.heroName.textContent = name || t('Add your name');
  ui.heroName.classList.toggle('is-placeholder', !name);
  ui.heroEmail.textContent = state.user.email;
}

function renderStats() {
  const since = state.user.created_at ? state.user.created_at.slice(0, 7) : null;
  ui.statSince.textContent = since && isValidMonthKey(since) ? formatMonth(since) : '—';
  ui.statTransactions.textContent = formatCount(state.stats.transactions);
  ui.statMonths.textContent = formatCount(state.stats.months);
  const n = state.stats.transactions;
  ui.freshHint.textContent = n
    ? tp(n, 'Deletes your {count} transaction. Your accounts, categories, recurring payments and starting balances stay.', 'Deletes all {count} transactions. Your accounts, categories, recurring payments and starting balances stay.', { count: formatCount(n) })
    : t('You have no transactions yet, so there’s nothing to delete.');
  $('#start-fresh').disabled = n === 0;
}

// ---------------------------------------------------------------------------
// Dialog helpers
// ---------------------------------------------------------------------------

function wireSheet(dialog) {
  dialog.querySelectorAll('[data-close]').forEach((button) =>
    button.addEventListener('click', () => dialog.close()),
  );
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function openSheet(dialog, { errorBox, busyButtons = [], focus } = {}) {
  dialog.querySelector('form')?.reset();
  setFormError(errorBox, '');
  busyButtons.forEach((b) => setBusy(b, false));
  dialog.showModal();
  focus?.focus();
}

// ---------------------------------------------------------------------------
// Photo (v3.2): picked here, shrunk to a 256 × 256 square in the browser,
// checked in a preview, then uploaded to the user's own folder.
// ---------------------------------------------------------------------------

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

function wirePhoto() {
  wireSheet(ui.photoDialog);
  let pending = null;
  let previewUrl = null;

  ui.avatarFile.addEventListener('change', async () => {
    const file = ui.avatarFile.files[0];
    ui.avatarFile.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      showToast(t('Pick a JPEG, PNG or WebP photo.'));
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      showToast(t('That photo is over 10 MB. Pick a smaller one.'));
      return;
    }
    try {
      pending = await squarePhoto(file);
    } catch {
      // Not an image the browser can read (a broken or unusual file).
      showToast(t('That photo couldn’t be opened. Try another one.'));
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(pending);
    ui.photoPreview.src = previewUrl;
    openSheet(ui.photoDialog, { errorBox: ui.photoError, busyButtons: [ui.savePhoto], focus: ui.savePhoto });
  });

  ui.photoDialog.addEventListener('close', () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    pending = null;
    ui.photoPreview.removeAttribute('src');
  });

  ui.photoForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!pending) return;
    setFormError(ui.photoError, '');
    setBusy(ui.savePhoto, true, t('Saving…'));
    const old = state.profile?.avatar_path || null;
    try {
      const path = await uploadAvatar(state.user.id, pending);
      try {
        state.profile = await saveChanges({ avatar_path: path });
      } catch (error) {
        await removeAvatarFiles([path]);
        throw error;
      }
      await removeAvatarFiles([old]);
      state.photo = await avatarUrl(state.user.id, path);
    } catch (error) {
      console.error(error);
      setBusy(ui.savePhoto, false);
      setFormError(ui.photoError, t('Couldn’t save the photo. {reason}', { reason: friendlyDbError(error) }));
      return;
    }
    ui.photoDialog.close();
    renderIdentity();
    state.menu.setPhoto(state.photo);
    showToast(t('Photo saved'));
  });

  ui.avatarRemove.addEventListener('click', async () => {
    const old = state.profile?.avatar_path;
    if (!old) return;
    ui.avatarRemove.disabled = true;
    try {
      state.profile = await saveChanges({ avatar_path: null });
    } catch (error) {
      console.error(error);
      ui.avatarRemove.disabled = false;
      showToast(t('Couldn’t remove the photo. {reason}', { reason: friendlyDbError(error) }));
      return;
    }
    await removeAvatarFiles([old]);
    forgetAvatar(state.user.id);
    state.photo = null;
    ui.avatarRemove.disabled = false;
    renderIdentity();
    state.menu.setPhoto(null);
    ui.avatarFile.focus();
    showToast(t('Photo removed'));
  });
}

// ---------------------------------------------------------------------------
// Name
// ---------------------------------------------------------------------------

function wireName() {
  const normalise = (value) => value.trim().replace(/\s+/g, ' ');
  ui.nameInput.addEventListener('input', () => {
    setFormError(ui.nameError, '');
    ui.saveName.disabled = normalise(ui.nameInput.value) === currentName();
  });
  ui.nameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = normalise(ui.nameInput.value);
    if (!name) {
      setFormError(ui.nameError, t('Enter your name, or the name you’d like to see.'));
      ui.nameInput.focus();
      return;
    }
    setBusy(ui.saveName, true, t('Saving…'));
    try {
      state.profile = await saveChanges({ display_name: name });
    } catch (error) {
      console.error(error);
      setBusy(ui.saveName, false);
      setFormError(ui.nameError, friendlyDbError(error));
      return;
    }
    setBusy(ui.saveName, false);
    ui.nameInput.value = name;
    ui.saveName.disabled = true;
    cacheName(state.user.id, name);
    state.menu.setName(name);
    renderIdentity();
    showToast(t('Name saved'));
  });
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

function renderPendingEmail() {
  const pending = state.user.new_email;
  ui.emailPending.hidden = !pending;
  ui.emailPending.textContent = pending
    ? t('Waiting for you to confirm {email}. Open the link we emailed to finish the change.', { email: pending })
    : '';
}

function wireEmail() {
  const dialog = $('#email-dialog');
  const form = $('#email-form');
  const errorBox = $('#email-error');
  const save = $('#save-email');
  wireSheet(dialog);

  $('#change-email').addEventListener('click', () =>
    openSheet(dialog, { errorBox, busyButtons: [save], focus: form.new_email }),
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');
    const email = form.new_email.value.trim();
    if (!isValidEmail(email)) {
      setFormError(errorBox, t('Enter a valid email address.'));
      form.new_email.focus();
      return;
    }
    if (email.toLowerCase() === state.user.email.toLowerCase()) {
      setFormError(errorBox, t('That’s already your email. Enter a different one.'));
      form.new_email.focus();
      return;
    }

    setBusy(save, true, t('Checking…'));
    const problem = await confirmPassword(state.user.email, form.password.value);
    if (problem) {
      setBusy(save, false);
      setFormError(errorBox, problem);
      form.password.select();
      return;
    }

    setBusy(save, true, t('Sending link…'));
    const { data, error } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: pageUrl('profile.html') },
    );
    if (error) {
      setBusy(save, false);
      setFormError(errorBox, error.code === 'email_exists'
        ? t('Another account already uses that email.')
        : friendlyAuthError(error));
      return;
    }
    state.user = data?.user ? { ...state.user, ...data.user, new_email: data.user.new_email || email } : { ...state.user, new_email: email };
    renderPendingEmail();
    dialog.close();
    showToast(t('Confirmation link sent to {email}', { email }));
  });
}

// ---------------------------------------------------------------------------
// Password
// ---------------------------------------------------------------------------

function wirePassword() {
  const dialog = $('#password-dialog');
  const form = $('#password-form');
  const errorBox = $('#password-error');
  const save = $('#save-password');
  wireSheet(dialog);

  $('#change-password').addEventListener('click', () =>
    openSheet(dialog, { errorBox, busyButtons: [save], focus: form.current }),
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');
    const current = form.current.value;
    const next = form.password.value;
    if (!current) {
      setFormError(errorBox, t('Enter your current password.'));
      form.current.focus();
      return;
    }
    const problem = passwordProblem(next);
    if (problem) {
      setFormError(errorBox, problem);
      form.password.focus();
      return;
    }
    if (next !== form.confirm.value) {
      setFormError(errorBox, t('The new passwords don’t match.'));
      form.confirm.focus();
      return;
    }
    if (next === current) {
      setFormError(errorBox, t('The new password must be different from your current one.'));
      form.password.focus();
      return;
    }

    setBusy(save, true, t('Checking…'));
    const wrong = await confirmPassword(state.user.email, current);
    if (wrong) {
      setBusy(save, false);
      setFormError(errorBox, wrong);
      form.current.select();
      return;
    }

    setBusy(save, true, t('Changing…'));
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) {
      setBusy(save, false);
      setFormError(errorBox, friendlyAuthError(error));
      return;
    }
    // A new password should lock out anyone still signed in elsewhere.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
    dialog.close();
    showToast(t('Password changed. Your other devices were signed out.'));
  });
}

// ---------------------------------------------------------------------------
// Sign out everywhere
// ---------------------------------------------------------------------------

function wireSignOutEverywhere() {
  const dialog = $('#signout-dialog');
  const confirm = $('#confirm-signout');
  wireSheet(dialog);
  $('#sign-out-all').addEventListener('click', () =>
    openSheet(dialog, { errorBox: $('#signout-error'), busyButtons: [confirm], focus: confirm }),
  );
  $('#signout-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    setBusy(confirm, true, t('Signing out…'));
    await signOut({ scope: 'global', redirect: 'login.html?account=signed-out-everywhere' });
  });
}

// ---------------------------------------------------------------------------
// Starting balance
// ---------------------------------------------------------------------------

function renderOpening() {
  const s = state.settings;
  ui.openingValue.textContent = s
    ? t('{amount}, tracking since {month}', { amount: formatPaise(openingTotal(state.accounts)), month: formatMonth(s.start_month.slice(0, 7)) })
    : t('Not set. Balances start from your first transaction.');
  $('#edit-opening').textContent = s ? t('Change') : t('Set starting balances');
  const open = state.accounts.filter((a) => !a.archived).length;
  ui.accountsValue.textContent = state.loaded ? tp(open, '{count} account', '{count} accounts', { count: formatCount(open) }) : '—';
}

function wireOpening() {
  $('#edit-opening').addEventListener('click', () => {
    if (!state.loaded) return;
    const first = state.stats.firstMonth;
    openStartingBalances({
      accounts: state.accounts,
      startMonth: state.settings?.start_month || (first ? `${String(first).slice(0, 7)}-01` : null),
      onSaved: ({ startMonth, accounts }) => {
        state.settings = { ...(state.settings || {}), start_month: startMonth };
        state.accounts = accounts;
        renderOpening();
        showToast(t('Starting balances saved'));
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Defaults for new transactions
// ---------------------------------------------------------------------------

function fillCategoryDefault(select, type, selectedId) {
  select.replaceChildren(
    el('option', { value: '', text: t('No default') }),
    ...state.categories
      .filter((c) => c.type === type)
      .map((c) => el('option', { value: c.id, text: categoryName(c) })),
  );
  select.value = state.categories.some((c) => c.id === selectedId && c.type === type) ? selectedId : '';
}

// No default: new entries go to the account that fits how you paid.
function fillAccountDefault(selectedId) {
  const open = state.accounts.filter((a) => !a.archived);
  ui.defaultAccount.replaceChildren(
    el('option', { value: '', text: t('No default') }),
    ...open.map((a) => el('option', { value: a.id, text: accountName(a) })),
  );
  ui.defaultAccount.value = open.some((a) => a.id === selectedId) ? selectedId : '';
}

function renderDefaults() {
  const p = state.profile;
  fillAccountDefault(p?.default_account_id);
  ui.defaultMode.value = p?.default_payment_mode || '';
  fillCategoryDefault(ui.defaultExpense, 'expense', p?.default_expense_category_id);
  fillCategoryDefault(ui.defaultIncome, 'income', p?.default_income_category_id);
}

function wireDefaults() {
  for (const select of [ui.defaultAccount, ui.defaultMode, ui.defaultExpense, ui.defaultIncome]) {
    select.addEventListener('change', async () => {
      select.disabled = true;
      try {
        state.profile = await saveChanges({ [select.name]: select.value || null });
        showToast(t('Saved'));
      } catch (error) {
        console.error(error);
        renderDefaults();
        showToast(`${t('Couldn’t save that.')} ${friendlyDbError(error)}`);
      } finally {
        select.disabled = false;
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Display & region: theme, numbers, dates, time zone
// ---------------------------------------------------------------------------

function buildTimeZoneOptions() {
  if (zonesBuilt) return;
  zonesBuilt = true;
  const groups = new Map();
  for (const zone of listTimeZones()) {
    const region = regionOf(zone);
    if (!groups.has(region)) groups.set(region, el('optgroup', { label: t(REGION_NAMES[region] || region) }));
    const offset = utcOffsetLabel(zone);
    const label = zone === 'UTC' ? 'UTC' : `${cityOf(zone)} (${offset})`;
    groups.get(region).append(el('option', { value: zone, text: label }));
  }
  ui.prefTimezone.replaceChildren(...groups.values());
}

function renderPreferences() {
  const prefs = getPrefs();

  for (const input of ui.languagePicker.querySelectorAll('input[name="language"]')) {
    input.checked = input.value === prefs.language;
  }
  for (const input of ui.themePicker.querySelectorAll('input[name="theme"]')) {
    input.checked = input.value === prefs.theme;
  }

  // Examples use real amounts and today's date, so each choice shows itself.
  ui.prefNumber.options[0].textContent = t('Indian: {amount}', { amount: formatPaiseAs(EXAMPLE_PAISE, 'indian') });
  ui.prefNumber.options[1].textContent = t('International: {amount}', { amount: formatPaiseAs(EXAMPLE_PAISE, 'international') });
  ui.prefNumber.value = prefs.number_format;

  const today = todayISO();
  const example = (format) => formatDate(today, { format, weekday: false });
  ui.prefDate.options[0].textContent = example('d_mon_yyyy');
  ui.prefDate.options[1].textContent = t('{date} (day/month/year)', { date: example('dd_mm_yyyy') });
  ui.prefDate.options[2].textContent = t('{date} (year-month-day)', { date: example('yyyy_mm_dd') });
  ui.prefDate.value = prefs.date_format;

  buildTimeZoneOptions();
  if (![...ui.prefTimezone.options].some((o) => o.value === prefs.timezone)) {
    ui.prefTimezone.prepend(el('option', { value: prefs.timezone, text: cityOf(prefs.timezone) }));
  }
  ui.prefTimezone.value = prefs.timezone;

  // Offer the device's zone when it differs, e.g. while travelling.
  const device = deviceTimeZone();
  const differs = Boolean(device) && device !== prefs.timezone;
  ui.tzSuggest.hidden = !differs;
  if (differs) {
    ui.tzSuggestText.textContent = t('This device is set to {city} ({offset}).', { city: cityOf(device), offset: utcOffsetLabel(device) });
    ui.tzUseDevice.setAttribute('aria-label', t('Use {city} as your time zone', { city: cityOf(device) }));
  }
}

async function savePreference(key, value) {
  const before = getPrefs()[key];
  if (value === before) return;
  const token = (prefSaves[key] = (prefSaves[key] || 0) + 1);
  // Show the change straight away; put it back if the save fails.
  applyPrefs({ [key]: value }, { local: true, animate: key === 'theme' });
  try {
    const profile = await saveChanges({ [key]: value });
    if (token !== prefSaves[key]) return;
    state.profile = profile;
    showToast(t('Saved'));
  } catch (error) {
    if (token !== prefSaves[key]) return;
    console.error(error);
    applyPrefs({ [key]: before }, { local: true, animate: key === 'theme' });
    renderPreferences();
    showToast(`${t('Couldn’t save that.')} ${friendlyDbError(error)}`);
  }
}

function wirePreferences() {
  ui.languagePicker.addEventListener('change', (event) => {
    if (event.target.name === 'language') savePreference('language', event.target.value);
  });
  ui.themePicker.addEventListener('change', (event) => {
    if (event.target.name === 'theme') savePreference('theme', event.target.value);
  });
  ui.prefNumber.addEventListener('change', () => savePreference('number_format', ui.prefNumber.value));
  ui.prefDate.addEventListener('change', () => savePreference('date_format', ui.prefDate.value));
  ui.prefTimezone.addEventListener('change', () => savePreference('timezone', ui.prefTimezone.value));
  ui.tzUseDevice.addEventListener('click', () => {
    const device = deviceTimeZone();
    if (!device) return;
    savePreference('timezone', device);
    ui.prefTimezone.focus();
  });
}

// ---------------------------------------------------------------------------
// Export everything
// ---------------------------------------------------------------------------

function wireExport() {
  const buttons = { csv: $('#export-csv'), json: $('#export-json') };
  for (const [format, button] of Object.entries(buttons)) {
    button.addEventListener('click', async () => {
      setBusy(button, true, t('Preparing file…'));
      let transactions;
      let rules = null;
      try {
        [transactions, rules] = await Promise.all([
          listAllTransactions(),
          format === 'json' ? listRules() : null,
        ]);
      } catch (error) {
        console.error(error);
        setBusy(button, false);
        showToast(`${t('Couldn’t export.')} ${friendlyDbError(error)}`);
        return;
      }
      setBusy(button, false);
      if (!transactions.length) {
        showToast(t('There are no transactions to export yet.'));
        return;
      }
      const sorted = [...transactions].sort(
        (a, b) => a.date.localeCompare(b.date) || String(a.created_at).localeCompare(String(b.created_at)),
      );
      const filename = `rupee-radar_all_${todayISO()}.${format}`;
      if (format === 'csv') {
        downloadFile(filename, 'text/csv;charset=utf-8', transactionsToCsv(sorted, state.accounts));
      } else {
        downloadFile(filename, 'application/json', transactionsToJson({
          transactions: sorted,
          range: { type: 'all' },
          startMonth: state.settings?.start_month || null,
          accounts: state.accounts,
          rules,
          categories: state.categories,
        }));
      }
      showToast(tp(sorted.length, 'Exported {count} transaction to {file}', 'Exported {count} transactions to {file}', { count: formatCount(sorted.length), file: filename }));
    });
  }
}

// ---------------------------------------------------------------------------
// Start fresh
// ---------------------------------------------------------------------------

function wireStartFresh() {
  const dialog = $('#fresh-dialog');
  const form = $('#fresh-form');
  const errorBox = $('#fresh-error');
  const confirm = $('#confirm-fresh');
  wireSheet(dialog);

  $('#start-fresh').addEventListener('click', () => {
    openSheet(dialog, { errorBox, busyButtons: [confirm] });
    const n = state.stats.transactions;
    $('#fresh-message').textContent =
      tp(n,
        'This deletes your {count} transaction. Your accounts, categories, recurring payments and starting balances stay. You can’t undo it, so export first if you might need it.',
        'This deletes all {count} of your transactions. Your accounts, categories, recurring payments and starting balances stay. You can’t undo it, so export first if you might need them.',
        { count: formatCount(n) });
    confirm.textContent = tp(n, 'Delete {count} transaction', 'Delete {count} transactions', { count: formatCount(n) });
    form.password.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');
    setBusy(confirm, true, t('Checking…'));
    const wrong = await confirmPassword(state.user.email, form.password.value);
    if (wrong) {
      setBusy(confirm, false);
      setFormError(errorBox, wrong);
      form.password.focus();
      return;
    }
    setBusy(confirm, true, t('Deleting…'));
    let deleted;
    try {
      deleted = await startFresh();
    } catch (error) {
      console.error(error);
      setBusy(confirm, false);
      setFormError(errorBox, friendlyDbError(error));
      return;
    }
    dialog.close();
    state.stats = { ...state.stats, transactions: 0, months: 0, firstMonth: null };
    renderStats();
    showToast(tp(deleted, 'Deleted {count} transaction. You’re starting fresh.', 'Deleted {count} transactions. You’re starting fresh.', { count: formatCount(deleted) }));
  });
}

// ---------------------------------------------------------------------------
// Delete account
// ---------------------------------------------------------------------------

function wireDeleteAccount() {
  const dialog = $('#delete-dialog');
  const form = $('#delete-form');
  const errorBox = $('#delete-error');
  const confirm = $('#confirm-delete-account');
  wireSheet(dialog);

  $('#delete-account').addEventListener('click', () =>
    openSheet(dialog, { errorBox, busyButtons: [confirm], focus: form.email }),
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');
    if (form.email.value.trim().toLowerCase() !== state.user.email.toLowerCase()) {
      setFormError(errorBox, t('Type {email} exactly to confirm.', { email: state.user.email }));
      form.email.focus();
      return;
    }
    setBusy(confirm, true, t('Checking…'));
    const wrong = await confirmPassword(state.user.email, form.password.value);
    if (wrong) {
      setBusy(confirm, false);
      setFormError(errorBox, wrong);
      form.password.focus();
      return;
    }
    setBusy(confirm, true, t('Deleting…'));
    try {
      await removeAllAvatarFiles(state.user.id); // the photo goes first: the database can't remove files
      await deleteMyAccount();
    } catch (error) {
      console.error(error);
      setBusy(confirm, false);
      setFormError(errorBox, friendlyDbError(error));
      return;
    }
    cacheName(state.user.id, '');
    await signOut({ scope: 'local', redirect: 'login.html?account=deleted' });
  });
}
