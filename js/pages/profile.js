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
import { getSettings, saveSettings } from '../services/settings.js?v=__ASSET_VERSION__';
import { listCategories } from '../services/categories.js?v=__ASSET_VERSION__';
import { listAllTransactions } from '../services/transactions.js?v=__ASSET_VERSION__';
import { mountAccountMenu, avatar } from '../ui/account-menu.js?v=__ASSET_VERSION__';
import { displayNameOf, cacheName } from '../utils/person.js?v=__ASSET_VERSION__';
import {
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
  currentMonthKey,
  isValidMonthKey,
  paiseToInput,
  parseSignedRupeesToPaise,
  todayISO,
} from '../utils/format.js?v=__ASSET_VERSION__';
import { transactionsToCsv, transactionsToJson, downloadFile } from '../utils/export.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, showToast, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';
import { friendlyDbError } from '../utils/errors.js?v=__ASSET_VERSION__';

const state = {
  user: null,
  profile: null,
  settings: null,
  categories: [],
  stats: { transactions: 0, months: 0, firstMonth: null },
  menu: null,
};

const ui = {
  account: $('#account'),
  heroAvatar: $('#profile-avatar'),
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
  defaultMode: $('#default-mode'),
  defaultExpense: $('#default-expense'),
  defaultIncome: $('#default-income'),
  freshHint: $('#fresh-hint'),
  themePicker: $('#theme-picker'),
  prefNumber: $('#pref-number'),
  prefDate: $('#pref-date'),
  prefTimezone: $('#pref-timezone'),
  tzSuggest: $('#tz-suggest'),
  tzSuggestText: $('#tz-suggest-text'),
  tzUseDevice: $('#tz-use-device'),
};

// Display & region (declared before the top-level await below uses them)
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
  const profilePromise = getProfile();
  state.menu = mountAccountMenu(ui.account, state.user, { profile: profilePromise.catch(() => null), current: 'profile' });
  document.body.dataset.auth = 'ready';

  renderIdentity();
  ui.emailValue.textContent = state.user.email;
  renderPendingEmail();

  wireName();
  wirePreferences();
  renderPreferences();
  wireEmail();
  wirePassword();
  wireSignOutEverywhere();
  wireOpening();
  wireDefaults();
  wireExport();
  wireStartFresh();
  wireDeleteAccount();

  try {
    const [profile, settings, categories, stats] = await Promise.all([
      profilePromise,
      getSettings(),
      listCategories(),
      getProfileStats(),
    ]);
    state.profile = profile;
    state.settings = settings;
    state.categories = categories;
    state.stats = stats;
  } catch (error) {
    console.error(error);
    showToast(`Couldn’t load your profile. ${friendlyDbError(error)}`);
    return;
  }

  ui.nameInput.value = displayNameOf(state.profile, state.user);
  renderIdentity();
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
}

// ---------------------------------------------------------------------------
// Header of the page: avatar, name, email, stats
// ---------------------------------------------------------------------------

function currentName() {
  return displayNameOf(state.profile, state.user);
}

function renderIdentity() {
  const name = currentName();
  ui.heroAvatar.replaceWith((ui.heroAvatar = avatar(name, state.user.email, state.user.id, 'xl')));
  ui.heroAvatar.id = 'profile-avatar';
  ui.heroName.textContent = name || 'Add your name';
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
    ? `Deletes all ${n === 1 ? '1 transaction' : `${formatCount(n)} transactions`}. Your categories, starting balance and account stay.`
    : 'You have no transactions yet, so there’s nothing to delete.';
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
      setFormError(ui.nameError, 'Enter your name, or the name you’d like to see.');
      ui.nameInput.focus();
      return;
    }
    setBusy(ui.saveName, true, 'Saving…');
    try {
      state.profile = await saveProfile(state.user.id, { display_name: name });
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
    showToast('Name saved');
  });
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

function renderPendingEmail() {
  const pending = state.user.new_email;
  ui.emailPending.hidden = !pending;
  ui.emailPending.textContent = pending
    ? `Waiting for you to confirm ${pending}. Open the link we emailed to finish the change.`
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
      setFormError(errorBox, 'Enter a valid email address.');
      form.new_email.focus();
      return;
    }
    if (email.toLowerCase() === state.user.email.toLowerCase()) {
      setFormError(errorBox, 'That’s already your email. Enter a different one.');
      form.new_email.focus();
      return;
    }

    setBusy(save, true, 'Checking…');
    const problem = await confirmPassword(state.user.email, form.password.value);
    if (problem) {
      setBusy(save, false);
      setFormError(errorBox, problem);
      form.password.select();
      return;
    }

    setBusy(save, true, 'Sending link…');
    const { data, error } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: pageUrl('profile.html') },
    );
    if (error) {
      setBusy(save, false);
      setFormError(errorBox, error.code === 'email_exists'
        ? 'Another account already uses that email.'
        : friendlyAuthError(error));
      return;
    }
    state.user = data?.user ? { ...state.user, ...data.user, new_email: data.user.new_email || email } : { ...state.user, new_email: email };
    renderPendingEmail();
    dialog.close();
    showToast(`Confirmation link sent to ${email}`);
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
      setFormError(errorBox, 'Enter your current password.');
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
      setFormError(errorBox, 'The new passwords don’t match.');
      form.confirm.focus();
      return;
    }
    if (next === current) {
      setFormError(errorBox, 'The new password must be different from your current one.');
      form.password.focus();
      return;
    }

    setBusy(save, true, 'Checking…');
    const wrong = await confirmPassword(state.user.email, current);
    if (wrong) {
      setBusy(save, false);
      setFormError(errorBox, wrong);
      form.current.select();
      return;
    }

    setBusy(save, true, 'Changing…');
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) {
      setBusy(save, false);
      setFormError(errorBox, friendlyAuthError(error));
      return;
    }
    // A new password should lock out anyone still signed in elsewhere.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
    dialog.close();
    showToast('Password changed. Your other devices were signed out.');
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
    setBusy(confirm, true, 'Signing out…');
    await signOut({ scope: 'global', redirect: 'login.html?account=signed-out-everywhere' });
  });
}

// ---------------------------------------------------------------------------
// Starting balance
// ---------------------------------------------------------------------------

function renderOpening() {
  const s = state.settings;
  ui.openingValue.textContent = s
    ? `${formatPaise(Number(s.opening_balance_paise))}, tracking since ${formatMonth(s.start_month.slice(0, 7))}`
    : 'Not set. Balances start from your first transaction.';
  $('#edit-opening').textContent = s ? 'Change' : 'Set starting balance';
}

function wireOpening() {
  const dialog = $('#opening-dialog');
  const form = $('#opening-form');
  const errorBox = $('#opening-error');
  const save = $('#save-opening');
  wireSheet(dialog);

  $('#edit-opening').addEventListener('click', () => {
    openSheet(dialog, { errorBox, busyButtons: [save] });
    const s = state.settings;
    form.amount.value = s ? paiseToInput(Number(s.opening_balance_paise)) : '';
    form.month.value = s ? s.start_month.slice(0, 7) : state.stats.firstMonth || currentMonthKey();
    form.amount.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');
    const amount = parseSignedRupeesToPaise(form.amount.value);
    if (amount === null) {
      setFormError(errorBox, 'Enter an amount like 25000 or -5,000.50. Use 0 if you started with nothing.');
      form.amount.focus();
      return;
    }
    if (!isValidMonthKey(form.month.value)) {
      setFormError(errorBox, 'Pick the month you started tracking from.');
      form.month.focus();
      return;
    }
    setBusy(save, true, 'Saving…');
    try {
      state.settings = await saveSettings(state.user.id, {
        opening_balance_paise: amount,
        start_month: `${form.month.value}-01`,
      });
    } catch (error) {
      console.error(error);
      setBusy(save, false);
      setFormError(errorBox, friendlyDbError(error));
      return;
    }
    dialog.close();
    renderOpening();
    showToast('Starting balance saved');
  });
}

// ---------------------------------------------------------------------------
// Defaults for new transactions
// ---------------------------------------------------------------------------

function fillCategoryDefault(select, type, selectedId) {
  select.replaceChildren(
    el('option', { value: '', text: 'No default' }),
    ...state.categories
      .filter((c) => c.type === type)
      .map((c) => el('option', { value: c.id, text: c.name })),
  );
  select.value = state.categories.some((c) => c.id === selectedId && c.type === type) ? selectedId : '';
}

function renderDefaults() {
  const p = state.profile;
  ui.defaultMode.value = p?.default_payment_mode || '';
  fillCategoryDefault(ui.defaultExpense, 'expense', p?.default_expense_category_id);
  fillCategoryDefault(ui.defaultIncome, 'income', p?.default_income_category_id);
}

function wireDefaults() {
  for (const select of [ui.defaultMode, ui.defaultExpense, ui.defaultIncome]) {
    select.addEventListener('change', async () => {
      select.disabled = true;
      try {
        state.profile = await saveProfile(state.user.id, { [select.name]: select.value || null });
        showToast('Saved');
      } catch (error) {
        console.error(error);
        renderDefaults();
        showToast(`Couldn’t save that. ${friendlyDbError(error)}`);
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
    if (!groups.has(region)) groups.set(region, el('optgroup', { label: REGION_NAMES[region] || region }));
    const offset = utcOffsetLabel(zone);
    const label = zone === 'UTC' ? 'UTC' : `${cityOf(zone)} (${offset})`;
    groups.get(region).append(el('option', { value: zone, text: label }));
  }
  ui.prefTimezone.replaceChildren(...groups.values());
}

function renderPreferences() {
  const prefs = getPrefs();

  for (const input of ui.themePicker.querySelectorAll('input[name="theme"]')) {
    input.checked = input.value === prefs.theme;
  }

  // Examples use real amounts and today's date, so each choice shows itself.
  ui.prefNumber.options[0].textContent = `Indian: ${formatPaiseAs(EXAMPLE_PAISE, 'indian')}`;
  ui.prefNumber.options[1].textContent = `International: ${formatPaiseAs(EXAMPLE_PAISE, 'international')}`;
  ui.prefNumber.value = prefs.number_format;

  const today = todayISO();
  const example = (format) => formatDate(today, { format, weekday: false });
  ui.prefDate.options[0].textContent = example('d_mon_yyyy');
  ui.prefDate.options[1].textContent = `${example('dd_mm_yyyy')} (day/month/year)`;
  ui.prefDate.options[2].textContent = `${example('yyyy_mm_dd')} (year-month-day)`;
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
    ui.tzSuggestText.textContent = `This device is set to ${cityOf(device)} (${utcOffsetLabel(device)}).`;
    ui.tzUseDevice.setAttribute('aria-label', `Use ${cityOf(device)} as your time zone`);
  }
}

async function savePreference(key, value) {
  const before = getPrefs()[key];
  if (value === before) return;
  const token = (prefSaves[key] = (prefSaves[key] || 0) + 1);
  // Show the change straight away; put it back if the save fails.
  applyPrefs({ [key]: value }, { local: true, animate: key === 'theme' });
  try {
    const profile = await saveProfile(state.user.id, { [key]: value });
    if (token !== prefSaves[key]) return;
    state.profile = profile;
    showToast('Saved');
  } catch (error) {
    if (token !== prefSaves[key]) return;
    console.error(error);
    applyPrefs({ [key]: before }, { local: true, animate: key === 'theme' });
    renderPreferences();
    showToast(`Couldn’t save that. ${friendlyDbError(error)}`);
  }
}

function wirePreferences() {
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
      setBusy(button, true, 'Preparing file…');
      let transactions;
      try {
        transactions = await listAllTransactions();
      } catch (error) {
        console.error(error);
        setBusy(button, false);
        showToast(`Couldn’t export. ${friendlyDbError(error)}`);
        return;
      }
      setBusy(button, false);
      if (!transactions.length) {
        showToast('There are no transactions to export yet.');
        return;
      }
      const sorted = [...transactions].sort(
        (a, b) => a.date.localeCompare(b.date) || String(a.created_at).localeCompare(String(b.created_at)),
      );
      const filename = `rupee-radar_all_${todayISO()}.${format}`;
      if (format === 'csv') {
        downloadFile(filename, 'text/csv;charset=utf-8', transactionsToCsv(sorted));
      } else {
        downloadFile(filename, 'application/json', transactionsToJson({
          transactions: sorted,
          range: { type: 'all' },
          settings: state.settings,
        }));
      }
      showToast(`Exported ${sorted.length === 1 ? '1 transaction' : `${sorted.length} transactions`} to ${filename}`);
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
      `This deletes ${n === 1 ? 'your 1 transaction' : `all ${formatCount(n)} of your transactions`}. ` +
      'Your categories, starting balance and account stay. You can’t undo it, so export first if you might need them.';
    confirm.textContent = n === 1 ? 'Delete 1 transaction' : `Delete ${formatCount(n)} transactions`;
    form.password.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');
    setBusy(confirm, true, 'Checking…');
    const wrong = await confirmPassword(state.user.email, form.password.value);
    if (wrong) {
      setBusy(confirm, false);
      setFormError(errorBox, wrong);
      form.password.focus();
      return;
    }
    setBusy(confirm, true, 'Deleting…');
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
    showToast(`Deleted ${deleted === 1 ? '1 transaction' : `${deleted} transactions`}. You’re starting fresh.`);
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
      setFormError(errorBox, `Type ${state.user.email} exactly to confirm.`);
      form.email.focus();
      return;
    }
    setBusy(confirm, true, 'Checking…');
    const wrong = await confirmPassword(state.user.email, form.password.value);
    if (wrong) {
      setBusy(confirm, false);
      setFormError(errorBox, wrong);
      form.password.focus();
      return;
    }
    setBusy(confirm, true, 'Deleting…');
    try {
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
