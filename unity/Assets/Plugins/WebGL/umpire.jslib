mergeInto(LibraryManager.library, {
  UmpSpeak: function (p) {
    try { var u = new SpeechSynthesisUtterance(UTF8ToString(p)); u.lang = 'en-US'; u.rate = 1.15; u.pitch = 0.7; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {}
  },
  UmpStat: function (p) { window.umpStat = UTF8ToString(p); if (!window.umpReady) window.umpReady = performance.now(); }
});
