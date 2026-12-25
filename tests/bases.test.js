'use strict';
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./harness');

let w, F;
before(async () => { w = await boot({ seed: 4 }); F = w.fbu; });

describe('second, third and home', () => {
  const at = o => { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; return [e[12], e[13], e[14]]; };
  const BAGS = { '2b': [0, 38.8], '3b': [19.4 - 0.19 * Math.SQRT2, 19.4], home: [0, 0.216] };
  const KINDS = { '2b': ['normal', 'drop', 'empty', 'over', 'pulled'], '3b': ['normal', 'drop', 'empty', 'over', 'pulled'], home: ['normal', 'drop', 'empty', 'miss', 'block', 'pulled'] };
  const offBag = (b, [x, , z]) => { const h = Math.SQRT1_2, dx = x - BAGS[b][0], dz = z - BAGS[b][1]; return Math.max(Math.abs(dx - dz) * h, Math.abs(dx + dz) * h); };   // 0.19 is the edge
  for (const b of ['2b', '3b', 'home']) {
    test(`${b}: every kind of play has the call the rules give it`, () => {
      for (const kind of KINDS[b]) for (let i = 0; i < 6; i++) {
        const p = F.newPlay(b, i + 3, true, kind); assert.equal(p.kind, kind); assert.equal(p.base, b);
        if (kind === 'normal') assert.equal(p.call, p.tK < p.tR ? 'OUT' : 'SAFE');
        else assert.equal(p.call, kind === 'over' || kind === 'miss' ? 'OUT' : 'SAFE');
        assert.ok(Math.abs(p.delta) >= 0.025); assert.ok(p.tB > 0 && p.tStart < -1 && p.tFreeze > Math.max(p.tK, p.tR));
        if (kind === 'over' || kind === 'miss') assert.ok(p.tK > p.tR + 0.25, 'the tag comes well after he slid by');
      }
    });
    test(`${b}: his heel meets the bag at tR, and only a missed plate is missed`, () => {
      for (const kind of KINDS[b]) {
        const p = F.newPlay(b, 6, true, kind); F.update(p.tR); const heel = at(F.fig().R.rbSole[p.lead === 'L' ? 2 : 3]);
        if (kind === 'block' || kind === 'miss') assert.ok(offBag(b, heel) > 0.3, `${kind} ${offBag(b, heel)}`);
        else assert.ok(offBag(b, heel) < 0.23, `${kind} ${offBag(b, heel)}`);
        if (kind === 'block') assert.ok(heel[1] > -0.02 && heel[1] < 0.2, `heel at ${heel[1]}`);
        else assert.ok(Math.abs(heel[1] - (kind === 'miss' ? 0 : F.bagHeight(b))) < 0.015, `${kind}: heel at ${heel[1]}, not on the bag`);
        if (kind === 'over') { F.update(p.tK); assert.ok(offBag(b, at(F.fig().R.rbSole[p.lead === 'L' ? 2 : 3])) > 0.4, 'off the bag when he is tagged'); }
      }
    });
    test(`${b}: the glove is on his shin at the tag`, () => {
      for (let i = 0, n = 0; n < 6 && i < 60; i++) {
        const p = F.newPlay(b, i % 10, true, 'normal'); if (p.type !== 'tag') continue; n++;
        F.update(p.tK); const q = at(F.fig()[p.take].glove); assert.ok(Math.hypot(q[0] - p.tagPt.x, q[1] - p.tagPt.y, q[2] - p.tagPt.z) < 0.09, `${Math.hypot(q[0] - p.tagPt.x, q[1] - p.tagPt.y, q[2] - p.tagPt.z)}`);
      }
    });
    test(`${b}: ten balls from start to result, with its own best score`, () => {
      w.storage.delete(`fbu-best-${b}`); const first = w.storage.get('fbu-best'); F.setBase(b); F.startGame();
      for (let i = 0; i < 10; i++) { w.runUntil(() => F.state === 'decide'); F.decide(F.play.call); w.run(1800); assert.equal(F.state, 'replay'); w.run(300); F.nextPlay(); }
      assert.equal(F.state, 'summary'); assert.ok(+w.storage.get(`fbu-best-${b}`) > 3000); assert.equal(w.storage.get('fbu-best'), first); F.setBase('1b'); F.goHome();
    });
  }
  test('mixed: all four bases come up, and first base still works afterwards', () => {
    const seen = new Set(); for (let i = 0; i < 60; i++) seen.add(F.newPlay('mix', i % 10, true).base || '1b');
    assert.equal(seen.size, 4);
    const p = F.makePlay(5, true, 'normal'); F.update(p.tR); assert.ok(at(F.fig().R.tip.L)[1] > 0.05, 'the first-base bag is solid again');
  });
});
