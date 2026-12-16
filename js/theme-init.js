// Runs in <head> before the page paints. It is a plain script, not a module,
// so the saved theme and language are on <html> for the very first frame and
// a dark-theme user never sees a white flash. js/prefs.js keeps them in step
// after the profile loads; this file only reads the copy kept on this device.
(function () {
  var root = document.documentElement;
  var prefs = {};
  try {
    prefs = JSON.parse(window.localStorage.getItem('rr-prefs')) || {};
  } catch (e) {
    /* storage blocked or unreadable: use the defaults */
  }

  var pref = prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system';
  var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  // data-theme-pref is what the person picked (light, dark or system);
  // data-theme is what the page shows (light or dark).
  function resolve() {
    var chosen = root.getAttribute('data-theme-pref') || 'system';
    var isDark = chosen === 'dark' || (chosen === 'system' && dark !== null && dark.matches);
    root.setAttribute('data-theme', isDark ? 'dark' : 'light');
    // The phone's own browser bar takes the page colour too.
    var bar = document.querySelector('meta[name="theme-color"]');
    if (!bar) {
      bar = document.createElement('meta');
      bar.setAttribute('name', 'theme-color');
      document.head.appendChild(bar);
    }
    bar.setAttribute('content', isDark ? '#13111C' : '#F1F0F6');
  }

  root.setAttribute('data-theme-pref', pref);
  resolve();

  // "Same as device" follows the device live, e.g. when it switches at sunset.
  if (dark && dark.addEventListener) dark.addEventListener('change', resolve);

  // Language: set lang now (for fonts and screen readers). For Hindi and
  // Gujarati the page stays hidden until js/i18n.js has translated it, so
  // English never flashes first; the timer is a safety net if that fails.
  var lang = prefs.language === 'hi' || prefs.language === 'gu' ? prefs.language : 'en';
  root.setAttribute('lang', lang === 'en' ? 'en-IN' : lang);
  if (lang !== 'en') {
    root.setAttribute('data-lang-loading', '');
    window.setTimeout(function () { root.removeAttribute('data-lang-loading'); }, 4000);
  }
})();
