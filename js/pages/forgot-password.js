import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { guestOnly, friendlyAuthError, pageUrl } from '../auth.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';
import { t, tParts } from '../i18n.js?v=__ASSET_VERSION__';
import { mountLanguageSwitch } from '../ui/language-switch.js?v=__ASSET_VERSION__';

mountLanguageSwitch($('#lang-switch'));

if (await guestOnly()) init();

function init() {
  const form = $('#forgot-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const email = form.email.value.trim();
    if (!isValidEmail(email)) return setFormError(errorBox, t('Enter a valid email address.'));

    setBusy(submit, true, t('Sending link…'));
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
    $('#sent-message').replaceChildren(
      ...tParts('If an account exists for {email}, a reset link is on its way. Open it in this browser to set your new password.', {
        email: el('strong', { id: 'sent-email', text: email }),
      }),
    );
    $('#link-sent').hidden = false;
  });
}
