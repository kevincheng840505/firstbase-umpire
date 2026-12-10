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
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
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
const SKY_FOG = 0xc9dbe6;
scene.fog = new T.Fog(SKY_FOG, 110, 260);
{
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#5f97c9'); gr.addColorStop(0.6, '#a9c9e0'); gr.addColorStop(1, '#dce8ee');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; scene.background = tx;
}
scene.add(new T.HemisphereLight(0xe4f0ff, 0x3d5a2c, 0.45));
{ // image-based light: a sky dome with a sun, a bright horizon and a green-brown ground, prefiltered once
  const env = new T.Scene();
  const g = new T.SphereGeometry(50, 48, 24), col = [];
  const top = new T.Color(0x4f86c4), hor = new T.Color(0xdfe8ee), grd = new T.Color(0x5a6b3c), c = new T.Color();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y > 0) c.copy(hor).lerp(top, Math.pow(y, 0.6)); else c.copy(hor).lerp(grd, Math.min(1, -y * 4));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  env.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
  const sunBall = new T.Mesh(new T.SphereGeometry(4, 16, 8), new T.MeshBasicMaterial({ color: new T.Color(0xfff2dc).multiplyScalar(18) }));
  sunBall.position.set(20, 45, -25).normalize().multiplyScalar(40); env.add(sunBall);
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture;
  scene.environmentIntensity = 0.55;
  pm.dispose();
}
const sun = new T.DirectionalLight(0xfff0d8, 2.6);
sun.position.copy(B1).add(V(20, 45, -25));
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
  g.fillStyle = '#41762f'; g.fillRect(X0, Z0, W, W);
  g.save(); g.rotate(Math.PI / 4);   // mowing: soft-edged stripes both ways
  for (let i = -30; i < 30; i++) {
    const gr = g.createLinearGradient(i * 6, 0, i * 6 + 6, 0);
    gr.addColorStop(0, 'rgba(120,170,80,0)'); gr.addColorStop(0.15, 'rgba(120,170,80,0.13)'); gr.addColorStop(0.85, 'rgba(120,170,80,0.13)'); gr.addColorStop(1, 'rgba(120,170,80,0)');
    if (i & 1) { g.fillStyle = gr; g.fillRect(i * 6, -200, 6, 400); }
    const gz = g.createLinearGradient(0, i * 6, 0, i * 6 + 6);
    gz.addColorStop(0, 'rgba(20,50,10,0)'); gz.addColorStop(0.2, 'rgba(20,50,10,0.08)'); gz.addColorStop(0.8, 'rgba(20,50,10,0.08)'); gz.addColorStop(1, 'rgba(20,50,10,0)');
    if (i & 1) { g.fillStyle = gz; g.fillRect(-200, i * 6, 400, 6); }
  }
  g.restore();
  for (let i = 0; i < 900; i++) {   // uneven turf: large soft patches
    const x = X0 + Math.random() * W, z = Z0 + Math.random() * W, r = rand(1.5, 5);
    const gr = g.createRadialGradient(x, z, 0, x, z, r);
    const dark = Math.random() < 0.5;
    gr.addColorStop(0, dark ? 'rgba(25,45,15,0.12)' : 'rgba(150,170,90,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, z - r, 2 * r, 2 * r);
  }
  const DIRT = '#a8693f';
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
  // dirt: raked patches, darker worn paths along the baselines and around the bags
  g.save();
  g.beginPath(); g.moveTo(0, -1.8); g.lineTo(62, 60.2); g.lineTo(-62, 60.2); g.closePath(); g.clip();
  for (let i = 0; i < 700; i++) {
    const x = rand(-30, 30), z = rand(-4, 48), r = rand(0.6, 2.5);
    const gr = g.createRadialGradient(x, z, 0, x, z, r);
    gr.addColorStop(0, Math.random() < 0.55 ? 'rgba(90,45,20,0.10)' : 'rgba(225,170,120,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, z - r, 2 * r, 2 * r);
  }
  g.restore();
  for (const [ax, az, bx, bz] of [[0, 0, 19.4, 19.4], [19.4, 19.4, 0, 38.8], [0, 38.8, -19.4, 19.4], [-19.4, 19.4, 0, 0]]) {
    g.strokeStyle = 'rgba(80,40,18,0.10)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(ax, az); g.lineTo(bx, bz); g.stroke();
  }
  for (const [x, z] of [[19.4, 19.4], [0, 38.8], [-19.4, 19.4], [0, 0], [0, 18.4]]) {
    const gr = g.createRadialGradient(x, z, 0, x, z, 2.2); gr.addColorStop(0, 'rgba(70,35,15,0.16)'); gr.addColorStop(1, 'rgba(70,35,15,0)');
    g.fillStyle = gr; g.fillRect(x - 2.2, z - 2.2, 4.4, 4.4);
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
  const fm = new T.MeshStandardMaterial({ map: tx, roughness: 0.95 });
  // close-up detail: a tiling grain (grass blades / clay grit) multiplied in at ~1.4 m per tile
  const dc = document.createElement('canvas'); dc.width = dc.height = 512;
  const dg = dc.getContext('2d'); dg.fillStyle = '#808080'; dg.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26000; i++) {
    const x = Math.random() * 512, y = Math.random() * 512, v = Math.floor(rand(70, 190));
    dg.strokeStyle = `rgba(${v},${v},${v},0.55)`; dg.lineWidth = rand(0.6, 1.4);
    const a = rand(-0.5, 0.5) + Math.PI / 2, l = rand(1.5, 5);
    dg.beginPath(); dg.moveTo(x, y); dg.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); dg.stroke();
  }
  const det = new T.CanvasTexture(dc); det.wrapS = det.wrapT = T.RepeatWrapping; det.anisotropy = tx.anisotropy;
  fm.onBeforeCompile = sh => {
    sh.uniforms.detailMap = { value: det };
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D detailMap;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n  { float d = texture2D(detailMap, vMapUv * 100.0).r; float d2 = texture2D(detailMap, vMapUv * 23.0 + 0.37).r;\n    diffuseColor.rgb *= 0.55 + 0.9 * (0.6 * d + 0.4 * d2); }');
  };
  const m = new T.Mesh(new T.PlaneGeometry(W, W), fm);
  m.rotation.x = -Math.PI / 2; m.position.set(X0 + W / 2, 0, Z0 + W / 2);
  m.receiveShadow = true;
  return m;
}
scene.add(fieldTexture());
{ // outer grass (beyond texture)
  const m = new T.Mesh(new T.CircleGeometry(160, 64), new T.MeshStandardMaterial({ color: 0x3e7a33, roughness: 1 }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, -0.02, 35); scene.add(m);
}
/* ---------------- Blender-modelled stadium ---------------- */
const MODELS = window.__MODELS;
{
  const st = MODELS.stadium;
  const crowdTex = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#2b313a'; g.fillRect(0, 0, 512, 256);
    const pal = ['#e8e4da', '#c8483d', '#2f5ea8', '#f0c34a', '#3b8a55', '#dddddd', '#1d1f24', '#d88c5a', '#8aa3c8'];
    for (let y = 2; y < 256; y += 9) {
      g.fillStyle = '#3a414c'; g.fillRect(0, y + 6, 512, 2);
      for (let x = 0; x < 512; x += 5) if (Math.random() < 0.78) { g.fillStyle = pick(pal); g.fillRect(x + rand(0, 1), y + rand(0, 1.5), 3.4, 5); }
    }
    const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.wrapS = T.RepeatWrapping; tx.anisotropy = 4;
    return tx;
  })();
  st.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material, n = m.name;
    if (n === 'crowd') { m.map = crowdTex; m.emissiveMap = crowdTex; m.emissive.set(0xffffff); m.emissiveIntensity = 0.55; m.color.set(0xb0b0b0); m.side = T.DoubleSide; m.needsUpdate = true; }
    if (n === 'net') { m.transparent = true; m.opacity = 0.22; m.depthWrite = false; m.side = T.DoubleSide; }
    if (n === 'roof' || n === 'facade' || n === 'wall') m.side = T.DoubleSide;
    const near = ['base', 'dirt', 'rubber', 'track', 'dugout', 'yellow', 'steel', 'bench'].includes(n);
    o.receiveShadow = near; o.castShadow = false;   // only the players (and the ball) cast shadows
  });
  scene.add(st);
}
{ // crisp chalk near first base (geometry, for close-ups)
  const lm = new T.MeshBasicMaterial({ color: 0xf2f0e8 });
  const len = 40; const l = new T.Mesh(new T.BoxGeometry(0.08, 0.004, len), lm);
  l.position.copy(B1).addScaledVector(RUN, len / 2 - 14); l.position.y = 0.003; l.rotation.y = heading(RUN); scene.add(l);
}

/* ---------------- players ---------------- */
/* ---------------- players: photo-textured MakeHuman (CC0) athletes, assembled in Blender ---------------- */
const mat = (c, r = 0.8) => new T.MeshStandardMaterial({ color: c, roughness: r });
const PART = {}, SKIN = [];
MODELS.players.updateMatrixWorld(true);
MODELS.players.traverse(o => { if (o.isSkinnedMesh) SKIN.push(o); else if (o.isMesh) PART[o.name] = o; });
const REST = {};
SKIN[0].skeleton.bones.forEach(b => { REST[b.name] = b.getWorldPosition(new T.Vector3()); });
const POCKET = MODELS.players.getObjectByName('pocket').position.clone();
const BONE_PARENT = { pelvis: null, torso: 'pelvis', head: 'torso',
  sh_L: 'torso', el_L: 'sh_L', hand_L: 'el_L', sh_R: 'torso', el_R: 'sh_R', hand_R: 'el_R',
  hip_L: 'pelvis', kn_L: 'hip_L', toe_L: 'kn_L', hip_R: 'pelvis', kn_R: 'hip_R', toe_R: 'kn_R' };
const L1 = REST.hip_L.y - REST.kn_L.y, L2 = REST.kn_L.y, HIP_Y = REST.hip_L.y - REST.pelvis.y;
const srcMap = n => { const m = SKIN.find(o => o.name === n) || PART[n]; return m && m.material.map; };
const SKIN_MAPS = [srcMap('athlete_body'), srcMap('tex_skin_asian'), srcMap('tex_skin_african')];
const imgData = (tex, w, h) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(tex.image, 0, 0, w, h); return g.getImageData(0, 0, w, h);
};
const FAB = {};
for (const k of ['jersey', 'pants']) {
  const lum = srcMap('athlete_' + k), mask = srcMap('tex_' + k + '_mask');
  FAB[k] = { lum: imgData(lum, 1024, 1024), mask: imgData(mask, 1024, 1024) };
}
const rgb = c => [(c >> 16 & 255), (c >> 8 & 255), (c & 255)];
const fabCache = {};
function fabric(kind, base, trim, button) {
  const key = [kind, base, trim, button].join();
  if (fabCache[key]) return fabCache[key];
  const { lum, mask } = FAB[kind];
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d'); const out = g.createImageData(1024, 1024);
  const B0 = rgb(base), T0 = rgb(trim), U0 = rgb(button);
  for (let i = 0; i < out.data.length; i += 4) {
    const L = lum.data[i] / 255, m = mask.data[i] / 255, bt = mask.data[i + 1] / 255;
    for (let k = 0; k < 3; k++) {
      let v = B0[k] * (1 - m) + T0[k] * m;
      v = v * (1 - bt) + U0[k] * bt;
      out.data[i + k] = v * (bt > 0.5 ? 1 : L);
    }
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.flipY = false; tx.anisotropy = 4;
  return (fabCache[key] = tx);
}
const cloth = (map, r = 0.9) => new T.MeshPhysicalMaterial({ map, roughness: r, sheen: 0.6, sheenRoughness: 0.7, sheenColor: 0xffffff });
const SHARED = {
  belt: new T.MeshStandardMaterial({ color: 0x151515, roughness: 0.35 }),
  shoe: new T.MeshStandardMaterial({ map: srcMap('athlete_shoe'), color: 0x3a3a3c, roughness: 0.45 }),
  eyes: new T.MeshStandardMaterial({ map: srcMap('athlete_eyes'), roughness: 0.08 }),
  brow: new T.MeshStandardMaterial({ map: srcMap('athlete_brow'), color: 0x2a1f18, roughness: 0.9, transparent: true, alphaTest: 0.05, depthWrite: false }),
  lash: new T.MeshStandardMaterial({ map: srcMap('athlete_lash'), color: 0x111111, roughness: 0.9, transparent: true, alphaTest: 0.05, depthWrite: false }),
  lace: mat(0x3a2412, 0.7), bat: new T.MeshStandardMaterial({ color: 0xd2ae74, roughness: 0.35 }),
  glove: new T.MeshStandardMaterial({ color: 0x7b4a24, roughness: 0.45 }),
};
const HAIR = [0x17120e, 0x2a1d14, 0x0c0a09, 0x3b2a1c];
function decalTex(draw, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.flipY = false; tx.anisotropy = 4; return tx;
}
function makePlayer(o) {
  const capMat = new T.MeshPhysicalMaterial({ color: o.capColor ?? o.accent, roughness: 0.85, sheen: 0.5, sheenRoughness: 0.6, sheenColor: 0xffffff });
  const helmetMat = new T.MeshPhysicalMaterial({ color: o.accent, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 });
  const root = new T.Group();
  const bone = {};
  for (const [name, parent] of Object.entries(BONE_PARENT)) {
    const b = new T.Bone(); b.name = name;
    b.position.copy(REST[name]).sub(parent ? REST[parent] : V(0, 0, 0));
    (parent ? bone[parent] : root).add(b); bone[name] = b;
  }
  root.updateMatrixWorld(true);
  const part = (parent, name, material) => {
    const src = PART[name]; if (!src) return null;
    const m = new T.Mesh(src.geometry, material || SHARED[src.material.name] || src.material);
    m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  const head = bone.head, torso = bone.torso;
  if (o.helmet) { part(head, 'helmet', helmetMat); part(head, 'earflap', helmetMat); part(head, 'helmetbrim', helmetMat); }
  else if (o.cap) { part(head, 'cap', capMat); part(head, 'brim', capMat); part(head, 'button', capMat); }
  let glove = null;
  if (o.glove) {
    part(bone.hand_L, 'glove'); part(bone.hand_L, 'gloveLace'); part(bone.hand_L, 'gloveWeb');
    glove = new T.Object3D(); glove.position.copy(POCKET); bone.hand_L.add(glove); // ball pocket
  }
  let bat = null;
  if (o.bat) {
    bat = new T.Group(); torso.add(bat);
    bat.position.set((REST.sh_R.x - REST.torso.x) * 0.55, REST.sh_R.y - REST.torso.y + 0.12, -0.12);
    part(bat, 'bat');
    bat.rotation.set(-0.5, 0, 0.5);
  }
  scene.add(root);
  const p = { root, pelvis: bone.pelvis, torso, head, glove, bat, bone,
    sh: { L: bone.sh_L, R: bone.sh_R }, el: { L: bone.el_L, R: bone.el_R }, hand: { L: bone.hand_L, R: bone.hand_R },
    hip: { L: bone.hip_L, R: bone.hip_R }, kn: { L: bone.kn_L, R: bone.kn_R }, tip: { L: bone.toe_L, R: bone.toe_R } };
  dressRb(p, o);
  return p;
}

/* ---------------- Rocketbox (MIT) athletes, driven by the pose rig above ----------------
 * The poses are written for a simple rig (pelvis/torso/head/shoulder/elbow/hip/knee). Each frame the rig's
 * world rotations are copied onto the Rocketbox skeleton, after first lining up the limbs' rest directions.
 * Helmet: "Baseball Helmet" by Microsoft (Sketchfab), CC BY 4.0. */
const RBT = window.__MODELS.players_rb; RBT.updateMatrixWorld(true);
const RB_TEX = {}; RBT.traverse(o => { if (o.isMesh && o.material && o.material.name.startsWith('tex_')) RB_TEX[o.material.name.slice(4)] = o.material.map; });
const RB_MAP = [ // rig bone, Rocketbox bone, limb child pair (for rest alignment)
  ['pelvis', 'Bip01_Pelvis'], ['torso', 'Bip01_Spine'], ['head', 'Bip01_Head'],
  ['sh_L', 'Bip01_L_UpperArm', 'el_L', 'Bip01_L_Forearm'], ['el_L', 'Bip01_L_Forearm', 'hand_L', 'Bip01_L_Hand'], ['hand_L', 'Bip01_L_Hand', 'el_L'],
  ['sh_R', 'Bip01_R_UpperArm', 'el_R', 'Bip01_R_Forearm'], ['el_R', 'Bip01_R_Forearm', 'hand_R', 'Bip01_R_Hand'], ['hand_R', 'Bip01_R_Hand', 'el_R'],
  ['hip_L', 'Bip01_L_Thigh', 'kn_L', 'Bip01_L_Calf'], ['kn_L', 'Bip01_L_Calf', 'toe_L', 'Bip01_L_Toe0'], ['toe_L', 'Bip01_L_Foot', 'kn_L'],
  ['hip_R', 'Bip01_R_Thigh', 'kn_R', 'Bip01_R_Calf'], ['kn_R', 'Bip01_R_Calf', 'toe_R', 'Bip01_R_Toe0'], ['toe_R', 'Bip01_R_Foot', 'kn_R'],
];
const rbBones = {}; RBT.traverse(o => { if (o.isBone) rbBones[o.name] = o; });
const wq = o => o.getWorldQuaternion(new T.Quaternion()), wp = o => o.getWorldPosition(new T.Vector3());
// game faces +z with the player's left at +x; check the template the same way and mirror the mapping if needed
if (wp(rbBones.Bip01_L_Thigh).x * REST.hip_L.x < 0) for (const m of RB_MAP) for (let i = 0; i < 4; i++) if (m[i]) m[i] = m[i].replace(/_L(_|$)/, '_#$1').replace(/_R(_|$)/, '_L$1').replace(/_#/, '_R');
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
  const lower = RBT.getObjectByName('rb_lower'), pos = lower.geometry.attributes.position, v = new T.Vector3(), out = {};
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
  c.traverse(n => { if (n.isMesh && n.material && n.material.name.startsWith('tex_')) n.visible = false; });
  return { scene: c, bones };
}
// scratch objects for the per-frame code below: nothing in there allocates
const _q = new T.Quaternion(), _q2 = new T.Quaternion(), _rootQ = new T.Quaternion(), _rootInv = new T.Quaternion(), _dq = new T.Quaternion();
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
    return { src: p.bone[ob], b: rb.bones[rbn], C: RB_C[rbn], R: RB_REST[rbn], chain, pelvis: rbn === 'Bip01_Pelvis' };
  });
}
function syncRb(p) {
  const rb = p.rb; if (!rb) return;
  p.root.updateWorldMatrix(true, false); p.pelvis.updateMatrixWorld(true);   // the rig
  rb.scene.updateWorldMatrix(false, false);
  const rootQ = quatOf(p.root, _rootQ), rootInv = _rootInv.copy(rootQ).invert();
  for (const { src, b, C, R, chain, pelvis } of rb.steps) {
    for (const o of chain) o.updateWorldMatrix(false, false);
    const target = _q.copy(rootInv).multiply(quatOf(src, _q2))             // rig bone, in root space
      .multiply(C).multiply(R);                                           // aligned Rocketbox bone, root space
    b.quaternion.copy(quatOf(b.parent, _dq).invert().multiply(_q2.copy(rootQ).multiply(target)));
    if (pelvis) {                                                        // hips follow the rig's hips
      posOf(p.bone.hip_L, _hip).add(posOf(p.bone.hip_R, _v)).multiplyScalar(0.5);
      b.position.copy(_hip.applyMatrix4(_inv.copy(b.parent.matrixWorld).invert()));
    }
    b.updateWorldMatrix(false, false);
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
const BAG_HALF = 0.19 + 0.01;
const bagIn = v => { const d = _v.copy(v).sub(BAG); return clamp((BAG_HALF - Math.max(Math.abs(d.dot(uH)), Math.abs(d.dot(u2)))) / 0.03, 0, 1); };
// floor under a sole point: the bag's top over the bag (eased in over its edge), the dirt elsewhere
const floorAt = P => (BAG_H + 0.004) * bagIn(P);
const _from = new T.Vector3(), _to = new T.Vector3(), _tq = new T.Quaternion();
function turnBone(b, from, to) {               // rotate bone b about its own joint so world direction `from` becomes `to`
  const w = _dq.setFromUnitVectors(_from.copy(from).normalize(), _to.copy(to).normalize()).multiply(quatOf(b, _tq));
  b.quaternion.copy(quatOf(b.parent, _tq).invert().multiply(w)); b.updateMatrixWorld(true);
}
const _T0 = new T.Vector3(), _H0 = new T.Vector3(), _fv = new T.Vector3(), _Hp = new T.Vector3(), _K = new T.Vector3(), _A = new T.Vector3(), _A1 = new T.Vector3(),
  _d = new T.Vector3(), _e = new T.Vector3(), _K1 = new T.Vector3(), _footQ = new T.Quaternion();
function footOnFloor(g) {                       // the leg's world matrices are up to date here, and turnBone keeps them so
  const T0 = posOf(g.toe, _T0), H0 = posOf(g.heel, _H0);
  // a toe pointed down through the floor tips up about the ankle until it rests on it (never higher than flat);
  // a heel lifting off (push-off) is left alone
  const v = _fv.copy(T0).sub(H0), rise = floorAt(T0) - Math.max(H0.y, floorAt(H0)), L = v.length();
  if (T0.y < floorAt(T0) && v.y < rise) {
    const y1 = clamp(rise, -L * 0.99, L * 0.99), k = Math.sqrt(L * L - y1 * y1) / (Math.hypot(v.x, v.z) || 1e-6);
    turnBone(g.foot, v, _A.set(v.x * k, y1, v.z * k));
    posOf(g.toe, T0); posOf(g.heel, H0);
  }
  const dy = Math.max(floorAt(T0) - T0.y, floorAt(H0) - H0.y);
  if (dy <= 0) return;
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
  const kit = o.kit || 'home', v = o.variant || 'A';
  rb.scene.traverse(n => {
    if (/^rb_upper[AB]$/.test(n.name)) n.visible = n.name === 'rb_upper' + v;
    if (!n.isMesh) return;
    n.castShadow = true; n.receiveShadow = true; n.frustumCulled = false;
    if (n.name === 'rb_helmet') { n.visible = !!o.helmet; n.material = n.material.clone(); n.material.color.set(o.accent ?? 0x1d2f63).multiplyScalar(0.55); }
    const mn = n.material && n.material.name;
    if (kit !== 'home' && (mn === 'rb_upper' + v || mn === 'rb_lower')) {
      const key = (mn === 'rb_lower' ? 'lower' : 'upper' + v) + '_' + kit;
      if (RB_TEX[key]) { n.material = n.material.clone(); n.material.map = RB_TEX[key]; }
    }
  });
  // rest pose: both skeletons standing still, then move the props onto the Rocketbox bones
  reset(p); p.root.updateMatrixWorld(true); syncRb(p);
  const H = rb.bones.Bip01_Head, HL = rb.bones.Bip01_L_Hand, HR = rb.bones.Bip01_R_Hand, SP = rb.bones.Bip01_Spine2;
  // cap: fit the old cap to the Rocketbox head, using the fitted helmet as the size/position reference
  const helm = rb.scene.getObjectByName('rb_helmet');
  const capParts = p.head.children.filter(c => c.isMesh);
  if (o.helmet) capParts.forEach(c => { c.visible = false; });
  else if (capParts.length) {
    rb.scene.updateMatrixWorld(true); p.root.updateMatrixWorld(true);
    const hb = new T.Box3().setFromObject(helm, true), cb = new T.Box3().setFromObject(capParts[0], true);
    const g = new T.Group(); g.position.set((cb.min.x + cb.max.x) / 2, cb.max.y, (cb.min.z + cb.max.z) / 2); p.root.add(g); g.updateMatrixWorld(true);
    capParts.forEach(c => g.attach(c));
    g.scale.setScalar((hb.max.x - hb.min.x) * 0.84 / (cb.max.x - cb.min.x));
    g.position.set((hb.min.x + hb.max.x) / 2, hb.max.y - 0.005, (hb.min.z + hb.max.z) / 2 - 0.01);
    g.updateMatrixWorld(true); H.attach(g);
  }
  for (const c of [...p.bone.hand_L.children]) if (!c.isBone) HL.attach(c);
  if (p.bat) SP.attach(p.bat);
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
}
function ground(p) {
  const d = k => -HIP_Y + L1 * Math.cos(p.hip[k].rotation.x) + L2 * Math.cos(p.hip[k].rotation.x + p.kn[k].rotation.x);
  p.pelvis.position.y = Math.max(d('L'), d('R'));   // every pose is followed by place(), which syncs the skeleton
}
function place(p, pos, h) { p.root.position.set(pos.x, 0, pos.z); p.root.rotation.y = h; syncRb(p); }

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
  // sprint mechanics: the thigh drives well forward but only a little behind the hip, the recovering knee
  // folds tight, the trailing heel kicks up, the arms pump from the shoulder with the elbows near 90 degrees
  p.hip.R.rotation.x = -(0.5 * s + 0.3) * amt; p.hip.L.rotation.x = (0.5 * s - 0.3) * amt;
  p.kn.R.rotation.x = (0.3 + 1.25 * Math.max(0, c) + 0.7 * Math.max(0, -s)) * amt;
  p.kn.L.rotation.x = (0.3 + 1.25 * Math.max(0, -c) + 0.7 * Math.max(0, s)) * amt;
  p.sh.R.rotation.x = (0.75 * s + 0.1) * amt; p.sh.L.rotation.x = (-0.75 * s + 0.1) * amt;
  p.sh.R.rotation.z = 0.08 * amt; p.sh.L.rotation.z = -0.08 * amt;
  p.el.R.rotation.x = -(1.45 - 0.25 * s) * amt; p.el.L.rotation.x = -(1.45 + 0.25 * s) * amt;
  p.torso.rotation.x = 0.22 * amt; p.torso.rotation.y = -0.12 * s * amt; p.head.rotation.x = -0.15 * amt;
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
// first baseman leaping for a high throw: k < 0 gathers for the jump, k in (0, 1] is airborne, glove overhead
function poseJump(p, k) {
  reset(p);
  if (k < 0) {
    const a = -k;
    for (const s of ['L', 'R']) { p.hip[s].rotation.x = -0.55 * a; p.kn[s].rotation.x = 1.0 * a; }
    p.torso.rotation.x = 0.35 * a; p.head.rotation.x = -0.2 * a;
    p.sh.L.rotation.x = -0.9 - 0.4 * a; p.el.L.rotation.x = -0.3; p.sh.R.rotation.x = 0.3 * a; p.el.R.rotation.x = -0.4;
  } else {
    p.hip.L.rotation.x = -0.35 * k; p.kn.L.rotation.x = 0.75 * k; p.hip.R.rotation.x = 0.05; p.kn.R.rotation.x = 0.35 * k;
    p.torso.rotation.x = -0.1 * k; p.head.rotation.x = -0.4 * k;
    p.sh.L.rotation.x = -1.3 - 1.55 * k; p.sh.L.rotation.z = 0.1 + 0.12 * k; p.el.L.rotation.x = -0.15;
    p.sh.R.rotation.x = -0.8 - 1.1 * k; p.el.R.rotation.x = -0.6;
  }
  ground(p);
}
// first baseman tagging the runner: u = 0 just caught the ball, 1 = glove swept down onto the runner
function poseTag(p, u) {
  reset(p);
  for (const s of ['L', 'R']) { p.hip[s].rotation.x = -0.3 - 0.4 * u; p.kn[s].rotation.x = 0.4 + 0.55 * u; }
  p.hip.L.rotation.z = 0.22; p.hip.R.rotation.z = -0.22;
  p.torso.rotation.x = 0.3 + 0.5 * u; p.head.rotation.x = -0.2 - 0.35 * u;
  p.sh.L.rotation.x = -(1.35 - 0.3 * u); p.el.L.rotation.x = -0.25;
  p.sh.R.rotation.x = -(1.1 - 0.25 * u); p.el.R.rotation.x = -0.9;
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

const HOMETEAM = { jersey: 0xf3f0e8, pants: 0xf3f0e8, accent: 0xa8232a, cap: true, glove: true, team: 'Hawks', numColor: '#a8232a', numEdge: '#13254a' };
const fig = {
  F1B: makePlayer({ ...HOMETEAM, number: '3', variant: 'A' }),
  SS: makePlayer({ ...HOMETEAM, number: '6', variant: 'B' }),
  '3B': makePlayer({ ...HOMETEAM, number: '5', variant: 'A' }),
  '2B': makePlayer({ ...HOMETEAM, number: '4', variant: 'B' }),
  P: makePlayer({ ...HOMETEAM, number: '1', variant: 'B' }),
  C: makePlayer({ ...HOMETEAM, number: '2', variant: 'A', capColor: 0x1b1d22 }),
  U: makePlayer({ kit: 'ump', variant: 'A', jersey: 0x1b2434, pants: 0x5d636b, accent: 0x1b2434, stripe: 0x5d636b, button: 0x1b2434, capColor: 0x111317, cap: true }),
  R: makePlayer({ kit: 'away', variant: 'B', jersey: 0xa7abb2, pants: 0xa7abb2, accent: 0x1d2f63, helmet: true, bat: true, team: 'Mariners', number: '17', numColor: '#1d2f63', numEdge: '#ffffff' }),
  LF: makePlayer({ ...HOMETEAM, variant: 'B' }), CF: makePlayer({ ...HOMETEAM, variant: 'A' }), RF: makePlayer({ ...HOMETEAM, variant: 'B' }),
};
const SPOT = { SS: V(9, 0, 32), '3B': V(18, 0, 24.5), '2B': V(-10.5, 0, 35), P: V(0, 0, 18.4) };

/* ball, trail, dust */
const ballMat = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666, roughness: 0.4 });
const ball = new T.Group(); scene.add(ball);
for (const n of ['ball', 'seam']) { const m = new T.Mesh(PART[n].geometry, n === 'ball' ? ballMat : mat(0xc4232b, 0.6)); m.castShadow = true; ball.add(m); }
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
const JUMP = 0.3, TAG_DT = 0.24;            // jump: catch at the top, foot back on the bag JUMP later; tag: swipe time
const rot = (v, a) => V(v.x * Math.cos(a) + v.z * Math.sin(a), 0, -v.x * Math.sin(a) + v.z * Math.cos(a));
function makePlay(i, pulledLeft, force) {
  const diff = i / 9;
  const maxD = lerp(0.2, 0.04, diff), minD = Math.max(0.006, maxD * 0.18);
  let mag = rand(minD, maxD), sign = Math.random() < 0.5 ? 1 : -1;
  // situations: a clean catch, the foot pulled off the bag, a dropped ball, a leap for a high throw, a swipe tag
  const r = Math.random();
  let kind = 'normal';
  if (i >= 4 && pulledLeft && r < 0.2) kind = 'pulled';
  else if (i >= 4 && r < 0.38) kind = 'tag';
  else if (i >= 3 && r < 0.53) kind = 'jump';
  else if (i >= 2 && r < 0.64) kind = 'drop';
  if (force) kind = force;                     // debug hook
  const pulled = kind === 'pulled';
  if (pulled) { sign = 1; mag = rand(0.05, 0.13); }
  // the pitcher fielding a bunt in front of the umpire is the easy read, so it comes up less often
  const who = pick(['SS', 'SS', 'SS', '3B', '3B', '2B', '2B', 'P']);
  const th = THROWERS[who];
  const p = {
    idx: i, diff, kind, who, th, pulled, low: kind === 'normal' && Math.random() < 0.3,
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
  const R = fig.R; poseRun(R, PHI_C); place(R, V(0, 0, 0), heading(RUN));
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
    p.hTag = heading(FOUL.clone().addScaledVector(uH, 0.3));
    poseTag(F, 1); place(F, V(0, 0, 0), p.hTag);
    p.tagRoot = p.contact.clone().sub(flat(wpos(F.glove)));
    p.hCatch = heading(flat(th.field.clone().sub(p.tagRoot)));
    p.f1Ready = p.tagRoot.clone(); p.hReady = p.hCatch;
  } else {
    poseStretch(F, 0, p.low); place(F, V(0, 0, 0), p.hT);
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
  poseStretch(F, 1, p.low); place(F, V(0, 0, 0), p.hT);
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
// catcher, plate umpire and outfielders hold one pose all game: set it once instead of every frame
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
  const th = p.th;
  if (!parked) { parked = true; parkExtras(); }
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
      place(F, p.f1Start.clone().lerp(p.f1Ready, ease(u)), lerp(heading(p.f1Ready.clone().sub(p.f1Start)), p.hReady, ease((u - 0.6) / 0.4)));
    } else if (p.kind === 'tag') {
      if (t < p.tB) { poseStretch(F, 0.6 * ease((t - (p.tB - 0.45)) / 0.45), false); place(F, p.tagRoot, p.hCatch); }
      else {
        const u = ease((t - p.tB) / TAG_DT) - 0.4 * ease((t - p.tK - 0.35) / 0.5);
        poseTag(F, u);
        place(F, p.tagRoot, p.hCatch + angDiff(p.hCatch, p.hTag) * ease((t - p.tB) / TAG_DT));
      }
    } else if (p.kind === 'jump') {
      const t0 = p.tB - JUMP; let y = 0;
      if (t < t0 - 0.28) poseStretch(F, 0, false);
      else if (t < t0) poseJump(F, -ease((t - (t0 - 0.28)) / 0.28));
      else if (t < p.tK) { const u = (t - p.tB) / JUMP; y = 0.5 * (1 - u * u); poseJump(F, 1 - 0.3 * Math.abs(u)); }
      else poseJump(F, -0.6 * (1 - ease((t - p.tK) / 0.45)));
      place(F, V(0, 0, 0), p.hT);
      const toe = flat(wpos(F.tip.R));
      F.root.position.copy(p.anchor0).addScaledVector(u2, 0.13).sub(toe);
      F.root.position.y = y; syncRb(F);
    } else {
      let s;
      if (t < p.tB - 0.45) s = 0;
      else if (t < p.tB) s = ease((t - (p.tB - 0.45)) / 0.45);
      else s = 1 - 0.35 * ease((t - p.tB - 0.6) / 0.6);
      poseStretch(F, s, p.low);
      if (p.kind === 'drop' && t > p.tB) {          // the ball is loose: he looks down for it
        const k = ease((t - p.tB - 0.08) / 0.3);
        F.head.rotation.x += 0.6 * k; F.torso.rotation.x += 0.3 * k; F.sh.L.rotation.x += 0.5 * k;
      }
      const anchor = p.pulled ? p.anchor0.clone().lerp(p.anchor1, ease((t - p.tP) / 0.1)) : p.anchor0;
      place(F, V(0, 0, 0), p.hT);
      const toe = flat(wpos(F.tip.R));
      F.root.position.copy(anchor).sub(toe);
      if (p.pulled && t > p.tP && t < p.tP + 0.12) F.root.position.y = Math.sin((t - p.tP) / 0.12 * Math.PI) * 0.06;
      syncRb(F);
    }
  }
  // runner (batter)
  {
    const R = fig.R;
    if (t < p.tS) {
      poseSwing(R, t - p.tHit);
      if (R.bat) R.bat.visible = true;
      place(R, p.S, Math.PI / 2);
    } else {
      if (R.bat) R.bat.visible = false;
      const s = runnerDist(p, t);
      const phi = PHI_C + (s - p.D) / 2.1 * Math.PI;
      const amt = t > p.tR + p.rStop ? 0.15 : t > p.tR ? lerp(1, 0.35, (t - p.tR) / p.rStop) : clamp((t - p.tS) / 0.3 + 0.4, 0, 1);
      poseRun(R, phi, amt);
      const h0 = Math.PI / 2, h1 = heading(RUN);
      place(R, p.S.clone().addScaledVector(RUN, s), lerp(h0, h1, ease((t - p.tS) / 0.25)));
      if (t > p.tR + 0.4) R.head.rotation.y = -0.6 * ease((t - p.tR - 0.4) / 0.4); // looks at the umpire
    }
  }
  if (!p.ready) return;
  // ball
  let bp = null, flying = false;
  const P = fig.P, TH = fig[p.who], F = fig.F1B;
  if (t < p.tPitch) bp = wpos(P.hand.R);
  else if (t < p.tHit) bp = p.pitchPt.clone().lerp(V(-0.1, 0.85, 0.35), (t - p.tPitch) / (p.tHit - p.tPitch));
  else if (t < p.tField) {
    const u = (t - p.tHit) / (p.tField - p.tHit);
    const a = V(-0.2, 0.3, 0.6);
    bp = a.clone().lerp(p.fieldPt, u);
    const bunt = p.who === 'P';
    bp.y = lerp(a.y, p.fieldPt.y, u) + Math.abs(Math.sin(u * Math.PI * (bunt ? 2 : 3.5))) * (bunt ? 0.25 : 1.2) * (1 - u);
  } else if (t < p.tRel - 0.35) bp = wpos(TH.glove);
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
  const d = p.release.distanceTo(p.target);
  const v = p.release.clone().lerp(p.target, u); v.y += d * 0.022 * 4 * u * (1 - u);
  return v;
}
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

/* ---------------- cameras ---------------- */
function liveCam(t) {
  const p = play;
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
  cam.fov = lerp(52, p.uFov, ease((t - p.tField) / 0.6));
  cam.position.copy(pos);
  cam.lookAt(look);
  cam.updateProjectionMatrix();
}
function replayCams() {
  const p = play;
  cam.fov = 42;
  cam.position.copy(BAG).addScaledVector(FOUL, 4.6).addScaledVector(uH, 1.6).setY(1.5);
  cam.lookAt(BAG.clone().addScaledVector(u2, 0.4).setY(0.5));
  cam.updateProjectionMatrix();
  const side = V(-p.dirT.z, 0, p.dirT.x); if (side.dot(FOUL) > 0) side.negate();
  camA.position.copy(p.keyPt).addScaledVector(side, 1.5).addScaledVector(p.dirT, 0.5); camA.position.y += 0.55;
  camA.lookAt(p.keyPt); camA.updateProjectionMatrix();
  camB.position.copy(CONTACT).addScaledVector(FOUL, 1.1).addScaledVector(uH, 0.25).setY(0.3);
  camB.lookAt(BAG.clone().setY(0.06)); camB.updateProjectionMatrix();
}
let titleAngle = 0;
function titleCam(dt) {
  titleAngle += dt * 0.07;
  const c = V(-4, 0, 18);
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
  tag: w => { noise(w, 0.05, 'lowpass', 700, 0.8, 0.9); },
  step: w => { tone(w, 120, 60, 0.08, 0.55); noise(w, 0.05, 'lowpass', 400, 0.5, 0.35); },
  bounce: w => { noise(w, 0.03, 'bandpass', 600, 1, 0.3); },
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
    if (p.kind === 'tag') sfx('tag', lead + p.tK);
    if (p.kind === 'jump') sfx('step', lead + p.tK);
    if (p.kind === 'drop') sfx('bounce', lead + p.tB + 0.42);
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
    pts = 300 + Math.round(close * 800) + Math.round(speed * 300) + (p.kind !== 'normal' ? 300 : 0) + Math.min(streak - 1, 5) * 80;
  }
  score += pts;
  results.push({ correct, timeout, pts, rt, delta: p.delta, call: p.call, you: call, pulled: p.pulled, kind: p.kind });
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
  else if (!correct) main = p.pulled ? '腳離壘了！' : p.kind === 'drop' ? '球掉了！' : ms < 30 ? '差一點點…' : '誤判！';
  else if (p.pulled) main = '眼尖！腳離壘';
  else if (p.kind === 'drop') main = '看到漏接了！';
  else main = ms < 25 ? '千鈞一髮！' : ms < 60 ? '毫釐之間！' : ms < 110 ? '看得一清二楚！' : '正確判決！';
  $('bnMain').textContent = main;
  $('bnPts').textContent = correct ? `+${fmt(pts)} 分` + (streak > 1 ? `　${streak} 連擊` : '') : (p.pulled ? '一壘手接球前腳已離開壘包' : p.kind === 'drop' ? '一壘手沒接穩，跑者安全上壘' : p.kind === 'tag' ? '觸殺：看手套碰到跑者和腳踩壘哪個先' : p.kind === 'jump' ? '跳接：要等一壘手的腳落回壘包' : '下一球扳回來！');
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
  $('replayDelta').textContent = diffText(p) + (p.pulled ? '・腳離壘' : '');
  $('btnSkip').style.display = 'block';
  $('insetA').querySelector('span').textContent = p.kind === 'jump' ? '一壘手落地' : p.kind === 'tag' ? '觸殺' : '手套';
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
  camA.updateProjectionMatrix(); camB.updateProjectionMatrix();
  const k = Math.min(INSET_RES, renderer.getPixelRatio());
  for (const rt of insetRT) rt.setSize(Math.max(2, Math.round(r[0].w * k)), Math.max(2, Math.round(r[0].h * k)));
  insetTick = 0;
}
window.addEventListener('resize', resize);

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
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
      if (!r.popped && r.t >= p.tK) { r.popped = true; sfx(p.kind === 'tag' ? 'tag' : p.kind === 'jump' ? 'step' : 'pop'); markInset('insetA', p.tK <= p.tR); }
      if (!r.thudded && r.t >= p.tR) { r.thudded = true; sfx('thud'); markInset('insetB', p.tR < p.tK); }
    } else if ((r.hold += dt) > 1.6) { r.t = r.a - 0.85; r.hold = 0; r.popped = r.thudded = false; $('insetA').classList.remove('hit'); $('insetB').classList.remove('hit'); }
    update(r.t);
  }
  render();
}
function markInset(id, first) {
  const p = play, el = $(id); el.classList.add('hit');
  el.querySelector('em').textContent = id === 'insetA' && p.kind === 'drop' ? '漏接！' : first ? '先到！' : `晚 ${Math.round(Math.abs(p.delta) * 1000)} ms`;
}
let debugCam = null, debugT = null;
function render() {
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
$('btnStart').onclick = startGame;
$('btnStart').disabled = false; $('btnStart').textContent = '開始挑戰';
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
window.__fbu = { liveCam: t => liveCam(t), project: v => { cam.updateMatrixWorld(); return v.clone().project(cam); }, debugCam: v => { debugCam = v; }, debugT: v => { debugT = v; }, update: t => update(t), makePlay: (i, pl, k) => makePlay(i, pl, k), fig: () => fig, get state() { return state; }, get play() { return play; }, decide, nextPlay, startGame, get results() { return results; } };

resize();
refreshStats();
requestAnimationFrame(frame);
};
