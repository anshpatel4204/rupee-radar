import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { guestOnly, friendlyAuthError } from '../auth.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { $, setBusy, setFormError, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';
import { t, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';
import { mountLanguageSwitch } from '../ui/language-switch.js?v=__ASSET_VERSION__';
import { APP_VERSION, BUILD } from '../version.js?v=__ASSET_VERSION__';

initPasswordToggles();
mountLanguageSwitch($('#lang-switch'));

// Which version this is, at the foot of the sign-in page.
const version = $('#app-version');
const showVersion = () => {
  version.textContent = t('Version {version}', { version: APP_VERSION });
  version.dataset.build = BUILD;
};
showVersion();
onLanguageChange(showVersion);

if (await guestOnly()) init();

function init() {
  const form = $('#login-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);

  const params = new URLSearchParams(window.location.search);
  const notices = {
    reset: { done: t('Password updated. Sign in with your new password.') },
    account: {
      deleted: t('Your account and all its data were deleted.'),
      'signed-out-everywhere': t('You’re signed out on every device.'),
    },
  };
  for (const [key, messages] of Object.entries(notices)) {
    const message = messages[params.get(key)];
    if (message) {
      const notice = $('#form-notice');
      notice.textContent = message;
      notice.hidden = false;
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const email = form.email.value.trim();
    const password = form.password.value;

    if (!isValidEmail(email)) return setFormError(errorBox, t('Enter a valid email address.'));
    if (!password) return setFormError(errorBox, t('Enter your password.'));

    setBusy(submit, true, t('Signing in…'));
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
