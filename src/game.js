/* SAFE or OUT — 一壘審挑戰
 * An original first-base umpire reaction game. Uses three.js (MIT) via window.THREE.
 */
window.__startGame = () => {
'use strict';
const T = window.THREE;
const $ = id => document.getElementById(id);
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
let rng = Math.random;                             // the daily ten swap in a seeded generator while a play is made
const rand = (a, b) => a + rng() * (b - a);
const pick = a => a[Math.floor(rng() * a.length)];
const seeded = text => {                          // the same numbers for the same text, on every machine (FNV-1a into mulberry32)
  let a = 0x811c9dc5; for (const c of text) a = Math.imul(a ^ c.charCodeAt(0), 0x01000193);
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
};
const heading = d => Math.atan2(d.x, d.z);
const flat = v => { const r = v.clone(); r.y = 0; return r; };
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
const fmt = n => Math.round(n).toLocaleString('en-US');

/* ---------------- field geometry ---------------- */
const HOME = V(0, 0, 0), B1 = V(-19.4, 0, 19.4), B2 = V(0, 0, 38.8), B3 = V(19.4, 0, 19.4), MOUND = V(0, 0, 18.4);
const uH = HOME.clone().sub(B1).normalize();      // from 1B toward home
const u2 = B2.clone().sub(B1).normalize();        // from 1B toward 2B
const FOUL = u2.clone().negate();                 // foul side of the 1B line
const RUN = uH.clone().negate();                  // runner's direction
const BAG = B1.clone().addScaledVector(uH, 0.19).addScaledVector(u2, 0.19);
const BAG_H = 0.06;
const CONTACT = BAG.clone().addScaledVector(uH, 0.1).addScaledVector(FOUL, 0.15); // runner's toe: foul-side half of the bag

/* ---------------- renderer / scene ---------------- */
const canvas = $('gl');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;          // once per frame, see render(): the replay insets reuse the main view's shadows

const scene = new T.Scene();
const MODELS = window.__MODELS;
const park = window.__buildPark(T, renderer, scene, MODELS);

const cam = new T.PerspectiveCamera(50, 1, 0.05, 600);
const camA = new T.PerspectiveCamera(30, 4 / 3, 0.02, 300);
const camB = new T.PerspectiveCamera(30, 4 / 3, 0.02, 300);

/* ---------------- players: everything comes from team.glb and team/*.webp (tools/build_team.py) ----------------
 * The poses are written for a simple rig (pelvis/torso/head/shoulder/elbow/hip/knee), the motion-capture clips too. Each frame the
 * rig's world rotations are copied onto the Rocketbox skeleton, after first lining up the limbs' rest directions.
 * Bodies: Microsoft Rocketbox (MIT). Helmet: "Baseball Helmet" by Microsoft (Sketchfab), CC BY 4.0.
 * Glove: "Baseball Glove" by Lead Black Tech (Sketchfab), CC BY 4.0. */
const RBT = MODELS.team; RBT.updateMatrixWorld(true);
const mat = (c, r = 0.8) => new T.MeshStandardMaterial({ color: c, roughness: r });
const REST = {}; for (const [k, v] of Object.entries(RBT.userData.rest)) REST[k] = V(...v);
const BONE_PARENT = { pelvis: null, torso: 'pelvis', head: 'torso',
  sh_L: 'torso', el_L: 'sh_L', hand_L: 'el_L', sh_R: 'torso', el_R: 'sh_R', hand_R: 'el_R',
  hip_L: 'pelvis', kn_L: 'hip_L', toe_L: 'kn_L', hip_R: 'pelvis', kn_R: 'hip_R', toe_R: 'kn_R' };
const L1 = REST.hip_L.y - REST.kn_L.y, L2 = REST.kn_L.y, HIP_Y = REST.hip_L.y - REST.pelvis.y;
const PROP = {}; for (const n of ['bat', 'ball', 'seam', 'glove', 'capA', 'capB', 'rb_helmet']) { PROP[n] = RBT.getObjectByName(n); if (n !== 'rb_helmet') PROP[n].removeFromParent(); }
const TEX = {};
const tex = (n, srgb = true) => {
  if (!TEX[n]) { const t = TEX[n] = new T.Texture(MODELS.team_tex[n]); t.flipY = false; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; }
  return TEX[n];
};
const CLOTH = (() => {                        // a fine knit, multiplied in close up; it fades out by itself with distance
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 2.5;
  for (let y = -8; y < 72; y += 8) for (let x = 0; x < 64; x += 8) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 4, y + 5); g.lineTo(x + 8, y); g.stroke(); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t;
})();
const kitMat = (map, normal, k = 0.8) => {
  const m = new T.MeshStandardMaterial({ map: tex(map), normalMap: tex(normal, false), roughness: 0.86, side: T.DoubleSide }); m.normalScale.set(k, k);
  m.onBeforeCompile = sh => {
    sh.uniforms.knit = { value: CLOTH };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D knit;')
      // skin is smoother than cloth and glows a little warmer
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat skin = smoothstep(0.12, 0.3, (diffuseColor.r - diffuseColor.b) / (diffuseColor.r + 0.02)) * step(diffuseColor.b, diffuseColor.g) * smoothstep(0.02, 0.06, diffuseColor.r);\ndiffuseColor.rgb *= mix(texture2D(knit, vMapUv * 58.0).rgb, vec3(1.06, 0.97, 0.93), skin);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.52, skin);');
  };
  return m;
};
const MATS = {};
const matOf = (n, make) => MATS[n] || (MATS[n] = make());
const headMat = v => matOf('head' + v, () => { const m = new T.MeshStandardMaterial({ map: tex('head' + v), normalMap: tex(`head${v}_n`, false), roughness: 0.55 }); m.normalScale.set(0.9, 0.9); return m; });
function makePlayer(o) {
  const root = new T.Group();
  const bone = {};
  for (const [name, parent] of Object.entries(BONE_PARENT)) {
    const b = new T.Bone(); b.name = name;
    b.position.copy(REST[name]).sub(parent ? REST[parent] : V(0, 0, 0));
    (parent ? bone[parent] : root).add(b); bone[name] = b;
  }
  root.updateMatrixWorld(true);
  scene.add(root);
  const p = { root, pelvis: bone.pelvis, torso: bone.torso, head: bone.head, bone,
    sh: { L: bone.sh_L, R: bone.sh_R }, el: { L: bone.el_L, R: bone.el_R }, hand: { L: bone.hand_L, R: bone.hand_R },
    hip: { L: bone.hip_L, R: bone.hip_R }, kn: { L: bone.kn_L, R: bone.kn_R }, tip: { L: bone.toe_L, R: bone.toe_R } };
  dressRb(p, o);
  return p;
}

const RB_MAP = [ // rig bone, Rocketbox bone, limb child pair (for rest alignment)
  // the trunk's bend is shared out over the three spine joints, the head's turn over neck and head; the collar bones are kept on the chest
  ['pelvis', 'Bip01_Pelvis'], ['torso', 'Bip01_Spine', 0, 0, { from: 'pelvis', f: 0.3 }], ['torso', 'Bip01_Spine1', 0, 0, { from: 'pelvis', f: 0.65 }], ['torso', 'Bip01_Spine2'],
  ['head', 'Bip01_Neck', 0, 0, { from: 'torso', f: 0.45 }], ['head', 'Bip01_Head'], ['torso', 'Bip01_L_Clavicle', 0, 0, { arm: 'L' }], ['torso', 'Bip01_R_Clavicle', 0, 0, { arm: 'R' }],
  ['sh_L', 'Bip01_L_UpperArm', 'el_L', 'Bip01_L_Forearm'], ['el_L', 'Bip01_L_Forearm', 'hand_L', 'Bip01_L_Hand'], ['hand_L', 'Bip01_L_Hand', 'el_L'],
  ['sh_R', 'Bip01_R_UpperArm', 'el_R', 'Bip01_R_Forearm'], ['el_R', 'Bip01_R_Forearm', 'hand_R', 'Bip01_R_Hand'], ['hand_R', 'Bip01_R_Hand', 'el_R'],
  ['hip_L', 'Bip01_L_Thigh', 'kn_L', 'Bip01_L_Calf'], ['kn_L', 'Bip01_L_Calf', 'toe_L', 'Bip01_L_Toe0'], ['toe_L', 'Bip01_L_Foot', 'kn_L'],
  ['hip_R', 'Bip01_R_Thigh', 'kn_R', 'Bip01_R_Calf'], ['kn_R', 'Bip01_R_Calf', 'toe_R', 'Bip01_R_Toe0'], ['toe_R', 'Bip01_R_Foot', 'kn_R'],
];
const rbBones = {}; RBT.traverse(o => { if (o.isBone) rbBones[o.name] = o; });
const wq = o => o.getWorldQuaternion(new T.Quaternion()), wp = o => o.getWorldPosition(new T.Vector3());
// game faces +z with the player's left at +x; check the template the same way and mirror the mapping if needed
if (wp(rbBones.Bip01_L_Thigh).x * REST.hip_L.x < 0) for (const m of RB_MAP) for (let i = 0; i < 4; i++) if (m[i] && (i || !m[4])) m[i] = m[i].replace(/_L(_|$)/, '_#$1').replace(/_R(_|$)/, '_L$1').replace(/_#/, '_R');
const RB_SCALE = REST.hip_L.y / wp(rbBones.Bip01_L_Thigh).y; // same hip height (both stand with soles at y=0)
// the rig's shin runs knee -> toe tip, so the Rocketbox shin is lined up knee -> toe as well
const RB_C = {}, RB_REST = {};
for (const [ob, rbn, oc, rc] of RB_MAP) {
  RB_REST[rbn] = wq(rbBones[rbn]);
  const C = new T.Quaternion();
  if (oc && rc) C.setFromUnitVectors(wp(rbBones[rc]).sub(wp(rbBones[rbn])).normalize(), REST[oc].clone().sub(REST[ob]).normalize());
  RB_C[rbn] = C;
}
for (const [ob, rbn, oc, rc] of RB_MAP) if (oc && !rc) RB_C[rbn] = RB_C[RB_MAP.find(m => m[0] === oc)[1]]; // hands/feet follow their limb
// shoe contact points measured once on the template in its bind pose, stored in foot-bone space
const RB_SHOE = (() => {
  let lower; RBT.traverse(o => { if (o.isMesh && o.material.name === 'rb_lower') lower = o; });
  const pos = lower.geometry.attributes.position, v = new T.Vector3(), out = {};
  const side = n => RB_MAP.find(m => m[0] === 'toe_' + n)[1].includes('_L_') ? 'L' : 'R';
  for (const n of ['L', 'R']) {
    const foot = rbBones[RB_MAP.find(m => m[0] === 'toe_' + n)[1]], toe = rbBones[foot.name.replace('Foot', 'Toe0')] || foot;
    const fx = wp(foot).x, pts = [];
    for (let i = 0; i < pos.count; i++) { lower.getVertexPosition(i, v).applyMatrix4(lower.matrixWorld); if (Math.sign(v.x) === Math.sign(fx) && v.y < wp(foot).y + 0.05) pts.push(v.clone()); }
    const sole = Math.min(...pts.map(q => q.y)), low = pts.filter(q => q.y < sole + 0.05);
    const f = low.reduce((a, q) => q.z > a.z ? q : a), h = low.reduce((a, q) => q.z < a.z ? q : a);
    out[n] = { toeBone: toe.name, toe: toe.worldToLocal(new T.Vector3(f.x, sole, f.z - 0.015)), heelBone: foot.name, heel: foot.worldToLocal(new T.Vector3(h.x, sole, h.z + 0.015)) };
  }
  return out;
})();
function cloneRb() {
  const c = RBT.clone(true), bones = {};
  c.traverse(n => { if (n.isBone) bones[n.name] = n; });
  c.traverse(n => { if (n.isSkinnedMesh) { const sk = n.skeleton; n.skeleton = new T.Skeleton(sk.bones.map(b => bones[b.name]), sk.boneInverses); n.bindMatrix.copy(n.bindMatrix); } });
  return { scene: c, bones };
}
// scratch objects for the per-frame code below: nothing in there allocates
const _q = new T.Quaternion(), _q2 = new T.Quaternion(), _rootQ = new T.Quaternion(), _rootInv = new T.Quaternion(), _dq = new T.Quaternion();
const _sq = new T.Quaternion(), _ca = new T.Vector3(), _cu = new T.Vector3(), _cf = new T.Vector3(), _cc = new T.Vector3(), _lk = new T.Vector3(), _le = new T.Euler(0, 0, 0, 'YXZ');
const _v = new T.Vector3(), _hip = new T.Vector3(), _w = new T.Vector3(), _dp = new T.Vector3(), _ds = new T.Vector3(), _inv = new T.Matrix4();
// read a world transform whose matrixWorld is already up to date (wq/wp walk and rebuild the whole parent chain)
const posOf = (o, v) => v.setFromMatrixPosition(o.matrixWorld);
const quatOf = (o, q) => { o.matrixWorld.decompose(_dp, q, _ds); return q; };
// per player: for each mapped bone, the unmapped bones between it and the previous mapped one (they never rotate,
// but their world matrices must be refreshed, top down, before the mapped bone is turned)
function rbSteps(p, rb) {
  const mapped = new Set(RB_MAP.map(m => rb.bones[m[1]]));
  return RB_MAP.map(([ob, rbn]) => {
    const chain = [];
    for (let o = rb.bones[rbn].parent; o !== rb.scene && !mapped.has(o); o = o.parent) chain.unshift(o);
    const o = RB_MAP.find(m => m[1] === rbn)[4] || {};
    return { src: p.bone[ob], b: rb.bones[rbn], C: RB_C[rbn], R: RB_REST[rbn], chain, pelvis: rbn === 'Bip01_Pelvis', from: o.from && p.bone[o.from], f: o.f,
      arm: o.arm && [p.bone['sh_' + o.arm], p.bone['el_' + o.arm], rb.bones[rbn].children.find(c => c.name.includes('UpperArm'))] };
  });
}
// the head turns to a point (the ball, mostly), as far as a neck goes; p.look = [point, weight], used up by the next sync
function lookAt(p) {
  const [at, w] = p.look; p.look = null; if (w <= 0) return;
  const d = _lk.copy(at).sub(posOf(p.head, _v)).applyQuaternion(quatOf(p.torso, _sq).invert()).normalize();
  _le.set(clamp(-Math.asin(clamp(d.y, -1, 1)), -0.7, 0.6), clamp(Math.atan2(d.x, d.z), -1.2, 1.2), 0);
  p.head.quaternion.slerp(_q.setFromEuler(_le), w); p.head.updateMatrixWorld(true);
}
function syncRb(p) {
  const rb = p.rb; if (!rb) return;
  p.root.updateWorldMatrix(true, false); p.pelvis.updateMatrixWorld(true);   // the rig
  rb.scene.updateWorldMatrix(false, false);
  const rootQ = quatOf(p.root, _rootQ), rootInv = _rootInv.copy(rootQ).invert();
  if (p.look) lookAt(p);
  for (const { src, b, C, R, chain, pelvis, from, f, arm } of rb.steps) {
    for (const o of chain) o.updateWorldMatrix(false, false);
    quatOf(src, _q2); if (from) _q2.copy(quatOf(from, _sq).slerp(_q2, f));
    const target = _q.copy(rootInv).multiply(_q2)                          // rig bone, in root space
      .multiply(C).multiply(R);                                           // aligned Rocketbox bone, root space
    b.quaternion.copy(quatOf(b.parent, _dq).invert().multiply(_q2.copy(rootQ).multiply(target)));
    if (pelvis) {                                                        // hips follow the rig's hips
      posOf(p.bone.hip_L, _hip).add(posOf(p.bone.hip_R, _v)).multiplyScalar(0.5);
      b.position.copy(_hip.applyMatrix4(_inv.copy(b.parent.matrixWorld).invert()));
    }
    b.updateWorldMatrix(false, false);
    if (arm) {                                                           // the shoulder rides up and forward with a raised or reaching arm
      const a = posOf(arm[1], _ca).sub(posOf(arm[0], _v)).normalize(), tq = quatOf(src, _sq), up = _cu.set(0, 1, 0).applyQuaternion(tq), fw = _cf.set(0, 0, 1).applyQuaternion(tq);
      const c = _cc.copy(arm[2].position).transformDirection(b.matrixWorld), lift = clamp(a.dot(up) + 0.35, 0, 1.2) * 0.42, out = clamp(a.dot(fw), -0.4, 1) * 0.3;
      turnBone(b, c, _v.copy(c).addScaledVector(up, lift).addScaledVector(fw, out));
    }
  }
  for (const h of rb.hands) {                                            // fingers: open, loose or a fist, joint by joint
    const g = p.grip[h.side], bend = lerp(0.1, 1.45, g), th = lerp(0.1, 0.55, g);
    for (const j of h.joints) j.b.quaternion.copy(j.rest).multiply(_q.setFromAxisAngle(j.axis, j.thumb ? th : bend * j.k));
  }
  // keep the shoes on the ground: the lowest shoe point sits where the rig's lowest sole is
  const pel = rb.bones.Bip01_Pelvis;
  if (p.rbSole) {
    p.rbLeg.L.foot.updateMatrixWorld(true); p.rbLeg.R.foot.updateMatrixWorld(true);   // toes and sole points
    _inv.copy(p.root.matrixWorld).invert();
    let rbLow = Infinity;
    for (const o of p.rbSole) rbLow = Math.min(rbLow, posOf(o, _v).applyMatrix4(_inv).y);
    const rigLow = Math.min(posOf(p.bone.toe_L, _v).applyMatrix4(_inv).y, posOf(p.bone.toe_R, _v).applyMatrix4(_inv).y) - REST.toe_L.y;
    posOf(pel, _w).add(_v.set(0, rigLow - rbLow, 0).applyQuaternion(rootQ));
    pel.position.copy(_w.applyMatrix4(_inv.copy(pel.parent.matrixWorld).invert()));
  }
  pel.updateMatrixWorld(true);
  if (p.rbLeg) { footOnFloor(p.rbLeg.L); footOnFloor(p.rbLeg.R); }
}
// the bag is a solid 6 cm block: a shoe that comes down over it rests on its top instead of sinking in,
// and a toe never digs into the dirt
let floorBag = { at: BAG, half: 0.2, h: BAG_H };                // the bag this play is about (all of them lie square to the same lines)
const setFloor = (at, half, h) => { floorBag = { at, half: half + 0.01, h }; };
const bagIn = v => { const d = _v.copy(v).sub(floorBag.at); return clamp((floorBag.half - Math.max(Math.abs(d.dot(uH)), Math.abs(d.dot(u2)))) / 0.03, 0, 1); };
// floor under a sole point: the bag's top over the bag (eased in over its edge), the dirt elsewhere
const floorAt = P => (floorBag.h + 0.004) * bagIn(P);
const _from = new T.Vector3(), _to = new T.Vector3(), _tq = new T.Quaternion();
function turnBone(b, from, to) {               // rotate bone b about its own joint so world direction `from` becomes `to`
  const w = _dq.setFromUnitVectors(_from.copy(from).normalize(), _to.copy(to).normalize()).multiply(quatOf(b, _tq));
  b.quaternion.copy(quatOf(b.parent, _tq).invert().multiply(w)); b.updateMatrixWorld(true);
}
const _T0 = new T.Vector3(), _H0 = new T.Vector3(), _fv = new T.Vector3(), _Hp = new T.Vector3(), _K = new T.Vector3(), _A = new T.Vector3(), _A1 = new T.Vector3(),
  _d = new T.Vector3(), _e = new T.Vector3(), _K1 = new T.Vector3(), _footQ = new T.Quaternion();
const freeFeet = f => { if (f.rbLeg) { f.rbLeg.L.plant = false; f.rbLeg.L.rest = f.rbLeg.R.rest = 0; } };
function footOnFloor(g) {                       // the leg's world matrices are up to date here, and turnBone keeps them so
  const T0 = posOf(g.toe, _T0), H0 = posOf(g.heel, _H0);
  // a toe pointed down through the floor tips up about the ankle until it rests on it (never higher than flat);
  // a heel lifting off (push-off) is left alone
  const v = _fv.copy(T0).sub(H0), rise = floorAt(T0) - Math.max(H0.y, floorAt(H0)), L = v.length();
  if (g.plant || (T0.y < floorAt(T0) && v.y < rise)) {   // a planted foot lies flat
    const y1 = clamp(rise, -L * 0.99, L * 0.99), k = Math.sqrt(L * L - y1 * y1) / (Math.hypot(v.x, v.z) || 1e-6);
    turnBone(g.foot, v, _A.set(v.x * k, y1, v.z * k));
    posOf(g.toe, T0); posOf(g.heel, H0);
  }
  let dy = Math.max(floorAt(T0) - T0.y, floorAt(H0) - H0.y);
  if (g.rest > 0) dy = Math.max(dy, (g.restY - H0.y) * g.rest);      // a sliding heel comes down to a given height, toes up
  else if (dy <= 0 && !(g.plant && dy > -0.2)) return;               // a planted foot is also let down onto the floor
  const footQ = quatOf(g.foot, _footQ);
  // two-bone IK: raise the ankle by dy, the knee stays in the leg's own bending plane
  const Hp = posOf(g.thigh, _Hp), K = posOf(g.calf, _K), A = posOf(g.foot, _A), A1 = _A1.copy(A); A1.y += dy;
  const a = K.distanceTo(Hp), b = A.distanceTo(K), d = _d.copy(A1).sub(Hp), c = Math.min(d.length(), a + b - 1e-4);
  d.normalize();
  const e = _e.copy(K).sub(Hp); e.addScaledVector(d, -e.dot(d));
  if (e.lengthSq() < 1e-8) e.set(0, 0, 1).applyQuaternion(quatOf(g.thigh, _q)).addScaledVector(d, -d.z);
  e.normalize();
  const ct = clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), K1 = _K1.copy(Hp).addScaledVector(d, a * ct).addScaledVector(e, a * Math.sqrt(1 - ct * ct));
  turnBone(g.thigh, K.sub(Hp), K1.sub(Hp));
  const knee = posOf(g.calf, _K);
  turnBone(g.calf, posOf(g.foot, _A).sub(knee), A1.sub(knee));
  g.foot.quaternion.copy(quatOf(g.foot.parent, _q).invert().multiply(footQ)); g.foot.updateMatrixWorld(true);
}
function dressRb(p, o) {
  const rb = cloneRb(); p.rb = rb; rb.steps = rbSteps(p, rb);
  rb.scene.scale.setScalar(RB_SCALE); p.root.add(rb.scene);
  const kit = o.kit || 'home', v = o.variant || 'A', B = rb.bones;
  for (const n of [`rb_upper${v === 'A' ? 'B' : 'A'}`]) rb.scene.getObjectByName(n).removeFromParent();
  const helmet = rb.scene.getObjectByName('rb_helmet');
  if (!o.helmet) helmet.removeFromParent();
  rb.scene.traverse(n => {
    if (!n.isMesh) return;
    n.castShadow = true; n.receiveShadow = true; n.frustumCulled = false;
    const mn = n.material.name;
    if (mn === 'rb_lower') n.material = matOf('lower_' + kit, () => kitMat('lower_' + kit, 'lower_n', 1.1));
    else if (mn === 'band') n.material = matOf('band_' + kit, () => new T.MeshStandardMaterial({ map: tex('lower_' + kit), roughness: 0.86, side: T.DoubleSide }));
    else if (mn.startsWith('rb_upper')) n.material = matOf(`upper${v}_${kit}`, () => kitMat(`upper${v}_${kit}`, `upper${v}_n`, 1.0));
    else if (mn.startsWith('rb_head')) n.material = headMat(v);
    else n.material = matOf('helmet', () => new T.MeshPhysicalMaterial({ color: 0x101c42, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 }));
  });
  const add = (parent, src, m) => { const c = src.clone(); c.traverse(n => { if (n.isMesh) { n.material = m; n.castShadow = n.receiveShadow = true; } }); parent.add(c); return c; };
  const H = B.Bip01_Head, HL = B[RB_MAP.find(m => m[0] === 'hand_L')[1]], HR = B[RB_MAP.find(m => m[0] === 'hand_R')[1]];
  rb.scene.updateMatrixWorld(true);
  // cap: modelled round this very head in the bind pose, which is the pose the clone is in now
  if (o.cap) {
    const c = add(rb.scene, PROP['cap' + v], matOf('cap' + o.cap, () => new T.MeshStandardMaterial({ color: o.cap, map: tex('cap'), roughness: 0.88, side: T.DoubleSide })));
    c.updateMatrixWorld(true); H.attach(c);
  }
  // fingers: a loose fist, a tight one round the bat. Turned about the axis that closes them toward the palm, joint by joint
  const side = HL.name.includes('_L_') ? 'L' : 'R';
  const curl = (hand, s, bend, thumb) => {
    const at = k => B[`Bip01_${s}_Finger${k}`], fd = wp(at(2)).sub(wp(hand)).normalize(), across = wp(at(1)).sub(wp(at(4))).normalize();
    const palm = new T.Vector3().crossVectors(fd, across); if (palm.dot(wp(at(0)).sub(wp(hand))) < 0) palm.negate();
    const axis = new T.Vector3().crossVectors(fd, palm).normalize();
    for (const [n, b] of Object.entries(B)) {
      if (!n.startsWith(`Bip01_${s}_Finger`)) continue;
      const q = new T.Quaternion().setFromAxisAngle(axis, (n.includes('Finger0') ? thumb : bend) * Math.PI / 180).multiply(wq(b));
      b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true);
    }
  };
  // a hand with nothing in it moves every frame (p.grip: 0 open, 1 a fist); each joint turns about its own closing axis
  rb.hands = []; p.grip = { L: 0.4, R: 0.4 };
  const live = (hand, s, rig) => {
    const at = k => B[`Bip01_${s}_Finger${k}`], fd = wp(at(2)).sub(wp(hand)).normalize(), across = wp(at(1)).sub(wp(at(4))).normalize();
    const palm = new T.Vector3().crossVectors(fd, across); if (palm.dot(wp(at(0)).sub(wp(hand))) < 0) palm.negate();
    const axis = new T.Vector3().crossVectors(fd, palm).normalize(), joints = [];
    for (const [n, b] of Object.entries(B)) if (n.startsWith(`Bip01_${s}_Finger`) && !n.includes('Nub'))
      joints.push({ b, rest: b.quaternion.clone(), axis: axis.clone().applyQuaternion(wq(b).invert()), thumb: n.includes('Finger0'), k: 1 + 0.08 * (+n[n.indexOf('Finger') + 6] - 2) });
    rb.hands.push({ side: rig, joints });
  };
  const other = side === 'L' ? 'R' : 'L';
  if (o.bat || o.glove) curl(HL, side, o.bat ? 72 : 12, o.bat ? 28 : 12); else live(HL, side, 'L');
  if (o.bat) curl(HR, other, 72, 28); else live(HR, other, 'R');
  // glove: fingers along wrist -> middle knuckle, thumb side along little -> index knuckle. The scan is a closed shell, so the hand shrinks to fit inside
  const knuckle = k => wp(B[`Bip01_${side}_Finger${k}`]), hp = wp(HL);
  const fd = knuckle(2).sub(hp).normalize(), td = knuckle(1).sub(knuckle(4)); td.addScaledVector(fd, -td.dot(fd)).normalize();
  const gy = fd.clone().negate(), gx = new T.Vector3().crossVectors(gy, td), gq = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(gx, gy, td));
  const gp = hp.clone().add(V(0.02, 0.02, 0).applyQuaternion(gq));
  if (o.glove) HL.scale.setScalar(0.4);
  HL.updateMatrixWorld(true);
  const pocket = new T.Object3D(); pocket.position.copy(V(...RBT.userData.pocket)).applyQuaternion(gq).add(gp); scene.add(pocket); pocket.updateMatrixWorld(true); HL.attach(pocket); p.glove = pocket;
  if (o.glove) {
    const g = add(scene, PROP.glove, matOf('glove', () => new T.MeshStandardMaterial({ map: tex('glove'), normalMap: tex('glove_n', false), roughness: 0.62 })));
    g.position.copy(gp); g.quaternion.copy(gq); g.updateMatrixWorld(true); HL.attach(g);
  }
  // both skeletons standing still, then the props go onto the Rocketbox bones
  reset(p); p.root.updateMatrixWorld(true); syncRb(p);
  p.bat = null;
  if (o.bat) { p.bat = new T.Group(); add(p.bat, PROP.bat, matOf('bat', () => new T.MeshPhysicalMaterial({ color: 0xc99a5c, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.25 }))); p.root.add(p.bat); }
  // ball / foot anchors used by the play logic now sit on the visible body
  const anchor = (bone, from) => { const a = new T.Object3D(); a.position.copy(bone.worldToLocal(wp(from))); bone.add(a); return a; };
  p.hand = { L: HL, R: anchor(HR, p.bone.hand_R) };
  // foot contact anchors: front-bottom (toe) and back-bottom (heel) of each visible shoe, fixed on the foot bones
  const anchorAt = (name, off) => { const a = new T.Object3D(); a.position.copy(off); rb.bones[name].add(a); return a; };
  p.tip = { L: anchorAt(RB_SHOE.L.toeBone, RB_SHOE.L.toe), R: anchorAt(RB_SHOE.R.toeBone, RB_SHOE.R.toe) };
  const heelAnchor = s => anchorAt(RB_SHOE[s].heelBone, RB_SHOE[s].heel);
  p.rbSole = [p.tip.L, p.tip.R, heelAnchor('L'), heelAnchor('R')];
  const leg = (n, i) => ({ thigh: rb.bones[RB_MAP.find(m => m[0] === 'hip_' + n)[1]], calf: rb.bones[RB_MAP.find(m => m[0] === 'kn_' + n)[1]],
    foot: rb.bones[RB_MAP.find(m => m[0] === 'toe_' + n)[1]], toe: p.tip[n], heel: p.rbSole[i] });
  p.rbLeg = { L: leg('L', 2), R: leg('R', 3) };
  syncRb(p);
}
function reset(p) {
  for (const k of ['L', 'R']) {
    const s = k === 'L' ? 1 : -1;
    p.sh[k].rotation.set(0, 0, s * 0.1); p.el[k].rotation.set(0, 0, 0);
    p.hip[k].rotation.set(0, 0, 0); p.kn[k].rotation.set(0, 0, 0);
  }
  p.torso.rotation.set(0, 0, 0); p.head.rotation.set(0, 0, 0); p.pelvis.rotation.set(0, 0, 0);
  for (const n of ['hand_L', 'hand_R', 'toe_L', 'toe_R']) p.bone[n].quaternion.identity();
  if (p.grip) p.grip.L = p.grip.R = 0.4;
}
function ground(p) {
  const d = k => -HIP_Y + L1 * Math.cos(p.hip[k].rotation.x) + L2 * Math.cos(p.hip[k].rotation.x + p.kn[k].rotation.x);
  p.pelvis.position.y = Math.max(d('L'), d('R'));   // every pose is followed by place(), which syncs the skeleton
}
const moundY = pos => park.moundHeight * ease((2.6 - Math.hypot(pos.x - MOUND.x, pos.z - MOUND.z)) / 1.8);
function place(p, pos, h) { p.root.position.set(pos.x, moundY(pos), pos.z); p.root.rotation.set(0, h, 0); syncRb(p); }

/* motion capture (assets/models/motions.json): clips baked onto the pose rig, one local rotation per joint and frame */
const CLIP = {};
for (const c of MODELS.motions.clips) {
  const b = atob(c.rot), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  CLIP[c.name] = { ...c, rot: Float32Array.from(new Int16Array(u.buffer), v => v / 32767), length: (c.frames - 1) / c.fps };
}
const _m0 = new T.Quaternion(), _m1 = new T.Quaternion();
/** blend a clip over the pose set last; time in seconds */
function motion(p, name, time, w = 1) {
  if (w <= 0) return;
  const c = CLIP[name], n = c.frames - 1, x = c.loop ? ((time * c.fps) % n + n) % n : clamp(time * c.fps, 0, n), a = Math.min(Math.floor(x), n - 1), k = x - a;
  MODELS.motions.joints.forEach((j, i) => {
    const b = p.bone[j];
    b.quaternion.slerp(_m0.fromArray(c.rot, (a * 15 + i) * 4).slerp(_m1.fromArray(c.rot, ((a + 1) * 15 + i) * 4), k), w);
  });
  p.pelvis.position.y = lerp(p.pelvis.position.y, lerp(c.hip[a], c.hip[a + 1], k) * (L1 + L2) - HIP_Y, w);
}

/* poses */
function poseReady(p, depth = 1) {
  reset(p);
  for (const k of ['L', 'R']) { p.hip[k].rotation.x = -0.4 * depth; p.kn[k].rotation.x = 0.8 * depth; p.sh[k].rotation.x = -0.5; p.el[k].rotation.x = -0.7; }
  p.hip.L.rotation.z = 0.15; p.hip.R.rotation.z = -0.15;
  p.torso.rotation.x = 0.5 * depth; p.head.rotation.x = -0.4 * depth;
  ground(p);
}
function poseCrouch(p) {
  reset(p);
  for (const k of ['L', 'R']) { p.hip[k].rotation.x = -1.4; p.kn[k].rotation.x = 2.4; }
  p.hip.L.rotation.z = 0.35; p.hip.R.rotation.z = -0.35;
  p.torso.rotation.x = 0.25; p.sh.L.rotation.x = -1.2; p.el.L.rotation.x = -0.6; p.sh.R.rotation.x = -0.3;
  ground(p);
}
function poseField(p) {
  reset(p);
  for (const k of ['L', 'R']) { p.hip[k].rotation.x = -0.8; p.kn[k].rotation.x = 1.4; }
  p.hip.L.rotation.z = 0.3; p.hip.R.rotation.z = -0.3;
  p.torso.rotation.x = 1.0; p.head.rotation.x = -0.7;
  p.sh.L.rotation.x = -0.9; p.el.L.rotation.x = -0.2; p.sh.R.rotation.x = -0.8; p.el.R.rotation.x = -0.4;
  ground(p);
}
// phi: stride phase, 2 pi a full cycle, a multiple of 2 pi when the left foot lands
function poseRun(p, phi, amt = 1) { poseStand(p); p.grip.L = p.grip.R = lerp(0.4, 0.85, amt); motion(p, 'run', CLIP.run.key + phi / (2 * Math.PI) * CLIP.run.length, amt); }
function poseStand(p) { reset(p); p.sh.L.rotation.x = p.sh.R.rotation.x = -0.1; ground(p); }
// overhand throw, u in [0,1], release at u=0.8
function poseThrow(p, u) {
  reset(p);
  let a;
  if (u < 0.6) a = lerp(0.3, 2.3, ease(u / 0.6));
  else if (u < 0.8) a = lerp(2.3, 4.1, (u - 0.6) / 0.2);
  else a = lerp(4.1, 5.5, ease((u - 0.8) / 0.2));
  p.sh.R.rotation.x = a; p.sh.R.rotation.z = -0.35;
  p.el.R.rotation.x = u < 0.75 ? -1.3 : lerp(-1.3, -0.15, ease((u - 0.75) / 0.1));
  p.sh.L.rotation.x = u < 0.75 ? -1.5 : lerp(-1.5, -0.2, ease((u - 0.75) / 0.25));
  p.el.L.rotation.x = -0.6;
  p.torso.rotation.y = lerp(0.7, -0.6, ease((u - 0.45) / 0.45));
  p.torso.rotation.x = lerp(0.1, 0.6, ease((u - 0.6) / 0.4));
  const st = ease(u / 0.65);
  p.hip.L.rotation.x = -0.75 * st; p.kn.L.rotation.x = 0.2 + 0.5 * st;
  p.hip.R.rotation.x = 0.45 * st; p.kn.R.rotation.x = 0.3;
  ground(p);
}
/* The first baseman's catches, keyed by hand in seconds from the catch. A row is a body at one instant; between rows every joint follows
 * a smooth curve of its own, so the feet lead, the hips follow and the glove arrives last. What a row leaves out stays as in the row above.
 * hL kL hR kR: thigh and knee, left and right. tx ty: trunk forward and turned (minus = glove shoulder first). hd: head.
 * sL oL eL, sR oR eR: arm forward (minus), out to the side, elbow. wide: feet apart. pl: 1 while the left foot is planted. */
const JOINTS = ['hL', 'kL', 'hR', 'kR', 'tx', 'ty', 'hd', 'sL', 'oL', 'eL', 'sR', 'oR', 'eR', 'wide', 'pl'];
const SET = { hL: -0.45, kL: 0.8, hR: -0.35, kR: 0.7, tx: 0.35, ty: 0, hd: -0.25, sL: -1.45, oL: 0.15, eL: -0.5, sR: -0.9, oR: -0.15, eR: -1.1, wide: 0.08, pl: 1 };
const track = (rows, more = []) => {
  const names = [...JOINTS, ...more];
  let last = {}; const keys = rows.map(([t, k]) => [t, last = { ...last, ...k }]), at = keys.map(k => k[0]);
  const val = names.map(j => keys.map(k => k[1][j]));
  const slope = val.map(v => v.map((_, i) => {           // no overshoot: flat at every turning point
    if (!i || i === v.length - 1) return 0;
    const a = (v[i] - v[i - 1]) / (at[i] - at[i - 1]), b = (v[i + 1] - v[i]) / (at[i + 1] - at[i]); return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }));
  return t => {
    let i = 0; while (i < at.length - 2 && t > at[i + 1]) i++;
    const h = at[i + 1] - at[i], u = clamp((t - at[i]) / h, 0, 1), u2 = u * u, u3 = u2 * u, out = {};
    names.forEach((j, n) => { const v = val[n], m = slope[n]; out[j] = (2 * u3 - 3 * u2 + 1) * v[i] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * v[i + 1] + (u3 - u2) * h * m[i + 1]; });
    return out;
  };
};
const JUMP = 0.3, TAG_DT = 0.24;                 // jump: off the ground this long either side of the catch; tag: from the catch to the tag
const F1 = {
  stretch: track([
    [-1.0, SET],
    [-0.45, { hL: -0.6, kL: 1.05, hR: -0.45, kR: 0.95, tx: 0.42, sL: -1.25, eL: -0.8 }],                                                     // sinks into his legs
    [-0.26, { hL: -1.15, kL: 1.2, hR: 0.1, kR: 0.45, tx: 0.34, ty: -0.1, sL: -1.3, eL: -0.75, sR: -0.4, eR: -0.9, pl: 0 }],                 // strides at the ball
    [-0.09, { hL: -1.17, kL: 0.72, hR: 0.62, kR: 0.2, tx: 0.4, ty: -0.28, hd: -0.35, sL: -1.65, oL: 0.3, eL: -0.45, sR: 0.2, oR: -0.35, eR: -0.7, pl: 1 }],
    [0, { hL: -1.2, kL: 0.68, hR: 0.83, kR: 0.12, tx: 0.52, ty: -0.48, hd: -0.42, sL: -1.98, oL: 0.48, eL: -0.08, sR: 0.6, oR: -0.5, eR: -0.5 }],
    [0.13, { kL: 0.74, tx: 0.5, sL: -1.72, eL: -0.6 }],                                                                                    // the glove gives with the ball
    [0.55, { hL: -1.0, kL: 0.75, hR: 0.65, kR: 0.18, tx: 0.32, ty: -0.25, hd: -0.2, sL: -1.55, oL: 0.3, eL: -0.9, sR: 0.1, oR: -0.3, eR: -0.7 }],
    [1.1, { hL: -0.75, kL: 0.65, hR: 0.45, kR: 0.2, tx: 0.2, ty: -0.1, sL: -1.3, eL: -1.1 }]]),
  low: track([
    [-1.0, SET],
    [-0.45, { hL: -0.75, kL: 1.3, hR: -0.6, kR: 1.2, tx: 0.55, sL: -1.1, eL: -0.6 }],
    [-0.26, { hL: -1.25, kL: 1.3, hR: 0.1, kR: 0.6, tx: 0.6, ty: -0.1, hd: -0.4, sL: -1.1, eL: -0.6, sR: -0.3, eR: -0.8, pl: 0 }],
    [-0.09, { hL: -1.3, kL: 0.85, hR: 0.72, kR: 0.22, tx: 0.8, ty: -0.25, sL: -1.3, oL: 0.25, eL: -0.35, sR: 0.3, oR: -0.4, eR: -0.6, pl: 1 }],
    [0, { hL: -1.35, kL: 0.8, hR: 0.93, kR: 0.14, tx: 0.95, ty: -0.42, hd: -0.55, sL: -1.62, oL: 0.42, eL: -0.08, sR: 0.65, oR: -0.55 }],
    [0.13, { sL: -1.5, eL: -0.5 }],
    [0.6, { hL: -1.05, kL: 0.8, hR: 0.65, kR: 0.18, tx: 0.45, ty: -0.25, hd: -0.25, sL: -1.5, oL: 0.3, eL: -0.9, sR: 0.1, oR: -0.3, eR: -0.7 }],
    [1.1, { hL: -0.75, kL: 0.65, hR: 0.45, kR: 0.2, tx: 0.2, ty: -0.1, sL: -1.3, eL: -1.1 }]]),
  jump: track([
    [-1.1, SET],
    [-0.52, { hL: -0.95, kL: 1.55, hR: -0.9, kR: 1.5, tx: 0.62, hd: -0.6, sL: 0.2, eL: -0.5, sR: 0.45, oR: -0.25, eR: -0.5 }],               // loads up, arms back
    [-JUMP, { hL: -0.02, kL: 0.06, hR: 0.05, kR: 0.06, tx: 0.04, hd: -0.35, sL: -2.0, oL: 0.15, eL: -0.6, sR: -1.3, eR: -0.7, pl: 0 }],      // leaves the ground at full length
    [0, { hL: -0.55, kL: 0.95, hR: 0.22, kR: 0.7, tx: -0.1, ty: -0.28, hd: -0.45, sL: -2.95, oL: 0.12, eL: -0.05, sR: -0.5, oR: -0.75, eR: -0.75 }],
    [0.2, { hL: -0.3, kL: 0.4, hR: -0.12, kR: 0.28, tx: 0.08, ty: -0.12, hd: -0.2, sL: -2.3, eL: -0.7, sR: -0.55, oR: -0.6 }],
    [JUMP, { hL: -0.3, kL: 0.42, hR: -0.2, kR: 0.36, tx: 0.16, sL: -1.95, eL: -0.9, pl: 1 }],
    [JUMP + 0.17, { hL: -0.85, kL: 1.4, hR: -0.75, kR: 1.3, tx: 0.52, ty: 0, hd: -0.3, sL: -1.35, eL: -1.1, sR: -0.6, oR: -0.4 }],          // takes the landing in his knees
    [JUMP + 0.7, { hL: -0.35, kL: 0.6, hR: -0.3, kR: 0.55, tx: 0.25, sL: -1.2, eL: -1.2, sR: -0.7, oR: -0.2, eR: -0.9 }]]),
  tag: track([
    [-1.0, SET],
    [-0.45, { hL: -0.55, kL: 1.0, hR: -0.45, kR: 0.9, sL: -1.3, eL: -0.7 }],
    [-0.24, { hL: -0.85, kL: 1.05, hR: 0.05, kR: 0.4, tx: 0.3, ty: -0.15, sR: -0.5, pl: 0 }],
    [0, { hL: -0.75, kL: 0.5, hR: 0.42, kR: 0.18, tx: 0.28, ty: -0.38, hd: -0.25, sL: -1.9, oL: 0.35, eL: -0.12, sR: 0.1, oR: -0.35, eR: -0.7, wide: 0.12, pl: 1 }],
    [0.11, { hL: -0.8, kL: 1.25, hR: -0.1, kR: 0.65, tx: 0.42, ty: -0.2, sL: -1.5, oL: 0.25, eL: -0.85, sR: -0.5, eR: -1.0, pl: 0 }],       // brings it in as he spins
    [TAG_DT, { hL: -0.8, kL: 1.08, hR: -0.6, kR: 0.98, tx: 0.62, ty: -0.3, hd: -0.3, sL: -1.42, oL: 0.22, eL: -0.1, sR: -0.75, oR: -0.3, eR: -1.0, wide: 0.24, pl: 1 }],
    [TAG_DT + 0.16, { tx: 0.58, ty: -0.05, sL: -1.3, oL: 0.35, eL: -0.35 }],                                                                // the glove rides back with the runner
    [TAG_DT + 0.6, { hL: -0.45, kL: 0.7, hR: -0.35, kR: 0.65, tx: 0.22, ty: 0, hd: -0.1, sL: -1.9, oL: 0.25, eL: -1.0, sR: -0.4, eR: -0.8 }]]),
};
// k: a row of joints; mir swaps left and right
function poseKeys(p, k, mir = false) {
  const L = mir ? 'R' : 'L', R = mir ? 'L' : 'R', m = mir ? -1 : 1;
  reset(p);
  p.hip[L].rotation.set(k.hL, 0, m * k.wide); p.hip[R].rotation.set(k.hR, 0, -m * k.wide); p.kn[L].rotation.x = k.kL; p.kn[R].rotation.x = k.kR;
  p.torso.rotation.set(k.tx, m * k.ty, 0); p.head.rotation.set(k.hd, -m * k.ty * 0.8, 0);
  p.sh[L].rotation.set(k.sL, 0, m * k.oL); p.el[L].rotation.x = k.eL; p.sh[R].rotation.set(k.sR, 0, m * k.oR); p.el[R].rotation.x = k.eR;
  if (p.rbLeg) p.rbLeg.L.plant = k.pl > 0.9;
}
function poseF1(p, clip, t) { poseKeys(p, F1[clip](t)); ground(p); }
// batter: his stance, then the swing; u = seconds after contact. The bat lies in both hands, the thumbs (a hand joint's +z) up the handle
function poseSwing(p, u) { poseStand(p); motion(p, 'batIdle', u); motion(p, 'hit', CLIP.hit.key + u, ease((u + CLIP.hit.key) / 0.3)); }
const _bd = new T.Vector3(), _bu = new T.Vector3(), _bx = new T.Vector3(), UP = V(0, 1, 0);
function gripBat(p) {
  const l = p.bone.hand_L, r = p.bone.hand_R;
  _bd.set(0, 0, 1).applyQuaternion(quatOf(l, _q)); _bu.set(0, 1, 0).applyQuaternion(_q);
  _bd.add(_bx.set(0, 0, 1).applyQuaternion(quatOf(r, _q))).normalize(); _bu.add(_bx.set(0, 1, 0).applyQuaternion(_q));
  const at = posOf(p.rb.bones[RB_MAP[5][1]], _v).add(posOf(p.rb.bones[RB_MAP[8][1]], _w)).multiplyScalar(0.5).addScaledVector(_bd, -0.1).addScaledVector(_bu, -0.04);
  _q.setFromUnitVectors(UP, _bd);
  p.bat.position.copy(p.root.worldToLocal(at)); p.bat.quaternion.copy(quatOf(p.root, _q2).invert().multiply(_q));
}
const wpos = o => { o.updateWorldMatrix(true, false); return new T.Vector3().setFromMatrixPosition(o.matrixWorld); };

const HOMETEAM = { cap: 0xb0262e, glove: true };
const fig = {
  F1B: makePlayer({ ...HOMETEAM, variant: 'A' }),
  SS: makePlayer({ ...HOMETEAM, variant: 'B' }),
  '3B': makePlayer({ ...HOMETEAM, variant: 'A' }),
  '2B': makePlayer({ ...HOMETEAM, variant: 'B' }),
  P: makePlayer({ ...HOMETEAM, variant: 'B' }),
  C: makePlayer({ ...HOMETEAM, variant: 'A', cap: 0x2a2d35 }),
  U: makePlayer({ kit: 'ump', variant: 'A', cap: 0x23262d }),
  R: makePlayer({ kit: 'away', variant: 'B', helmet: true, bat: true }),
  LF: makePlayer({ ...HOMETEAM, variant: 'B' }), CF: makePlayer({ ...HOMETEAM, variant: 'A' }), RF: makePlayer({ ...HOMETEAM, variant: 'B' }),
};
/* catcher's chest protector and shin guards: his own jersey and trousers once more, pushed out into padding and cut to shape in the shader, so
 * they bend with him. Shapes are measured on the body as modelled (metres, facing +z): `inside` is the distance in from the edge */
{
  const SHAPE = {
    rb_upper: `float inside(vec3 p) { float w = mix(0.15, 0.2, smoothstep(1.0, 1.2, p.y)) - 0.05 * smoothstep(1.36, 1.5, p.y); return min(min(w - abs(p.x), p.z + 0.02), min(p.y - 0.99 - 0.6 * p.x * p.x, 1.485 - 0.07 * (1.0 - smoothstep(0.05, 0.1, abs(p.x))) - p.y)); }
      float thick(vec3 p) { return 0.024; } float seam(vec3 p) { float a = abs(fract((p.y + 0.35 * abs(p.x)) / 0.075) - 0.5) * 0.075; return min(a, abs(abs(p.x) - 0.075) + 0.02 * step(1.36, p.y)); }`,
    rb_lower: `float inside(vec3 p) { return min(min(p.z + 0.012, p.y - 0.1), min(0.6 - p.y, 0.4 - abs(p.x))); }
      float thick(vec3 p) { return 0.022 + 0.016 * smoothstep(0.09, 0.02, abs(p.y - 0.5)); } float seam(vec3 p) { return p.y > 0.41 ? min(abs(p.y - 0.42), abs(p.y - 0.57)) : abs(fract(p.y / 0.1) - 0.5) * 0.1; }`,
  };
  const pads = [];
  fig.C.rb.scene.traverse(o => { if (o.isSkinnedMesh && o.name.endsWith('_1')) pads.push(o); });
  for (const o of pads) {
    const part = o.name.startsWith('rb_upper') ? 'rb_upper' : 'rb_lower', m = new T.MeshStandardMaterial({ color: 0x1a2336, roughness: 0.5, side: T.DoubleSide });
    m.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vBody;\n${SHAPE[part]}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position; transformed += normal * (0.002 + thick(position) * smoothstep(0.0, 0.03, inside(position)));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBody;\n${SHAPE[part]}`)
        .replace('#include <map_fragment>', 'float edge = inside(vBody); if (edge < 0.0) discard;\ndiffuseColor.rgb *= mix(0.35, 1.0, smoothstep(0.001, 0.009, seam(vBody))); diffuseColor.rgb = mix(vec3(0.42, 0.03, 0.045), diffuseColor.rgb, smoothstep(0.007, 0.009, edge));');
    };
    m.customProgramCacheKey = () => 'pad-' + part;
    const pad = o.clone(); pad.name = 'pad'; pad.material = m; pad.skeleton = o.skeleton; pad.castShadow = false; pad.receiveShadow = true; pad.frustumCulled = false; o.parent.add(pad);
  }
}
const SPOT = { SS: V(9, 0, 32), '3B': V(18, 0, 24.5), '2B': V(-10.5, 0, 35), P: V(0, 0, 18.4) };

/* ball, trail, dust */
const ballMat = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666, roughness: 0.4 });
const ball = new T.Group(); scene.add(ball);
for (const n of ['ball', 'seam']) { const m = new T.Mesh(PROP[n].geometry, n === 'ball' ? ballMat : mat(0xc4232b, 0.6)); m.castShadow = true; ball.add(m); }
const ghosts = [];
for (let i = 0; i < 7; i++) {
  const g = new T.Mesh(new T.SphereGeometry(0.04, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 * (1 - i / 7), depthWrite: false }));
  scene.add(g); ghosts.push(g);
}
const dust = [];
{
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(200,150,110,0.9)'); gr.addColorStop(1, 'rgba(200,150,110,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tx = new T.CanvasTexture(c);
  for (let i = 0; i < 10; i++) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tx, transparent: true, depthWrite: false }));
    s.userData.dir = V(rand(-1, 1), rand(0.3, 1), rand(-1, 1)).normalize(); s.visible = false; scene.add(s); dust.push(s);
  }
}

/* ---------------- play model ---------------- */
let play = null;
const THROWERS = {
  SS: { start: SPOT.SS, field: V(7.8, 0, 30.2), v: [33, 37], label: '游擊手' },
  '3B': { start: SPOT['3B'], field: V(16.2, 0, 21.8), v: [34, 38], label: '三壘手' },
  '2B': { start: SPOT['2B'], field: V(-9.2, 0, 31.8), v: [23, 27], label: '二壘手' },
  P: { start: SPOT.P, field: V(-3.2, 0, 7.8), v: [22, 26], label: '投手' },
};

// runner's stride phase when his left foot lands on the bag: the foot is under him and flat, not a heel strike in the air
const PHI_C = 2 * Math.PI;
const TAG_MIN = 0.04;
const rot = (v, a) => V(v.x * Math.cos(a) + v.z * Math.sin(a), 0, -v.x * Math.sin(a) + v.z * Math.cos(a));
// Under about 25 ms nobody can tell which came first, so no play is ever closer than that. The later balls are hard because of
// where the umpire stands and because more of them are trick plays.
const MIN_GAP = 0.025;
const TRICKS = [['drop', 2], ['jump', 3], ['tag', 4], ['pulled', 4]];   // and the first ball each can turn up on
const gap = diff => rand(lerp(0.07, MIN_GAP, diff), lerp(0.2, 0.08, diff));
function makePlay(i, pulledLeft, force, side) {      // force: the kind of play; side: 1 the ball first, -1 the foot first
  const diff = i / 9;
  setFloor(BAG, 0.19, BAG_H); parked = false; for (const f of Object.values(fig)) { f.root.visible = true; freeFeet(f); }
  let mag = gap(diff), sign = rng() < 0.5 ? 1 : -1;
  // situations: a clean catch, the foot pulled off the bag, a dropped ball, a leap for a high throw, a swipe tag
  const may = TRICKS.filter(([k, from]) => i >= from && (k !== 'pulled' || pulledLeft));
  let kind = may.length && rng() < lerp(0.3, 0.65, (i - 2) / 7) ? pick(may)[0] : 'normal';
  if (force) kind = force;
  if (side) sign = side;
  const pulled = kind === 'pulled';
  if (pulled) { sign = 1; mag = rand(0.05, 0.13); }
  if (kind === 'tag') mag = Math.max(mag, TAG_MIN);   // a tag and a foot landing together cannot be seen: keep them apart
  // the pitcher fielding a bunt in front of the umpire is the easy read, so it comes up less often
  const who = pick(['SS', 'SS', 'SS', '3B', '3B', '2B', '2B', 'P']);
  const th = THROWERS[who];
  const p = {
    idx: i, diff, kind, who, th, pulled, low: kind === 'normal' && rng() < 0.3,
    delta: sign * mag,
    v: rand(7.6, 8.4), ta: 0.9,
    throwV: rand(th.v[0], th.v[1]) * (kind === 'jump' ? 0.92 : 1),
    view: clamp((i - 1) / 6, 0, 1),          // 0: the umpire sees the throw coming; 1: square to it, eyes on the bag
  };
  p.call = pulled || kind === 'drop' ? 'SAFE' : p.delta > 0 ? 'OUT' : 'SAFE';
  p.dirT = flat(th.field.clone().sub(BAG)).normalize();
  // the first baseman stretches into fair territory, never down the runner's lane
  while (p.dirT.dot(u2) < 0.68) p.dirT.addScaledVector(u2, 0.05).normalize();
  p.hT = heading(p.dirT);
  p.anchor0 = BAG.clone().addScaledVector(p.dirT, 0.08).addScaledVector(u2, 0.15);
  p.anchor1 = BAG.clone().addScaledVector(p.dirT, 0.62).addScaledVector(V(-p.dirT.z, 0, p.dirT.x), 0.1);
  p.f1Start = B1.clone().addScaledVector(u2, 4).addScaledVector(uH, -1.5);
  // runner: where must the root be so that the left toe lands on CONTACT at tR?
  // he touches the bag with his left foot, so his body stays on the foul side, away from the first baseman
  const R = fig.R; poseRun(R, PHI_C); place(R, V(0, 0, 0), heading(RUN)); lean(R, p, 1);
  const toe = wpos(R.tip.L);
  p.rootTR = CONTACT.clone().sub(flat(toe));
  const P0 = V(-0.95, 0, 0.15);
  p.D = p.rootTR.clone().sub(P0).dot(RUN);
  p.S = p.rootTR.clone().addScaledVector(RUN, -p.D);
  p.rStop = p.v / 5.5;
  const F = fig.F1B;
  if (kind === 'tag') {
    // the throw pulls him up the line; he catches it off the bag and sweeps the glove onto the runner's hip
    const sTag = p.delta > 0 ? p.D - p.v * p.delta : p.D + Math.min(-p.delta, p.rStop) * (p.v - 2.75 * Math.min(-p.delta, p.rStop));
    p.contact = p.S.clone().addScaledVector(RUN, sTag).addScaledVector(u2, 0.22);
    tagSpot(p, F);
    poseF1(F, 'tag', -2); place(F, V(0, 0, 0), p.hCatch);
    p.f1Ready = p.tagToe.clone().sub(flat(wpos(F.tip.R))); p.hReady = p.hCatch;
  } else {
    p.clip = kind === 'jump' ? 'jump' : p.low ? 'low' : 'stretch';
    poseF1(F, p.clip, -2); place(F, V(0, 0, 0), p.hT);
    p.f1Ready = p.anchor0.clone().sub(flat(wpos(F.tip.R))); p.hReady = p.hT;
  }
  // timeline (t=0 is the throw release); tK is the moment that decides the play
  const retime = () => {
    p.tK = p.tB + (kind === 'tag' ? TAG_DT : kind === 'jump' ? JUMP : 0);
    p.tR = p.tK + p.delta; p.tP = p.tB - 0.17;
    p.tFreeze = Math.max(p.tK, p.tR, kind === 'drop' ? p.tB + 0.45 : -9) + 0.32;
    p.tS = p.tR - (p.D / p.v + p.ta / 2);
    p.tHit = p.tS - 0.25; p.tPitch = p.tHit - 0.42; p.tStart = p.tPitch - 1.2;
  };
  p.tRel = 0; p.tField = -0.52;
  poseF1(F, p.clip || 'tag', 0); place(F, V(0, 0, 0), p.hT);
  const roughGlove = wpos(F.glove);
  p.tB = th.field.clone().setY(1.7).distanceTo(BAG.clone().add(roughGlove).setY(roughGlove.y)) / p.throwV;
  retime();
  play = p;
  // derived positions (pose the world at key times)
  p.release = null; p.target = null; p.fieldPt = null; p.pitchPt = null;
  update(p.tPitch); p.pitchPt = wpos(fig.P.hand.R);
  update(p.tField); p.fieldPt = wpos(fig[who].glove);
  update(p.tRel); p.release = wpos(fig[who].hand.R);
  for (let k = 0; k < 2; k++) {            // the catch pose depends on tB and tB on the catch point: settle it
    update(p.tB); p.target = wpos(F.glove);
    p.tB = p.release.distanceTo(p.target) / p.throwV;
    retime();
  }
  update(p.tB); p.target = wpos(F.glove);
  // where a dropped ball squirts out of the glove
  p.dropV = flat(p.target.clone().sub(p.release)).normalize().multiplyScalar(2.0).addScaledVector(FOUL, rand(-0.8, 0.8));
  p.keyPt = kind === 'jump' ? p.anchor0.clone().setY(0.15) : kind === 'tag' ? p.contact.clone().setY(0.7) : p.target.clone();
  umpireSpots(p);
  p.ready = true;
  return p;
}
// he comes off the bag to tag: both feet stay well clear of it, and he stands on the fair side of the runner
function tagSpot(p, F) {
  const h0 = heading(FOUL.clone().addScaledVector(uH, 0.3)), fairSide = r => r.clone().sub(p.contact).dot(u2);
  const offBag = root => Math.min(...['L', 'R'].map(k => {
    const d = flat(wpos(F.tip[k])).add(root).sub(BAG); return Math.hypot(Math.max(0, Math.abs(d.dot(uH)) - 0.19), Math.max(0, Math.abs(d.dot(u2)) - 0.19));
  }));
  const tagFrom = h => { poseF1(F, 'tag', TAG_DT); place(F, V(0, 0, 0), h); return p.contact.clone().sub(flat(wpos(F.glove))); };
  let best = null;
  for (let a = 0; a <= 180; a += 5) for (const s of a ? [-1, 1] : [1]) {
    const h = h0 + s * a * Math.PI / 180, root = tagFrom(h), clear = offBag(root);
    if (fairSide(root) < 0.1) continue;
    if (!best || clear > best.clear) best = { clear, h, root };
    if (a > 150 || fairSide(root) < 0.15 || clear <= 0.25) continue;
    const hc = heading(flat(p.th.field.clone().sub(root)));
    const toe = flat(wpos(F.tip.R)).add(root);                  // he spins on this foot, so the catch is made from the same spot
    poseF1(F, 'tag', 0); place(F, V(0, 0, 0), hc);
    const from = toe.clone().sub(flat(wpos(F.tip.R)));
    if (offBag(from) > 0.2) { Object.assign(p, { hTag: h, tagRoot: root, tagToe: toe, hCatch: hc }); return; }
  }
  const root = best ? best.root : tagFrom(h0);
  if (best) tagFrom(best.h);
  Object.assign(p, { hTag: best ? best.h : h0, tagRoot: root, tagToe: flat(wpos(F.tip.R)).add(root), hCatch: heading(flat(p.th.field.clone().sub(root))) });
}
// first-base umpire: starts in foul ground behind the bag, then on the ground ball runs into the infield to
// set up for the throw. Easy plays: angled so the throw comes toward him. Hard plays: square to the throw,
// eyes on the bag, so he never sees the fielder catch or throw; he has to read the glove and hear the pop.
function umpireSpots(p) {
  const d = flat(BAG.clone().sub(p.th.field)).normalize();          // the throw's direction
  const side = c => c.clone().sub(B1).dot(u2);                        // > 0: fair territory, off the runner's lane
  // the umpire always works from the outside of the throw: the side of the throw line away from the
  // infield (toward right field), never between the fielder and home where the ball has to come through
  let out = V(-d.z, 0, d.x);
  if (out.dot(B1.clone().addScaledVector(RUN, 10).addScaledVector(u2, 4).sub(BAG)) < 0) out.negate();
  const ok = c => side(c) >= 1.8 && c.clone().sub(BAG).dot(out) >= 2.0;
  const ballPt = p.release.clone().lerp(p.target, 1 - 0.2 / p.tB);
  let hardB = null, easyB = null;
  for (let r = 5.5; r <= 7.5; r += 0.5) for (let a = 0; a < 360; a += 4) {
    const w = V(Math.cos(a * Math.PI / 180), 0, Math.sin(a * Math.PI / 180));
    const c = BAG.clone().addScaledVector(w, r);
    if (!ok(c)) continue;
    // hard: as close to 90 degrees to the throw as the rules above allow, about 6.5 m from the bag
    const h = Math.abs(w.dot(d)) + Math.abs(r - 6.5) * 0.02;
    if (!hardB || h < hardB.s) hardB = { s: h, c };
    // easy: where the bag and the ball's last 0.2 s of flight sit closest together in view
    const e1 = flat(BAG).sub(c).normalize(), e2 = flat(ballPt).sub(c).normalize();
    const sp = Math.acos(clamp(e1.dot(e2), -1, 1));
    if (!easyB || sp < easyB.s) easyB = { s: sp, c };
  }
  const hardPos = hardB ? hardB.c : BAG.clone().addScaledVector(out, 6.5);
  const easyPos = easyB ? easyB.c : hardPos.clone();
  p.u0 = B1.clone().addScaledVector(RUN, 6).addScaledVector(FOUL, 1.4);
  p.u1 = easyPos.lerp(hardPos, p.view);
  p.uLookF = p.th.field.clone().setY(0.5);
  const hard = BAG.clone().addScaledVector(u2, 0.25).setY(p.kind === 'jump' ? 0.95 : 0.55);
  // aim between the bag and the incoming ball (angular midpoint), a little above the ground
  const eye = easyPos.clone().setY(1.4);
  const e = BAG.clone().setY(0.3).sub(eye).normalize().add(ballPt.clone().sub(eye).normalize()).normalize();
  const easy = eye.clone().addScaledVector(e, 5.5);
  p.uLook = easy.lerp(hard, p.view);
  p.uFov = lerp(70, 42, p.view);
}

// crossing the bag the runner leans into foul territory, clear of the first baseman
const LEAN_AXIS = new T.Vector3().crossVectors(V(0, 1, 0), FOUL);
function lean(R, p, k) {
  if (k <= 0) return;
  R.root.quaternion.premultiply(_q.setFromAxisAngle(LEAN_AXIS, (p.kind === 'jump' ? 15 : 4) * k * Math.PI / 180)); syncRb(R);
}
function runnerDist(p, t) {
  const tau = t - p.tS;
  if (tau <= 0) return 0;
  if (tau < p.ta) return p.v / (2 * p.ta) * tau * tau;
  const s = p.v * (tau - p.ta / 2);
  if (t <= p.tR) return s;
  const r = Math.min(t - p.tR, p.rStop);
  return p.D + p.v * r - 0.5 * 5.5 * r * r;
}

/* ---------------- world update (deterministic in t) ---------------- */
// catcher, plate umpire and outfielders hold one pose through a play here: set it once instead of every frame
let parked = false;
function parkExtras() {
  poseCrouch(fig.C); place(fig.C, V(0, 0, -1.0), 0);
  poseReady(fig.U, 0.7); place(fig.U, V(0.3, 0, -1.9), 0);
  for (const [k, pos] of [['LF', V(27, 0, 68)], ['CF', V(0, 0, 80)], ['RF', V(-27, 0, 68)]]) {
    poseReady(fig[k], 0.6); place(fig[k], pos, Math.PI);
    fig[k].root.traverse(o => { o.castShadow = false; });   // beyond the shadow map anyway
  }
}
function update(t) {
  const p = play; if (!p) return;
  if (p.update) return p.update(t);
  const th = p.th;
  if (!parked) { parked = true; parkExtras(); }
  for (const k of ['SS', '3B', '2B', 'P']) {
    const f = fig[k];
    if (k === 'P' && t < p.tHit + 0.1) {
      poseStand(f); motion(f, 'pitch', CLIP.pitch.key + t - p.tPitch);
      place(f, SPOT.P, Math.PI);
      if (k !== p.who) continue;
      continue;
    }
    if (k !== p.who) { poseReady(f, 0.8); place(f, SPOT[k], heading(HOME.clone().sub(SPOT[k]))); continue; }
    // the thrower
    const a = k === 'P' ? SPOT.P : th.start, b = th.field;
    const t0 = p.tHit + 0.15, t1 = p.tField - 0.05;
    const toBag = heading(flat(BAG.clone().sub(b)));
    if (t < t0) { poseReady(f); place(f, a, heading(HOME.clone().sub(a))); }
    else if (t < t1) {
      const u = (t - t0) / (t1 - t0), pos = a.clone().lerp(b, ease(u)), d = a.distanceTo(b);
      if (d > 1) { poseRun(f, (d * ease(u)) / 1.6 * Math.PI, clamp(d / 3, 0.4, 1)); place(f, pos, heading(b.clone().sub(a))); }
      else { poseReady(f); place(f, pos, heading(HOME.clone().sub(a))); }
    } else if (t < p.tRel - 0.48) {
      poseField(f);
      const hh = heading(HOME.clone().sub(b));
      const u = ease((t - (p.tField + 0.05)) / 0.25);
      place(f, b, lerp(hh, hh + angDiff(hh, toBag), u));
    } else {
      poseThrow(f, clamp((t - (p.tRel - 0.48)) / 0.6, 0, 1));
      motion(f, 'throw', CLIP.throw.key + (t - p.tRel) * 1.15, ease((t - (p.tRel - 0.48)) / 0.2));
      place(f, b, toBag);
    }
  }
  // first baseman
  {
    const F = fig.F1B;
    const tg = p.tHit + 0.2, tg1 = p.tHit + 1.4;
    if (t < tg) { poseReady(F, 0.8); place(F, p.f1Start, heading(HOME.clone().sub(p.f1Start))); }
    else if (t < tg1) {
      const u = (t - tg) / (tg1 - tg), d = p.f1Start.distanceTo(p.f1Ready);
      poseRun(F, d * ease(u) / 1.4 * Math.PI, 0.8);
      place(F, p.f1Start.clone().lerp(p.f1Ready, ease(u)), lerp(heading(p.f1Ready.clone().sub(p.f1Start)), p.hReady, ease((u - 0.6) / 0.4)));
    } else {
      const s = t - p.tB, tag = p.kind === 'tag', air = p.kind === 'jump' && Math.abs(s) < JUMP;
      poseF1(F, p.clip || 'tag', s);
      if (p.kind === 'drop' && s > 0) {             // the ball is loose: he looks down for it
        const k = ease((s - 0.08) / 0.3);
        F.head.rotation.x += 0.6 * k; F.torso.rotation.x += 0.3 * k; F.sh.L.rotation.x += 0.5 * k;
      }
      place(F, V(0, 0, 0), tag ? p.hCatch + angDiff(p.hCatch, p.hTag) * ease(s / TAG_DT) : p.hT);
      // one foot stays where it is: on the bag, or for a tag on the dirt beside it
      const anchor = tag ? p.tagToe : p.pulled ? p.anchor0.clone().lerp(p.anchor1, ease((t - p.tP) / 0.1)) : p.kind === 'jump' ? p.anchor0.clone().addScaledVector(u2, 0.13) : p.anchor0;
      const hip = F.pelvis.position.y, toe = flat(wpos(F.tip.R));
      F.root.position.copy(anchor).sub(toe);
      if (air) {                                    // his hips fly the arc, the legs tuck up under them
        poseF1(F, 'jump', -JUMP); const h0 = F.pelvis.position.y; poseF1(F, 'jump', JUMP); const h1 = F.pelvis.position.y;
        poseF1(F, 'jump', s); F.root.position.y = Math.max(0, lerp(h0, h1, (s + JUMP) / (2 * JUMP)) + G / 2 * (JUMP * JUMP - s * s) - hip);
      }
      if (p.pulled && t > p.tP && t < p.tP + 0.12) F.root.position.y = Math.sin((t - p.tP) / 0.12 * Math.PI) * 0.06;
      syncRb(F);
    }
  }
  // runner (batter)
  {
    const R = fig.R;
    if (t < p.tS) {
      poseSwing(R, t - p.tHit);
      R.bat.visible = true;
      place(R, p.S, 0); gripBat(R);
    } else {
      R.bat.visible = false;
      const s = runnerDist(p, t);
      const phi = PHI_C + (s - p.D) / 2.1 * Math.PI;
      const amt = t > p.tR + p.rStop ? 0.15 : t > p.tR ? lerp(1, 0.35, (t - p.tR) / p.rStop) : clamp((t - p.tS) / 0.3 + 0.4, 0, 1);
      poseRun(R, phi, amt);
      if (t > p.tR + 0.4) R.head.quaternion.multiply(_q.setFromAxisAngle(UP, -0.6 * ease((t - p.tR - 0.4) / 0.4))); // looks at the umpire
      place(R, p.S.clone().addScaledVector(RUN, s), heading(RUN) * ease((t - p.tS) / 0.25));
      lean(R, p, ease((t - p.tR + 0.35) / 0.3) * (1 - ease((t - p.tR - 0.15) / 0.5)));
    }
  }
  if (!p.ready) return;
  // ball
  let bp = null, flying = false;
  const P = fig.P, TH = fig[p.who], F = fig.F1B;
  if (t < p.tPitch) bp = wpos(P.hand.R);
  else if (t < p.tHit) { bp = p.pitchPt.clone().lerp(HIT_PT, (t - p.tPitch) / (p.tHit - p.tPitch)); bp.y += G / 2 * (t - p.tPitch) * (p.tHit - t); }
  else if (t < p.tField) bp = grounder(p, t);
  else if (t < p.tRel - 0.35) bp = wpos(TH.glove);
  else if (t < p.tRel) bp = wpos(TH.hand.R);
  else if (t < p.tB) { bp = ballFlight(p, t); flying = true; }
  else if (p.kind === 'drop') bp = dropBall(p, t);
  else bp = wpos(F.glove);
  if (bp) ball.position.copy(bp);
  ghosts.forEach((g, i) => {
    const tt = t - (i + 1) * 0.014;
    g.visible = flying && tt > p.tRel && p.view < 0.5;
    if (g.visible) g.position.copy(ballFlight(p, tt));
  });
  // dust puff at the runner's step on the bag
  dust.forEach((d, i) => {
    const a = t - p.tR;
    d.visible = a > 0 && a < 0.7;
    if (!d.visible) return;
    const k = ease(a / 0.7);
    d.position.copy(CONTACT).addScaledVector(d.userData.dir, 0.15 + k * 0.5); d.position.y = 0.05 + k * 0.25 * d.userData.dir.y;
    d.scale.setScalar(0.15 + k * 0.4); d.material.opacity = 0.7 * (1 - k);
  });
}
const HIT_PT = V(-0.1, 0.85, 0.35), G = 9.8, BALL_R = 0.037;
// off the bat down into the turf, hops that lose height at every bounce, a roll, then up into the glove
function grounder(p, t) {
  const T1 = p.tField - p.tHit, tau = t - p.tHit, u = clamp(tau / T1, 0, 1), bunt = p.who === 'P';
  const pos = HIT_PT.clone().lerp(p.fieldPt, 1 - Math.pow(1 - u, 1.25));          // it slows down on the grass
  const v = bunt ? 3 : 2, e = bunt ? 0.35 : 0.5, y0 = HIT_PT.y, t1 = (-v + Math.sqrt(v * v + 2 * G * (y0 - BALL_R))) / G;
  let y = BALL_R;
  if (tau < t1) y = y0 - v * tau - G / 2 * tau * tau;
  else {
    let vi = v + G * t1, s = tau - t1;
    for (let k = 0; k < 8; k++) { vi *= e; const d = 2 * vi / G; if (s < d) { y = BALL_R + vi * s - G / 2 * s * s; break; } s -= d; }
  }
  pos.y = lerp(y, p.fieldPt.y, ease((tau - (T1 - 0.16)) / 0.16));
  return pos;
}
function dropBall(p, t) {
  // the ball hits the pocket, pops out and bounces away
  const tau = t - p.tB, R0 = 0.037;
  const pos = p.target.clone().addScaledVector(p.dropV, (1 - Math.exp(-2.2 * tau)) / 2.2);
  const vy = 1.4, y0 = p.target.y, g = 9.8;
  const t1 = (vy + Math.sqrt(vy * vy + 2 * g * (y0 - R0))) / g;   // first bounce
  if (tau < t1) pos.y = y0 + vy * tau - g / 2 * tau * tau;
  else { const b = tau - t1; pos.y = R0 + Math.max(0, 1.6 * b - g / 2 * b * b); }
  return pos;
}
function ballFlight(p, t) {
  const u = clamp((t - p.tRel) / (p.tB - p.tRel), 0, 1);
  const tau = clamp(t - p.tRel, 0, p.tB - p.tRel), v = p.release.clone().lerp(p.target, u);
  v.y += G / 2 * tau * (p.tB - p.tRel - tau);                                    // the arc gravity gives a throw of this flight time
  return v;
}
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

/* ---------------- cameras ---------------- */
function liveCam(t) {
  const p = play;
  if (p && p.camera) return p.camera(t);
  if (!p || !p.u0) return;
  // position: set in foul ground, then a run into the infield once the ball is hit
  const r0 = p.tHit + 0.15, r1 = p.tHit + 1.55;
  const u = ease((t - r0) / (r1 - r0));
  const pos = p.u0.clone().lerp(p.u1, u);
  const running = t > r0 && t < r1;
  const stride = (t - r0) * 2.6 * Math.PI;
  pos.y = lerp(1.38, 1.5, u) + (running ? 0.035 * Math.abs(Math.sin(stride)) : 0);
  if (running) pos.addScaledVector(V(-(p.u1.z - p.u0.z), 0, p.u1.x - p.u0.x).normalize(), 0.025 * Math.sin(stride / 2));
  // gaze: the batter, then the ball to the fielder, then the bag before the throw is made
  const home = HOME.clone().setY(0.9);
  let look;
  if (t < p.tHit) look = home;
  else if (t < p.tField) look = home.lerp(p.uLookF, ease((t - p.tHit) / (p.tField - p.tHit)));
  else look = p.uLookF.clone().lerp(p.uLook, ease((t - p.tField) / Math.max(0.2, p.tRel - 0.3 - p.tField)));
  if (cam.aspect < 1) look.lerp(BAG, 0.55 * ease((t - p.tField) / 0.6));        // a phone is narrow: keep bag and runner in the middle
  setFov(lerp(52, p.uFov, ease((t - p.tField) / 0.6)));
  cam.position.copy(pos);
  cam.lookAt(look);
  cam.updateProjectionMatrix();
}
function replayCams() {
  const p = play;
  if (p.replay) return p.replay();
  setFov(cam.aspect > 1 ? 44 : 42);
  cam.position.copy(BAG).addScaledVector(FOUL, 4.6).addScaledVector(uH, 1.6).setY(1.5);
  cam.lookAt(BAG.clone().addScaledVector(u2, 0.4).setY(cam.aspect > 1 ? 0.35 : 0.7));
  cam.updateProjectionMatrix();
  const side = V(-p.dirT.z, 0, p.dirT.x); if (side.dot(FOUL) > 0) side.negate();
  camA.position.copy(p.keyPt).addScaledVector(side, 1.5).addScaledVector(p.dirT, 0.5); camA.position.y += 0.55;
  camA.lookAt(p.keyPt); camA.updateProjectionMatrix();
  camB.position.copy(CONTACT).addScaledVector(FOUL, 1.1).addScaledVector(uH, 0.25).setY(0.3);
  camB.lookAt(BAG.clone().setY(0.06)); camB.updateProjectionMatrix();
}
// portrait phones: widen the view so the bag and the fielder both stay in frame
function setFov(fov) { cam.fov = cam.aspect >= 0.8 ? fov : Math.min(95, 2 / Math.PI * 180 * Math.atan(Math.tan(fov * Math.PI / 360) / Math.max(cam.aspect * 1.25, 0.6))); }
// title: a slow crane shot from behind the plate, the lit diamond and the skyline ahead; the subject sits beside the text
let titleTime = 0;
function titleCam(dt) {
  titleTime += dt;
  const a = Math.sin(titleTime * 0.09) * 0.5, wide = cam.aspect > 1;
  cam.fov = wide ? 46 : 62;
  cam.position.set(Math.sin(a) * 30, 7.5 + Math.sin(titleTime * 0.13) * 1.5, 22 - Math.cos(a) * 34);
  cam.lookAt(wide ? 7 * Math.cos(a) : 0, wide ? 4.5 : 0, 26 + (wide ? 7 * Math.sin(a) : 0)); cam.updateProjectionMatrix();
}

/* ---------------- the other bases (src/bases.js) ---------------- */
const bases = window.__buildBases({
  V, clamp, lerp, ease, rand, pick, chance: k => rng() < k, heading, flat, angDiff, fig, track, SET, F1, poseKeys, poseRun, poseReady, poseStand, poseField, poseThrow, poseCrouch, motion, clipOf: CLIP,
  place, syncRb, reset, ground, wpos, turnBone, ball, ghosts, dust, SPOT, HOME, B1, B2, B3, G, BALL_R, HIT_PT, cam, camA, camB, setFov, setFloor, grounder, gap,
  armOf: p => ({ upper: p.rb.bones[RB_MAP[3][1]], fore: p.rb.bones[RB_MAP[4][1]] }), leg: (p, s) => p.rbLeg[s], freeFeet: f => freeFeet(f), heel: (p, s) => p.rbSole[s === 'L' ? 2 : 3],
  show: p => { play = p; if (!parked) { parked = true; parkExtras(); } fig.U.root.visible = p.base !== 'home'; for (const f of Object.values(fig)) freeFeet(f); },
});
const NAMES = { '1b': '一壘', '2b': '二壘', '3b': '三壘', home: '本壘', mix: '混合' };
const KINDS = { '1b': [['normal', '一般'], ['pulled', '腳離壘'], ['drop', '漏接'], ['jump', '跳接'], ['tag', '觸殺']], ...bases.KINDS, mix: [] };
// one ball at the base chosen on the title page; 'mix' draws a base for every ball
function newPlay(at, i, trapsLeft, force, side) {
  const b = at === 'mix' ? pick(['1b', '2b', '3b', 'home']) : at;
  if (b === '1b') return makePlay(i, trapsLeft, force, side);
  parked = false; return bases.make(b, i, trapsLeft, force, side);
}

/* ---------------- audio ---------------- */
let actx = null, master = null, noiseBuf = null, soundOn = store.get('fbu-sound') !== '0';
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  actx = window.__actx || new AC(); master = actx.createGain(); master.gain.value = soundOn ? 1 : 0; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  loadSounds();
}
/* Recordings (tools/build_sounds.py). The hits are raw samples that start at their attack, so they land on the very moment they are
 * scheduled for; only the crowd, where a few hundredths do not matter, is mp3. */
const SOUND = {}, LOOP = { from: 0.2, len: 10.5 };        // the bed's loop, clear of the encoder's padding
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
let bed = null, voices = null;
function loadSounds() {
  const { rate, ...hits } = window.__SND.hits;
  for (const [name, b64] of Object.entries(hits)) {
    const pcm = new Int16Array(bytes(b64).buffer), buf = SOUND[name] = actx.createBuffer(1, pcm.length, rate), out = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
  }
  bed = actx.createGain(); bed.gain.value = 0; bed.connect(master);
  for (const name of ['bed', 'cheer', 'boo']) actx.decodeAudioData(bytes(window.__SND[name]).buffer, buf => {
    SOUND[name] = buf; if (name !== 'bed') return;
    const n = actx.createBufferSource(); n.buffer = buf; n.loop = true; n.loopStart = LOOP.from; n.loopEnd = LOOP.from + LOOP.len; n.connect(bed); n.start(0, LOOP.from);
    murmur(1);
  }, () => { /* no crowd, the game still plays */ });
}
// the crowd's murmur: 1 is normal; it drops while everyone watches the throw. The later the ball, the louder the park
function murmur(level, at = 0, glide = 0.3) {
  if (!bed) return;
  const t = actx.currentTime + Math.max(0, at); if (!at) bed.gain.cancelScheduledValues(t);
  bed.gain.setTargetAtTime(level * lerp(0.3, 0.6, free() ? 0 : Math.min(results.length, N) / N), t, glide);
}
function clip(when, name, gain, rate = 1) {
  if (!SOUND[name]) return null;
  const s = actx.createBufferSource(); s.buffer = SOUND[name]; s.playbackRate.value = rate;
  const g = actx.createGain(); g.gain.value = gain; s.connect(g).connect(master); s.start(when); pending.push(s); return g;
}
const vary = () => 0.96 + Math.random() * 0.08, any = (name, n) => name + Math.floor(Math.random() * n);
// cheers or boos after the call; hushVoices fades them when the next ball comes up
function voice(name) {
  if (!actx) return; hushVoices();
  voices = clip(actx.currentTime + 0.25, name, lerp(0.45, 0.8, free() ? 0 : results.length / N));
}
function hushVoices() { if (voices) voices.gain.setTargetAtTime(0, actx.currentTime, 0.25); voices = null; }
function noise(when, dur, type, freq, q, gain) {
  const s = actx.createBufferSource(); s.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = actx.createGain(); g.gain.setValueAtTime(gain, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  s.connect(f).connect(g).connect(master); s.start(when, Math.random()); s.stop(when + dur + 0.05);
  pending.push(s);
}
function tone(when, f0, f1, dur, gain, type = 'sine') {
  const o = actx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(f1, when + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(gain, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
  o.connect(g).connect(master); o.start(when); o.stop(when + dur + 0.05);
  pending.push(o);
}
let pending = [];
function cancelScheduled() { for (const n of pending) { try { n.stop(); } catch (e) { /* already stopped */ } } pending = []; }
const SFX = {
  crack: w => clip(w, 'crack', 0.9, vary()),
  pitchPop: w => clip(w, any('pop', 3), 0.2, vary()),
  pop: w => clip(w, any('pop', 3), 1, vary()),
  thud: w => { clip(w, any('step', 3), 0.6, vary()); tone(w, 95, 45, 0.11, 0.9); },      // the shoe, and the hollow of the bag under it
  tag: w => { clip(w, any('pop', 3), 0.55, 0.72); },
  step: w => { clip(w, any('step', 3), 0.6, vary()); tone(w, 120, 60, 0.08, 0.5); },
  slide: w => clip(w, 'slide', 0.55, vary()),
  bounce: w => clip(w, any('step', 3), 0.3, 1.2),
  good: w => { tone(w, 880, 880, 0.1, 0.2); tone(w + 0.1, 1320, 1320, 0.18, 0.2); },
  bad: w => { tone(w, 180, 120, 0.3, 0.2, 'sawtooth'); },
};
function sfx(name, at = 0) { if (!actx) return; SFX[name](actx.currentTime + Math.max(0, at)); }
function speak(word) {
  if (!soundOn || !window.speechSynthesis) return;
  try { const u = new SpeechSynthesisUtterance(word); u.lang = 'en-US'; u.rate = 1.15; u.pitch = 0.7; u.volume = 1; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* ignore */ }
}

/* ---------------- game state ---------------- */
const N = 10, DECIDE = 3.0;
// mode: 'game' ten balls, 'daily' the same ten for everyone that day, 'practice' as many as you like with no clock and no score.
// warm: free balls left before somebody's very first game
let base = NAMES[store.get('fbu-base')] ? store.get('fbu-base') : '1b';             // where he umpires
let mode = 'game', warm = 0, drill = { kind: '', n: 0, ok: 0 };
const bestKey = () => (base === '1b' ? 'fbu-best' : `fbu-best-${base}`), where = () => (mode === 'daily' ? '1b' : base);
const free = () => mode === 'practice' || warm > 0;
// the day turns over at midnight in Taiwan, wherever the player is
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const load = (key, or) => { try { return JSON.parse(store.get(key)) || or; } catch (e) { return or; } };
const dailyDone = () => { const d = load('fbu-daily', null); return d && d.day === today() ? d : null; };
let state = 'title', simT = 0, liveStart = 0, decideStart = 0, results = [], score = 0, streak = 0, pulledLeft = true;
let replay = null, bannerTimer = null, lastFrame = performance.now(), introUntil = 0, pausedAt = null, timerSaid = null;
const ui = {
  score: $('stScore'), play: $('stPlay'), acc: $('stAcc'), prompt: $('prompt'), timerTxt: $('timerTxt'), timerBar: $('timerBar'),
  safe: $('btnSafe'), out: $('btnOut'), calls: $('calls'), after: $('after'), pips: $('pips'), banner: $('banner'),
};
for (let i = 0; i < N; i++) ui.pips.appendChild(document.createElement('i'));

function refreshStats() {
  ui.score.textContent = fmt(score);
  ui.play.innerHTML = free() ? (warm ? '暖身' : '練習') : String(Math.min(results.length + (state === 'summary' ? 0 : 1), N)).padStart(2, '0') + '<small>/10</small>';
  const ok = results.filter(r => r.correct).length;
  ui.acc.innerHTML = (results.length ? Math.round(ok / results.length * 100) : 0) + '<small>%</small>';
  [...ui.pips.children].forEach((el, i) => {
    const r = results[i];
    el.className = r ? (r.correct ? 'ok' : r.timeout ? 'to' : 'ng') : (i === results.length && state !== 'summary' && state !== 'title' && !free() ? 'cur' : '');
  });
}

function startGame(m = 'game') {
  initAudio();
  mode = m; warm = m !== 'practice' && where() === '1b' && !store.get('fbu-warm') ? 2 : 0; day = today();
  results = []; score = 0; streak = 0; pulledLeft = true; Object.assign(drill, { n: 0, ok: 0 });
  state = 'title';
  $('title').classList.add('hidden'); $('summary').classList.add('hidden'); $('app').classList.remove('on-title');
  nextPlay(); resize();
}
let day = '';
function startDaily() {                           // one go a day: afterwards the button shows the result again
  const d = dailyDone(); if (!d) return startGame('daily');
  mode = 'daily'; warm = 0; day = d.day; results = d.results; score = d.score; $('title').classList.add('hidden'); showSummary(true);
}
function goHome() {
  hideBanner(); stopReplay(); hushVoices(); cancelScheduled(); murmur(1); mode = 'game'; warm = 0; state = 'title'; results = []; score = 0;
  $('countdown').classList.remove('show'); $('summary').classList.add('hidden'); $('title').classList.remove('hidden'); $('app').classList.add('on-title');
  paintDrill(); paintTitle(); refreshStats(); resize();
}
const ballName = () => (warm ? `暖身 ${3 - warm}` : mode === 'practice' ? '練習' : `第 ${results.length + 1} 球`);
function nextPlay() {
  hideBanner(); stopReplay(); hushVoices(); murmur(1);
  if (warm && state !== 'title' && --warm === 0) store.set('fbu-warm', '1');
  if (!free() && results.length >= N) return showSummary();
  const i = results.length;
  if (warm) makePlay(0, false, 'normal', warm === 2 ? 1 : -1);      // a plain OUT, then a plain SAFE
  else if (mode === 'practice') newPlay(base, Math.floor(rand(1, N)), true, drill.kind);
  else if (mode === 'daily') { rng = seeded(`${day}/${i}`); makePlay(i, pulledLeft); rng = Math.random; }
  else newPlay(base, i, pulledLeft);
  if (play.pulled) pulledLeft = false;
  state = 'intro'; simT = play.tStart; introUntil = performance.now() + 900;
  const cd = $('countdown'); cd.textContent = ballName(); cd.classList.add('show');
  ui.calls.classList.remove('hidden'); ui.after.classList.add('hidden');
  setButtons(false); ui.safe.classList.remove('chosen'); ui.out.classList.remove('chosen');
  $('bugName').textContent = NAMES[play.base || '1b'] + '審';
  ui.prompt.textContent = warm ? '看壘包：球先到，還是腳先到？' : mode === 'practice' ? HINT[drill.kind] : `注意${NAMES[play.base || '1b']}…`; ui.timerTxt.textContent = ''; ui.timerBar.style.width = '0';
  paintDrill(); refreshStats();
}
/* practice and warm-up: what to look for, and labels on the two things to compare */
const HINT = { '': '看壘包，聽「啪」和「咚」哪個先', normal: '眼睛看腳，耳朵聽球進手套', pulled: '接球時，一壘手的腳還在壘包上嗎？', drop: '球有沒有留在手套裡？', jump: '要等一壘手的腳落回壘包', tag: '手套碰到人，和腳踩到壘包，哪個先？',
  empty: '碰到人的手套裡有球嗎？', over: '他停在壘包上，還是滑過頭了？', miss: '腳有沒有真的碰到本壘板？', block: '捕手拿到球之前，有沒有擋住路線？' };
function paintDrill() {
  const on = free() && state !== 'title';
  $('app').classList.toggle('free-play', on);
  $('drill').classList.toggle('hidden', !on); if (!on) { setMarks(false); fitStage(); return; }
  $('drillTxt').textContent = warm ? '暖身球不計分' : drill.n ? `練習 ${drill.n} 球，對 ${drill.ok} 球` : '不限時，不計分';
  $('drillKinds').classList.toggle('hidden', warm > 0);
  const list = [['', '全部'], ...KINDS[base]];
  $('drillKinds').innerHTML = list.map(([k, name]) => `<button data-kind="${k}" class="${k === drill.kind ? 'on' : ''}">${name}</button>`).join('');
  $('btnDrillEnd').textContent = warm ? '跳過暖身' : '結束練習';
  fitStage();
}
// on a phone held upright the bar takes its height from the picture
function fitStage() { if (stage.clientHeight !== H || stage.clientWidth !== W) resize(); }
const MARKS = [['markA', () => wpos(fig[play.take || 'F1B'].glove)], ['markB', () => floorBag.at.clone().setY(floorBag.h)]];
function setMarks(on) { for (const [id] of MARKS) $(id).classList.toggle('show', on); }
function moveMarks() {
  const on = free() && (state === 'live' || state === 'decide') && simT > play.tRel - 0.3; setMarks(on); if (!on) return;
  for (const [id, at] of MARKS) { const v = at().project(cam); $(id).style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(1)}px,${((1 - v.y) / 2 * H).toFixed(1)}px)`; }
  // during the warm-up they light up as it happens; in practice that would give the answer away
  $('markA').querySelector('span').innerHTML = play.type === 'tag' || play.kind === 'tag' ? '<b>啪</b>球進手套，再觸殺' : '<b>啪</b>球進手套';
  $('markA').classList.toggle('hit', warm > 0 && simT >= play.tB); $('markB').classList.toggle('hit', warm > 0 && simT >= play.tR);
}
function beginLive() {
  $('countdown').classList.remove('show');
  state = 'live'; park.crowd(0.12);
  liveStart = performance.now() + 60;
  const p = play;
  if (actx) {
    cancelScheduled();
    const lead = 0.06 - p.tStart;
    if (p.sounds) for (const [name, t] of p.sounds) { if (lead + t > 0) sfx(name, lead + t); }
    else {
    sfx('crack', lead + p.tHit); sfx('pitchPop', lead + p.tField);
    sfx('pop', lead + p.tB); sfx('thud', lead + p.tR);
    if (p.kind === 'tag') sfx('tag', lead + p.tK);
    if (p.kind === 'jump') sfx('step', lead + p.tK);
    if (p.kind === 'drop') sfx('bounce', lead + p.tB + 0.42);
    }
    murmur(0.25, lead + Math.max(p.tStart, p.tField), 0.12);          // the park holds its breath
  }
}
// screen readers hear whole seconds, not the ten-times-a-second display
function sayTime(sec) { if (sec === timerSaid) return; timerSaid = sec; $('timerLive').textContent = sec > 0 ? `剩 ${sec} 秒` : ''; }
function setButtons(on) { ui.safe.disabled = ui.out.disabled = !on; }
function decide(call) {
  if (state !== 'decide') return;
  const rt = (performance.now() - decideStart) / 1000;
  const p = play, timeout = call === null;
  const correct = !timeout && call === p.call;
  if (!free()) streak = correct ? streak + 1 : 0;
  let pts = 0;
  if (correct && !free()) {
    const close = 1 - clamp(Math.abs(p.delta) / 0.22, 0, 1);
    const speed = clamp(1 - rt / DECIDE, 0, 1);
    pts = 300 + Math.round(close * 800) + Math.round(speed * 300) + (p.kind !== 'normal' ? 300 : 0) + Math.min(streak - 1, 5) * 80;
  }
  score += pts;
  if (free()) { drill.n++; drill.ok += correct; }
  else results.push({ correct, timeout, pts, rt, delta: p.delta, call: p.call, you: call, pulled: p.pulled, kind: p.kind });
  if (call) { (call === 'SAFE' ? ui.safe : ui.out).classList.add('chosen'); speak(call === 'SAFE' ? 'Safe!' : "He's out!"); }
  state = 'result';
  setButtons(false);
  ui.timerBar.style.width = '0'; ui.timerTxt.textContent = ''; sayTime(0);
  ui.prompt.textContent = timeout ? '時間到！' : '判決結果';
  sfx(correct ? 'good' : 'bad', 0.15); voice(correct ? 'cheer' : 'boo'); murmur(1);
  showBanner(correct, timeout, pts);
  park.crowd(correct ? 0.75 : 0.3); setTimeout(() => park.crowd(0.04), 2600);
  refreshStats();
  // panel
  const off = $('offCall').parentElement;
  off.classList.toggle('safe', p.call === 'SAFE');
  $('offCall').textContent = p.call;
  $('offYou').textContent = timeout ? '你沒有判決' : `你判 ${call}${correct ? ' ✓' : ' ✗'}`;
  ui.calls.classList.add('hidden'); ui.after.classList.remove('hidden');
  $('btnNext').textContent = warm === 1 ? '開始比賽' : !free() && results.length >= N ? '看成績' : '下一球';
  paintDrill();
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { hideBanner(); startReplay(); }, 1700);
}
function diffText(p) {
  if (p.text) return p.text.diff;
  const ms = Math.round(Math.abs(p.delta) * 1000);
  if (p.kind === 'drop') return '一壘手漏接';
  if (p.kind === 'tag') return p.delta > 0 ? `觸殺早 ${ms} 毫秒` : `腳早 ${ms} 毫秒`;
  if (p.kind === 'jump') return p.delta > 0 ? `落地踩壘早 ${ms} 毫秒` : `跑者早 ${ms} 毫秒`;
  return p.delta > 0 ? `球早 ${ms} 毫秒` : `腳早 ${ms} 毫秒`;
}
function showBanner(correct, timeout, pts) {
  const p = play, ms = Math.abs(p.delta) * 1000, b = ui.banner;
  b.classList.toggle('wrong', !correct);
  $('bnPill').textContent = correct ? '正確' : timeout ? '超時' : '誤判';
  $('bnCall').textContent = p.call;
  $('bnDelta').textContent = diffText(p);
  let main;
  if (timeout) main = '猶豫就輸了！';
  else if (!correct) main = p.pulled ? '腳離壘了！' : p.kind === 'drop' ? '球掉了！' : ms < 45 ? '差一點點…' : '誤判！';
  else if (p.pulled) main = '眼尖！腳離壘';
  else if (p.kind === 'drop') main = '看到漏接了！';
  else main = ms < 40 ? '千鈞一髮！' : ms < 60 ? '毫釐之間！' : ms < 110 ? '看得一清二楚！' : '正確判決！';
  if (p.text && p.kind !== 'normal' && !timeout) main = correct ? p.text.hit : p.text.miss;
  $('bnMain').textContent = main;
  const why = p.text ? p.text.why : { pulled: '一壘手接球前腳已離開壘包', drop: '一壘手沒接穩，跑者安全上壘', tag: '觸殺：看手套碰到跑者和腳踩壘哪個先', jump: '跳接：要等一壘手的腳落回壘包' }[p.kind]
    || (free() ? (p.delta > 0 ? '「啪」在「咚」前面，球先到' : '「咚」在「啪」前面，腳先到') : '下一球扳回來！');
  $('bnPts').textContent = correct && !free() ? `+${fmt(pts)} 分` + (streak > 1 ? `　${streak} 連擊` : '') : why;
  b.classList.add('show');
}
function hideBanner() { ui.banner.classList.remove('show'); clearTimeout(bannerTimer); }

function startReplay() {
  if (state !== 'result') return;
  const p = play;
  const a = Math.min(p.tK, p.tR, p.tB), b = Math.max(p.tK, p.tR);
  replay = { t: a - 0.85, a, b, end: b + 0.55, popped: false, thudded: false, hold: 0 };
  state = 'replay';
  replayCams();
  $('replayTag').style.display = 'flex';
  $('replayDelta').textContent = diffText(p) + (p.pulled && !p.text ? '，腳離壘' : '');
  $('insetA').querySelector('span').textContent = p.text ? p.text.insetA : p.kind === 'jump' ? '一壘手落地' : p.kind === 'tag' ? '觸殺' : '手套';
  $('insetB').querySelector('span').textContent = p.text ? p.text.insetB : '跑者的腳';
  $('insetA').classList.remove('hit'); $('insetB').classList.remove('hit');
  layoutInsets(true);
}
function stopReplay() {
  replay = null;
  $('replayTag').style.display = 'none';
  layoutInsets(false);
}
/* what somebody's calls so far give away. log: [margin in ms (+ ball first), called, right call, kind], newest last */
const BANDS = [25, 45, 70, 110], CLOSE = ['normal', 'tag', 'jump'], TRICK_NAME = { pulled: '腳離壘', drop: '掉球', jump: '跳接', tag: '離壘觸殺', empty: '空手套', over: '滑過頭', miss: '沒踩到本壘', block: '捕手擋路' };
function analyse(log) {
  const close = log.filter(r => CLOSE.includes(r[3])), right = r => r[1] === r[2];
  const bands = BANDS.map((from, i) => { const q = close.filter(r => Math.abs(r[0]) >= from && Math.abs(r[0]) < (BANDS[i + 1] || 1e9)); return { from, n: q.length, ok: q.filter(right).length }; });
  // the smallest margin they still get right three times out of four, coming down from the wide ones
  let sees = null; for (const q of [...bands].reverse()) { if (q.n < 3) continue; if (q.ok / q.n < 0.75) break; sees = q.from; }
  // dropped balls and pulled feet are always SAFE, so only the plain races say which way somebody leans
  const miss = close.filter(r => !right(r)), safe = miss.filter(r => r[1] === 'SAFE').length, out = miss.length - safe;
  const lean = Math.max(safe, out) >= 3 && Math.max(safe, out) >= 2 * Math.min(safe, out) ? (safe > out ? 'SAFE' : 'OUT') : null;
  const tricks = Object.keys(TRICK_NAME).map(k => { const q = log.filter(r => r[3] === k); return { k, n: q.length, ok: q.filter(right).length }; });
  const weak = tricks.filter(q => q.n >= 3 && q.ok / q.n < 0.7).sort((a, b) => a.ok / a.n - b.ok / b.n)[0] || null;
  return { n: log.length, bands, sees, lean, safe, out, weak };
}
function paintAnalysis() {
  const a = analyse(load('fbu-log', [])), say = [];
  $('smRead').classList.toggle('hidden', a.n < 8); if (a.n < 8) return;
  if (a.lean) say.push(`你偏向判 ${a.lean}：${a.safe + a.out} 次看錯先後，有 ${Math.max(a.safe, a.out)} 次是把 ${a.lean === 'SAFE' ? 'OUT' : 'SAFE'} 判成 ${a.lean}。`);
  else say.push('SAFE 和 OUT 沒有明顯偏向哪一邊。');
  if (a.sees === BANDS[0]) say.push('連不到 45 毫秒的差距，你都看得出來。');
  else if (a.sees) say.push(`差距 ${a.sees} 毫秒以上你大多判得對，再小就開始看錯。`);
  if (a.weak) say.push(`最常上當的是${TRICK_NAME[a.weak.k]}，${a.weak.n} 次對 ${a.weak.ok} 次。`);
  $('smSay').textContent = say.join('');
  $('smBands').innerHTML = a.bands.map((q, i) => `<div><i style="--p:${q.n ? q.ok / q.n : 0}"></i><b>${q.n ? Math.round(q.ok / q.n * 100) + '%' : '—'}</b><label>${i < 3 ? `${q.from}–${BANDS[i + 1]}` : `${q.from}+`}</label></div>`).join('');
  $('smRange').textContent = `最近 ${a.n} 球，依差距（毫秒）看判對的比例`;
}
function showSummary(again = false) {              // again: today's ten, looked at once more
  state = 'summary';
  stopReplay(); paintDrill();
  const ok = results.filter(r => r.correct).length;
  const rts = results.filter(r => !r.timeout).map(r => r.rt);
  const key = mode === 'daily' ? 'fbu-best' : bestKey(), best = +store.get(key) || 0;
  const isNew = !again && score > best; if (isNew) store.set(key, String(score));
  if (!again) {
    store.set('fbu-log', JSON.stringify([...load('fbu-log', []), ...results.filter(r => !r.timeout).map(r => [Math.round(r.delta * 1000), r.you, r.call, r.kind])].slice(-100)));
    if (mode === 'daily') store.set('fbu-daily', JSON.stringify({ day, score, results }));
  }
  const ranks = [[15000, '傳奇裁判'], [12000, '職棒一軍裁判'], [9000, '職棒二軍裁判'], [6000, '業餘聯盟裁判'], [3000, '社區球賽裁判'], [0, '見習裁判']];
  $('smMode').textContent = mode === 'daily' ? `每日十球　${dayName(day)}` : base === 'mix' ? '四個壘包混合' : `${NAMES[base]}審`;
  $('smRank').textContent = ranks.find(r => score >= r[0])[1];
  $('smScore').textContent = fmt(score);
  $('smAcc').textContent = Math.round(ok / N * 100) + '%';
  $('smRt').textContent = rts.length ? (rts.reduce((a, b) => a + b, 0) / rts.length).toFixed(2) + ' 秒' : '—';
  $('smBest').textContent = fmt(Math.max(best, score));
  $('smNew').style.display = isNew ? 'block' : 'none';
  $('smGrid').innerHTML = results.map(r => `<span class="${r.correct ? 'ok' : r.timeout ? 'to' : 'ng'}">${r.call === 'OUT' ? 'O' : 'S'}</span>`).join('');
  paintAnalysis(); paintTitle();
  $('summary').classList.remove('hidden'); $('app').classList.add('on-title'); resize();
  refreshStats();
}
const dayName = d => `${+d.slice(5, 7)} 月 ${+d.slice(8)} 日`;
function paintTitle() {
  const b = +store.get(bestKey()) || 0, d = dailyDone();
  $('tBest').textContent = b ? `${NAMES[base]}最佳紀錄 ${fmt(b)} 分` : '';
  $('basePick').innerHTML = Object.entries(NAMES).map(([k, name]) => `<button data-base="${k}" class="${k === base ? 'on' : ''}" aria-pressed="${k === base}">${name}</button>`).join('');
  $('btnDaily').innerHTML = `每日十球<small>${d ? `今天 ${fmt(d.score)} 分` : '每天同一組題目'}</small>`;
  $('btnDaily2').textContent = d ? '今天的十球' : '每日十球'; $('btnDaily2').classList.toggle('hidden', state === 'summary' && mode === 'daily');
}
const SITE = 'https://kevincheng840505.github.io/firstbase-umpire/';
function shareText() {
  const ok = results.filter(r => r.correct).length;
  return `⚾ SAFE or OUT ${mode === 'daily' ? `每日十球 ${dayName(day)}` : base === '1b' ? '一壘審挑戰' : `${NAMES[base]}${base === 'mix' ? '' : '審'}挑戰`}\n${results.map(r => (r.correct ? '🟩' : r.timeout ? '⬜' : '🟥')).join('')}\n${$('smRank').textContent}｜${fmt(score)} 分｜正確 ${ok}/${N}\n${SITE}`;
}
let toastTimer = null;
function toast(msg, ms = 1600) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms); }

/* ---------------- layout / render ---------------- */
const stage = $('stage');
let W = 1, H = 1, insetOn = false;
// replay insets: each is drawn every other frame, in turn, into a small off-screen target, then copied onto the stage
const INSET_RES = 1.25;                           // at most this many target pixels per CSS pixel (the stage goes up to 2)
const insetRT = [0, 1].map(() => {
  const rt = new T.WebGLRenderTarget(2, 2, { colorSpace: T.SRGBColorSpace, internalFormat: 'RGBA8', samples: 4 });
  // makes three.js tone-map and sRGB-encode into this target exactly as it does on screen: the insets then look the same
  // as before and share the main view's shaders (a plain target would need a second variant of every material)
  rt.isXRRenderTarget = true;
  return rt;
});
const blit = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
  uniforms: { map: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }',
}));
blit.frustumCulled = false;
const blitScene = new T.Scene(), blitCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); blitScene.add(blit);
let insetTick = 0;
// resolution: as sharp as the screen up to about 3.5 million pixels, then whatever the machine can keep up with
let quality = 1;
function resize() {
  W = stage.clientWidth; H = stage.clientHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3.5e6 / Math.max(1, W * H))) * quality);
  renderer.setSize(W, H, false);
  cam.aspect = W / H; cam.updateProjectionMatrix();
  layoutInsets(insetOn);
}
function insetRects() {
  const wide = W > H, m = 12, top = 68, free = H <= 480 ? W * 0.27 : (W - Math.min(620, W - 24)) / 2 - m * 2,          // room beside the call panel
    w = Math.round(wide ? clamp(free, 150, 400) : Math.min(W * 0.42, 240)), h = Math.round(Math.min(w * 0.72, (H - top - m * 2) / 2));
  return [{ x: W - w - m, y: top, w, h }, { x: W - w - m, y: top + m + h, w, h }];
}
function layoutInsets(on) {
  insetOn = on;
  const r = insetRects();
  [['insetA', r[0]], ['insetB', r[1]]].forEach(([id, q]) => {
    const el = $(id); el.style.display = on ? 'block' : 'none';
    Object.assign(el.style, { left: q.x + 'px', top: q.y + 'px', width: q.w + 'px', height: q.h + 'px' });
  });
  camA.aspect = camB.aspect = r[0].w / r[0].h;
  camA.updateProjectionMatrix(); camB.updateProjectionMatrix();
  const k = Math.min(INSET_RES, renderer.getPixelRatio());
  for (const rt of insetRT) rt.setSize(Math.max(2, Math.round(r[0].w * k)), Math.max(2, Math.round(r[0].h * k)));
  insetTick = 0;
}
window.addEventListener('resize', resize);

// too slow for a second and a half in a row (median frame over 24 ms): draw fewer pixels. It never goes back up, so it cannot flicker
const pace = [];
function keepPace(ms) {
  if (ms > 250) { pace.length = 0; return; }                 // the tab was away, or a one-off
  pace.push(ms);
  if (pace.length < 60) return;
  const mid = pace.sort((a, b) => a - b)[30]; pace.length = 0;
  if (mid > 24 && quality > 0.6) { quality = Math.max(0.6, quality * (mid > 40 ? 0.7 : 0.84)); resize(); }
}
function frame(now) {
  requestAnimationFrame(frame);
  keepPace(now - lastFrame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  if (pausedAt !== null) return;
  if (debugT !== null && play) { update(debugT); liveCam(debugT); render(); return; }
  if (state === 'title' || state === 'summary') {
    if (!play) makePlay(0, false);
    simT = play.tStart; update(simT); titleCam(dt);
  } else if (state === 'intro') {
    update(play.tStart); liveCam(play.tStart);
    if (now >= introUntil) beginLive();
  } else if (state === 'live') {
    simT = play.tStart + Math.max(0, now - liveStart) / 1000;
    if (simT >= play.tFreeze) {
      simT = play.tFreeze; state = 'decide'; decideStart = now; setButtons(true);
      ui.prompt.textContent = free() ? '你的判決是？不限時' : '你的判決是？';
    }
    update(simT); liveCam(simT);
  } else if (state === 'decide') {
    if (!free()) {
      const left = DECIDE - (now - decideStart) / 1000;
      ui.timerBar.style.width = clamp(left / DECIDE, 0, 1) * 100 + '%';
      ui.timerTxt.textContent = Math.max(0, left).toFixed(1) + ' 秒';
      sayTime(Math.ceil(left));
      if (left <= 0) decide(null);
    }
    update(simT); liveCam(simT);
  } else if (state === 'result') {
    update(simT); liveCam(simT);
  } else if (state === 'replay') {
    const p = play, r = replay;
    if (r.t < r.end) {
      const near = r.t > r.a - 0.12 && r.t < r.b + 0.12;
      r.t += dt * (near ? 0.07 : 0.3);
      if (!r.popped && r.t >= p.tK) { r.popped = true; sfx(p.kind === 'tag' || p.type === 'tag' ? 'tag' : p.kind === 'jump' ? 'step' : 'pop'); markInset('insetA', p.tK <= p.tR); }
      if (!r.thudded && r.t >= p.tR) { r.thudded = true; sfx('thud'); markInset('insetB', p.tR < p.tK); }
    } else if ((r.hold += dt) > 1.6) { r.t = r.a - 0.85; r.hold = 0; r.popped = r.thudded = false; $('insetA').classList.remove('hit'); $('insetB').classList.remove('hit'); }
    update(r.t);
  }
  moveMarks(); render();
}
const SLOW = { drop: ['球掉了', '安全'], empty: ['沒有球', '安全'], over: ['離壘觸殺', '先到，又離壘'], miss: ['觸殺', '沒踩到'], block: ['還沒有球', '被擋住'], pulled: ['球到了', '腳離壘'] };
function markInset(id, first) {
  const p = play, el = $(id); el.classList.add('hit');
  if (p.text && p.kind !== 'normal') { el.querySelector('em').textContent = SLOW[p.kind][id === 'insetA' ? 0 : 1]; return; }
  el.querySelector('em').textContent = id === 'insetA' && p.kind === 'drop' ? '漏接！' : first ? '先到！' : `晚 ${Math.round(Math.abs(p.delta) * 1000)} ms`;
}
let debugCam = null, debugT = null;
function render() {
  park.tick(performance.now() / 1000);
  if (debugCam) { cam.fov = debugCam[6]; cam.position.set(debugCam[0], debugCam[1], debugCam[2]); cam.lookAt(debugCam[3], debugCam[4], debugCam[5]); cam.updateProjectionMatrix(); }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, cam);
  if (state === 'replay') {
    [camA, camB].forEach((c, i) => {
      if (insetTick > 0 && insetTick % 2 !== i) return;   // both on the first frame, then alternate
      renderer.setRenderTarget(insetRT[i]); renderer.render(scene, c);
    });
    insetTick++;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    insetRects().forEach((q, i) => {
      blit.material.uniforms.map.value = insetRT[i].texture;
      renderer.setViewport(q.x, H - q.y - q.h, q.w, q.h); renderer.setScissor(q.x, H - q.y - q.h, q.w, q.h);
      renderer.render(blitScene, blitCam);
    });
    renderer.setScissorTest(false);
  }
}

/* ---------------- input ---------------- */
$('btnStart').onclick = () => startGame();
$('btnStart').disabled = false; $('btnStart').textContent = '開始挑戰';
$('btnAgain').onclick = () => startGame();
$('btnDaily').onclick = $('btnDaily2').onclick = startDaily;
$('btnPractice').onclick = $('btnPractice2').onclick = () => startGame('practice');
$('btnHome').onclick = goHome;
$('btnDaily').disabled = $('btnPractice').disabled = false;
$('btnDrillEnd').onclick = () => { if (!warm) return goHome(); store.set('fbu-warm', '1'); cancelScheduled(); warm = 0; state = 'title'; nextPlay(); };
const setBase = b => { base = b; drill.kind = ''; store.set('fbu-base', b); paintTitle(); };
$('basePick').onclick = e => { const b = e.target.closest('button'); if (b) setBase(b.dataset.base); };
$('drillKinds').onclick = e => { const b = e.target.closest('button'); if (!b) return; drill.kind = b.dataset.kind; if (state === 'result' || state === 'replay' || state === 'intro') nextPlay(); else paintDrill(); };
ui.safe.onclick = () => decide('SAFE');
ui.out.onclick = () => decide('OUT');
$('btnNext').onclick = () => { if (state === 'result' || state === 'replay') nextPlay(); };
$('btnReplay').onclick = () => { if (state === 'replay' || state === 'result') { hideBanner(); state = 'result'; startReplay(); } };
$('btnShare').onclick = async () => {
  const text = shareText();
  try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { return; }
  try { await navigator.clipboard.writeText(text); toast('已複製成績！'); } catch (e) { toast('無法複製'); }
};
$('btnHelp').onclick = () => $('help').classList.remove('hidden');
$('btnHelpClose').onclick = () => $('help').classList.add('hidden');
const sndBtn = $('btnSound');
const paintSound = () => { sndBtn.classList.toggle('muted', !soundOn); sndBtn.setAttribute('aria-pressed', String(soundOn)); };
sndBtn.onclick = () => {
  soundOn = !soundOn; store.set('fbu-sound', soundOn ? '1' : '0'); paintSound();
  initAudio(); if (master) master.gain.value = soundOn ? 1 : 0;
};
paintSound();
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  // Space/Enter on a focused button must activate that button (e.g. SAFE/OUT,
  // sound, help), not the global shortcut: otherwise keyboard users can never
  // press the button they tabbed to. Arrow/A/L are not button keys, so they
  // still work as game shortcuts even with a button focused.
  const onButton = e.target && e.target.closest && e.target.closest('button');
  if (onButton && (k === ' ' || k === 'enter')) return;
  if (state === 'decide' && (k === 'arrowleft' || k === 'a')) decide('SAFE');
  else if (state === 'decide' && (k === 'arrowright' || k === 'l')) decide('OUT');
  else if (k === ' ' || k === 'enter') {
    e.preventDefault();
    if (state === 'title' || state === 'summary') startGame();
    else if (state === 'result' || state === 'replay') nextPlay();
  }
});
// leaving the tab: the decision clock stops; a pitch under way starts over when the player is back
document.addEventListener('visibilitychange', () => (document.hidden ? pauseGame() : resumeGame()));
function pauseGame() {
  if (pausedAt !== null || !['intro', 'live', 'decide'].includes(state)) return;
  pausedAt = performance.now();
  if (state !== 'live') return;
  cancelScheduled();                              // the sounds of the abandoned pitch, playing or still to come
  state = 'intro'; simT = play.tStart;
  $('countdown').textContent = ballName(); $('countdown').classList.add('show');
}
function resumeGame() {
  if (lost) return;                               // no picture yet: the restored context calls again
  const now = performance.now();
  lastFrame = now;
  if (state === 'intro') introUntil = now + 900;
  if (pausedAt === null) return;
  const away = now - pausedAt; pausedAt = null;
  if (actx && actx.state === 'suspended') actx.resume();
  if (state === 'decide') { decideStart += away; toast('計時已暫停，現在繼續！', 2600); }
  else toast('剛剛離開了畫面，這一球重新開始', 2600);
}

paintTitle();
/* The graphics driver can drop everything, most often on a phone that ran out of memory in the background. three.js uploads the models and
 * pictures again by itself; the prefiltered reflections only ever lived on the card, so they are made again here. */
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault(); pauseGame(); lost = setTimeout(() => { $('lost').classList.remove('hidden'); }, 1500);
});
canvas.addEventListener('webglcontextrestored', () => {
  clearTimeout(lost); lost = null; $('lost').classList.add('hidden'); park.relight(); resize(); if (!document.hidden) resumeGame();
});
let lost = null;
$('btnLost').onclick = () => location.reload();

// test hook (used by automated checks)
window.__fbu = { info: () => renderer.info, get quality() { return quality; }, liveCam: t => liveCam(t), project: v => { cam.updateMatrixWorld(); return v.clone().project(cam); }, debugCam: v => { debugCam = v; }, debugT: v => { debugT = v; }, update: t => update(t), makePlay: (i, pl, k, side) => makePlay(i, pl, k, side), newPlay, setBase, bagHeight: b => bases.BASE[b].h, analyse, startDaily, goHome, seeded, get free() { return free(); }, drill, shareText, fig: () => fig, get ball() { return ball; }, get state() { return state; }, get play() { return play; }, get simT() { return simT; }, decide, nextPlay, startGame, get results() { return results; } };

resize();
refreshStats();
{ // draw one frame of everything a game will need (dust, ball trail, both replay insets), so that no shader is compiled mid-play
  makePlay(0, false); update(play.tR + 0.1); replayCams(); layoutInsets(true);
  const shown = [...ghosts, ...dust].map(o => { const v = o.visible; o.visible = true; return [o, v]; });
  const s0 = state; state = 'replay'; render(); state = s0;
  shown.forEach(([o, v]) => { o.visible = v; }); layoutInsets(false);
}
lastFrame = performance.now();
requestAnimationFrame(frame);
};
