// The "More" button in the phone tab bar opens a small menu above it with
// the pages that don't fit in the bar (Budgets, Recurring, Categories, Profile).
// A disclosure: the button says whether it's open, the menu is plain links.

export function mountMoreMenu() {
  const button = document.getElementById('more-btn');
  const menu = document.getElementById('more-menu');
  if (!button || !menu || button.dataset.ready) return;
  button.dataset.ready = '1';
  const wrap = button.parentElement;
  const links = [...menu.querySelectorAll('a')];

  function open() {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  }

  function close({ focusButton = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focusButton) button.focus();
  }

  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      open();
      links[event.key === 'ArrowUp' ? links.length - 1 : 0].focus();
    }
  });
  menu.addEventListener('keydown', (event) => {
    const index = links.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); close({ focusButton: true }); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); links[(index + 1) % links.length].focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); links[(index - 1 + links.length) % links.length].focus(); }
  });
  // Clicking elsewhere, or tabbing out of the menu, closes it.
  document.addEventListener('click', (event) => {
    if (!wrap.contains(event.target)) close();
  });
  wrap.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !wrap.contains(event.relatedTarget)) close();
  });
}
