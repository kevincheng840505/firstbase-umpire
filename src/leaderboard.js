/* Shared nickname leaderboard (Supabase RPCs, see supabase/leaderboard.sql).
 * No accounts: the player picks a nickname, everyone shares one board per mode.
 * Leave URL/KEY empty to hide the leaderboard entirely.
 */
window.__LB = (() => {
  'use strict';
  const URL = 'https://__SUPABASE_REF__.supabase.co';
  const KEY = '__SUPABASE_PUBLISHABLE_KEY__';
  const enabled = /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(URL) && !KEY.startsWith('__');

  async function rpc(fn, args) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
        method: 'POST', signal: ctl.signal,
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(args || {}),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error((body && body.message) || `HTTP ${r.status}`);
      return body;
    } finally { clearTimeout(timer); }
  }

  const ERR = {
    nickname_length: '暱稱要 1～12 個字',
    nickname_chars: '暱稱只能用中英文、數字、空白和 _ . -',
    nickname_blocked: '這個暱稱不能用，換一個吧',
    rate_limited: '上傳太頻繁了，稍等一下再試',
    already_submitted: '這局成績已經上傳過了',
    bad_timing: '這局無法上傳成績',
    bad_score: '這局成績無法上傳',
    no_game: '這局沒有連上排行榜，下一局再試',
  };

  return {
    enabled,
    /** ticket for one game; resolves to null when offline */
    startGame: (mode = '1b') => (enabled ? rpc('start_game', { p_mode: mode }).catch(() => null) : Promise.resolve(null)),
    /** -> { ok, rank, best, personal_best } or { ok:false, message } */
    async submit(game, nickname, score, correct, avgRt) {
      if (!game) return { ok: false, final: true, message: ERR.no_game };
      try {
        const r = await rpc('submit_score', { p_game: game, p_nickname: nickname, p_score: Math.round(score), p_correct: correct, p_avg_rt: avgRt });
        return r.ok ? r : { ok: false, final: !/^nickname_|^rate_/.test(r.error), message: ERR[r.error] || '上傳失敗' };
      } catch (e) { return { ok: false, message: '連不上排行榜，請檢查網路' }; }
    },
    /** period: 'all' | 'week' | 'day' */
    top: (mode = '1b', period = 'all', limit = 50) => rpc('leaderboard', { p_mode: mode, p_period: period, p_limit: limit }),
  };
})();
