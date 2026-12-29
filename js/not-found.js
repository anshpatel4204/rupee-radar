// The 404 page in your language (v4.4). A plain script with its own three
// languages, like the offline page: it runs without the rest of the app.
(function () {
  var TEXT = {
    hi: {
      title: 'पेज नहीं मिला',
      text: 'यह पेज Rupee Radar का हिस्सा नहीं है। हो सकता है यह हट गया हो, या लिंक में गलती हो।',
      home: 'होम पर जाएँ',
    },
    gu: {
      title: 'પેજ મળ્યું નહીં',
      text: 'આ પેજ Rupee Radarનો ભાગ નથી. કદાચ તે ખસી ગયું હોય, અથવા લિંકમાં ભૂલ હોય.',
      home: 'હોમ પર જાઓ',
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
    document.getElementById('nf-title').textContent = words.title;
    document.getElementById('nf-text').textContent = words.text;
    document.getElementById('nf-home').textContent = words.home;
  }
})();
