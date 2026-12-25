'use strict';
const { test, describe, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { boot, ROOT } = require('./harness');
const src = f => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');

/* a Web Audio stand-in that records every sound started and stopped */
const started = [], stopped = [];
class FakeAudio {
  constructor() { this.currentTime = 0; this.sampleRate = 8; this.state = 'running'; this.destination = {}; }
  resume() { this.state = 'running'; }
  node() {
    const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
    return { gain: param, playbackRate: param, frequency: param, Q: param, connect: n => n, start() { started.push(this); }, stop(when) { if (when === undefined) stopped.push(this); } };
  }
  createGain() { return this.node(); } createOscillator() { return this.node(); } createBiquadFilter() { return this.node(); }
  createBufferSource() { return this.node(); } decodeAudioData(b, ok) { ok({}); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
}

let w, F;
before(async () => { w = await boot({ seed: 3, AudioContext: FakeAudio }); F = w.fbu; });

test('index.html is built from the current src/', () => {
  assert.equal(w.bundledGame.trim(), src('game.js').trim(), 'run python3 tools/build.py');
  assert.ok(w.html.includes(src('park.js').trim()), 'run python3 tools/build.py');
  assert.ok(w.html.includes(src('bases.js').trim()), 'run python3 tools/build.py');
  assert.ok(w.html.includes(src('style.css').trim()), 'run python3 tools/build.py');
  const markup = src('template.html'); const body = markup.slice(markup.indexOf('<body>'), markup.indexOf('<script>'));
  assert.ok(w.html.includes(body), 'run python3 tools/build.py');
});

describe('makePlay: what the right call is', () => {
  const plays = (kind, n = 24) => Array.from({ length: n }, (_, i) => F.makePlay(i % 10, true, kind));
  const mixed = ps => assert.ok(ps.some(p => p.delta > 0) && ps.some(p => p.delta < 0), 'sample should hold both close sides');

  for (const kind of ['normal', 'tag', 'jump']) test(`${kind}: OUT exactly when the deciding moment beats the foot`, () => {
    const ps = plays(kind); mixed(ps);
    for (const p of ps) { assert.equal(p.kind, kind); assert.equal(p.call, p.tK < p.tR ? 'OUT' : 'SAFE'); }
  });
  test('the deciding moment: the catch; for a tag the swipe, for a jump the foot coming down', () => {
    for (const p of plays('normal', 4)) assert.equal(p.tK, p.tB);
    for (const kind of ['tag', 'jump']) for (const p of plays(kind, 4)) assert.ok(p.tK > p.tB + 0.2);
  });
  test('pulled: always SAFE, although the ball is always there first', () => {
    for (const p of plays('pulled')) { assert.equal(p.call, 'SAFE'); assert.ok(p.tB < p.tR); assert.ok(p.tP < p.tB, 'the foot leaves before the catch'); }
  });
  test('drop: always SAFE, even when the ball got there first', () => {
    const ps = plays('drop'); mixed(ps);
    for (const p of ps) assert.equal(p.call, 'SAFE');
  });
  test('the trick plays only come up once the game has warmed up, a pulled foot at most once', () => {
    const seen = (i, left) => new Set(Array.from({ length: 60 }, () => F.makePlay(i, left).kind));
    assert.deepEqual([...seen(0, true), ...seen(1, true)], ['normal', 'normal']);
    assert.ok(seen(9, true).size > 2);
    assert.ok(!seen(9, false).has('pulled'));
  });
  test('no play is closer than a person can see', () => {
    for (let i = 0; i < 10; i++) for (let k = 0; k < 30; k++) assert.ok(Math.abs(F.makePlay(i, true).delta) >= 0.025);
  });
  test('the later the ball, the more trick plays', () => {
    const share = i => Array.from({ length: 80 }, () => F.makePlay(i, true).kind).filter(k => k !== 'normal').length / 80;
    const early = share(2), late = share(9); assert.ok(late > early + 0.1 && late > 0.4 && late < 0.85, `${early} ${late}`);
  });
  test('the margin shrinks over the ten balls', () => {
    const worst = i => Math.max(...Array.from({ length: 30 }, () => Math.abs(F.makePlay(i, false, 'normal').delta)));
    assert.ok(worst(0) <= 0.2); assert.ok(worst(9) <= 0.08);
  });
});

describe('the picture agrees with the call', () => {
  const B1 = [-19.4, 19.4], h = Math.SQRT1_2, uH = [h, -h], u2 = [h, h];
  const BAG = [0, 1].map(i => B1[i] + 0.19 * (uH[i] + u2[i]));
  const at = o => { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; return [e[12], e[13], e[14]]; };
  // distance outside the bag's 38 cm square (0 = over the bag)
  const offBag = ([x, , z]) => { const d = [x - BAG[0], z - BAG[1]]; return Math.max(0, Math.max(...[uH, u2].map(u => Math.abs(d[0] * u[0] + d[1] * u[1]))) - 0.19); };
  for (const kind of ['normal', 'drop', 'tag', 'jump', 'pulled']) test(`${kind}: the runner's shoe is on top of the bag at tR`, () => {
    for (let i = 0; i < 4; i++) {
      const p = F.makePlay(i * 3, true, kind); F.update(p.tR);
      const toe = at(F.fig().R.tip.L);
      assert.ok(offBag(toe) < 0.03, `toe ${offBag(toe)} m off the bag`);
      assert.ok(toe[1] > 0.05 && toe[1] < 0.16, `toe at height ${toe[1]}`);
    }
  });
  test("the first baseman's foot: on the bag for a clean catch, clearly off it when pulled", () => {
    const foot = kind => { const p = F.makePlay(5, true, kind); F.update(p.tB); return offBag(at(F.fig().F1B.tip.R)); };
    assert.ok(foot('normal') < 0.1); assert.ok(foot('pulled') > 0.25);
  });
});

describe('the ball obeys physics and the players stay on the ground', () => {
  const at = o => { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; return [e[12], e[13], e[14]]; };
  test('tag: made with both feet off the bag, and never within 40 ms of the runner', () => {
    for (let i = 0; i < 12; i++) {
      const p = F.makePlay(9, true, 'tag'); assert.ok(Math.abs(p.delta) >= 0.04);
      F.update(p.tK); const g = at(F.fig().F1B.glove), c = p.contact;
      assert.ok(Math.hypot(g[0] - c.x, g[2] - c.z) < 0.08, 'the glove reaches the runner');
      const t = ['L', 'R'].map(k => at(F.fig().F1B.tip[k])); for (const [x, , z] of t) assert.ok(Math.hypot(x + 19.13, z - 19.4) > 0.3, 'foot clear of the bag');
    }
  });
  test('a grounder bounces on the turf and never goes through it', () => {
    for (let i = 0; i < 8; i++) {
      const p = F.makePlay(i, true, 'normal'); let low = 9, turns = 0, last = 0, dir = 0;
      for (let t = p.tHit; t <= p.tField; t += 0.004) { F.update(t); const y = F.ball.position.y; low = Math.min(low, y); const d = Math.sign(y - last); if (d > 0 && dir < 0) turns++; dir = d; last = y; }
      assert.ok(low > 0.03 && low < 0.06, `lowest ${low}`); assert.ok(turns >= 1, 'bounces');
    }
  });
  test('no player sinks: hips stay at a plausible height all the way through a play', () => {
    for (const kind of ['normal', 'jump', 'tag', 'pulled', 'drop']) {
      const p = F.makePlay(6, true, kind);
      for (let t = p.tStart; t < p.tFreeze + 0.4; t += 0.05) { F.update(t); for (const k of ['R', 'F1B', 'P', p.who]) { const y = at(F.fig()[k].rb.bones.Bip01_Pelvis)[1]; assert.ok(y > 0.4 && y < 1.75, `${kind} ${k} hips at ${y}`); } }
    }
  });
});

describe('scoring', () => {
  const ready = () => { if (F.state !== 'decide') { if (F.state === 'result' || F.state === 'replay') F.nextPlay(); w.runUntil(() => F.state === 'decide'); } };
  // a decision with everything that scores pinned down
  const score = ({ delta = 0.1, kind = 'normal', rt = 0, right = true }) => {
    ready(); Object.assign(F.play, { delta, kind }); w.skip(rt * 1000);
    F.decide(right ? F.play.call : F.play.call === 'OUT' ? 'SAFE' : 'OUT');
    return F.results.at(-1);
  };
  beforeEach(() => { F.startGame(); ready(); });

  test('floor: wide margin, last instant -> 300', () => assert.equal(score({ delta: 0.5, rt: 3 - 1e-6 }).pts, 300));
  test('bonuses: margin 800, speed 300, trick play 300', () => {
    assert.equal(score({ delta: 0, rt: 0, kind: 'tag' }).pts, 1700);
    F.startGame(); assert.equal(score({ delta: 0.11, rt: 1.5 }).pts, 300 + 400 + 150);
    F.startGame(); assert.equal(score({ delta: -0.11, rt: 1.5 }).pts, 300 + 400 + 150, 'either side of the bag scores the same');
  });
  test('streak: +80 a ball, capped at +400, so never over 2100; a miss scores 0 and resets it', () => {
    const got = []; for (let i = 0; i < 8; i++) got.push(score({ delta: 0, kind: 'jump' }).pts);
    assert.deepEqual(got, [1700, 1780, 1860, 1940, 2020, 2100, 2100, 2100]);
    const miss = score({ delta: 0, right: false });
    assert.equal(miss.pts, 0); assert.equal(miss.correct, false);
    assert.equal(score({ delta: 0, kind: 'jump' }).pts, 1700);
  });
  test('no call in 3 seconds: a time-out, 0 points', () => {
    w.run(2900); assert.equal(F.state, 'decide');
    w.run(200); assert.equal(F.state, 'result');
    const r = F.results.at(-1); assert.equal(r.timeout, true); assert.equal(r.pts, 0); assert.equal(r.correct, false);
  });
  test('a call counts once, and only while the clock runs', () => {
    score({}); F.decide('SAFE'); F.decide('OUT'); assert.equal(F.results.length, 1);
    F.nextPlay(); F.decide('OUT'); assert.equal(F.results.length, 1);
  });
});

test('a ten-ball game, start to summary and again', () => {
  w.storage.clear(); w.storage.set('fbu-warm', '1'); F.startGame();
  for (let i = 0; i < 10; i++) {
    assert.equal(F.state, 'intro'); assert.equal(F.results.length, i); assert.equal(F.play.idx, i);
    assert.equal(w.$('btnSafe').disabled, true);
    w.runUntil(() => F.state === 'live'); w.key('a'); assert.equal(F.results.length, i, 'no calls while the ball is live');
    w.runUntil(() => F.state === 'decide'); assert.equal(w.$('btnOut').disabled, false);
    if (i === 3) w.run(3100);                           // let one time out
    else if (i === 6) w.key(F.play.call === 'SAFE' ? 'l' : 'a');   // get one wrong
    else w.key(F.play.call === 'SAFE' ? 'a' : 'l');
    assert.equal(F.state, 'result'); assert.equal(F.results.length, i + 1);
    w.run(1800); assert.equal(F.state, 'replay');
    w.key(' ');
  }
  assert.equal(F.state, 'summary');
  assert.equal(F.results.map(r => (r.correct ? 'o' : r.timeout ? 't' : 'x')).join(''), 'oootooxooo');
  const total = F.results.reduce((a, r) => a + r.pts, 0);
  assert.equal(w.$('smScore').textContent, total.toLocaleString('en-US'));
  assert.equal(w.$('smAcc').textContent, '80%');
  assert.equal(w.storage.get('fbu-best'), String(total));
  assert.equal(w.$('summary').classList.contains('hidden'), false);
  w.run(500); w.key(' ');
  assert.equal(F.state, 'intro'); assert.equal(F.results.length, 0);
  assert.equal(w.$('stScore').textContent, '0');
});

describe('daily ten', () => {
  const kinds = () => { const out = []; F.startDaily(); for (let i = 0; i < 10; i++) { out.push([F.play.kind, F.play.delta, F.play.who, F.play.dropV.x]); w.runUntil(() => F.state === 'decide'); F.decide(F.play.call); F.nextPlay(); } return JSON.stringify(out); };
  test('the same ten for everybody; one go, then the result again; the plain game stays random', () => {
    w.storage.delete('fbu-daily'); w.seed(5); const a = kinds(); assert.equal(F.state, 'summary');
    const text = F.shareText(); assert.match(text, /每日十球/); assert.match(text, /https:\/\//);
    F.goHome(); F.startDaily(); assert.equal(F.state, 'summary', 'no second go'); assert.equal(F.shareText(), text);
    w.storage.delete('fbu-daily'); w.seed(99); assert.equal(kinds(), a);
    F.startGame(); const one = F.play.delta; F.startGame(); assert.notEqual(F.play.delta, one);
  });
  test('another day, another ten', () => assert.notEqual(F.seeded('2026-12-25/0')(), F.seeded('2026-12-26/0')()));
});

describe('practice and warm-up', () => {
  test('practice: no clock, no score, the chosen kind of play, as many as you like', () => {
    const log = w.storage.get('fbu-log'); F.startGame('practice'); F.drill.kind = 'jump';
    for (let i = 0; i < 12; i++) {
      F.nextPlay(); assert.equal(F.play.kind, 'jump'); w.runUntil(() => F.state === 'decide');
      w.run(6000); assert.equal(F.state, 'decide'); F.decide(F.play.call); assert.equal(F.state, 'result');
    }
    assert.equal(F.results.length, 0); assert.equal(F.drill.n, 12); assert.equal(w.$('stScore').textContent, '0');
    F.drill.kind = ''; F.goHome(); assert.equal(F.state, 'title'); assert.equal(w.storage.get('fbu-log'), log);
  });
  test('a first game opens with two free balls, one OUT and one SAFE; afterwards never again', () => {
    w.storage.delete('fbu-warm'); F.startGame(); const calls = [];
    for (let i = 0; i < 2; i++) { assert.ok(F.free); w.runUntil(() => F.state === 'decide'); calls.push(F.play.call); F.decide('OUT'); w.run(100); F.nextPlay(); }
    assert.deepEqual(calls, ['OUT', 'SAFE']); assert.ok(!F.free); assert.equal(F.results.length, 0); assert.equal(F.play.idx, 0);
    F.startGame(); assert.ok(!F.free);
  });
});

describe('what the calls give away', () => {
  const many = (n, ...r) => Array.from({ length: n }, () => r);
  test('leaning towards SAFE, and where the eye gives out', () => {
    const a = F.analyse([...many(8, 120, 'OUT', 'OUT', 'normal'), ...many(6, 80, 'OUT', 'OUT', 'normal'), ...many(3, 50, 'SAFE', 'OUT', 'normal'), ...many(3, -50, 'SAFE', 'SAFE', 'normal'), ...many(1, -30, 'OUT', 'SAFE', 'normal')]);
    assert.equal(a.lean, 'SAFE'); assert.equal(a.sees, 70); assert.equal(a.weak, null);
  });
  test('trick plays do not count as leaning, but the weakest is named', () => {
    const a = F.analyse([...many(4, 60, 'OUT', 'SAFE', 'pulled'), ...many(5, 120, 'OUT', 'OUT', 'normal')]);
    assert.equal(a.lean, null); assert.equal(a.weak.k, 'pulled');
  });
});

describe('keyboard on a focused button', () => {
  beforeEach(() => { F.startGame(); });
  test('Space/Enter on a focused SAFE/OUT button is not swallowed by the global shortcut', () => {
    w.runUntil(() => F.state === 'decide');
    const btn = w.$('btnSafe');
    btn.closest = () => btn;   // the stub element stands in for a focused <button>
    w.key(' ', btn);
    assert.equal(F.state, 'decide', 'Space must reach the button, not the shortcut');
    assert.equal(F.results.length, 0);
    w.key('Enter', btn);
    assert.equal(F.state, 'decide');
    assert.equal(F.results.length, 0);
    btn.onclick();   // the browser's own button activation, which the handler must not block
    assert.equal(F.state, 'result'); assert.equal(F.results.length, 1);
  });
  test('Space with nothing focused still advances after a pitch', () => {
    w.runUntil(() => F.state === 'decide'); F.decide(F.play.call);
    w.run(1800); assert.equal(F.state, 'replay');
    w.key(' ');
    assert.equal(F.state, 'intro');
  });
});

describe('leaving the tab', () => {
  beforeEach(() => { F.startGame(); });
  const awayFor = ms => { w.hide(); w.run(ms); w.show(); };

  test('the decision clock stops and the player is told', () => {
    w.runUntil(() => F.state === 'decide'); w.run(1000);
    awayFor(60000); w.run(16);
    assert.equal(F.state, 'decide');
    assert.ok(w.$('toast').classList.contains('show')); assert.match(w.$('toast').textContent, /暫停/);
    w.run(1800); assert.equal(F.state, 'decide', 'two seconds were left');
    w.run(300); assert.equal(F.state, 'result'); assert.equal(F.results[0].timeout, true);
  });
  test('time away does not count towards the reaction time', () => {
    w.runUntil(() => F.state === 'decide'); w.run(500); awayFor(5000); w.run(500);
    F.decide(F.play.call);
    assert.ok(Math.abs(F.results[0].rt - 1) < 0.05, `rt ${F.results[0].rt}`);
  });
  test('a pitch under way starts over: same play, its sounds cut, the full lead-in again', () => {
    w.runUntil(() => F.state === 'live'); w.run(1500); assert.equal(F.state, 'live');
    const play = F.play, scheduled = started.slice(-5);
    assert.ok(scheduled.every(n => !stopped.includes(n)));
    w.hide();
    assert.ok(scheduled.every(n => stopped.includes(n)), 'the abandoned pitch must not be heard');
    assert.equal(F.simT, play.tStart);
    w.run(5000); w.show();
    assert.match(w.$('toast').textContent, /重新開始/);
    w.run(500); assert.equal(F.state, 'intro', 'not thrown straight back into the pitch');
    w.run(600); assert.equal(F.state, 'live'); assert.equal(F.play, play); assert.ok(F.simT < play.tStart + 0.3);
    w.runUntil(() => F.state === 'decide'); assert.equal(F.results.length, 0);
  });
  test('between pitches and during the replay nothing is lost', () => {
    w.run(100); awayFor(5000); w.run(500); assert.equal(F.state, 'intro');
    w.runUntil(() => F.state === 'decide'); F.decide(F.play.call); w.run(2000); assert.equal(F.state, 'replay');
    awayFor(5000); w.run(100); assert.equal(F.state, 'replay'); assert.equal(F.results.length, 1);
  });
});

describe('loading', () => {
  test('start pressed before the models are in: the game begins by itself', async () => {
    const early = await boot({ beforeLoader: () => {}, noWait: true, AudioContext: FakeAudio });
    assert.equal(early.$('btnStart').disabled, false);
    early.$('btnStart').onclick();
    await early.until(() => early.fbu);
    assert.equal(early.fbu.state, 'intro');
    assert.equal(early.$('btnRetry').classList.contains('hidden'), true);
  });
  for (const [what, sabotage] of [
    ['a broken model', g => { g.__GLB.players_rb = 'AAAA'; }],
    ['a missing model bundle', g => { g.__GLB = undefined; }],
    ['a broken field image', (g, h) => h.failImages(true)],
    ['a crash while starting (no WebGL)', g => { g.THREE.WebGLRenderer = class { constructor() { throw new Error('no WebGL'); } }; }],
  ]) test(`${what}: says so and offers a retry`, async () => {
    const bad = await boot({ beforeLoader: sabotage, noWait: true });
    await bad.until(() => bad.errors.length && !bad.$('btnRetry').classList.contains('hidden'));
    assert.equal(bad.$('btnStart').disabled, true); assert.match(bad.$('btnStart').textContent, /失敗/);
    bad.$('btnRetry').onclick(); assert.equal(bad.reloads, 1);
  });
});

test('page: pinch zoom allowed, timer and countdown announced', () => {
  const t = src('template.html');
  assert.doesNotMatch(t, /user-scalable=no|maximum-scale/);
  assert.match(t, /id="countdown"[^>]*aria-live/); assert.match(t, /id="timerLive"[^>]*aria-live/);
  assert.match(src('style.css'), /:focus-visible/);
});
