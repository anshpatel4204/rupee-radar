// App lock settings on the profile page (v4.0). Both switches start off:
// App lock (a PIN), and once that is on, Fingerprint or face. Also how soon
// it locks, and changing the PIN. Every PIN step happens in one sheet
// (#pin-dialog) whose steps are:
//   choose → confirm             set up, or the new PIN when changing it
//   current (or password)        before turning it off, changing the PIN or
//                                turning on fingerprint or face
//   bio                          try fingerprint or face again, when the
//                                device didn't set it up straight away

import { signOut, confirmPassword } from '../auth.js?v=__ASSET_VERSION__';
import { $, setBusy, showToast } from '../utils/dom.js?v=__ASSET_VERSION__';
import { t, tp, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';
import {
  readLock,
  removeLock,
  lockAvailable,
  createLock,
  changePin,
  checkPin,
  isWeakPin,
  setLockAfter,
  bioAvailable,
  setUpBio,
  turnOffBio,
  DEFAULT_AFTER,
} from '../services/app-lock.js?v=__ASSET_VERSION__';
import { createPinPad, fingerprintIcon, waitText } from './pin-pad.js?v=__ASSET_VERSION__';

export function mountLockSettings(user, nameOf) {
  const ui = {
    lockSwitch: $('#lock-switch'),
    unavailable: $('#lock-unavailable'),
    options: [...document.querySelectorAll('.lock-option')],
    after: $('#lock-after'),
    bioRow: $('#bio-row'),
    bioSwitch: $('#bio-switch'),
    bioHint: $('#bio-hint'),
    bioUnavailable: $('#bio-unavailable'),
    pinHint: $('#pin-length-hint'),
    changePin: $('#change-pin'),
    dialog: $('#pin-dialog'),
    form: $('#pin-form'),
    title: $('#pin-dialog-title'),
    lede: $('#pin-dialog-lede'),
    length: $('#pin-length'),
    slot: $('#pin-pad-slot'),
    status: $('#pin-status'),
    passwordBox: $('#pin-password'),
    password: $('#pin-account-password'),
    passwordGo: $('#pin-password-go'),
    forgot: $('#pin-forgot'),
    bioOffer: $('#pin-bio-offer'),
    bioYes: $('#pin-bio-yes'),
    bioLater: $('#pin-bio-later'),
  };

  let bioOk = false;
  let flow = null; // { mode: 'setup' | 'off' | 'change' | 'bio', step, first, length, finished }
  let timer = 0;

  const pad = createPinPad({ length: 4, onComplete: (pin) => onPin(pin) });
  ui.slot.append(pad.node);
  ui.bioOffer.querySelector('.pin-bio-icon').append(fingerprintIcon());

  // -------------------------------------------------------------------------
  // The rows
  // -------------------------------------------------------------------------

  function render() {
    const lock = readLock();
    ui.lockSwitch.setAttribute('aria-checked', String(Boolean(lock)));
    for (const row of ui.options) row.hidden = !lock;
    // Shown with the lock; greyed out where the device has no fingerprint
    // or face unlock for this browser.
    ui.bioRow.hidden = !lock;
    ui.bioSwitch.disabled = !bioOk;
    ui.bioUnavailable.hidden = bioOk;
    ui.bioSwitch.setAttribute('aria-describedby', bioOk ? 'bio-hint' : 'bio-hint bio-unavailable');
    ui.bioSwitch.setAttribute('aria-checked', String(Boolean(lock?.bio)));
    ui.after.value = String(lock?.after ?? DEFAULT_AFTER);
    ui.pinHint.textContent = lock
      ? tp(lock.len, 'Your PIN has {count} digit.', 'Your PIN has {count} digits.')
      : '';
  }

  if (!lockAvailable()) {
    ui.lockSwitch.disabled = true;
    ui.unavailable.hidden = false;
  }
  bioAvailable().then((ok) => {
    bioOk = ok;
    render();
  });
  window.addEventListener('rr-lock-change', render);
  onLanguageChange(() => {
    render();
    if (flow && ui.dialog.open) showStep(flow.step, { keepStatus: true });
  });
  render();

  ui.lockSwitch.addEventListener('click', () => openFlow(readLock() ? 'off' : 'setup'));
  ui.changePin.addEventListener('click', () => openFlow('change'));
  ui.after.addEventListener('change', () => {
    setLockAfter(Number(ui.after.value));
    showToast(t('Saved'));
  });
  ui.bioSwitch.addEventListener('click', () => {
    if (readLock()?.bio) {
      turnOffBio();
      showToast(t('Fingerprint or face is off. Use your PIN to unlock.'));
    } else {
      openFlow('bio');
    }
  });

  // -------------------------------------------------------------------------
  // The sheet
  // -------------------------------------------------------------------------

  ui.dialog.querySelectorAll('[data-close]').forEach((button) =>
    button.addEventListener('click', () => ui.dialog.close()),
  );
  ui.dialog.addEventListener('click', (event) => {
    if (event.target === ui.dialog) ui.dialog.close();
  });
  ui.dialog.addEventListener('close', () => {
    window.clearInterval(timer);
    flow = null;
    render();
  });
  ui.dialog.addEventListener('keydown', (event) => {
    // Digits go to the PIN keys, except while typing the password.
    if (event.target === ui.password || ui.slot.hidden) return;
    pad.handleKey(event);
  });
  ui.length.addEventListener('change', () => {
    if (!flow) return;
    flow.length = Number(ui.form.pin_length.value);
    pad.reset({ length: flow.length });
  });
  ui.forgot.addEventListener('click', () => {
    showStep('password');
    ui.password.focus();
  });
  ui.form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (flow?.step === 'password') checkPassword();
  });
  ui.bioYes.addEventListener('click', () => addBio());
  ui.bioLater.addEventListener('click', () => ui.dialog.close());

  function openFlow(mode) {
    if (!lockAvailable()) return;
    const lock = readLock();
    if (mode !== 'setup' && !lock) return;
    flow = { mode, step: '', first: '', length: 4, finished: false };
    ui.form.reset();
    showStep(mode === 'setup' ? 'choose' : 'current');
    ui.dialog.showModal();
    focusStep();
  }

  function say(message, { live = true } = {}) {
    ui.status.setAttribute('aria-live', live ? 'polite' : 'off');
    ui.status.textContent = message;
  }

  function texts(step) {
    const { mode } = flow;
    const titles = {
      setup: t('Set up app lock'),
      off: t('Turn off app lock'),
      change: t('Change PIN'),
      bio: t('Fingerprint or face'),
    };
    if (step === 'bio') return [titles.bio, ''];
    if (step === 'password') return [titles[mode], t('Enter your account password instead.')];
    if (step === 'confirm') return [titles[mode], t('Enter the same PIN again.')];
    if (step === 'choose') {
      return [titles[mode], mode === 'setup'
        ? t('Choose a PIN. You’ll enter it when Rupee Radar opens on this device.')
        : t('Choose a new PIN.')];
    }
    const ledes = {
      off: t('Enter your PIN to turn off app lock on this device.'),
      change: t('Enter your current PIN.'),
      bio: t('Enter your PIN to turn on fingerprint or face.'),
    };
    return [titles[mode], ledes[mode]];
  }

  function showStep(step, { keepStatus = false } = {}) {
    window.clearInterval(timer);
    flow.step = step;
    const [title, lede] = texts(step);
    ui.title.textContent = title;
    ui.lede.textContent = lede;
    ui.lede.hidden = !lede;
    const usesPad = step === 'choose' || step === 'confirm' || step === 'current';
    ui.slot.hidden = !usesPad;
    ui.length.hidden = step !== 'choose';
    ui.forgot.hidden = step !== 'current';
    ui.passwordBox.hidden = step !== 'password';
    ui.bioOffer.hidden = step !== 'bio';
    if (!keepStatus) say('');
    if (usesPad) {
      pad.reset({ length: step === 'current' ? readLock()?.len || 4 : flow.length });
      pad.setDisabled(false);
      const lock = readLock();
      if (step === 'current' && lock?.wait > Date.now()) startWait(lock.wait);
    }
    setBusy(ui.passwordGo, false);
    setBusy(ui.bioYes, false);
  }

  function focusStep() {
    if (flow.step === 'password') ui.password.focus();
    else if (flow.step === 'bio') ui.bioYes.focus();
    else if (flow.step === 'choose') ui.form.querySelector('input[name="pin_length"]:checked')?.focus();
    else pad.focusFirst();
  }

  function startWait(until) {
    pad.setDisabled(true);
    const tick = (live) => say(t('Too many wrong tries. Try again in {time}.', { time: waitText(until - Date.now()) }), { live });
    tick(true);
    timer = window.setInterval(() => {
      if (Date.now() >= until) {
        window.clearInterval(timer);
        pad.setDisabled(false);
        say('');
        return;
      }
      tick(false);
    }, 1000);
  }

  async function onPin(pin) {
    if (!flow) return;
    if (flow.step === 'choose') {
      if (isWeakPin(pin)) {
        pad.fail();
        say(t('That PIN is easy to guess. Avoid repeated digits and runs like 1234.'));
        return;
      }
      flow.first = pin;
      showStep('confirm');
      pad.focusFirst();
      return;
    }
    if (flow.step === 'confirm') {
      if (pin !== flow.first) {
        pad.fail();
        flow.first = '';
        window.setTimeout(() => {
          if (!flow) return;
          showStep('choose');
          say(t('Those PINs didn’t match. Choose your PIN again.'));
        }, 420);
        return;
      }
      await savePin(pin);
      return;
    }
    if (flow.step === 'current') {
      let result;
      try {
        result = await checkPin(pin);
      } catch {
        result = { ok: false, error: true };
      }
      if (!flow) return;
      if (result.ok) {
        verified();
        return;
      }
      pad.fail();
      if (result.out) {
        say(t('Too many wrong tries. Signing you out…'));
        await signOut({ redirect: 'login.html?lock=signed-out' });
        return;
      }
      if (result.gone) ui.dialog.close();
      else if (result.error) say(t('Something went wrong. Try again.'));
      else if (result.wait > Date.now()) startWait(result.wait);
      else say(t('Wrong PIN. Try again.'));
    }
  }

  // The PIN (or the password) was right.
  function verified() {
    if (flow.mode === 'off') {
      removeLock();
      finish(t('App lock is off.'));
    } else if (flow.mode === 'change') {
      showStep('choose');
      focusStep();
    } else if (flow.mode === 'bio') {
      addBio({ afterPin: true });
    }
  }

  async function checkPassword() {
    setBusy(ui.passwordGo, true, t('Checking…'));
    const problem = await confirmPassword(user.email, ui.password.value);
    if (!flow) return;
    setBusy(ui.passwordGo, false);
    if (problem) {
      say(problem);
      ui.password.select();
      return;
    }
    verified();
  }

  async function savePin(pin) {
    try {
      if (flow.mode === 'setup') {
        await createLock(user.id, pin);
        pad.succeed();
        finish(t('App lock is on.'));
      } else {
        await changePin(pin);
        pad.succeed();
        finish(t('PIN changed.'));
      }
    } catch (error) {
      console.error(error);
      pad.fail();
      say(t('Couldn’t save your PIN on this device. Try again.'));
    }
  }

  // Straight after the PIN, the device asks for the fingerprint or face.
  // If it doesn't (cancelled, or it wants a fresh tap), the sheet offers a
  // button to try again.
  async function addBio({ afterPin = false } = {}) {
    if (afterPin) {
      pad.succeed();
      pad.setDisabled(true);
      say(t('Waiting for your device…'));
    } else {
      setBusy(ui.bioYes, true, t('Waiting for your device…'));
    }
    try {
      await setUpBio(user, nameOf?.() || user.email);
      finish(t('Fingerprint or face is on.'));
    } catch (error) {
      if (!flow) return;
      showStep('bio');
      say(error?.name === 'NotAllowedError'
        ? t('Fingerprint or face wasn’t set up. Try again, or choose Not now.')
        : t('This device couldn’t set up fingerprint or face.'));
      focusStep();
    }
  }

  function finish(message) {
    if (!flow) return;
    flow.finished = true;
    ui.dialog.close();
    showToast(message);
  }
}
