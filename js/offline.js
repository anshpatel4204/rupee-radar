// The offline page in your language. A plain script with its own three
// languages, as the translations can't be loaded without the internet.
(function () {
  var TEXT = {
    hi: {
      title: 'आप ऑफ़लाइन हैं',
      text: 'आपका हिसाब लाने के लिए Rupee Radar को इंटरनेट चाहिए। कनेक्शन देखें, फिर दोबारा कोशिश करें।',
      retry: 'दोबारा कोशिश करें',
    },
    gu: {
      title: 'તમે ઑફલાઇન છો',
      text: 'તમારો હિસાબ લાવવા Rupee Radarને ઇન્ટરનેટ જોઈએ. કનેક્શન તપાસો, પછી ફરી પ્રયત્ન કરો.',
      retry: 'ફરી પ્રયત્ન કરો',
    },
  };
  var lang = 'en';
  try {
    lang = (JSON.parse(localStorage.getItem('rr-prefs') || '{}').language || 'en').slice(0, 2);
  } catch (e) { /* no saved language: English */ }
  var words = TEXT[lang];
  if (words) {
    document.documentElement.lang = lang;
    document.title = words.title + ' · Rupee Radar';
    document.getElementById('offline-title').textContent = words.title;
    document.getElementById('offline-text').textContent = words.text;
    document.getElementById('offline-retry').textContent = words.retry;
  }
  // Back to where you were, rather than always the dashboard.
  var retry = document.getElementById('offline-retry');
  retry.addEventListener('click', function (event) {
    event.preventDefault();
    location.reload();
  });
  // When the connection comes back, carry on by itself.
  window.addEventListener('online', function () { location.reload(); });
})();
