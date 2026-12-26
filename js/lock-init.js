// Runs in <head> on the signed-in pages, before anything paints. When this
// device has an app lock (v4.0) and it is due, the page stays hidden until
// js/ui/lock-screen.js has put the PIN screen up, so nothing shows first.
// The rules are the same as isLockDue() in js/services/app-lock.js.
(function () {
  try {
    var lock = JSON.parse(window.localStorage.getItem('rr-lock'));
    if (!lock || lock.v !== 1 || !lock.hash || !lock.id) return;
    var session = window.sessionStorage;
    var now = Date.now();
    var due = session.getItem('rr-unlocked') !== lock.id || lock.wait > now;
    if (!due) {
      var away = Number(session.getItem('rr-away')) || 0;
      var nav = Number(session.getItem('rr-nav')) || 0;
      var moving = nav && away >= nav && away - nav < 3000 && now - away < 60000;
      if (away && !moving) due = now - away > Math.max((lock.after || 0) * 1000, 5000);
    }
    if (due) document.documentElement.setAttribute('data-lock-pending', '');
  } catch (e) {
    /* storage blocked: there is no lock on this device */
  }
})();
