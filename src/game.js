/* SAFE or OUT — 一壘審挑戰
 * An original first-base umpire reaction game. Uses three.js (MIT) via window.THREE.
 */
(() => {
'use strict';
const T = window.THREE;
const $ = id => document.getElementById(id);
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const heading = d => Math.atan2(d.x, d.z);
const flat = v => { const r = v.clone(); r.y = 0; return r; };
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
const fmt = n => Math.round(n).toLocaleString('en-US');

/* ---------------- field geometry ---------------- */
const HOME = V(0, 0, 0), B1 = V(19.4, 0, 19.4), B2 = V(0, 0, 38.8), B3 = V(-19.4, 0, 19.4), MOUND = V(0, 0, 18.4);
const uH = HOME.clone().sub(B1).normalize();      // from 1B toward home
const u2 = B2.clone().sub(B1).normalize();        // from 1B toward 2B
const FOUL = u2.clone().negate();                 // foul side of the 1B line
const RUN = uH.clone().negate();                  // runner's direction
const BAG = B1.clone().addScaledVector(uH, 0.19).addScaledVector(u2, 0.19);
const BAG_H = 0.06;
const CONTACT = BAG.clone().addScaledVector(uH, 0.1).addScaledVector(FOUL, 0.07);

/* ---------------- renderer / scene ---------------- */
const canvas = $('gl');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;

const scene = new T.Scene();
const SKY_FOG = 0xc9dbe6;
scene.fog = new T.Fog(SKY_FOG, 110, 260);
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#5f97c9'); gr.addColorStop(0.6, '#a9c9e0'); gr.addColorStop(1, '#dce8ee');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; scene.background = tx;
}
scene.add(new T.HemisphereLight(0xe4f0ff, 0x3d5a2c, 1.1));
const sun = new T.DirectionalLight(0xfff0d8, 2.4);
sun.position.copy(B1).add(V(-20, 45, -25));
sun.target.position.copy(B1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 140 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const cam = new T.PerspectiveCamera(50, 1, 0.05, 600);
const camA = new T.PerspectiveCamera(30, 4 / 3, 0.02, 300);
const camB = new T.PerspectiveCamera(30, 4 / 3, 0.02, 300);

/* ---------------- ground texture (drawn in metres) ---------------- */
function fieldTexture() {
  const S = 2048, X0 = -70, Z0 = -30, W = 140, k = S / W;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.setTransform(k, 0, 0, k, -X0 * k, -Z0 * k);
  // grass with mowing pattern
  g.fillStyle = '#3e7a33'; g.fillRect(X0, Z0, W, W);
  g.save(); g.rotate(Math.PI / 4);
  for (let i = -30; i < 30; i++) for (let j = -30; j < 30; j++) {
    if ((i + j) & 1) { g.fillStyle = '#468a3a'; g.fillRect(i * 6, j * 6, 6, 6); }
  }
  g.restore();
  const DIRT = '#b5734a';
  // dirt arc
  g.save();
  g.beginPath(); g.moveTo(0, -1.8); g.lineTo(62, 60.2); g.lineTo(-62, 60.2); g.closePath(); g.clip();
  g.fillStyle = DIRT; g.beginPath(); g.arc(0, 18.4, 29, 0, Math.PI * 2); g.fill();
  g.restore();
  // infield grass
  const cx = 0, cz = 19.4, s = 0.925;
  g.fillStyle = '#438534';
  g.beginPath();
  [[0, 0], [19.4, 19.4], [0, 38.8], [-19.4, 19.4]].forEach(([x, z], i) => {
    const px = cx + (x - cx) * s, pz = cz + (z - cz) * s; i ? g.lineTo(px, pz) : g.moveTo(px, pz);
  });
  g.closePath(); g.fill();
  // cutouts
  g.fillStyle = DIRT;
  for (const [x, z, r] of [[0, 0, 3.96], [0, 18.4, 2.74], [19.4, 19.4, 2.9], [0, 38.8, 2.9], [-19.4, 19.4, 2.9]]) {
    g.beginPath(); g.arc(x, z, r, 0, Math.PI * 2); g.fill();
  }
  // speckle
  for (let i = 0; i < 60000; i++) {
    const x = X0 + Math.random() * W, z = Z0 + Math.random() * W;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    g.fillRect(x, z, 0.12, 0.12);
  }
  // chalk
  g.strokeStyle = '#f4f2ea'; g.lineWidth = 0.09;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(70, 70); g.moveTo(0, 0); g.lineTo(-70, 70); g.stroke();
  // batter's boxes (rotated 45deg with the diamond: draw in home-plate frame)
  g.save(); g.translate(0, 0.3); g.lineWidth = 0.076;
  g.strokeRect(-1.97, -0.9, 1.22, 1.83); g.strokeRect(0.75, -0.9, 1.22, 1.83);
  g.restore();
  // running lane (last half of the 1B line, foul side)
  const a = HOME.clone().lerp(B1, 0.5), o = FOUL.clone().multiplyScalar(0.91);
  g.beginPath(); g.moveTo(a.x + o.x, a.z + o.z); g.lineTo(B1.x + o.x, B1.z + o.z); g.lineTo(B1.x, B1.z); g.stroke();
  const tx = new T.CanvasTexture(c);
  tx.colorSpace = T.SRGBColorSpace;
  tx.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const m = new T.Mesh(new T.PlaneGeometry(W, W), new T.MeshStandardMaterial({ map: tx, roughness: 0.95 }));
  m.rotation.x = -Math.PI / 2; m.position.set(X0 + W / 2, 0, Z0 + W / 2);
  m.receiveShadow = true;
  return m;
}
scene.add(fieldTexture());
{ // outer grass (beyond texture)
  const m = new T.Mesh(new T.CircleGeometry(160, 64), new T.MeshStandardMaterial({ color: 0x3e7a33, roughness: 1 }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, -0.02, 35); scene.add(m);
}
{ // mound
  const m = new T.Mesh(new T.CylinderGeometry(1.2, 2.74, 0.25, 32), new T.MeshStandardMaterial({ color: 0xb5734a, roughness: 1 }));
  m.position.set(0, 0.0, 18.4); m.receiveShadow = true; scene.add(m);
  const r = new T.Mesh(new T.BoxGeometry(0.61, 0.03, 0.15), new T.MeshStandardMaterial({ color: 0xffffff }));
  r.position.set(0, 0.14, 18.4); scene.add(r);
}
const baseMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
function base(p) {
  const corner = p.clone();
  const toC = MOUND.clone().sub(p); toC.y = 0; toC.normalize();
  const m = new T.Mesh(new T.BoxGeometry(0.38, BAG_H, 0.38), baseMat);
  m.position.copy(corner).addScaledVector(toC, p === B2 ? 0 : 0.27); m.position.y = BAG_H / 2;
  m.rotation.y = Math.PI / 4; m.castShadow = true; m.receiveShadow = true; scene.add(m);
  return m;
}
const bag1 = base(B1); bag1.position.set(BAG.x, BAG_H / 2, BAG.z);
base(B2); base(B3);
{ // home plate
  const s = new T.Shape(); s.moveTo(-0.216, 0); s.lineTo(0.216, 0); s.lineTo(0.216, 0.216); s.lineTo(0, 0.432); s.lineTo(-0.216, 0.216); s.closePath();
  const m = new T.Mesh(new T.ShapeGeometry(s), baseMat); m.rotation.x = Math.PI / 2; m.rotation.z = Math.PI;
  m.position.set(0, 0.01, 0.432); scene.add(m);
}
{ // crisp chalk near first base (geometry, for close-ups)
  const lm = new T.MeshBasicMaterial({ color: 0xf2f0e8 });
  const len = 40; const l = new T.Mesh(new T.BoxGeometry(0.08, 0.004, len), lm);
  l.position.copy(B1).addScaledVector(RUN, len / 2 - 14); l.position.y = 0.003; l.rotation.y = heading(RUN); scene.add(l);
}
{ // stadium: wall + stands
  const C = V(0, 0, 36), R = 64;
  const wall = new T.Mesh(new T.CylinderGeometry(R, R, 3.2, 120, 1, true), new T.MeshStandardMaterial({ color: 0x1f4a37, side: T.BackSide, roughness: 0.9 }));
  wall.position.copy(C).setY(1.6); scene.add(wall);
  const cap = new T.Mesh(new T.CylinderGeometry(R - 0.05, R - 0.05, 0.18, 120, 1, true), new T.MeshBasicMaterial({ color: 0xf2c440, side: T.BackSide }));
  cap.position.copy(C).setY(3.2); scene.add(cap);
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#2b313a'; g.fillRect(0, 0, 512, 256);
  const pal = ['#e8e4da', '#c8483d', '#2f5ea8', '#f0c34a', '#3b8a55', '#ddd', '#1d1f24', '#d88c5a', '#8aa3c8'];
  for (let y = 4; y < 256; y += 9) {
    g.fillStyle = '#3a414c'; g.fillRect(0, y + 6, 512, 2);
    for (let x = 0; x < 512; x += 5) if (Math.random() < 0.78) {
      g.fillStyle = pick(pal); g.fillRect(x + rand(0, 1), y + rand(0, 1.5), 3.4, 5);
    }
  }
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.wrapS = T.RepeatWrapping; tx.repeat.set(22, 1);
  const stands = new T.Mesh(new T.CylinderGeometry(R + 34, R + 1, 28, 120, 1, true), new T.MeshStandardMaterial({ map: tx, side: T.BackSide, roughness: 1 }));
  stands.position.copy(C).setY(3.2 + 14); scene.add(stands);
  const roof = new T.Mesh(new T.CylinderGeometry(R + 36, R + 35, 4, 120, 1, true), new T.MeshStandardMaterial({ color: 0x1b2026, side: T.BackSide }));
  roof.position.copy(C).setY(3.2 + 28 + 2); scene.add(roof);
}

/* ---------------- players ---------------- */
const mat = (c, r = 0.8) => new T.MeshStandardMaterial({ color: c, roughness: r });
const L1 = 0.44, L2 = 0.475, HIP_Y = -0.04;
function makePlayer(o) {
  const M = { jersey: mat(o.jersey), pants: mat(o.pants), acc: mat(o.accent, 0.55), skin: mat(o.skin || 0xd3a07c, 0.7), shoe: mat(0x16181c, 0.5), glove: mat(0x7b4a24, 0.6), sock: mat(o.sock || o.accent) };
  const root = new T.Group();
  const pelvis = new T.Group(); root.add(pelvis);
  const add = (parent, geom, m, x = 0, y = 0, z = 0) => { const me = new T.Mesh(geom, m); me.position.set(x, y, z); me.castShadow = true; parent.add(me); return me; };
  add(pelvis, new T.BoxGeometry(0.32, 0.2, 0.22), M.pants);
  add(pelvis, new T.BoxGeometry(0.335, 0.045, 0.235), M.acc, 0, 0.09, 0);
  const torso = new T.Group(); torso.position.y = 0.1; pelvis.add(torso);
  add(torso, new T.CapsuleGeometry(0.15, 0.3, 4, 12), M.jersey, 0, 0.3, 0).scale.set(1.3, 1, 0.78);
  if (o.number) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = o.numColor; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.number, 32, 34);
    const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace;
    const n = new T.Mesh(new T.PlaneGeometry(0.22, 0.22), new T.MeshBasicMaterial({ map: tx, transparent: true }));
    n.position.set(0, 0.36, -0.125); n.rotation.y = Math.PI; torso.add(n);
  }
  const head = new T.Group(); head.position.y = 0.62; torso.add(head);
  add(head, new T.CylinderGeometry(0.05, 0.06, 0.08, 8), M.skin, 0, -0.04, 0);
  add(head, new T.SphereGeometry(0.11, 16, 12), M.skin, 0, 0.08, 0);
  if (o.helmet) {
    add(head, new T.SphereGeometry(0.132, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), M.acc, 0, 0.09, -0.005);
    add(head, new T.BoxGeometry(0.2, 0.015, 0.07), M.acc, 0, 0.1, 0.13);
    add(head, new T.SphereGeometry(0.065, 8, 8), M.acc, 0.1, 0.06, -0.01);
  } else if (o.cap) {
    add(head, new T.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), M.acc, 0, 0.1, 0);
    add(head, new T.BoxGeometry(0.17, 0.012, 0.11), M.acc, 0, 0.11, 0.13).rotation.x = -0.12;
  }
  const sh = {}, el = {}, hand = {}, hip = {}, kn = {}, tip = {};
  for (const [k, s] of [['L', 1], ['R', -1]]) {
    const a = new T.Group(); a.position.set(s * 0.22, 0.5, 0); torso.add(a);
    add(a, new T.CapsuleGeometry(0.056, 0.2, 4, 8), M.jersey, 0, -0.14, 0);
    const e = new T.Group(); e.position.y = -0.3; a.add(e);
    add(e, new T.CapsuleGeometry(0.045, 0.18, 4, 8), o.sleeves ? M.jersey : M.skin, 0, -0.13, 0);
    const h = new T.Group(); h.position.y = -0.27; e.add(h);
    add(h, new T.SphereGeometry(0.05, 8, 8), M.skin);
    sh[k] = a; el[k] = e; hand[k] = h;
    const hp = new T.Group(); hp.position.set(s * 0.1, HIP_Y, 0); pelvis.add(hp);
    add(hp, new T.CapsuleGeometry(0.082, 0.3, 4, 8), M.pants, 0, -0.21, 0);
    const kk = new T.Group(); kk.position.y = -L1; hp.add(kk);
    add(kk, new T.CapsuleGeometry(0.062, 0.28, 4, 8), M.sock, 0, -0.2, 0);
    add(kk, new T.BoxGeometry(0.1, 0.07, 0.27), M.shoe, 0, -0.44, 0.05);
    const tp = new T.Object3D(); tp.position.set(0, -L2, 0.1); kk.add(tp);
    hip[k] = hp; kn[k] = kk; tip[k] = tp;
  }
  let glove = null;
  if (o.glove) {
    glove = add(hand.L, new T.SphereGeometry(0.1, 12, 10), M.glove, 0, -0.06, 0.05);
    glove.scale.set(0.95, 1.3, 0.55);
  }
  let bat = null;
  if (o.bat) {
    bat = new T.Group(); torso.add(bat); bat.position.set(-0.12, 0.62, -0.12);
    add(bat, new T.CylinderGeometry(0.033, 0.014, 0.86, 10), mat(0xd9b77e, 0.5), 0, 0.43, 0);
    bat.rotation.set(-0.5, 0, 0.5);
  }
  scene.add(root);
  return { root, pelvis, torso, head, sh, el, hand, hip, kn, tip, glove, bat };
}
function reset(p) {
  for (const k of ['L', 'R']) {
    const s = k === 'L' ? 1 : -1;
    p.sh[k].rotation.set(0, 0, s * 0.1); p.el[k].rotation.set(0, 0, 0);
    p.hip[k].rotation.set(0, 0, 0); p.kn[k].rotation.set(0, 0, 0);
  }
  p.torso.rotation.set(0, 0, 0); p.head.rotation.set(0, 0, 0); p.pelvis.rotation.set(0, 0, 0);
}
function ground(p) {
  const d = k => -HIP_Y + L1 * Math.cos(p.hip[k].rotation.x) + L2 * Math.cos(p.hip[k].rotation.x + p.kn[k].rotation.x);
  p.pelvis.position.y = Math.max(d('L'), d('R'));
}
function place(p, pos, h) { p.root.position.set(pos.x, 0, pos.z); p.root.rotation.y = h; }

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
function poseRun(p, phi, amt = 1) {
  reset(p);
  const s = Math.sin(phi), c = Math.cos(phi);
  p.hip.R.rotation.x = -0.85 * s * amt; p.hip.L.rotation.x = 0.85 * s * amt;
  p.kn.R.rotation.x = (0.15 + 1.4 * Math.max(0, c)) * amt; p.kn.L.rotation.x = (0.15 + 1.4 * Math.max(0, -c)) * amt;
  p.sh.R.rotation.x = 0.85 * s * amt; p.sh.L.rotation.x = -0.85 * s * amt;
  p.el.R.rotation.x = p.el.L.rotation.x = -1.5 * amt;
  p.torso.rotation.x = 0.3 * amt; p.head.rotation.x = -0.2 * amt;
  ground(p);
}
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
// first baseman stretch, s in [0,1]
function poseStretch(p, s, low) {
  reset(p);
  p.hip.R.rotation.x = 0.55 * s; p.kn.R.rotation.x = 0.1;
  p.hip.L.rotation.x = -0.2 - 0.65 * s; p.kn.L.rotation.x = 0.2 + 0.65 * s;
  p.torso.rotation.x = 0.15 + (low ? 0.85 : 0.4) * s;
  p.head.rotation.x = -0.3 * s;
  p.sh.L.rotation.x = low ? -(0.8 + 0.1 * s) : -(1.2 + 0.35 * s); p.el.L.rotation.x = -0.2;
  p.sh.R.rotation.x = 0.35 * s; p.el.R.rotation.x = -0.6;
  ground(p);
}
function poseSwing(p, u) { // batter: u<0 load, 0 contact, >0 follow through
  reset(p);
  for (const k of ['L', 'R']) { p.hip[k].rotation.x = -0.2; p.kn[k].rotation.x = 0.4; }
  p.torso.rotation.x = 0.25;
  p.torso.rotation.y = u < 0 ? 0.5 : lerp(0.5, -1.6, ease(u / 0.25));
  p.sh.L.rotation.x = p.sh.R.rotation.x = -1.0; p.el.L.rotation.x = p.el.R.rotation.x = -1.2;
  p.sh.L.rotation.z = -0.4; p.sh.R.rotation.z = 0.4;
  ground(p);
  if (p.bat) p.bat.rotation.set(u < 0 ? -0.5 : lerp(-0.5, -1.7, ease(u / 0.2)), 0, u < 0 ? 0.5 : lerp(0.5, -0.3, ease(u / 0.2)));
}
const wpos = o => { o.updateWorldMatrix(true, false); return new T.Vector3().setFromMatrixPosition(o.matrixWorld); };

const HOMETEAM = { jersey: 0xf1ece0, pants: 0xf1ece0, accent: 0xb3262b, sock: 0xb3262b, cap: true, glove: true, numColor: '#b3262b' };
const fig = {
  F1B: makePlayer({ ...HOMETEAM, number: '3' }),
  SS: makePlayer({ ...HOMETEAM, number: '6' }),
  '3B': makePlayer({ ...HOMETEAM, number: '5' }),
  '2B': makePlayer({ ...HOMETEAM, number: '4' }),
  P: makePlayer({ ...HOMETEAM, number: '1' }),
  C: makePlayer({ ...HOMETEAM, accent: 0x262b33, number: '2' }),
  U: makePlayer({ jersey: 0x1d2532, pants: 0x5a6068, accent: 0x111111, cap: true, sleeves: true }),
  R: makePlayer({ jersey: 0xa9adb5, pants: 0xa9adb5, accent: 0x213a78, sock: 0x213a78, helmet: true, bat: true, number: '17', numColor: '#213a78' }),
  LF: makePlayer({ ...HOMETEAM }), CF: makePlayer({ ...HOMETEAM }), RF: makePlayer({ ...HOMETEAM }),
};
const SPOT = { SS: V(-9, 0, 32), '3B': V(-18, 0, 24.5), '2B': V(10.5, 0, 35), P: V(0, 0, 18.4) };

/* ball, trail, dust */
const ballMat = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666, roughness: 0.4 });
const ball = new T.Mesh(new T.SphereGeometry(0.045, 14, 10), ballMat); ball.castShadow = true; scene.add(ball);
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
  SS: { start: SPOT.SS, field: V(-7.8, 0, 30.2), v: [33, 37], label: '游擊手' },
  '3B': { start: SPOT['3B'], field: V(-16.2, 0, 21.8), v: [34, 38], label: '三壘手' },
  '2B': { start: SPOT['2B'], field: V(9.2, 0, 31.8), v: [23, 27], label: '二壘手' },
  P: { start: SPOT.P, field: V(3.2, 0, 7.8), v: [22, 26], label: '投手' },
};

function makePlay(i, pulledLeft) {
  const diff = i / 9;
  const maxD = lerp(0.2, 0.04, diff), minD = Math.max(0.006, maxD * 0.18);
  let mag = rand(minD, maxD), sign = Math.random() < 0.5 ? 1 : -1, pulled = false;
  if (i >= 4 && pulledLeft && Math.random() < 0.25) { pulled = true; sign = 1; mag = rand(0.05, 0.13); }
  const who = pick(['SS', 'SS', '3B', '2B', 'P']);
  const th = THROWERS[who];
  const p = {
    idx: i, who, th, pulled, low: !pulled && Math.random() < 0.3,
    delta: sign * mag,
    v: rand(7.6, 8.4), ta: 0.9,
    throwV: rand(th.v[0], th.v[1]),
  };
  p.call = pulled ? 'SAFE' : p.delta > 0 ? 'OUT' : 'SAFE';
  p.dirT = flat(th.field.clone().sub(BAG)).normalize();
  p.hT = heading(p.dirT);
  p.anchor0 = BAG.clone().addScaledVector(p.dirT, 0.11);
  p.anchor1 = BAG.clone().addScaledVector(p.dirT, 0.62).addScaledVector(V(-p.dirT.z, 0, p.dirT.x), 0.1);
  p.f1Start = B1.clone().addScaledVector(u2, 4).addScaledVector(uH, -1.5);
  // runner: where must the root be so that the right toe lands on CONTACT at tR?
  const R = fig.R; poseRun(R, Math.PI / 2); place(R, V(0, 0, 0), heading(RUN));
  const toe = wpos(R.tip.R);
  p.rootTR = CONTACT.clone().sub(flat(toe));
  const P0 = V(0.95, 0, 0.15);
  p.D = p.rootTR.clone().sub(P0).dot(RUN);
  p.S = p.rootTR.clone().addScaledVector(RUN, -p.D);
  // timeline (t=0 is the throw release)
  p.tRel = 0;
  const F = fig.F1B; poseStretch(F, 1, p.low); place(F, V(0, 0, 0), p.hT);
  const roughGlove = wpos(F.glove);
  const handApprox = th.field.clone().setY(1.7);
  p.tB = handApprox.distanceTo(BAG.clone().add(roughGlove).setY(roughGlove.y)) / p.throwV;
  p.tR = p.tB + p.delta;
  p.tS = p.tR - (p.D / p.v + p.ta / 2);
  p.tHit = p.tS - 0.25;
  p.tPitch = p.tHit - 0.42;
  p.tField = -0.52;
  p.tP = p.tB - 0.17;
  p.tStart = p.tPitch - 1.2;
  p.tFreeze = Math.max(p.tB, p.tR) + 0.32;
  p.rStop = p.v / 5.5;
  // first baseman anchored root at s=0
  poseStretch(F, 0, p.low); place(F, V(0, 0, 0), p.hT);
  p.f1Ready = p.anchor0.clone().sub(flat(wpos(F.tip.R)));
  play = p;
  // derived positions (pose the world at key times)
  p.release = null; p.target = null; p.fieldPt = null; p.pitchPt = null;
  update(p.tPitch); p.pitchPt = wpos(fig.P.hand.R);
  update(p.tField); p.fieldPt = wpos(fig[who].glove);
  update(p.tRel); p.release = wpos(fig[who].hand.R);
  update(p.tB); p.target = wpos(F.glove);
  p.tB = p.release.distanceTo(p.target) / p.throwV; // exact flight time
  p.tR = p.tB + p.delta; p.tP = p.tB - 0.17; p.tFreeze = Math.max(p.tB, p.tR) + 0.32;
  p.tS = p.tR - (p.D / p.v + p.ta / 2);
  p.tHit = p.tS - 0.25; p.tPitch = p.tHit - 0.42; p.tStart = p.tPitch - 1.2;
  update(p.tB); p.target = wpos(F.glove);
  p.ready = true;
  return p;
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
function update(t) {
  const p = play; if (!p) return;
  const th = p.th;
  // decoration players
  poseCrouch(fig.C); place(fig.C, V(0, 0, -1.0), 0);
  poseReady(fig.U, 0.7); place(fig.U, V(-0.3, 0, -1.9), 0);
  for (const [k, pos] of [['LF', V(-27, 0, 68)], ['CF', V(0, 0, 80)], ['RF', V(27, 0, 68)]]) { poseReady(fig[k], 0.6); place(fig[k], pos, Math.PI); }
  for (const k of ['SS', '3B', '2B', 'P']) {
    const f = fig[k];
    if (k === 'P' && t < p.tHit + 0.1) {
      const u = (t - (p.tPitch - 0.48)) / 0.6;
      if (u < 0) { poseStand(f); } else poseThrow(f, clamp(u, 0, 1));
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
      place(F, p.f1Start.clone().lerp(p.f1Ready, ease(u)), lerp(heading(p.f1Ready.clone().sub(p.f1Start)), p.hT, ease((u - 0.6) / 0.4)));
    } else {
      let s;
      if (t < p.tB - 0.45) s = 0;
      else if (t < p.tB) s = ease((t - (p.tB - 0.45)) / 0.45);
      else s = 1 - 0.35 * ease((t - p.tB - 0.6) / 0.6);
      poseStretch(F, s, p.low);
      const anchor = p.pulled ? p.anchor0.clone().lerp(p.anchor1, ease((t - p.tP) / 0.1)) : p.anchor0;
      place(F, V(0, 0, 0), p.hT);
      const toe = flat(wpos(F.tip.R));
      F.root.position.copy(anchor).sub(toe);
      if (p.pulled && t > p.tP && t < p.tP + 0.12) F.root.position.y = Math.sin((t - p.tP) / 0.12 * Math.PI) * 0.06;
    }
  }
  // runner (batter)
  {
    const R = fig.R;
    if (t < p.tS) {
      poseSwing(R, t - p.tHit);
      if (R.bat) R.bat.visible = true;
      place(R, p.S, -Math.PI / 2);
    } else {
      if (R.bat) R.bat.visible = false;
      const s = runnerDist(p, t);
      const phi = Math.PI / 2 + (s - p.D) / 2.1 * Math.PI;
      const amt = t > p.tR + p.rStop ? 0.15 : t > p.tR ? lerp(1, 0.35, (t - p.tR) / p.rStop) : clamp((t - p.tS) / 0.3 + 0.4, 0, 1);
      poseRun(R, phi, amt);
      const h0 = -Math.PI / 2, h1 = heading(RUN);
      place(R, p.S.clone().addScaledVector(RUN, s), lerp(h0, h1, ease((t - p.tS) / 0.25)));
      if (t > p.tR + 0.4) R.head.rotation.y = 0.6 * ease((t - p.tR - 0.4) / 0.4); // looks at the umpire
    }
  }
  if (!p.ready) return;
  // ball
  let bp = null, flying = false;
  const P = fig.P, TH = fig[p.who], F = fig.F1B;
  if (t < p.tPitch) bp = wpos(P.hand.R);
  else if (t < p.tHit) bp = p.pitchPt.clone().lerp(V(0.1, 0.85, 0.35), (t - p.tPitch) / (p.tHit - p.tPitch));
  else if (t < p.tField) {
    const u = (t - p.tHit) / (p.tField - p.tHit);
    const a = V(0.2, 0.3, 0.6);
    bp = a.clone().lerp(p.fieldPt, u);
    const bunt = p.who === 'P';
    bp.y = lerp(a.y, p.fieldPt.y, u) + Math.abs(Math.sin(u * Math.PI * (bunt ? 2 : 3.5))) * (bunt ? 0.25 : 1.2) * (1 - u);
  } else if (t < p.tRel - 0.35) bp = wpos(TH.glove);
  else if (t < p.tRel) bp = wpos(TH.hand.R);
  else if (t < p.tB) { bp = ballFlight(p, t); flying = true; }
  else bp = wpos(F.glove);
  if (bp) ball.position.copy(bp);
  ghosts.forEach((g, i) => {
    const tt = t - (i + 1) * 0.014;
    g.visible = flying && tt > p.tRel;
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
function ballFlight(p, t) {
  const u = clamp((t - p.tRel) / (p.tB - p.tRel), 0, 1);
  const d = p.release.distanceTo(p.target);
  const v = p.release.clone().lerp(p.target, u); v.y += d * 0.022 * 4 * u * (1 - u);
  return v;
}
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

/* ---------------- cameras ---------------- */
const CAM_POS = B1.clone().addScaledVector(FOUL, 2.2).addScaledVector(RUN, 9).setY(3.2);
const CAM_LOOK = B1.clone().addScaledVector(uH, 6).addScaledVector(u2, 1.0).setY(0.5);
function liveCam(t) {
  const p = play;
  const k = p ? ease((t - (p.tRel - 0.6)) / (p.tB + 0.6)) * 0.22 : 0;
  cam.fov = 50;
  cam.position.copy(CAM_POS).lerp(BAG.clone().setY(1.2), k);
  cam.lookAt(CAM_LOOK.clone().lerp(BAG.clone().addScaledVector(uH, 3).addScaledVector(u2, 0.6).setY(0.6), k * 1.3));
  cam.updateProjectionMatrix();
}
function replayCams() {
  const p = play;
  cam.fov = 42;
  cam.position.copy(BAG).addScaledVector(FOUL, 4.6).addScaledVector(uH, 1.6).setY(1.5);
  cam.lookAt(BAG.clone().addScaledVector(u2, 0.4).setY(0.5));
  cam.updateProjectionMatrix();
  const side = V(-p.dirT.z, 0, p.dirT.x); if (side.dot(FOUL) > 0) side.negate();
  camA.position.copy(p.target).addScaledVector(side, 1.5).addScaledVector(p.dirT, 0.5); camA.position.y += 0.55;
  camA.lookAt(p.target); camA.updateProjectionMatrix();
  camB.position.copy(CONTACT).addScaledVector(FOUL, 1.1).addScaledVector(uH, 0.25).setY(0.3);
  camB.lookAt(BAG.clone().setY(0.06)); camB.updateProjectionMatrix();
}
let titleAngle = 0;
function titleCam(dt) {
  titleAngle += dt * 0.07;
  const c = V(4, 0, 18);
  cam.fov = 50;
  cam.position.set(c.x + Math.cos(titleAngle) * 32, 11, c.z + Math.sin(titleAngle) * 32);
  cam.lookAt(c.x, 1, c.z); cam.updateProjectionMatrix();
}

/* ---------------- audio ---------------- */
let actx = null, master = null, noiseBuf = null, soundOn = store.get('fbu-sound') !== '0';
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  actx = new AC(); master = actx.createGain(); master.gain.value = soundOn ? 1 : 0; master.connect(actx.destination);
  noiseBuf = actx.createBuffer(1, actx.sampleRate * 2, actx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // crowd bed
  const n = actx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.6;
  const g = actx.createGain(); g.gain.value = 0.035; n.connect(f).connect(g).connect(master); n.start();
}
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
  crack: w => { noise(w, 0.06, 'highpass', 1800, 0.7, 0.9); tone(w, 1900, 900, 0.07, 0.25, 'triangle'); },
  pitchPop: w => { noise(w, 0.04, 'bandpass', 900, 1.2, 0.5); },
  pop: w => { noise(w, 0.035, 'bandpass', 1300, 1.4, 1.4); tone(w, 220, 90, 0.06, 0.6); },
  thud: w => { tone(w, 95, 45, 0.11, 1.0); noise(w, 0.07, 'lowpass', 500, 0.5, 0.5); },
  good: w => { tone(w, 880, 880, 0.1, 0.25); tone(w + 0.1, 1320, 1320, 0.18, 0.25); noise(w, 1.4, 'bandpass', 900, 0.4, 0.25); },
  bad: w => { tone(w, 180, 120, 0.3, 0.25, 'sawtooth'); },
  tick: w => { tone(w, 1500, 1500, 0.03, 0.12, 'square'); },
};
function sfx(name, at = 0) { if (!actx) return; SFX[name](actx.currentTime + Math.max(0, at)); }
function speak(word) {
  if (!soundOn || !window.speechSynthesis) return;
  try { const u = new SpeechSynthesisUtterance(word); u.lang = 'en-US'; u.rate = 1.15; u.pitch = 0.7; u.volume = 1; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* ignore */ }
}

/* ---------------- game state ---------------- */
const N = 10, DECIDE = 3.0;
let state = 'title', simT = 0, liveStart = 0, decideStart = 0, results = [], score = 0, streak = 0, pulledLeft = true;
let replay = null, bannerTimer = null, lastFrame = performance.now(), introUntil = 0;
const ui = {
  score: $('stScore'), play: $('stPlay'), acc: $('stAcc'), prompt: $('prompt'), timerTxt: $('timerTxt'), timerBar: $('timerBar'),
  safe: $('btnSafe'), out: $('btnOut'), calls: $('calls'), after: $('after'), pips: $('pips'), banner: $('banner'),
};
for (let i = 0; i < N; i++) ui.pips.appendChild(document.createElement('i'));

function refreshStats() {
  ui.score.textContent = fmt(score);
  ui.play.innerHTML = String(Math.min(results.length + (state === 'summary' ? 0 : 1), N)).padStart(2, '0') + '<small>/10</small>';
  const ok = results.filter(r => r.correct).length;
  ui.acc.innerHTML = (results.length ? Math.round(ok / results.length * 100) : 0) + '<small>%</small>';
  [...ui.pips.children].forEach((el, i) => {
    const r = results[i];
    el.className = r ? (r.correct ? 'ok' : r.timeout ? 'to' : 'ng') : (i === results.length && state !== 'summary' && state !== 'title' ? 'cur' : '');
  });
}

function startGame() {
  initAudio();
  results = []; score = 0; streak = 0; pulledLeft = true;
  $('title').classList.add('hidden'); $('summary').classList.add('hidden');
  nextPlay();
}
function nextPlay() {
  hideBanner(); stopReplay();
  if (results.length >= N) return showSummary();
  makePlay(results.length, pulledLeft);
  if (play.pulled) pulledLeft = false;
  state = 'intro'; simT = play.tStart; introUntil = performance.now() + 900;
  const cd = $('countdown'); cd.textContent = `第 ${results.length + 1} 球`; cd.classList.add('show');
  ui.calls.classList.remove('hidden'); ui.after.classList.add('hidden');
  setButtons(false); ui.safe.classList.remove('chosen'); ui.out.classList.remove('chosen');
  ui.prompt.textContent = '注意一壘…'; ui.timerTxt.textContent = ''; ui.timerBar.style.width = '0';
  refreshStats();
}
function beginLive() {
  $('countdown').classList.remove('show');
  state = 'live';
  liveStart = performance.now() + 60;
  const p = play;
  if (actx) {
    cancelScheduled();
    const lead = 0.06 - p.tStart;
    sfx('crack', lead + p.tHit); sfx('pitchPop', lead + p.tField);
    sfx('pop', lead + p.tB); sfx('thud', lead + p.tR);
  }
}
function setButtons(on) { ui.safe.disabled = ui.out.disabled = !on; }
function decide(call) {
  if (state !== 'decide') return;
  const rt = (performance.now() - decideStart) / 1000;
  const p = play, timeout = call === null;
  const correct = !timeout && call === p.call;
  streak = correct ? streak + 1 : 0;
  let pts = 0;
  if (correct) {
    const close = 1 - clamp(Math.abs(p.delta) / 0.22, 0, 1);
    const speed = clamp(1 - rt / DECIDE, 0, 1);
    pts = 300 + Math.round(close * 800) + Math.round(speed * 300) + (p.pulled ? 300 : 0) + Math.min(streak - 1, 5) * 80;
  }
  score += pts;
  results.push({ correct, timeout, pts, rt, delta: p.delta, call: p.call, you: call, pulled: p.pulled });
  if (call) { (call === 'SAFE' ? ui.safe : ui.out).classList.add('chosen'); speak(call === 'SAFE' ? 'Safe!' : "He's out!"); }
  state = 'result';
  setButtons(false);
  ui.timerBar.style.width = '0'; ui.timerTxt.textContent = '';
  ui.prompt.textContent = timeout ? '時間到！' : '判決結果';
  sfx(correct ? 'good' : 'bad', 0.15);
  showBanner(correct, timeout, pts);
  refreshStats();
  // panel
  const off = $('offCall').parentElement;
  off.classList.toggle('safe', p.call === 'SAFE');
  $('offCall').textContent = p.call;
  $('offYou').textContent = timeout ? '你沒有判決' : `你判 ${call}${correct ? ' ✓' : ' ✗'}`;
  ui.calls.classList.add('hidden'); ui.after.classList.remove('hidden');
  $('btnNext').textContent = results.length >= N ? '看成績 →' : '下一球 →';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { hideBanner(); startReplay(); }, 1700);
}
function diffText(p) {
  const ms = Math.round(Math.abs(p.delta) * 1000);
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
  else if (!correct) main = p.pulled ? '腳離壘了！' : ms < 30 ? '差一點點…' : '誤判！';
  else if (p.pulled) main = '眼尖！腳離壘';
  else main = ms < 25 ? '千鈞一髮！' : ms < 60 ? '毫釐之間！' : ms < 110 ? '看得一清二楚！' : '正確判決！';
  $('bnMain').textContent = main;
  $('bnPts').textContent = correct ? `+${fmt(pts)} 分` + (streak > 1 ? `　${streak} 連擊` : '') : (p.pulled ? '一壘手接球前腳已離開壘包' : '下一球扳回來！');
  b.classList.add('show');
}
function hideBanner() { ui.banner.classList.remove('show'); clearTimeout(bannerTimer); }

function startReplay() {
  if (state !== 'result') return;
  const p = play;
  const a = Math.min(p.tB, p.tR), b = Math.max(p.tB, p.tR);
  replay = { t: a - 0.85, a, b, end: b + 0.55, popped: false, thudded: false, hold: 0 };
  state = 'replay';
  replayCams();
  $('replayTag').style.display = 'flex';
  $('replayDelta').textContent = diffText(p) + (p.pulled ? '・腳離壘' : '');
  $('btnSkip').style.display = 'block';
  $('insetA').classList.remove('hit'); $('insetB').classList.remove('hit');
  layoutInsets(true);
}
function stopReplay() {
  replay = null;
  $('replayTag').style.display = 'none'; $('btnSkip').style.display = 'none';
  layoutInsets(false);
}
function showSummary() {
  state = 'summary';
  stopReplay();
  const ok = results.filter(r => r.correct).length;
  const rts = results.filter(r => !r.timeout).map(r => r.rt);
  const best = +store.get('fbu-best') || 0;
  const isNew = score > best; if (isNew) store.set('fbu-best', String(score));
  const ranks = [[15000, '傳奇裁判'], [12000, '職棒一軍裁判'], [9000, '職棒二軍裁判'], [6000, '業餘聯盟裁判'], [3000, '社區球賽裁判'], [0, '見習裁判']];
  $('smRank').textContent = ranks.find(r => score >= r[0])[1];
  $('smScore').textContent = fmt(score);
  $('smAcc').textContent = Math.round(ok / N * 100) + '%';
  $('smRt').textContent = rts.length ? (rts.reduce((a, b) => a + b, 0) / rts.length).toFixed(2) + ' 秒' : '—';
  $('smBest').textContent = fmt(Math.max(best, score));
  $('smNew').style.display = isNew ? 'block' : 'none';
  $('smGrid').innerHTML = results.map(r => `<span class="${r.correct ? 'ok' : r.timeout ? 'to' : 'ng'}">${r.call === 'OUT' ? 'O' : 'S'}</span>`).join('');
  $('summary').classList.remove('hidden');
  refreshStats();
}
function shareText() {
  const ok = results.filter(r => r.correct).length;
  return `⚾ SAFE or OUT 一壘審挑戰\n${results.map(r => (r.correct ? '🟩' : r.timeout ? '⬜' : '🟥')).join('')}\n${$('smRank').textContent}｜${fmt(score)} 分｜正確 ${ok}/${N}`;
}
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1600); }

/* ---------------- layout / render ---------------- */
const stage = $('stage');
let W = 1, H = 1, insetOn = false;
function resize() {
  W = stage.clientWidth; H = stage.clientHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  cam.aspect = W / H; cam.updateProjectionMatrix();
  layoutInsets(insetOn);
}
function insetRects() {
  const m = 8, w = Math.round(Math.min(W * 0.44, 220)), h = Math.round(w * 0.72);
  return [{ x: W - w - m, y: m, w, h }, { x: W - w - m, y: m * 2 + h, w, h }];
}
function layoutInsets(on) {
  insetOn = on;
  const r = insetRects();
  [['insetA', r[0]], ['insetB', r[1]]].forEach(([id, q]) => {
    const el = $(id); el.style.display = on ? 'block' : 'none';
    Object.assign(el.style, { left: q.x + 'px', top: q.y + 'px', width: q.w + 'px', height: q.h + 'px' });
  });
  camA.aspect = camB.aspect = r[0].w / r[0].h;
}
window.addEventListener('resize', resize);

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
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
      ui.prompt.textContent = '你的判決是？';
    }
    update(simT); liveCam(simT);
  } else if (state === 'decide') {
    const left = DECIDE - (now - decideStart) / 1000;
    ui.timerBar.style.width = clamp(left / DECIDE, 0, 1) * 100 + '%';
    ui.timerTxt.textContent = Math.max(0, left).toFixed(1) + ' 秒';
    if (left <= 0) decide(null);
    update(simT); liveCam(simT);
  } else if (state === 'result') {
    update(simT); liveCam(simT);
  } else if (state === 'replay') {
    const p = play, r = replay;
    if (r.t < r.end) {
      const near = r.t > r.a - 0.12 && r.t < r.b + 0.12;
      r.t += dt * (near ? 0.07 : 0.3);
      if (!r.popped && r.t >= p.tB) { r.popped = true; sfx('pop'); markInset('insetA', p.tB <= p.tR); }
      if (!r.thudded && r.t >= p.tR) { r.thudded = true; sfx('thud'); markInset('insetB', p.tR < p.tB); }
    } else if ((r.hold += dt) > 1.6) { r.t = r.a - 0.85; r.hold = 0; r.popped = r.thudded = false; $('insetA').classList.remove('hit'); $('insetB').classList.remove('hit'); }
    update(r.t);
  }
  render();
}
function markInset(id, first) {
  const p = play, el = $(id); el.classList.add('hit');
  el.querySelector('em').textContent = first ? '先到！' : `晚 ${Math.round(Math.abs(p.delta) * 1000)} ms`;
}
function render() {
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.render(scene, cam);
  if (state === 'replay') {
    renderer.setScissorTest(true);
    const r = insetRects();
    [[camA, r[0]], [camB, r[1]]].forEach(([c, q]) => {
      renderer.setViewport(q.x, H - q.y - q.h, q.w, q.h); renderer.setScissor(q.x, H - q.y - q.h, q.w, q.h);
      renderer.render(scene, c);
    });
    renderer.setScissorTest(false);
  }
}

/* ---------------- input ---------------- */
$('btnStart').onclick = startGame;
$('btnAgain').onclick = startGame;
ui.safe.onclick = () => decide('SAFE');
ui.out.onclick = () => decide('OUT');
$('btnNext').onclick = () => { if (state === 'result' || state === 'replay') nextPlay(); };
$('btnReplay').onclick = () => { if (state === 'replay' || state === 'result') { hideBanner(); state = 'result'; startReplay(); } };
$('btnSkip').onclick = () => { if (state === 'replay') nextPlay(); };
$('btnShare').onclick = async () => {
  const text = shareText();
  try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { return; }
  try { await navigator.clipboard.writeText(text); toast('已複製成績！'); } catch (e) { toast('無法複製'); }
};
$('btnHelp').onclick = () => $('help').classList.remove('hidden');
$('btnHelpClose').onclick = () => $('help').classList.add('hidden');
const sndBtn = $('btnSound');
const paintSound = () => { sndBtn.textContent = soundOn ? '🔊' : '🔇'; };
sndBtn.onclick = () => {
  soundOn = !soundOn; store.set('fbu-sound', soundOn ? '1' : '0'); paintSound();
  initAudio(); if (master) master.gain.value = soundOn ? 1 : 0;
};
paintSound();
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (state === 'decide' && (k === 'arrowleft' || k === 'a')) decide('SAFE');
  else if (state === 'decide' && (k === 'arrowright' || k === 'l')) decide('OUT');
  else if (k === ' ' || k === 'enter') {
    e.preventDefault();
    if (state === 'title' || state === 'summary') startGame();
    else if (state === 'result' || state === 'replay') nextPlay();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'live') { /* keep timeline honest: restart this play */ nextPlayRetry(); } });
function nextPlayRetry() { cancelScheduled(); state = 'intro'; introUntil = performance.now() + 900; $('countdown').textContent = `第 ${results.length + 1} 球`; $('countdown').classList.add('show'); }

const best = +store.get('fbu-best') || 0;
if (best) $('tBest').textContent = `最佳紀錄 ${fmt(best)} 分`;

// test hook (used by automated checks)
window.__fbu = { get state() { return state; }, get play() { return play; }, decide, nextPlay, startGame, get results() { return results; } };

resize();
refreshStats();
requestAnimationFrame(frame);
})();
