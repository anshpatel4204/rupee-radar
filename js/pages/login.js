import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { guestOnly, friendlyAuthError } from '../auth.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { $, setBusy, setFormError, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';

initPasswordToggles();

if (await guestOnly()) init();

function init() {
  const form = $('#login-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);

  const params = new URLSearchParams(window.location.search);
  if (params.get('reset') === 'done') {
    const notice = $('#form-notice');
    notice.textContent = 'Password updated. Sign in with your new password.';
    notice.hidden = false;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const email = form.email.value.trim();
    const password = form.password.value;

    if (!isValidEmail(email)) return setFormError(errorBox, 'Enter a valid email address.');
    if (!password) return setFormError(errorBox, 'Enter your password.');

    setBusy(submit, true, 'Signing in…');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setBusy(submit, false);
      setFormError(errorBox, friendlyAuthError(error));
      form.password.select();
      return;
    }
    window.location.replace('index.html');
  });
}
