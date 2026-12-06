// English / हिन्दी / ગુજરાતી buttons for the sign-in pages, where there is
// no profile yet. The choice is kept on this device; at sign-up it is also
// saved with the new account.

import { LANGUAGES, currentLanguage } from '../i18n.js?v=__ASSET_VERSION__';
import { applyPrefs } from '../prefs.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';

export function mountLanguageSwitch(container) {
  if (!container) return;
  const current = currentLanguage();
  container.replaceChildren(
    ...LANGUAGES.map((language) => {
      const button = el('button', {
        type: 'button',
        lang: language.htmlLang,
        text: language.name,
        'aria-pressed': String(language.code === current),
      });
      button.addEventListener('click', () => {
        if (language.code === currentLanguage()) return;
        applyPrefs({ language: language.code }, { local: true });
        // These pages are short, so a reload is the simplest way to show
        // every message, label and hint in the new language.
        window.location.reload();
      });
      return button;
    }),
  );
}
