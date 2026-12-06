import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { guestOnly, friendlyAuthError, pageUrl, passwordProblem } from '../auth.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { el, $, setBusy, setFormError, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';
import { t, tParts } from '../i18n.js?v=__ASSET_VERSION__';
import { mountLanguageSwitch } from '../ui/language-switch.js?v=__ASSET_VERSION__';
import { getPrefs } from '../prefs.js?v=__ASSET_VERSION__';

initPasswordToggles();
mountLanguageSwitch($('#lang-switch'));

if (await guestOnly()) init();

function init() {
  const form = $('#register-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const name = form.elements.namedItem('name').value.trim().replace(/\s+/g, ' ');
    const email = form.email.value.trim();
    const password = form.password.value;
    const confirm = form.confirm.value;

    if (!name) return setFormError(errorBox, t('Enter your name.'));
    if (!isValidEmail(email)) return setFormError(errorBox, t('Enter a valid email address.'));
    const problem = passwordProblem(password);
    if (problem) return setFormError(errorBox, problem);
    if (password !== confirm) return setFormError(errorBox, t('Passwords don’t match.'));

    setBusy(submit, true, t('Creating account…'));
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      // Kept with the account until the profile is saved for the first time
      // (the language picked on these pages becomes the account's language).
      options: { emailRedirectTo: pageUrl('login.html'), data: { display_name: name, language: getPrefs().language } },
    });

    if (error) {
      setBusy(submit, false);
      setFormError(errorBox, friendlyAuthError(error));
      return;
    }

    // Email confirmation turned off in Supabase → signed in straight away.
    if (data.session) {
      window.location.replace('index.html');
      return;
    }

    // Email confirmation on (recommended) → ask the user to check their inbox.
    form.hidden = true;
    $('#register-alt').hidden = true;
    $('#sent-message').replaceChildren(
      ...tParts('We sent a confirmation link to {email}. Open it to activate your account, then sign in.', {
        email: el('strong', { id: 'sent-email', text: email }),
      }),
    );
    $('#check-inbox').hidden = false;
  });
}
