// Password fields: show / hide button and a Caps Lock warning.
//
// Mark an input with data-password-toggle (its value is the button's label):
//   <input id="password" type="password" data-password-toggle="Show password">
//
// The script wraps the input, adds the button inside the field and a hint
// underneath. Without JavaScript the field stays a normal password input.
//
// Accessibility: the button keeps one label and uses aria-pressed for its
// state ("Show password, toggle button, pressed"). Clicking it with the mouse
// doesn't take focus away from the field, so the caret stays where it was.

import { t } from '../i18n.js?v=__ASSET_VERSION__';

const SVG_ATTRS =
  'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

// Static markup only; no user data goes through innerHTML.
const ICONS =
  `<svg class="icon-show" ${SVG_ATTRS}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>` +
  `<svg class="icon-hide" ${SVG_ATTRS}><path d="M10.7 5.6A9.5 9.5 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.6 16.6 0 0 1-2.6 3.4"/><path d="M6.6 6.6C3.9 8.4 2.5 12 2.5 12S6 18.5 12 18.5a9.4 9.4 0 0 0 5.4-1.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>`;

const CAPS_ICON =
  `<svg ${SVG_ATTRS.replace('width="18" height="18"', 'width="16" height="16"')}><path d="M12 4 4.5 12H9v4h6v-4h4.5L12 4Z"/><path d="M9 20h6"/></svg>`;

export function initPasswordToggles() {
  document.querySelectorAll('input[data-password-toggle]').forEach(enhance);
}

function enhance(input) {
  if (input.closest('.password-field')) return; // already done

  const label = input.dataset.passwordToggle ? t(input.dataset.passwordToggle) : t('Show password');

  const wrapper = document.createElement('div');
  wrapper.className = 'password-field';
  input.replaceWith(wrapper);
  wrapper.append(input);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'password-toggle';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-controls', input.id);
  button.title = t('Show password');
  button.innerHTML = ICONS;
  wrapper.append(button);

  const caps = document.createElement('p');
  caps.className = 'caps-hint';
  caps.id = `${input.id}-caps`;
  caps.hidden = true;
  caps.innerHTML = CAPS_ICON;
  caps.append(Object.assign(document.createElement('span'), { textContent: t('Caps Lock is on') }));
  wrapper.after(caps);
  const describedBy = input.getAttribute('aria-describedby');
  input.setAttribute('aria-describedby', describedBy ? `${describedBy} ${caps.id}` : caps.id);

  // Keep focus (and the caret) in the field when the button is clicked.
  button.addEventListener('mousedown', (event) => event.preventDefault());

  button.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(show));
    button.title = show ? t('Hide password') : t('Show password');
  });

  const updateCaps = (event) => {
    if (typeof event.getModifierState === 'function') {
      caps.hidden = !event.getModifierState('CapsLock');
    }
  };
  input.addEventListener('keydown', updateCaps);
  input.addEventListener('keyup', updateCaps);
  input.addEventListener('blur', () => { caps.hidden = true; });
}
