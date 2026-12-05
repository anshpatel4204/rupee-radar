import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';
import { guestOnly, friendlyAuthError, pageUrl } from '../auth.js?v=__ASSET_VERSION__';
import { initPasswordToggles } from '../utils/password-toggle.js?v=__ASSET_VERSION__';
import { $, setBusy, setFormError, isValidEmail } from '../utils/dom.js?v=__ASSET_VERSION__';

initPasswordToggles();

if (await guestOnly()) init();

function passwordProblem(password) {
  if (password.length < 8) return 'Use at least 8 characters for your password.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Use both letters and numbers in your password.';
  }
  return '';
}

function init() {
  const form = $('#register-form');
  const errorBox = $('#form-error');
  const submit = $('button[type="submit"]', form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(errorBox, '');

    const email = form.email.value.trim();
    const password = form.password.value;
    const confirm = form.confirm.value;

    if (!isValidEmail(email)) return setFormError(errorBox, 'Enter a valid email address.');
    const problem = passwordProblem(password);
    if (problem) return setFormError(errorBox, problem);
    if (password !== confirm) return setFormError(errorBox, 'Passwords don’t match.');

    setBusy(submit, true, 'Creating account…');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: pageUrl('login.html') },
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
    $('#sent-email').textContent = email;
    $('#check-inbox').hidden = false;
  });
}
