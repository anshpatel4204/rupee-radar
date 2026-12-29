// Small DOM helpers. All user data goes through textContent, never innerHTML,
// so a note like "<img onerror=…>" is shown as text instead of running.

import { t } from '../i18n.js?v=__ASSET_VERSION__';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function setFormError(node, message) {
  if (!node) return;
  node.textContent = message || '';
  node.hidden = !message;
}

export function setBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyLabel || t('Working…');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    if (button.dataset.label) button.textContent = button.dataset.label;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

let toastTimer;
// A short message at the bottom. With an action (v4.4), a button beside it,
// like Undo, and the message stays 8 seconds.
export function showToast(message, { action = null } = {}) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  const hide = () => toast.classList.remove('is-visible', 'has-action');
  toast.replaceChildren(document.createTextNode(message));
  toast.classList.toggle('has-action', Boolean(action));
  if (action) {
    const button = el('button', { type: 'button', className: 'toast-action', text: action.label });
    button.addEventListener('click', () => {
      clearTimeout(toastTimer);
      hide();
      action.onClick();
    });
    toast.append(button);
  }
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  // Longer messages stay a little longer (up to 8 seconds).
  toastTimer = setTimeout(hide, action ? 8000 : Math.min(Math.max(3200, message.length * 60), 8000));
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
