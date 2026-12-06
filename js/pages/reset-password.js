import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { ensureConfigured, friendlyAuthError } from '../auth.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { $, setBusy, setFormError } from '../utils/dom.js?v=__ASSET_VERSION__';
import { t } from '../i18n.js?v=__ASSET_VERSION__';
import { mountLanguageSwitch } from '../ui/language-switch.js?v=__ASSET_VERSION__';

initPasswordToggles();
mountLanguageSwitch($('#lang-switch'));

if (ensureConfigured()) init();

async function init() {
  // The reset link signs the user in with a short-lived recovery session.
  // getSession() waits until supabase-js has read it from the URL.
  const { data } = await supabase.auth.getSession();

  if (!data.session) {
    $('#link-invalid').hidden = false;
    return;
  }

  const form = $('#reset-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);
  form.hidden = false;
  form.password.focus();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const password = form.password.value;
    const confirm = form.confirm.value;

    if (password.length < 8) return setFormError(errorBox, t('Use at least 8 characters for your password.'));
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return setFormError(errorBox, t('Use both letters and numbers in your password.'));
    }
    if (password !== confirm) return setFormError(errorBox, t('Passwords don’t match.'));

    setBusy(submit, true, t('Saving password…'));
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setBusy(submit, false);
      setFormError(errorBox, friendlyAuthError(error));
      return;
    }

    // Sign out the recovery session so the user signs in fresh.
    await supabase.auth.signOut();
    window.location.replace('login.html?reset=done');
  });
}
