// The eye button in the header (the sidebar on wide screens): hides every
// amount on every page, or shows them again. Remembered on this device.

import { amountsHidden, setAmountsHidden, onPrefsChange } from '../prefs.js?v=__ASSET_VERSION__';
import { t, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';
import { crossFade } from '../utils/motion.js?v=__ASSET_VERSION__';

export function mountPrivacyToggle() {
  const button = document.getElementById('privacy-btn');
  if (!button || button.dataset.ready) return;
  button.dataset.ready = '1';
  const label = button.querySelector('.privacy-label');

  // The name says what a press will do: "Hide amounts" or "Show amounts".
  function render() {
    const text = amountsHidden() ? t('Show amounts') : t('Hide amounts');
    button.setAttribute('aria-label', text);
    button.classList.toggle('is-on', amountsHidden());
    if (label) label.textContent = text;
  }

  // A short cross-fade as every amount turns into dots (or back).
  button.addEventListener('click', () => crossFade(() => setAmountsHidden(!amountsHidden())));
  onPrefsChange((prefs, changed) => {
    if (changed.includes('privacy')) render();
  });
  onLanguageChange(render);
  render();
}
