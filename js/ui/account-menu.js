// The avatar button in the header and its small menu (Profile, Sign out).
// Used on every signed-in page.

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

export function avatar(name, email, seed, size = 'sm') {
  const node = el('span', { className: `avatar avatar-${size}`, 'aria-hidden': 'true', text: initialsOf(name, email) });
  node.style.setProperty('--avatar', avatarColorFor(seed));
  return node;
}

// container: the empty .account element in the header.
// options.profile: a promise for the profile if the page loads it anyway
// (so it isn't fetched twice). options.current: 'profile' on the profile page.
export function mountAccountMenu(container, user, { profile, current } = {}) {
  const email = user.email || '';
  let name = cachedName(user.id) || displayNameOf(null, user);

  const button = el('button', {
    type: 'button',
    className: 'account-btn',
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
  const signOutItem = el('button', { type: 'button', role: 'menuitem', tabindex: '-1', text: t('Sign out') });
  const menu = el('div', { className: 'account-menu', id: 'account-menu', role: 'menu', 'aria-labelledby': 'account-btn', hidden: true },
    el('div', { className: 'account-menu-head', role: 'presentation' }, menuAvatar, el('div', {}, menuName, menuEmail)),
    profileLink,
    signOutItem,
  );
  container.replaceChildren(button, menu);

  // On a phone the page menu can scroll sideways: show this page's link.
  const nav = document.querySelector('.app-nav');
  const here = nav?.querySelector('[aria-current="page"]');
  if (nav && here && nav.scrollWidth > nav.clientWidth) {
    const offset = here.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    nav.scrollLeft += offset - (nav.clientWidth - here.offsetWidth) / 2;
  }
  if (nav && !nav.dataset.edges) {
    nav.dataset.edges = '1';
    const edges = () => {
      const more = nav.scrollWidth - nav.clientWidth;
      nav.classList.toggle('can-scroll-left', more > 1 && nav.scrollLeft > 1);
      nav.classList.toggle('can-scroll-right', more > 1 && nav.scrollLeft < more - 1);
    };
    nav.addEventListener('scroll', edges, { passive: true });
    window.addEventListener('resize', edges);
    edges();
  }

  function render() {
    const label = name || email;
    button.replaceChildren(
      avatar(name, email, user.id, 'sm'),
      el('span', { className: 'account-name', text: name || email }),
      chevron(),
    );
    button.setAttribute('aria-label', t('Account menu for {name}', { name: label }));
    menuAvatar.replaceChildren(avatar(name, email, user.id, 'md'));
    menuName.textContent = name || t('Add your name');
    menuName.classList.toggle('is-placeholder', !name);
  }

  const items = [profileLink, signOutItem];

  function open(focusIndex = 0) {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    items[focusIndex]?.focus();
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
    if (event.key === 'ArrowUp') { event.preventDefault(); open(items.length - 1); }
  });
  menu.addEventListener('keydown', (event) => {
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

  signOutItem.addEventListener('click', async () => {
    signOutItem.disabled = true;
    signOutItem.textContent = t('Signing out…');
    await signOut();
  });

  render();
  onLanguageChange(() => {
    profileLink.textContent = t('Profile');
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
    })
    .catch(() => { /* the header keeps the cached name */ });

  return {
    setName(next) {
      name = (next || '').trim() || displayNameOf(null, user);
      cacheName(user.id, name);
      render();
    },
  };
}
