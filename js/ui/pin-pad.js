// The PIN dots and number keys, for the lock screen and the PIN sheet on
// the profile page. Digits can also be typed on a keyboard: the owner passes
// its keydown events to handleKey().

import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import { t, tp } from '../i18n.js?v=__ASSET_VERSION__';
import { reduceMotion } from '../utils/motion.js?v=__ASSET_VERSION__';

const SVG = 'http://www.w3.org/2000/svg';

function icon(paths) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '26');
  svg.setAttribute('height', '26');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export function fingerprintIcon() {
  return icon([
    'M7.5 4.6A8.5 8.5 0 0 1 20.5 12',
    'M3.5 9a8.5 8.5 0 0 1 1.7-2.8',
    'M3.6 15.5c-.1-1.2-.1-2.4.1-3.5',
    'M6.6 19.4A13 13 0 0 1 6 12a6 6 0 0 1 9.7-4.7',
    'M18 12c0 2.4-.3 4.7-.9 6.9',
    'M9.9 21a17 17 0 0 1-1.4-9 3.5 3.5 0 0 1 7 0c0 3-.3 5.7-1 8.2',
    'M12 12c0 3.2-.4 6-1.2 8.7',
  ]);
}

function backIcon() {
  return icon(['M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z', 'M17 9.5l-5 5M12 9.5l5 5']);
}

// "30 seconds", "2 minutes": how long until the next try after too many
// wrong PINs.
export function waitText(ms) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return tp(seconds, '{count} second', '{count} seconds');
  const minutes = Math.ceil(seconds / 60);
  return tp(minutes, '{count} minute', '{count} minutes');
}

// length: 4 or 6. onComplete(pin) runs once every digit is in; the pad then
// waits for fail(), succeed() or reset(). onBio, when given, adds a
// fingerprint key in the bottom-left corner.
export function createPinPad({ length = 4, onComplete, onBio = null } = {}) {
  let size = length;
  let value = '';
  let busy = false;
  let disabled = false;

  const dots = el('div', { className: 'pin-dots', role: 'img' });
  const keys = el('div', { className: 'pin-keys' });
  const digitKeys = [];

  for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
    const key = el('button', { type: 'button', className: 'pin-key', text: digit, onclick: () => press(digit) });
    digitKeys.push(key);
    keys.append(key);
  }
  const bioKey = el('button', {
    type: 'button',
    className: 'pin-key pin-key-icon pin-key-bio',
    'aria-label': t('Use fingerprint or face'),
    onclick: () => onBio?.(),
  }, fingerprintIcon());
  bioKey.hidden = !onBio;
  const spacer = el('span', { className: 'pin-key-space', 'aria-hidden': 'true' });
  spacer.hidden = !!onBio;
  const zero = el('button', { type: 'button', className: 'pin-key', text: '0', onclick: () => press('0') });
  digitKeys.push(zero);
  const back = el('button', {
    type: 'button',
    className: 'pin-key pin-key-icon pin-key-back',
    'aria-label': t('Delete last digit'),
    onclick: () => erase(),
  }, backIcon());
  keys.append(bioKey, spacer, zero, back);

  const node = el('div', { className: 'pin-pad' }, dots, keys);

  function render() {
    const filled = value.length;
    dots.replaceChildren(
      ...Array.from({ length: size }, (_, i) => el('span', { className: i < filled ? 'pin-dot is-filled' : 'pin-dot' })),
    );
    dots.setAttribute('aria-label', t('{count} of {total} digits entered', { count: filled, total: size }));
    back.disabled = disabled || busy || !filled;
  }

  function press(digit) {
    if (disabled || busy || value.length >= size) return;
    value += digit;
    dots.classList.remove('is-wrong');
    render();
    if (value.length === size) {
      busy = true;
      render();
      const pin = value;
      // Let the last dot fill before the check starts.
      window.setTimeout(() => onComplete?.(pin), reduceMotion() ? 0 : 140);
    }
  }

  function erase() {
    if (disabled || busy || !value) return;
    value = value.slice(0, -1);
    render();
  }

  function setDisabled(next) {
    disabled = next;
    for (const key of digitKeys) key.disabled = next;
    node.classList.toggle('is-disabled', next);
    render();
  }

  render();

  return {
    node,
    // Returns true when the key was a digit or Backspace.
    handleKey(event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        press(event.key);
        return true;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        erase();
        return true;
      }
      return false;
    },
    // Wrong PIN: the dots shake, then empty.
    fail() {
      dots.classList.remove('is-wrong');
      void dots.offsetWidth; // restart the shake
      dots.classList.add('is-wrong');
      window.setTimeout(() => {
        value = '';
        busy = false;
        dots.classList.remove('is-wrong');
        render();
      }, reduceMotion() ? 0 : 420);
    },
    succeed() {
      dots.classList.add('is-right');
    },
    reset({ length: nextLength } = {}) {
      if (nextLength) size = nextLength;
      value = '';
      busy = false;
      dots.classList.remove('is-wrong', 'is-right');
      render();
    },
    setDisabled,
    setBio(fn) {
      onBio = fn;
      bioKey.hidden = !fn;
      spacer.hidden = !!fn;
    },
    focusFirst() {
      digitKeys[0].focus({ preventScroll: true });
    },
    get length() {
      return size;
    },
  };
}
