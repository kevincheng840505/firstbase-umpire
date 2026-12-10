mergeInto(LibraryManager.library, {
  UmpSpeak: function (p) {
    try { var u = new SpeechSynthesisUtterance(UTF8ToString(p)); u.lang = 'en-US'; u.rate = 1.15; u.pitch = 0.7; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {}
  },
  UmpDpr: function () { var c = document.getElementById('unity-canvas'); return c && c.clientWidth ? c.width / c.clientWidth : 1; },
  UmpShare: function (p) {
    var t = UTF8ToString(p), say = function (m) { SendMessage('Game', 'Toast', m); };
    if (navigator.share) { navigator.share({ text: t }).catch(function () {}); return; }
    if (!navigator.clipboard) { say('無法複製'); return; }
    navigator.clipboard.writeText(t).then(function () { say('已複製成績！'); }, function () { say('無法複製'); });
  },
  UmpStat: function (p) { window.umpStat = UTF8ToString(p); if (!window.umpReady) window.umpReady = performance.now(); }
});
