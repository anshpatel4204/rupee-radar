import { supabase } from '../supabaseClient.js';
import { guestOnly, friendlyAuthError, pageUrl } from '../auth.js';
import { $, setBusy, setFormError, isValidEmail } from '../utils/dom.js';

if (await guestOnly()) init();

function init() {
  const form = $('#forgot-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const email = form.email.value.trim();
    if (!isValidEmail(email)) return setFormError(errorBox, 'Enter a valid email address.');

    setBusy(submit, true, 'Sending link…');
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: pageUrl('reset-password.html'),
    });
    setBusy(submit, false);

    // Only surface rate-limit / network errors. The same message is shown
    // whether or not the account exists, so this page can't be used to
    // check which emails are registered.
    if (error && (error.status === 429 || error.status === 0)) {
      setFormError(errorBox, friendlyAuthError(error));
      return;
    }

    form.hidden = true;
    $('#sent-email').textContent = email;
    $('#link-sent').hidden = false;
  });
}
