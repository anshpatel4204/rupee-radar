// Small motion helpers. Each one does nothing when the device asks for less
// motion (the CSS turns its own animations off then too), and nothing in a
// browser that can't run it.

const query = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

export function reduceMotion() {
  return Boolean(query?.matches);
}

// Runs change() inside a short cross-fade of the page, where the browser can.
export function crossFade(change) {
  if (reduceMotion() || typeof document.startViewTransition !== 'function') {
    change();
    return;
  }
  document.startViewTransition(change);
}

// Lets a row slide away before the list redraws without it.
// Resolves when it has gone (straight away when there is no motion).
export function leave(node, { duration = 220 } = {}) {
  if (!node || reduceMotion() || typeof node.animate !== 'function') return Promise.resolve();
  const animation = node.animate(
    [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(16px)' }],
    { duration, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
  );
  return animation.finished.then(() => {}, () => {});
}
