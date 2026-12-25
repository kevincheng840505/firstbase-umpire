/* The ballpark at night: field shader, stands with baked light, instanced spectators, floodlights and sky.
 * window.__buildPark(T, renderer, scene, models) adds everything to the scene and returns { sun, crowd(level), tick(seconds) }.
 * The models come from tools/blender/build_stadium.py, build_crowd.py and bake_ground.py. */
window.__buildPark = (T, renderer, scene, M) => {
'use strict';
const V = (x, y, z) => new T.Vector3(x, y, z);
const FOG = new T.Color(0x121b2b);
const aniso = renderer.capabilities.getMaxAnisotropy();
const image = (img, srgb = true, tile = false) => {
  const t = new T.Texture(img);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  if (tile) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = aniso; t.needsUpdate = true; return t;
};
scene.fog = new T.Fog(FOG, 90, 520);
scene.background = FOG;

/* ---------------- seats.bytes: the spectators and the banks of floodlights ---------------- */
const people = [], lamps = [];
{
  const d = new DataView(M.seats);
  for (let o = 0; o + 12 <= d.byteLength; o += 12) {
    const r = { x: -d.getInt16(o, true) / 100, y: d.getInt16(o + 2, true) / 100, z: d.getInt16(o + 4, true) / 100, who: d.getUint8(o + 6), light: d.getUint8(o + 7),
      face: -d.getInt16(o + 8, true) * Math.PI / 180, zone: d.getUint8(o + 10), rnd: d.getUint8(o + 11) };
    (r.zone === 9 ? lamps : people).push(r);
  }
}

/* ---------------- light ---------------- */
const relight = () => { // reflections: a dark sky ringed by floodlights over a lit field, prefiltered once
  const env = new T.Scene(), g = new T.SphereGeometry(50, 48, 32), col = [], pos = g.attributes.position;
  const c = new T.Color(), sky = new T.Color(0x0c1524), stands = new T.Color(0x4a4c52), field = new T.Color(0x4f6636);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y < 0) c.copy(field); else if (y < 0.3) c.copy(stands).lerp(sky, y / 0.3 * 0.7); else c.copy(sky);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  env.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
  const lampMat = new T.MeshBasicMaterial({ color: new T.Color(0xfff6e6).multiplyScalar(34) });
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + 0.3, m = new T.Mesh(new T.BoxGeometry(7, 2.6, 0.4), lampMat);
    m.position.set(Math.cos(a) * 37, 21, Math.sin(a) * 37); m.lookAt(0, 0, 0); env.add(m);
  }
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture;
  scene.environmentIntensity = 0.62;
  pm.dispose();
};
relight();
const sun = new T.DirectionalLight(0xfff4e2, 2.5);          // the bank above the third-base stands: the one light that casts shadows
const MID = V(-7, 0, 22);                                      // the shadow map covers the infield
sun.position.copy(MID).add(V(34, 44, -26));
sun.target.position.copy(MID);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -31, right: 31, top: 27, bottom: -27, near: 5, far: 130 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2.5;
scene.add(sun, sun.target);
for (const [x, y, z, k] of [[-46, 40, -6, 0.75], [-30, 42, 90, 0.7], [58, 44, 66, 0.55]]) {
  const l = new T.DirectionalLight(0xf0f4ff, k); l.position.set(x, y, z).sub(V(0, 0, 19)); scene.add(l);
}

/* ---------------- shared GLSL ---------------- */
const FINISH = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';
const fogU = { fogColor: { value: FOG }, fogNear: { value: 90 }, fogFar: { value: 520 } };

/* ---------------- sky ---------------- */
{
  const sky = new T.Mesh(new T.SphereGeometry(540, 32, 20), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 d;
      float h(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        vec3 n = normalize(d); float y = max(n.y, 0.0);
        vec3 c = mix(vec3(0.030, 0.042, 0.075), vec3(0.0035, 0.007, 0.020), pow(y, 0.45));
        c += vec3(0.055, 0.045, 0.040) * exp(-y * 9.0);                       // the city's glow
        vec2 g = vec2(atan(n.z, n.x) * 90.0, n.y * 120.0), id = floor(g);
        float s = step(0.988, h(id)) * smoothstep(0.32, 0.0, length(fract(g) - 0.5)) * smoothstep(0.25, 0.7, y);
        gl_FragColor = vec4(c + s * 0.22, 1.0);
        ${FINISH}
      }`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
}

/* ---------------- stands, scoreboard, skyline: one mesh, one atlas, light baked into the vertex colours ---------------- */
const park = M.ballpark, part = n => { let r = null; park.traverse(o => { if (!r && o.isMesh && (o.name === n || o.parent.name === n)) r = o; }); return r; };
const stands = part('ballpark'), net = part('net'), field = part('ground');
stands.material = new T.ShaderMaterial({
  uniforms: { map: { value: Object.assign(image(M.ballparkTex), { flipY: false }) }, ...fogU }, vertexColors: true, side: T.DoubleSide,
  vertexShader: `varying vec2 vUv0; varying vec4 vC; varying float vZ;
    void main() { vUv0 = uv; vC = color; vec4 p = modelViewMatrix * vec4(position, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p; }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 fogColor; uniform float fogNear, fogFar; varying vec2 vUv0; varying vec4 vC; varying float vZ;
    void main() {
      vec3 t = texture2D(map, vUv0).rgb;
      vec3 c = t * (vC.rgb * vC.rgb * 1.7 + vC.a * mix(1.5, 0.35, smoothstep(140.0, 260.0, vZ)) + 0.02);
      gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogNear, fogFar, vZ) * (1.0 - 0.6 * vC.a)), 1.0);
      ${FINISH}
    }`,
});
stands.material.vertexAlphas = true;
{ // backstop netting: thin cords that melt into an even haze with distance
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 3.4; g.strokeRect(0, 0, 64, 64);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = aniso; t.repeat.set(7, 7);
  net.material = new T.MeshBasicMaterial({ color: 0x20262a, map: t, transparent: true, opacity: 0.42, depthWrite: false, side: T.DoubleSide });
  net.renderOrder = 3;
}

/* ---------------- the field ---------------- */
const MOUND_H = 0.25;
const ground = new T.MeshStandardMaterial({ roughness: 0.93, metalness: 0, envMapIntensity: 0.75 });
ground.defines = { USE_UV: '' };
ground.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, { tGrass: { value: image(M.grass, true, true) }, tClay: { value: image(M.clay, true, true) }, tN: { value: image(M.groundN, false, true) } });
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    uniform sampler2D tGrass, tClay, tN; varying vec3 vW;
    float seg(vec2 p, vec2 a, vec2 b) { vec2 q = b - a; return length(p - a - q * clamp(dot(p - a, q) / dot(q, q), 0.0, 1.0)); }
    float boxEdge(vec2 p, vec2 c, vec2 h) { vec2 q = abs(p - c) - h; return abs(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0)); }
    float chalk(float d, float w, float e) { return 1.0 - smoothstep(w - e, w + e, d); }`)
    .replace('#include <map_fragment>', `
    vec2 p = vec2(-vW.x, vW.z);                                             // plan view, first base at +x
    float px = max(length(fwidth(p)), 1e-4), dist = length(vViewPosition);
    float n1 = texture2D(tN, p / 31.0).b - 0.5, n2 = texture2D(tN, p / 7.3 + 0.31).b - 0.5, n3 = texture2D(tN, p / 1.9 + 0.7).b - 0.5;
    vec4 bump = texture2D(tN, p * 0.5);
    // turf: blades close up, a mowing pattern that flips with the viewing direction, slow changes in colour
    vec2 q = vec2(p.x * 0.83 - p.y * 0.56, p.x * 0.56 + p.y * 0.83);
    vec3 turf = mix(texture2D(tGrass, p * 0.95).rgb, texture2D(tGrass, q * 0.61 + 0.4).rgb, smoothstep(-0.12, 0.12, n2));
    vec2 md = vec2(0.7071), toEye = normalize(vec2(-cameraPosition.x, cameraPosition.z) - p + 1e-3);
    float w1 = 0.12 + px * 0.35, s1 = smoothstep(-w1, w1, sin(dot(p, md) * 0.5236)), s2 = smoothstep(-w1, w1, sin(dot(p, md.yx * vec2(-1.0, 1.0)) * 0.5236));
    float mow = (s1 * 2.0 - 1.0) * (0.045 + 0.10 * dot(toEye, md)) + (s2 * 2.0 - 1.0) * (0.035 + 0.07 * dot(toEye, md.yx * vec2(-1.0, 1.0)));
    turf *= (1.0 + mow) * (1.0 + 0.55 * n1 + 0.45 * n2);
    turf = mix(turf, turf * vec3(1.16, 1.02, 0.80), clamp(0.35 + n1 * 1.6 - n2, 0.0, 1.0) * 0.45);
    // clay: grit close up, raked and watered patches, worn paths between the bases
    vec3 clay = mix(texture2D(tClay, p * 0.5).rgb, texture2D(tClay, q * 0.31 + 0.2).rgb, 0.4) * (1.0 + 0.8 * n1 + 0.5 * n2);
    vec2 b1 = vec2(19.4), b2 = vec2(0.0, 38.8), b3 = vec2(-19.4, 19.4), mc = vec2(0.0, 18.4);
    float wear = 0.16 * (exp(-pow(seg(p, vec2(0.0), b1) / 0.7, 2.0)) + exp(-pow(seg(p, b1, b2) / 0.7, 2.0)) + exp(-pow(seg(p, b2, b3) / 0.7, 2.0)) + exp(-pow(seg(p, b3, vec2(0.0)) / 0.7, 2.0)))
      + 0.14 * (exp(-dot(p - b1, p - b1) / 2.2) + exp(-dot(p, p) / 2.6) + exp(-dot(p - mc, p - mc) / 1.2));
    clay *= 1.0 - min(wear * (1.0 + n3 * 1.5), 0.32);
    // where clay meets turf
    float rag = (n3 * 0.16 + n2 * 0.10) , soft = max(px, 0.025);
    float wedge = (p.y + 1.8 - abs(p.x)) * 0.7071, arc = 29.0 - length(p - mc), inner = (17.95 - abs(p.x) - abs(p.y - 19.4)) * 0.7071;
    float dClay = min(min(wedge, arc), -inner);
    dClay = max(dClay, max(3.96 - length(p), 2.74 - length(p - mc)));
    dClay = max(dClay, 2.9 - min(length(p - b1), min(length(p - b2), length(p - b3))));
    dClay = max(dClay, 4.7 - vUv.x);                                        // warning track
    float isClay = smoothstep(-soft, soft, dClay + rag);
    turf = mix(vec3(dot(turf, vec3(0.3, 0.6, 0.1))), turf, 0.84) * 0.80; clay = mix(vec3(dot(clay, vec3(0.3, 0.6, 0.1))), clay, 0.80) * 0.92;
    diffuseColor.rgb = mix(turf, clay, isClay) * (1.0 - 0.28 * exp(-pow((dClay + rag) / 0.06, 2.0)) * (1.0 - smoothstep(0.02, 0.2, px)));
    // chalk
    float ce = max(px * 0.7, 0.006), li = 0.0;
    if (p.y > 0.3) li = chalk(abs(abs(p.x) - p.y) * 0.7071, 0.05, ce);
    li = max(li, chalk(boxEdge(p, vec2(-1.36, 0.31), vec2(0.61, 0.915)), 0.038, ce));
    li = max(li, chalk(boxEdge(p, vec2(1.36, 0.31), vec2(0.61, 0.915)), 0.038, ce));
    vec2 off = vec2(0.6435, -0.6435);
    li = max(li, max(chalk(seg(p, b1 * 0.5 + off, b1 + off), 0.05, ce), chalk(seg(p, b1 + off, b1), 0.05, ce)));
    li *= smoothstep(-0.42, -0.12, bump.b - 0.5 + n3 * 0.5) * (0.86 + 0.3 * n2);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.79, 0.75), clamp(li, 0.0, 1.0));`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    { vec2 b = (bump.rg - 0.5) * vec2(-1.0, 1.0) * 1.5 * mix(0.35, 1.0, isClay) * (1.0 - smoothstep(10.0, 45.0, dist));
      normal = normalize(normal + (viewMatrix * vec4(b.x, 0.0, b.y, 0.0)).xyz); }`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.86, 0.97, isClay);');
};
field.geometry.computeVertexNormals();
field.material = ground; field.receiveShadow = true;
{ // mound: 18 ft across, 10 in high, flat on top, sloping toward home; the same material carries on over it
  const g = new T.CircleGeometry(2.75, 56, 0, Math.PI * 2), rings = 14, seg = 56, pos = [], uv = [], idx = [];
  for (let r = 0; r <= rings; r++) for (let s = 0; s <= seg; s++) {
    const rr = r / rings * 2.75, a = s / seg * Math.PI * 2, k = Math.min(1, Math.max(0, (2.75 - rr) / 2.0));
    pos.push(Math.cos(a) * rr, MOUND_H * k * k * (3 - 2 * k) + 0.004, Math.sin(a) * rr); uv.push(40, 40);
    if (r < rings && s < seg) { const i = r * (seg + 1) + s, j = i + seg + 1; idx.push(i, i + 1, j, i + 1, j + 1, j); }
  }
  g.dispose();
  const m = new T.BufferGeometry(); m.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); m.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); m.setIndex(idx); m.computeVertexNormals();
  const o = new T.Mesh(m, ground); o.position.set(0, 0, 18.4); o.receiveShadow = true; scene.add(o);
}
{ // bags, plate and pitching rubber
  const white = new T.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.62 });
  const slab = (pts, h, bevel) => {
    const s = new T.Shape(pts.map(p => new T.Vector2(p[0], p[1])));
    const g = new T.ExtrudeGeometry(s, { depth: h - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, steps: 1 });
    g.rotateX(-Math.PI / 2); return g;
  };
  const sq = 0.19, bag = slab([[-sq, -sq], [sq, -sq], [sq, sq], [-sq, sq]], 0.06, 0.014);
  // first and third sit inside the infield corner, second is centred on its corner
  for (const [x, z] of [[-19.4 + 0.19 * Math.SQRT2, 19.4], [0, 38.8], [19.4 - 0.19 * Math.SQRT2, 19.4]]) {
    const m = new T.Mesh(bag, white); m.position.set(x, 0, z); m.rotation.y = Math.PI / 4; m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  const k = 0.2159, plate = new T.Mesh(slab([[-k, -k * 2], [k, -k * 2], [k, -k], [0, 0], [-k, -k]], 0.012, 0.004), white);
  plate.receiveShadow = true; scene.add(plate);
  const rub = new T.Mesh(slab([[-0.305, -0.076], [0.305, -0.076], [0.305, 0.076], [-0.305, 0.076]], 0.02, 0.005), white);
  rub.position.set(0, MOUND_H, 18.4); rub.receiveShadow = true; scene.add(rub);
}

/* ---------------- spectators: one upright card per seat, drawn in one call ---------------- */
const crowdU = { map: { value: image(M.crowd) }, time: { value: 0 }, mood: { value: 0 }, ...fogU };
{
  const n = people.length, g = new T.InstancedBufferGeometry(), at = new Float32Array(n * 3), data = new Float32Array(n * 4);
  people.forEach((s, i) => { at.set([s.x, s.y, s.z], i * 3); data.set([s.who, (s.light / 255) ** 2 * 2, s.rnd / 255, s.zone], i * 4); });
  g.setAttribute('position', new T.Float32BufferAttribute([-0.55, 0, 0, 0.55, 0, 0, 0.55, 2.2, 0, -0.55, 2.2, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('at', new T.InstancedBufferAttribute(at, 3)); g.setAttribute('data', new T.InstancedBufferAttribute(data, 4)); g.instanceCount = n;
  const m = new T.Mesh(g, new T.ShaderMaterial({
    uniforms: crowdU, alphaToCoverage: true, side: T.DoubleSide,
    vertexShader: `attribute vec3 at; attribute vec4 data; uniform float time, mood; varying vec2 vU; varying float vL, vZ;
      void main() {
        float r = data.z, r2 = fract(r * 57.31 + data.x * 0.37);
        // a few people always clap or lean in; the livelier the crowd, the more get up
        float beat = fract(r * 13.7 + time * (0.05 + 0.06 * r2)), row = beat < 0.55 ? 0.0 : beat < 0.93 ? 1.0 : 2.0;
        if (data.w < 2.5 && mood > r2) row = mood * 0.9 > r ? 3.0 : 2.0;
        float hop = row > 1.5 ? abs(sin(time * (7.0 + 3.0 * r) + r * 40.0)) * (row > 2.5 ? 0.12 : 0.03) * mood : 0.0;
        vU = vec2((data.x + position.x / 1.1 + 0.5) / 16.0, (3.0 - row + position.y / 2.2) / 4.0);
        vec2 d = normalize(cameraPosition.xz - at.xz);
        vec3 w = at + vec3(d.y, 0.0, -d.x) * position.x * (0.95 + 0.1 * r) + vec3(0.0, position.y * (0.95 + 0.1 * r2) + hop, 0.0);
        vL = data.y; vec4 p = viewMatrix * vec4(w, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 fogColor; uniform float fogNear, fogFar; varying vec2 vU; varying float vL, vZ;
      void main() {
        vec4 t = texture2D(map, vU); if (t.a < 0.3) discard;
        vec3 c = mix(vec3(dot(t.rgb, vec3(0.3, 0.59, 0.11))), t.rgb, 0.8) * (vL * 1.25 + 0.05);
        gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogNear, fogFar, vZ)), smoothstep(0.3, 0.6, t.a));
        ${FINISH}
      }`,
  }));
  m.frustumCulled = false; scene.add(m);
}

/* ---------------- floodlight glare ---------------- */
{
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,250,240,0.95)'); gr.addColorStop(0.12, 'rgba(255,246,230,0.45)'); gr.addColorStop(0.4, 'rgba(200,215,255,0.10)'); gr.addColorStop(1, 'rgba(160,190,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const pos = new Float32Array(lamps.length * 3); lamps.forEach((l, i) => pos.set([l.x, l.y, l.z], i * 3));
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  const p = new T.Points(geo, new T.PointsMaterial({ map: new T.CanvasTexture(c), size: 15, sizeAttenuation: true, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
  p.frustumCulled = false; p.renderOrder = 5; scene.add(p);
}
scene.add(park);

let mood = 0.04, target = 0.04, last = 0;
return { relight,
  sun, moundHeight: MOUND_H,
  /** how worked up the spectators are, 0..1; they get there gradually */
  crowd(level) { target = level; },
  tick(seconds) {
    const dt = Math.min(0.1, Math.max(0, seconds - last)); last = seconds;
    mood += (target - mood) * Math.min(1, dt * (target > mood ? 5 : 0.8));
    crowdU.time.value = seconds % 1000; crowdU.mood.value = mood;
  },
};
};
