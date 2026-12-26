// The avatar button in the header (the foot of the sidebar on wide screens)
// and its small menu (Profile, Lock now when the app lock is on, Sign out). Used on every signed-in page,
// which also wires the tab bar's More menu and the privacy button from here.

import { signOut } from '../auth.js?v=__ASSET_VERSION__';
import { getProfile } from '../services/profile.js?v=__ASSET_VERSION__';
import { applyPrefs } from '../prefs.js?v=__ASSET_VERSION__';
import { el } from '../utils/dom.js?v=__ASSET_VERSION__';
import {
  displayNameOf,
  initialsOf,
  avatarColorFor,
  cachedName,
  cacheName,
} from '../utils/person.js?v=__ASSET_VERSION__';
import { t, onLanguageChange } from '../i18n.js?v=__ASSET_VERSION__';
import { mountMoreMenu } from './tab-bar.js?v=__ASSET_VERSION__';
import { mountPrivacyToggle } from './privacy-toggle.js?v=__ASSET_VERSION__';
import { avatarUrl, cachedAvatarUrl } from '../services/avatar.js?v=__ASSET_VERSION__';
import { readLock } from '../services/app-lock.js?v=__ASSET_VERSION__';
import { lockNow } from './lock-screen.js?v=__ASSET_VERSION__';

function chevron() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('account-chevron');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M6 9l6 6 6-6');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

// The person's photo, or their initials on their colour. A photo that
// fails to load falls back to the initials.
export function avatar(name, email, seed, size = 'sm', photo = null) {
  const node = el('span', { className: `avatar avatar-${size}`, 'aria-hidden': 'true', text: initialsOf(name, email) });
  node.style.setProperty('--avatar', avatarColorFor(seed));
  if (photo) {
    const img = el('img', { src: photo, alt: '', decoding: 'async' });
    img.addEventListener('error', () => {
      node.classList.remove('has-photo');
      node.textContent = initialsOf(name, email);
    }, { once: true });
    node.classList.add('has-photo');
    node.replaceChildren(img);
  }
  return node;
}

// container: the empty .account element in the header.
// options.profile: a promise for the profile if the page loads it anyway
// (so it isn't fetched twice). options.current: 'profile' on the profile page.
export function mountAccountMenu(container, user, { profile, current } = {}) {
  const email = user.email || '';
  let name = cachedName(user.id) || displayNameOf(null, user);
  let photo = cachedAvatarUrl(user.id);

  const button = el('button', {
    type: 'button',
    className: current === 'profile' ? 'account-btn is-current' : 'account-btn',
    id: 'account-btn',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-controls': 'account-menu',
  });
  const menuName = el('strong', { className: 'account-menu-name' });
  const menuEmail = el('span', { className: 'account-menu-email', text: email });
  const menuAvatar = el('span', { className: 'account-menu-avatar' });
  const profileLink = el('a', {
    href: 'profile.html',
    role: 'menuitem',
    tabindex: '-1',
    'aria-current': current === 'profile' ? 'page' : null,
    text: t('Profile'),
  });
  const lockItem = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', id: 'lock-now', text: t('Lock now') });
  lockItem.hidden = !readLock();
  const signOutItem = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', text: t('Sign out') });
  const menu = el('div', { className: 'account-menu', id: 'account-menu', role: 'menu', 'aria-labelledby': 'account-btn', hidden: true },
    el('div', { className: 'account-menu-head', role: 'presentation' }, menuAvatar, el('div', {}, menuName, menuEmail)),
    profileLink,
    lockItem,
    signOutItem,
  );
  container.replaceChildren(button, menu);

  mountMoreMenu();
  mountPrivacyToggle();

  function render() {
    const label = name || email;
    button.replaceChildren(
      avatar(name, email, user.id, 'sm', photo),
      el('span', { className: 'account-name', text: name || email }),
      chevron(),
    );
    button.setAttribute('aria-label', t('Account menu for {name}', { name: label }));
    menuAvatar.replaceChildren(avatar(name, email, user.id, 'md', photo));
    menuName.textContent = name || t('Add your name');
    menuName.classList.toggle('is-placeholder', !name);
  }

  // Lock now only shows while the app lock is on.
  const menuItems = () => [profileLink, lockItem, signOutItem].filter((item) => !item.hidden);

  function open(focusIndex = 0) {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const items = menuItems();
    items[(focusIndex + items.length) % items.length]?.focus();
  }

  function close({ focusButton = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focusButton) button.focus();
  }

  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  button.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); open(0); }
    if (event.key === 'ArrowUp') { event.preventDefault(); open(-1); }
  });
  menu.addEventListener('keydown', (event) => {
    const items = menuItems();
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); close({ focusButton: true }); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length].focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length].focus(); }
    else if (event.key === 'Home') { event.preventDefault(); items[0].focus(); }
    else if (event.key === 'End') { event.preventDefault(); items[items.length - 1].focus(); }
    else if (event.key === 'Tab') close();
  });
  document.addEventListener('click', (event) => {
    if (!container.contains(event.target)) close();
  });

  lockItem.addEventListener('click', () => {
    close();
    lockNow();
  });
  window.addEventListener('rr-lock-change', () => {
    lockItem.hidden = !readLock();
  });

  signOutItem.addEventListener('click', async () => {
    signOutItem.disabled = true;
    signOutItem.textContent = t('Signing out…');
    await signOut();
  });

  render();
  onLanguageChange(() => {
    profileLink.textContent = t('Profile');
    lockItem.textContent = t('Lock now');
    signOutItem.textContent = t('Sign out');
    render();
  });

  // Refresh the name and display preferences from the database (they may
  // have changed on another device). Every signed-in page mounts this menu,
  // so this is where saved preferences reach each page.
  Promise.resolve(profile ?? getProfile())
    .then((p) => {
      // No profile row yet (a new account): use the language picked at sign-up.
      applyPrefs(p ?? { language: user.user_metadata?.language });
      const fresh = displayNameOf(p, user);
      cacheName(user.id, fresh);
      if (fresh !== name) {
        name = fresh;
        render();
      }
      return avatarUrl(user.id, p?.avatar_path || null);
    })
    .then((url) => {
      if ((url || null) !== photo) {
        photo = url || null;
        render();
      }
    })
    .catch(() => { /* the header keeps the cached name */ });

  return {
    setName(next) {
      name = (next || '').trim() || displayNameOf(null, user);
      cacheName(user.id, name);
      render();
    },
    setPhoto(url) {
      photo = url || null;
      render();
    },
  };
}
