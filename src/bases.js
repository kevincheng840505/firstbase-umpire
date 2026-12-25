/* Second base, third base and home plate: steals, throws from the outfield and force plays, with a runner who slides.
 * window.__buildBases(g) gets what it needs from game.js and returns { make(base, i, trapsLeft, force, side), NAME, KINDS }.
 * A play from here carries its own update(t), camera(t) and replay(); its clock is the one of game.js: 0 is the release of the throw,
 * tB the ball in the glove, tK the moment that counts against the runner (the tag, or the catch on a force), tR his foot on the bag. */
window.__buildBases = g => {
'use strict';
const { V, clamp, lerp, ease, rand, pick, chance, heading, flat, angDiff, fig, track, SET, F1, poseKeys, poseRun, poseReady, poseStand, poseField, poseThrow, poseCrouch, motion, clipOf,
  place, syncRb, reset, wpos, turnBone, armOf, ball, ghosts, dust, SPOT, HOME, B1, B2, B3, G, BALL_R, HIT_PT, cam, camA, camB, setFov, setFloor, grounder, gap } = g;
const unit = v => flat(v).normalize(), perp = v => V(-v.z, 0, v.x);

const BASE = {
  '2b': { name: '二壘', bag: V(0, 0, 38.8), from: B1, half: 0.19, h: 0.06 },
  '3b': { name: '三壘', bag: V(19.4 - 0.19 * Math.SQRT2, 0, 19.4), from: B2, half: 0.19, h: 0.06 },
  home: { name: '本壘', bag: V(0, 0, 0.216), from: B3, half: 0.24, h: 0.012 },
};
for (const b of Object.values(BASE)) b.dir = unit(b.bag.clone().sub(b.from));
// who throws, from where, how hard (m/s); how: a steal, a ball in the outfield, or a grounder with the force on
const THROW = {
  '2b': [
    { how: 'steal', who: 'C', at: V(0.1, 0, -0.7), v: [33, 36], take: 'SS', label: '捕手' },
    { how: 'steal', who: 'C', at: V(0.1, 0, -0.7), v: [33, 36], take: '2B', label: '捕手' },
    { how: 'field', who: 'LF', at: V(19, 0, 56), v: [31, 34], take: '2B', label: '左外野手' },
    { how: 'field', who: 'CF', at: V(3, 0, 66), v: [32, 35], take: 'SS', label: '中外野手' },
    { how: 'force', who: 'SS', at: V(8.6, 0, 31.5), v: [21, 25], take: '2B', label: '游擊手' },
    { how: 'force', who: '3B', at: V(16.2, 0, 22.6), v: [29, 33], take: '2B', label: '三壘手' }],
  '3b': [
    { how: 'steal', who: 'C', at: V(0.3, 0, -0.6), v: [33, 36], take: '3B', label: '捕手' },
    { how: 'field', who: 'RF', at: V(-21, 0, 55), v: [35, 38], take: '3B', label: '右外野手' },
    { how: 'field', who: 'CF', at: V(-3, 0, 64), v: [34, 37], take: '3B', label: '中外野手' },
    { how: 'force', who: 'SS', at: V(8.6, 0, 31.5), v: [22, 26], take: '3B', label: '游擊手' },
    { how: 'force', who: 'P', at: V(2.5, 0, 9.5), v: [24, 28], take: '3B', label: '投手' }],
  home: [
    { how: 'field', who: 'LF', at: V(21, 0, 50), v: [34, 37], take: 'C', label: '左外野手' },
    { how: 'field', who: 'CF', at: V(-2, 0, 58), v: [35, 38], take: 'C', label: '中外野手' },
    { how: 'field', who: 'RF', at: V(-22, 0, 49), v: [34, 37], take: 'C', label: '右外野手' },
    { how: 'force', who: 'SS', at: V(8.2, 0, 29), v: [30, 33], take: 'C', label: '游擊手' },
    { how: 'force', who: '2B', at: V(-8.5, 0, 29), v: [30, 33], take: 'C', label: '二壘手' }],
};
/* trick plays. over: he slides past the bag and is tagged off it. miss: his foot never touches the plate. empty: the ball got away, the glove
 * that tags him has nothing in it. block: the catcher stands in his way before he has the ball (rule 6.01(i)). [first ball it can come up on] */
const TRICK = { tag: { '2b': [['drop', 2], ['empty', 3], ['over', 4]], '3b': [['drop', 2], ['empty', 3], ['over', 4]], home: [['drop', 2], ['empty', 3], ['miss', 3], ['block', 4]] }, force: [['drop', 2], ['pulled', 3]] };
const KINDS = { '2b': [['normal', '一般'], ['drop', '掉球'], ['empty', '空手套'], ['over', '滑過頭'], ['pulled', '腳離壘']], '3b': [['normal', '一般'], ['drop', '掉球'], ['empty', '空手套'], ['over', '滑過頭'], ['pulled', '腳離壘']],
  home: [['normal', '一般'], ['drop', '掉球'], ['empty', '空手套'], ['miss', '沒踩到'], ['block', '擋路']] };

/* ---------------- bodies: the slide and the low tag, keyed like the first baseman's catches ---------------- */
const TAG = 0.3, SLIDE = 0.46;                    // from the catch to the tag; from leaving his feet to the bag
// feet first, right leg out, left leg folded under; seconds from the foot meeting the bag. px: the hips tip back, y: their height
const SLIDING = track([
  [-SLIDE, { ...SET, hL: -0.5, kL: 0.9, hR: -0.9, kR: 0.7, tx: 0.1, hd: 0, sL: -0.6, oL: 0.5, eL: -0.8, sR: -0.6, oR: -0.5, eR: -0.8, px: -0.1, y: 0.8, wide: 0.1, fold: 0, pl: 0, grip: 0.8 }],
  [-0.36, { hL: -0.62, kL: 1.3, hR: -0.98, kR: 0.55, tx: 0.18, hd: 0.1, sL: -0.2, oL: 0.75, eL: -0.5, sR: -1.0, oR: -0.7, eR: -0.9, px: -0.3, y: 0.62, fold: 0.25, grip: 0.6 }],       // sits back, the near hand goes down behind him
  [-0.24, { hL: -0.75, kL: 1.75, hR: -0.95, kR: 0.34, tx: 0.1, hd: 0.25, sL: -0.1, oL: 0.9, eL: -0.3, sR: -1.5, oR: -0.8, eR: -1.0, px: -0.7, y: 0.36, fold: 0.8, grip: 0.3 }],        // hip and folded shin take the dirt
  [-0.12, { hL: -0.75, kL: 2.0, hR: -0.76, kR: 0.2, tx: 0.02, hd: 0.4, sL: -0.9, oL: 1.0, eL: -0.9, sR: -1.9, oR: -0.6, eR: -1.0, px: -0.98, y: 0.2, fold: 1.15, grip: 0.2 }],          // lies back, both hands come up off the ground
  [0, { hL: -0.74, kL: 2.0, hR: -0.66, kR: 0.1, tx: -0.04, hd: 0.5, sL: -1.5, oL: 0.9, eL: -1.1, sR: -2.0, oR: -0.5, eR: -1.05, px: -1.08, y: 0.15, fold: 1.3 }],
  [0.09, { hR: -0.78, kR: 0.42, tx: 0.1, hd: 0.42, sL: -1.3, sR: -1.7, y: 0.15 }],                                                                                                   // the knee gives against the bag
  [0.26, { hR: -0.95, kR: 0.6, tx: 0.42, hd: 0.2, sL: -0.7, oL: 0.8, eL: -0.7, sR: -1.0, oR: -0.6, eR: -0.8, px: -0.9 }],                                                              // his weight carries him up over the bag
  [0.5, { hL: -0.9, hR: -1.0, kR: 0.58, tx: 0.62, hd: -0.05, sL: -0.25, oL: 0.75, eL: -0.35, sR: -0.55, oR: -0.45, eR: -0.6, px: -0.78, grip: 0.3 }],
  [0.9, { tx: 0.56, hd: -0.3, sL: -0.2, oL: 0.7, eL: -0.3, sR: -0.5, eR: -0.7, px: -0.74 }]], ['px', 'y', 'fold', 'grip']);                                                            // sits there, looks up for the call
const LOWTAG = track([
  [-1.0, { ...SET, hL: -0.7, kL: 1.25, hR: -0.65, kR: 1.2, tx: 0.45, sL: -1.2, eL: -1.0, sR: -1.0, eR: -1.2, wide: 0.24 }],
  [-0.5, { hL: -0.78, kL: 1.35, hR: -0.72, kR: 1.3, tx: 0.48, sL: -1.3, eL: -0.85, sR: -1.05, eR: -1.0 }],
  [-0.2, { hL: -0.72, kL: 1.25, hR: -0.7, kR: 1.22, tx: 0.4, ty: -0.08, sL: -1.5, oL: 0.05, eL: -0.6, sR: -1.15, eR: -0.95 }],                                 // the glove goes out to the ball
  [0, { hL: -0.7, kL: 1.2, hR: -0.68, kR: 1.17, tx: 0.42, ty: -0.12, hd: -0.35, sL: -1.7, oL: 0.05, eL: -0.35, sR: -1.25, oR: 0, eR: -0.9 }],
  [0.07, { tx: 0.5, ty: 0, sL: -1.5, eL: -0.6, sR: -1.0 }],                                                                                                  // gives with it and is already going down
  [0.16, { hL: -1.1, kL: 1.8, hR: -1.0, kR: 1.65, tx: 0.82, ty: 0.1, hd: -0.3, sL: -1.2, eL: -0.45, sR: -0.6, oR: -0.3, eR: -0.7 }],
  [TAG, { hL: -1.5, kL: 2.4, hR: -1.4, kR: 2.3, tx: 1.08, ty: 0.16, hd: -0.5, sL: -1.05, oL: 0.05, eL: -0.15, sR: -0.3, oR: -0.5, eR: -0.8, wide: 0.28 }],
  [TAG + 0.22, { tx: 1.0, ty: 0.05, sR: -0.2, oR: -0.6 }],                                                                                                   // holds it on him
  [TAG + 0.55, { hL: -1.1, kL: 1.8, hR: -1.0, kR: 1.7, tx: 0.6, ty: -0.15, hd: -0.3, sL: -1.7, oL: 0.3, eL: -1.1, sR: -0.5, oR: -0.3 }],                      // comes up and shows the ball
  [TAG + 1.0, { hL: -0.7, kL: 1.15, hR: -0.65, kR: 1.1, tx: 0.3, ty: -0.25, hd: -0.2, sL: -2.2, oL: 0.35, eL: -1.0, sR: -0.5 }]]);

const _from = [];
// the slide, blended in from the running stride. mir: left leg out instead of the right one
function poseSlide(R, p, t, phi) {
  poseRun(R, phi); const w = ease((t - p.tR + SLIDE) / 0.2), bones = Object.values(R.bone), y0 = R.pelvis.position.y;
  bones.forEach((b, i) => { (_from[i] = _from[i] || b.quaternion.clone()).copy(b.quaternion); });
  const k = SLIDING(t - p.tR); poseKeys(R, k, p.mir);
  const m = p.mir ? -1 : 1, under = p.mir ? R.hip.R : R.hip.L;
  R.pelvis.rotation.x = k.px; under.rotation.y = m * k.fold; under.rotation.z = m * (k.wide + 0.3 * k.fold);     // the folded leg lies flat, its foot under the other knee
  R.torso.rotation.z = -m * 0.12 * Math.min(k.fold, 1); R.grip.L = R.grip.R = k.grip;                                    // leans on the hip that is down
  bones.forEach((b, i) => b.quaternion.slerp(_from[i], 1 - w));
  R.pelvis.position.y = lerp(y0, k.y, w);
}
// bend the glove arm so that the pocket lies at a point; the hand stays as it is on the forearm
function reach(F, to, w) {
  if (w <= 0) return;
  const { upper, fore } = armOf(F), S = wpos(upper), E = wpos(fore), H = wpos(F.glove), goal = H.clone().lerp(to, w);
  const a = E.distanceTo(S), b = H.distanceTo(E), d = goal.clone().sub(S), c = clamp(d.length(), Math.abs(a - b) + 0.01, a + b - 0.005); d.normalize();
  const e = E.clone().sub(S); e.addScaledVector(d, -e.dot(d)); if (e.lengthSq() < 1e-6) e.set(0, -1, 0).addScaledVector(d, d.y); e.normalize();
  const ct = clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), E1 = S.clone().addScaledVector(d, a * ct).addScaledVector(e, a * Math.sqrt(1 - ct * ct));
  turnBone(upper, E.sub(S), E1.clone().sub(S));
  const E2 = wpos(fore); turnBone(fore, wpos(F.glove).sub(E2), goal.sub(E2));
}

/* ---------------- one play ---------------- */
function make(base, i, trapsLeft = true, force, side) {
  const B = BASE[base], diff = i / 9, d = B.dir, wants = k => !force || force === 'normal' || (k === 'pulled' ? force === 'pulled' : force !== 'pulled');
  const th = pick(THROW[base].filter(q => (q.how === 'force' ? wants('pulled') || force === 'drop' : wants('tag'))));
  const type = th.how === 'force' ? 'force' : 'tag', tricks = (type === 'force' ? TRICK.force : TRICK.tag[base]).filter(([k, from]) => i >= from && (k !== 'pulled' || trapsLeft));
  const kind = force || (tricks.length && chance(lerp(0.3, 0.6, (i - 2) / 7)) ? pick(tricks)[0] : 'normal');
  let delta = gap(diff) * (side || (chance(0.5) ? 1 : -1));
  if (kind === 'pulled') delta = rand(0.05, 0.13);
  if (kind === 'empty' || kind === 'drop') delta = Math.abs(delta) + 0.03;            // he would have been out
  if (kind === 'over' || kind === 'miss') delta = -rand(0.3, 0.38);                      // he was there first, but it does not stand
  if (kind === 'block') delta = -rand(0.38, 0.46);
  if (type === 'tag' && kind === 'normal') delta = Math.sign(delta) * Math.max(0.04, Math.abs(delta));
  const p = { base, idx: i, diff, kind, type, who: th.who, take: th.take, th, how: th.how, delta, pulled: kind === 'pulled', v: rand(7.6, 8.3), ta: 0.9, view: clamp((i - 1) / 6, 0, 1), tRel: 0, ready: false };
  p.call = kind === 'over' || kind === 'miss' ? 'OUT' : kind !== 'normal' ? 'SAFE' : delta > 0 ? 'OUT' : 'SAFE';
  setFloor(B.bag, B.half, B.h);
  // n: across the runner's path, the side the fielder works from, away from the throw; the umpire looks in from the other side
  const toThrow = unit(th.at.clone().sub(B.bag)), n = perp(d); if (n.dot(toThrow) > 0) n.negate();
  p.d = d; p.n = n; p.front = B.bag.clone().addScaledVector(d, -B.half);
  p.mir = perp(d).dot(n) < 0;                     // the straight leg on the fielder's side, the folded one away from him
  const lead = p.mir ? 'L' : 'R';
  p.touch = p.front.clone().addScaledVector(n, kind === 'miss' ? -0.46 : kind === 'over' ? -0.14 : type === 'force' ? -0.13 : 0);
  if (base === 'home' && kind !== 'block') p.touch.addScaledVector(d, 0.1);           // the plate is flat: his heel comes down on it
  else if (base !== 'home') p.touch.addScaledVector(d, 0.05);                             // a bag: just over its front edge
  if (kind === 'block') p.touch.addScaledVector(d, -0.62);                                // he gets no further than the catcher's shin
  p.vEnd = kind === 'over' ? 5.6 : 4.2; p.stop = kind === 'over' ? 0.38 : kind === 'miss' ? 0.2 : 0.035;
  const from = B.from.clone().addScaledVector(d, th.how === 'steal' ? 3.6 : th.how === 'force' ? 3.0 : 2.0);
  p.D = p.front.clone().sub(from).dot(d); p.slideLen = (p.v + p.vEnd) / 2 * SLIDE;
  const R = fig.R; p.tR = 0; g.freeFeet(R);
  poseSlide(R, p, 0, 0); place(R, V(0, 0, 0), heading(d));
  p.rootR = p.touch.clone().sub(flat(wpos(g.heel(R, lead)))); p.lead = lead;

  p.target = B.bag.clone().setY(1.2); p.release = th.at.clone().setY(1.75);
  p.throwV = rand(...th.v);
  const F = fig[th.take];
  p.retime = () => {
    p.tB = p.release.distanceTo(p.target) / p.throwV;
    p.tK = type === 'force' ? p.tB : p.tB + TAG; p.tR = p.tK + delta;
    if (kind === 'block') p.tK = p.tR - delta;
    p.tP = p.tB - 0.17;
    p.tFreeze = Math.max(p.tK, p.tR, kind === 'drop' ? p.tK + 0.32 : -9) + 0.34;
    p.tSl = p.tR - SLIDE; p.tS = p.tSl - (p.D - p.slideLen) / p.v - p.ta / 2;
    p.tC = -0.8; p.tPitch = th.how === 'steal' ? p.tC - 0.43 : 0; p.tField = -0.55; p.tHit = Math.min(p.tField - 1.5, p.tS - 0.1);
    if (th.how === 'field') p.tHit = -99;
    p.tStart = Math.min(-1.9, th.how === 'steal' ? p.tPitch - 1.0 : th.how === 'force' ? p.tHit - 0.7 : -2.3);
  };
  p.retime();
  const dT = toThrow.clone(); if (dT.dot(d) < 0.1) dT.copy(n).multiplyScalar(-Math.sqrt(0.99)).addScaledVector(d, 0.1);   // never stretches back down the runner's path
  if (type === 'force') {
    p.reachDir = dT; p.hT = heading(dT); p.clip = chance(0.3) ? 'low' : 'stretch';
    p.anchor0 = B.bag.clone().addScaledVector(dT, 0.06).addScaledVector(d, 0.08); p.anchor1 = p.anchor0.clone().addScaledVector(dT, 0.52).addScaledVector(d, 0.1);
    poseKeys(F, F1[p.clip](-2)); g.ground(F); place(F, V(0, 0, 0), p.hT); p.ready0 = p.anchor0.clone().sub(flat(wpos(F.tip.R)));
  } else {
    // where the runner's shin will be when the glove gets there
    runner(p, p.tK); p.tagPt = shin(p); if (kind === 'block') p.tagPt.y += 0.1;
    const along = p.tagPt.clone().sub(p.front).dot(d);
    p.stand = p.front.clone().addScaledVector(d, clamp(along * 0.75, -0.8, 0.9)).addScaledVector(n, kind === 'over' ? 0.86 : 0.72);
    if (kind === 'block') p.stand = p.front.clone().addScaledVector(d, -0.22).addScaledVector(n, 0.12);
    p.hTag = heading(kind === 'block' ? d.clone().negate() : p.tagPt.clone().sub(p.stand)); p.hCatch = heading(unit(th.at.clone().sub(p.stand)));
    p.h0 = p.hTag + clamp(angDiff(p.hTag, p.hCatch) * 0.55, -0.9, 0.9);
    p.ready0 = p.stand;
  }
  p.update = t => update(p, t);
  p.camera = t => camera(p, t);
  p.replay = () => replay(p);
  g.show(p);
  if (th.how === 'steal') { p.update(p.tPitch); p.pitchPt = wpos(fig.P.hand.R); p.update(p.tC); p.fieldPt = wpos(fig.C.glove); }
  else { p.update(p.tField); p.fieldPt = wpos(fig[th.who].glove); }
  p.update(0); p.release = wpos(fig[th.who].hand.R);
  for (let k = 0; k < 2; k++) { p.update(p.tB); p.target = wpos(F.glove); p.retime(); if (type === 'tag') { runner(p, p.tK); p.tagPt = shin(p); if (kind === 'block') p.tagPt.y += 0.1; } }
  // the tag has to reach: step in by whatever is missing
  if (type === 'tag') for (let k = 0; k < 6; k++) { p.update(p.tK); const short = p.tagPt.clone().sub(wpos(F.glove)); if (short.length() < 0.03) break; p.stand.add(flat(short).setLength(Math.min(0.15, short.length()))); }
  p.update(p.tB); p.target = wpos(F.glove);
  p.hop = p.release.distanceTo(p.target) > 44 ? 0.8 : 0;                                 // a long throw comes in on one hop
  p.dropV = kind === 'empty' ? unit(p.target.clone().sub(p.release)).multiplyScalar(3.2).addScaledVector(d, rand(0.3, 0.9)) : n.clone().multiplyScalar(-rand(0.5, 1.1)).addScaledVector(d, rand(0.4, 1.1));
  p.keyPt = type === 'force' ? p.target.clone() : p.tagPt.clone();
  spot(p); words(p);
  // what is heard, and when
  p.sounds = [['pop', p.tB], ['slide', p.tSl + 0.16], ['thud', p.tR]];
  if (th.how === 'steal') p.sounds.push(['pitchPop', p.tC]); else p.sounds.push(['pitchPop', p.tField]);
  if (p.tHit > -90 && th.how !== 'steal') p.sounds.push(['crack', p.tHit]);
  if (kind === 'miss' || kind === 'block') p.sounds = p.sounds.filter(q => q[0] !== 'thud');
  if (kind === 'empty') p.sounds[0][0] = 'tag';
  if (type === 'tag') p.sounds.push(['tag', p.tK]);
  if (kind === 'drop' || kind === 'empty') p.sounds.push(['bounce', (kind === 'empty' || type === 'force' ? p.tB : p.tK) + 0.4]);
  p.ready = true;
  return p;
}
const shin = p => { const s = g.leg(fig.R, p.lead); return wpos(s.foot).lerp(wpos(s.calf), 0.3).add(V(0, 0.07, 0)); };

/* ---------------- everybody at time t ---------------- */
function along(p, t) {                            // how far the runner has come; D is his foot at the bag
  if (t > p.tR) return p.D + p.vEnd * p.stop * (1 - Math.exp(-(t - p.tR) / p.stop));
  if (t > p.tSl) { const u = p.tR - t; return p.D - p.vEnd * u - (p.v - p.vEnd) / SLIDE * u * u / 2; }
  const tau = t - p.tS; if (tau <= 0) return 0;
  return tau < p.ta ? p.v / (2 * p.ta) * tau * tau : p.v * (tau - p.ta / 2);
}
// where everybody is looking: the ball, wherever it is
function eye(p, t) {
  if (p.how === 'steal') { if (t < p.tPitch) return SPOT.P.clone().setY(1.6); if (t < p.tC) return HOME.clone().setY(0.9); }
  else if (t < p.tField) return p.th.at.clone().setY(0.3);
  return t < 0 ? p.th.at.clone().setY(1.6) : t < p.tB ? flight(p, t) : p.target;
}
function runner(p, t) {
  const R = fig.R, s = along(p, t), phi = (s - p.D + p.slideLen) / 2.1 * Math.PI, pos = p.rootR.clone().addScaledVector(p.d, s - p.D);
  if (p.kind === 'over' && t > p.tR) pos.addScaledVector(p.n, -0.48 * (1 - Math.exp(-(t - p.tR) / 0.12)));      // his foot slips off the corner and he slides on past the bag
  R.bat.visible = false; g.freeFeet(R);
  if (t <= p.tS) { poseReady(R, 0.9); place(R, pos, heading(p.d) + (p.how === 'field' ? 0 : 0.0)); return; }
  if (t < p.tSl) { poseRun(R, phi, clamp((t - p.tS) / 0.3 + 0.35, 0, 1)); place(R, pos, heading(p.d)); return; }
  if (p.kind !== 'block') {                       // the heel is down on the bag (or the dirt beside the plate) exactly at tR
    const leg = g.leg(R, p.lead), h = p.kind === 'miss' ? 0 : BASE[p.base].h; leg.rest = ease((t - p.tR + 0.2) / 0.2);
    leg.restY = h * (p.kind === 'over' ? 1 - ease((t - p.tR) / 0.12) : 1) + 0.004;
  } else { const leg = g.leg(R, p.lead); leg.rest = ease((t - p.tR + 0.2) / 0.2); leg.restY = 0.1; }      // stopped short: the foot is up against the catcher's shin
  poseSlide(R, p, t, phi);
  R.look = [p.front.clone().setY(0.1), 0.75 * ease((t - p.tSl) / 0.2) * (1 - ease((t - p.tR - 0.3) / 0.4))];              // eyes on the bag all the way in
  place(R, pos, heading(p.d));
}
function taker(p, t) {
  const F = fig[p.take], s = t - p.tB, home = p.take === 'C' && p.base === 'home' ? V(0.2, 0, -0.9) : SPOT[p.take], t0 = Math.max(p.tStart + 0.25, p.how === 'force' ? p.tHit + 0.15 : p.tStart + 0.25), t1 = p.tB - 0.62;
  if (t < t0) { poseReady(F, 0.85); place(F, home, heading(HOME.clone().sub(home).add(V(0, 0, p.take === 'C' ? 9 : 0)))); return; }
  if (t < t1) {
    const u = (t - t0) / (t1 - t0), far = home.distanceTo(p.ready0), h1 = p.type === 'force' ? p.hT : p.h0;
    poseRun(F, far * ease(u) / 1.5 * Math.PI, clamp(far / 4, 0.3, 0.9) * (1 - ease((u - 0.75) / 0.25)));
    const hr = heading(p.ready0.clone().sub(home)); place(F, home.clone().lerp(p.ready0, ease(u)), hr + angDiff(hr, h1) * ease((u - 0.6) / 0.4)); return;
  }
  if (p.type === 'force') {
    poseKeys(F, F1[p.clip](s)); g.ground(F); F.look = [eye(p, t), 0.8 * (1 - ease((s - 0.15) / 0.4))];
    if (p.kind === 'drop' && s > 0) { const k = ease((s - 0.08) / 0.3); F.head.rotation.x += 0.6 * k; F.sh.L.rotation.x += 0.5 * k; }
    place(F, V(0, 0, 0), p.hT);
    const toe = flat(wpos(F.tip.R)); F.root.position.copy(p.pulled ? p.anchor0.clone().lerp(p.anchor1, ease((t - p.tP) / 0.1)) : p.anchor0).sub(toe); syncRb(F); return;
  }
  poseKeys(F, LOWTAG(s)); g.ground(F);
  const turn = ease(s / TAG), twist = p.base === 'home' ? 0.6 : 0.8;
  F.torso.rotation.y += angDiff(p.h0, lerp(p.hCatch, p.hCatch + angDiff(p.hCatch, p.hTag), turn)) * twist;
  F.look = s < 0.04 ? [eye(p, t), 0.9] : [p.tagPt, 0.9 * ease((s - 0.04) / 0.12) * (1 - ease((t - p.tK - 0.35) / 0.4))];   // the ball into the glove, then the foot he is tagging
  place(F, p.stand, p.h0);
  const tau = t - p.tK, w = ease((s - 0.1) / (p.tK - p.tB - 0.1)) * (1 - ease((tau - 0.55) / 0.4));
  if (w > 0) {                                    // down onto the shin, then it stays on him
    const at = p.tagPt.clone(); if (tau > 0) at.add(shin(p).sub(p.tagPt));
    reach(F, at, w);
  }
}
function thrower(p, t) {
  const f = fig[p.who], b = p.th.at, aim = heading(BASE[p.base].bag.clone().sub(b));
  if (p.how === 'steal') {
    if (t < p.tC + 0.12) { poseCrouch(f); if (t > p.tC - 0.4) f.sh.L.rotation.x = -1.35; place(f, V(b.x, 0, b.z - 0.25), 0); return; }
    poseCrouch(f); const u = ease((t - p.tC - 0.12) / 0.3); motion(f, 'throw', clipOf.throw.key + t * 1.15, u);
    place(f, V(b.x, 0, b.z - 0.25 * (1 - u)), aim * u); return;
  }
  const a = p.how === 'field' ? b.clone().addScaledVector(unit(b), 9) : SPOT[p.who], t0 = p.how === 'field' ? p.tStart - 0.4 : p.tHit + 0.15, t1 = p.tField - 0.05, inward = heading(HOME.clone().sub(b));
  if (t < t0) { poseReady(f); place(f, a, heading(HOME.clone().sub(a))); }
  else if (t < t1) {
    const u = (t - t0) / (t1 - t0), far = a.distanceTo(b);
    poseRun(f, far * ease(u) / 1.6 * Math.PI, clamp(far / 3, 0.4, 1)); place(f, a.clone().lerp(b, ease(u)), heading(b.clone().sub(a)));
  } else if (t < -0.42) { poseField(f); place(f, b, inward + angDiff(inward, aim) * ease((t - p.tField - 0.02) / 0.2)); }
  else { poseThrow(f, clamp((t + 0.48) / 0.6, 0, 1)); motion(f, 'throw', clipOf.throw.key + t * 1.15, ease((t + 0.42) / 0.2)); place(f, b, aim); }
}
function flight(p, t) {
  const T = p.tB, u = clamp(t / T, 0, 1), v = p.release.clone().lerp(p.target, u);
  if (!p.hop) { v.y += G / 2 * u * T * (T - u * T); return v; }
  const T1 = p.hop * T, x = u * T, y = (from, to, a, L) => from + (to - from) * a / L + G / 2 * a * (L - a);
  v.y = x < T1 ? y(p.release.y, BALL_R, x, T1) : y(BALL_R, p.target.y, x - T1, T - T1); return v;
}
function loose(from, v, tau) {                    // out of the glove, a couple of hops, a roll
  const at = from.clone().addScaledVector(v, (1 - Math.exp(-2.2 * tau)) / 2.2); let y = from.y, vy = 1.3;
  for (let k = 0, s = tau; k < 6; k++) { const T = (vy + Math.sqrt(vy * vy + 2 * G * (y - BALL_R))) / G; if (s < T) { at.y = y + vy * s - G / 2 * s * s; return at; } s -= T; vy = (G * T - vy) * 0.42; y = BALL_R; }
  at.y = BALL_R; return at;
}
function theBall(p, t) {
  const F = fig[p.take], f = fig[p.who];
  if (p.how === 'steal') {
    if (t < p.tPitch) return wpos(fig.P.hand.R);
    if (t < p.tC) { const u = (t - p.tPitch) / (p.tC - p.tPitch), v = p.pitchPt.clone().lerp(p.fieldPt, u); v.y += G / 2 * (t - p.tPitch) * (p.tC - t); return v; }
  } else if (t < p.tField) {
    if (p.how === 'force') return t < p.tHit ? wpos(fig.P.hand.R) : grounder(p, t);
    const v = p.fieldPt.clone().addScaledVector(unit(p.th.at), -(p.tField - t) * 6); v.y = lerp(BALL_R, p.fieldPt.y, ease((t - p.tField + 0.15) / 0.15)); return v;      // rolling out to him
  }
  if (t < -0.33) return wpos(f.glove);
  if (t < 0) return wpos(f.hand.R);
  if (t < p.tB) return flight(p, t);
  if (p.kind === 'empty' || (p.kind === 'drop' && p.type === 'force')) return loose(p.target, p.dropV, t - p.tB);
  if (p.kind === 'drop' && t > p.tK) return loose(p.tagPt, p.dropV, t - p.tK);
  return wpos(F.glove);
}
function update(p, t) {
  for (const k of ['SS', '3B', '2B', 'F1B']) if (k !== p.who && k !== p.take) { const at = k === 'F1B' ? V(-18, 0, 21.5) : SPOT[k]; poseReady(fig[k], 0.8 + 0.03 * Math.sin(t * 1.9 + at.x)); fig[k].look = [eye(p, t), 0.85]; place(fig[k], at, heading(HOME.clone().sub(at))); }
  if (p.who !== 'P') { poseStand(fig.P); if (p.how === 'steal') motion(fig.P, 'pitch', clipOf.pitch.key + t - p.tPitch); else poseReady(fig.P, 0.6); place(fig.P, SPOT.P, Math.PI); }
  if (p.who !== 'C' && p.take !== 'C') { poseCrouch(fig.C); place(fig.C, V(0, 0, -1.0), 0); }
  thrower(p, t); runner(p, t); taker(p, t);
  if (!p.pitchPt && !p.fieldPt) return;
  if (!p.ready) return;
  ball.position.copy(theBall(p, t));
  ghosts.forEach((q, i) => { const tt = t - (i + 1) * 0.014; q.visible = t < p.tB && tt > 0 && p.view < 0.5; if (q.visible) q.position.copy(flight(p, tt)); });
  dust.forEach((q, i) => {                        // dirt thrown up along the slide
    const born = p.tSl + 0.2 + i * 0.03, a = t - born; q.visible = a > 0 && a < 0.9; if (!q.visible) return;
    const k = 1 - Math.exp(-a * 5);
    q.position.copy(p.touch).addScaledVector(p.d, along(p, born) - p.D - 0.55).addScaledVector(q.userData.dir, k * 0.55); q.position.y = 0.06 + k * 0.35 * q.userData.dir.y;
    q.scale.setScalar(0.25 + k * 0.75); q.material.opacity = 0.5 * (1 - a / 0.9);
  });
}

/* ---------------- the umpire's eyes and the replay ---------------- */
function spot(p) {
  const bag = BASE[p.base].bag, line = unit(p.th.at.clone().sub(bag)); let best = null;
  for (let r = 4.4; r <= 5.6; r += 0.4) for (let a = 0; a < 360; a += 5) {
    const w = V(Math.cos(a * Math.PI / 180), 0, Math.sin(a * Math.PI / 180)), c = bag.clone().addScaledVector(w, r);
    const ahead = w.dot(line), off = Math.sqrt(Math.max(0, 1 - ahead * ahead)) * r;
    if (ahead > 0 && off < 1.7) continue;                                               // out of the way of the throw
    if (w.dot(p.d) < 0 && Math.abs(w.dot(p.n)) * r < 2.2) continue;                      // and of the runner
    if (p.th.how === 'steal' && p.base === '2b' && c.distanceTo(SPOT.P) < 6) continue;
    if (p.type === 'force' && w.dot(p.reachDir) > 0.45) continue;                         // nor behind the stretching fielder; below, side on to the runner: watch the feet, listen for the glove; neither man's leg hides the other's foot
    const s = p.type === 'force' ? Math.abs(w.dot(p.d) - 0.12) + 0.8 * Math.max(0, w.dot(p.reachDir) + 0.5) + 0.3 * Math.max(0, -w.dot(p.reachDir) - 0.5) + (1 - p.view) * 0.2 * -ahead + r * 0.01 : w.dot(p.n) + 0.35 * Math.abs(w.dot(p.d)) + (1 - p.view) * 0.25 * -ahead + r * 0.01;
    if (!best || s < best.s) best = { s, c };
  }
  p.eye = best.c.setY(1.45); p.look0 = p.th.at.clone().setY(1.0); if (p.how === 'steal') p.look0 = HOME.clone().lerp(BASE[p.base].from, 0.25).setY(1.0);
  p.look1 = p.front.clone().addScaledVector(p.d, -0.25).setY(0.45);
}
function camera(p, t) {
  p.look1.y = cam.aspect > 1 ? 0.05 : 0.45;                        // a wide screen has the call panel over its lower part
  const u = ease((t + lerp(0.1, 0.7, p.view)) / 0.55); setFov(lerp(58, lerp(46, 36, p.view), u));
  const low = ease((t - p.tSl + 0.1) / 0.5);      // he drops to a knee-bend for the tag
  cam.position.copy(p.eye); cam.position.y -= 0.35 * low;
  // turn the head rather than slide the gaze through the ground
  const a = p.look0.clone().sub(cam.position).normalize(), b = p.look1.clone().sub(cam.position).normalize(); cam.lookAt(cam.position.clone().add(a.lerp(b, u)));
  cam.updateProjectionMatrix();
}
function replay(p) {
  setFov(cam.aspect > 1 ? 40 : 44);
  cam.position.copy(p.front).addScaledVector(p.n, -4).addScaledVector(p.d, 1.7).setY(1.2); cam.lookAt(p.front.clone().addScaledVector(p.d, -0.25).setY(cam.aspect > 1 ? 0.35 : 0.65)); cam.updateProjectionMatrix();
  camA.position.copy(p.keyPt).addScaledVector(p.n, -1.35).addScaledVector(p.d, p.type === 'force' ? 0.2 : -0.5); camA.position.y = p.keyPt.y + 0.5; camA.lookAt(p.keyPt); camA.updateProjectionMatrix();
  const foot = p.kind === 'pulled' ? p.anchor0 : p.touch;
  camB.position.copy(foot).addScaledVector(p.n, -1.15).addScaledVector(p.d, 0.55).setY(p.kind === 'miss' || p.kind === 'over' ? 1.35 : 0.42); camB.lookAt(BASE[p.base].bag.clone().setY(0.06)); camB.updateProjectionMatrix();
}
function words(p) {
  const ms = Math.round(Math.abs(p.delta) * 1000), who = p.base === 'home' ? '捕手' : `${BASE[p.base].name}守備員`, first = p.type === 'force' ? '球' : '觸殺';
  p.text = {
    diff: { normal: p.delta > 0 ? `${first}早 ${ms} 毫秒` : `腳早 ${ms} 毫秒`, drop: '球掉了', empty: '手套裡沒有球', over: '滑過頭被觸殺', miss: '沒踩到本壘板', block: '沒球先擋路線', pulled: '腳離壘' }[p.kind],
    why: { normal: p.type === 'force' ? '封殺：球先進手套，還是腳先碰到壘包' : '觸殺：手套先碰到人，還是腳先碰到壘包', drop: p.type === 'force' ? `${who}沒接穩，跑者安全` : '碰到人之後球掉了，不算觸殺', empty: '碰到跑者的手套裡沒有球，球在地上',
      over: '腳先到，但人滑過壘包，手套還在身上', miss: '跑者的腳從本壘板旁邊滑過，再被觸殺', block: '捕手沒拿到球就擋住跑壘路線（規則 6.01(i)）', pulled: `${who}接球前腳已離開壘包` }[p.kind],
    miss: { drop: '球掉了！', empty: '手套是空的！', over: '人已經離壘了！', miss: '沒踩到本壘！', block: '捕手擋路了！', pulled: '腳離壘了！' }[p.kind],
    hit: { drop: '看到掉球了！', empty: '看出手套是空的！', over: '看到他離壘了！', miss: '看到他沒踩到！', block: '看出違規擋路！', pulled: '眼尖！腳離壘' }[p.kind],
    insetA: p.type === 'force' ? '手套' : '觸殺', insetB: p.kind === 'pulled' ? '守備員的腳' : '跑者的腳',
  };
}
return { make, BASE, KINDS };
};
