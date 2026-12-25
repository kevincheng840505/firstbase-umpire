'use strict';
/* Runs the real game in Node: the scripts inlined in index.html, with src/game.js in place of the bundled copy,
 * against a stub DOM and a stub WebGL renderer. three.js, the models and all of the game's logic are the real thing.
 * Time, timers, animation frames and Math.random belong to the harness, so tests are deterministic. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');

function makeElement(id) {
  const classes = new Set(), listeners = {}, kids = {};
  const el = {
    id, style: {}, children: [], textContent: '', innerHTML: '', disabled: false, hidden: false, attrs: {},
    clientWidth: 430, clientHeight: 560, width: 0, height: 0, _cls: '',
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: c => classes.has(c), toggle: (c, on = !classes.has(c)) => (on ? classes.add(c) : classes.delete(c), on),
    },
    appendChild(c) { this.children.push(c); return c; },
    querySelector(s) { return kids[s] || (kids[s] = makeElement(s)); },
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener() {},
    dispatch(t, ev = {}) { (listeners[t] || []).forEach(f => f(ev)); },
    getContext() { return ctx2d(); }, focus() {},
  };
  Object.defineProperty(el, 'parentElement', { get() { return this._parent || (this._parent = makeElement('parent')); } });
  return el;
}
function ctx2d() {
  return new Proxy({}, { get: (t, k) => {
    if (k in t) return t[k];
    if (k === 'createImageData' || k === 'getImageData') return (...a) => ({ data: new Uint8ClampedArray(a[a.length - 2] * a[a.length - 1] * 4) });
    if (/Gradient$/.test(k)) return () => ({ addColorStop() {} });
    return () => {};
  } });
}
function makeImage(shouldFail) {            // <img>: "loads" on the next tick, no pixels
  const im = makeElement('img');
  let src = '';
  Object.defineProperty(im, 'src', { get: () => src, set(v) { src = v; setImmediate(() => { const t = shouldFail() ? 'error' : 'load'; im.dispatch(t); if (im['on' + t]) im['on' + t]({}); }); } });
  im.decode = () => new Promise((ok, no) => setImmediate(() => (shouldFail() ? no(new Error('image')) : ok())));
  im.complete = true; im.width = im.height = im.naturalWidth = 4;
  return im;
}
function seeded(a) {                          // mulberry32
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/** Boot the page. opts: game (path of game.js), html (path of the bundle), seed, beforeLoader(window) to sabotage the load. */
async function boot(opts = {}) {
  const html = fs.readFileSync(opts.html || path.join(ROOT, 'index.html'), 'utf8');
  const game = fs.readFileSync(opts.game || path.join(ROOT, 'src/game.js'), 'utf8');
  const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
  const gameAt = scripts.findIndex(s => s.includes('window.__startGame = () => {'));
  if (gameAt < 0) throw new Error('game script not found in index.html');
  const bundledGame = scripts[gameAt]; scripts[gameAt] = game;

  const page = html.slice(html.indexOf('<body>'), html.indexOf('<script>')), els = new Map(), docL = {}, winL = {}, errors = [];
  let now = 1000, raf = [], timers = [], timerId = 1, live = false, imageFail = false, renders = 0, reloads = 0;
  const document = {
    hidden: false, body: makeElement('body'),
    getElementById: id => {                    // only the ids the page really has, with their classes and state
      if (!els.has(id)) {
        const tag = page.match(new RegExp(`<[^>]*\\bid="${id}"[^>]*>`));
        const el = tag && makeElement(id);
        if (el) { ((tag[0].match(/\bclass="([^"]*)"/) || [])[1] || '').split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c)); el.disabled = /\sdisabled\b/.test(tag[0]); }
        els.set(id, el);
      }
      return els.get(id);
    },
    createElement: t => t === 'img' ? makeImage(() => imageFail) : makeElement(t),
    createElementNS: (_, t) => t === 'img' ? makeImage(() => imageFail) : makeElement(t),
    addEventListener: (t, f) => (docL[t] = docL[t] || []).push(f),
    querySelector: () => makeElement('q'),
  };
  const storage = new Map([['fbu-warm', '1']]);     // somebody who has had the warm-up balls
  const g = {
    document, navigator: { userAgent: 'node' }, console: { log() {}, warn() {}, info() {}, error: (...a) => errors.push(a) },
    localStorage: { getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, v) },
    location: { reload: () => { reloads++; } },
    performance: { now: () => now, mark() {}, measure() {} },
    requestAnimationFrame: f => raf.push(f),
    // real timers while the models load, the harness clock afterwards
    setTimeout: (f, ms = 0) => { if (!live) { setTimeout(f, ms); return 0; } const id = timerId++; timers.push({ id, at: now + ms, f }); return id; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
    atob, TextDecoder, Blob: class {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    addEventListener: (t, f) => (winL[t] = winL[t] || []).push(f), devicePixelRatio: 2,
    AudioContext: opts.AudioContext,
  };
  g.Image = function () { return makeImage(() => imageFail); };
  g.window = g.self = g;
  const ctx = vm.createContext(g);
  vm.runInContext('Math.random = __r;', Object.assign(ctx, { __r: seeded(opts.seed || 1) }));
  for (let i = 0; i < scripts.length; i++) {
    if (i === gameAt) {          // three.js is loaded by now: swap the GPU-bound parts for stubs
      ctx.THREE.WebGLRenderer = class {
        constructor() { this.shadowMap = {}; this.capabilities = { getMaxAnisotropy: () => 8 }; }
        setPixelRatio() {} setSize() {} setViewport() {} setScissor() {} setScissorTest() {} setRenderTarget() {} getPixelRatio() { return 2; }
        render(scene, camera) { renders++; scene.updateMatrixWorld(); camera.updateMatrixWorld(); }
      };
      ctx.THREE.PMREMGenerator = class { fromScene() { return { texture: null }; } dispose() {} };
    }
    if (i === scripts.length - 1 && opts.beforeLoader) opts.beforeLoader(ctx, { failImages: v => { imageFail = v; } });
    vm.runInContext(scripts[i], ctx, { filename: i === gameAt ? 'src/game.js' : `inline-script-${i}.js` });
  }
  const api = {
    window: ctx, $: document.getElementById, errors, html, bundledGame, storage,
    get fbu() { return ctx.__fbu; }, get renders() { return renders; }, get reloads() { return reloads; }, get now() { return now; },
    /** let the page's real async work (model loading) proceed until cond() or the time-out */
    async until(cond, ms = 60000) { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('timed out; errors: ' + errors.map(e => e.map(String).join(' ')).join('\n')); await new Promise(r => setTimeout(r, 5)); } },
    /** advance the clock, firing timers and animation frames as a browser would */
    run(ms, dt = 16) {
      for (const end = now + ms; now < end;) {
        now += Math.min(dt, end - now);
        for (const t of timers.filter(t => t.at <= now)) { timers = timers.filter(x => x !== t); t.f(); }
        if (!document.hidden) { const q = raf; raf = []; q.forEach(f => f(now)); }
      }
    },
    runUntil(cond, max = 60000) { for (let t = 0; !cond(); t += 50) { if (t > max) throw new Error('game never got there, state ' + ctx.__fbu.state); api.run(50, 50); } },
    /** let time pass with nothing running, as if the machine were busy */
    skip(ms) { now += ms; },
    hide() { document.hidden = true; (docL.visibilitychange || []).forEach(f => f()); },
    show() { document.hidden = false; (docL.visibilitychange || []).forEach(f => f()); },
    key(key, target) { (winL.keydown || []).forEach(f => f({ key, target, preventDefault() {} })); },
    goLive() { live = true; },
    seed(n) { vm.runInContext('Math.random = __r;', Object.assign(ctx, { __r: seeded(n) })); },
  };
  if (!opts.noWait) { await api.until(() => ctx.__fbu); api.goLive(); }
  return api;
}
module.exports = { boot, ROOT };
