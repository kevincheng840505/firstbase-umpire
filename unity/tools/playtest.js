// node playtest.js <url> <outDir> <profileDir> [WxH] : plays a full round in Edge over CDP, reports load time + fps, saves screenshots
const { spawn } = require('child_process'), fs = require('fs');
const [, , url, out, profile, size = '1280x720'] = process.argv, [W, H] = size.split('x').map(Number);
fs.mkdirSync(out, { recursive: true });
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const edge = spawn(exe, ['--headless=new', '--remote-debugging-port=9333', '--user-data-dir=' + profile, '--no-first-run', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`, 'about:blank']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let t; for (let i = 0; i < 60 && !t; i++) { await sleep(500); try { t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(x => x.type === 'page'); } catch { } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const wait = {}, errs = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) wait[d.id]?.(d.result || d.error); else if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.text); else if (d.method === 'Runtime.consoleAPICalled' && /error|warning/.test(d.params.type)) errs.push(d.params.args.map(a => a.value).join(' ').slice(0, 200)); };
  const send = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const ev = async e => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
  const key = async (k, code, vk) => { await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk }); await sleep(60); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); };
  const shot = async n => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${out}/${n}.png`, Buffer.from(r.data, 'base64')); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  for (let i = 0; i < 600 && !(await ev('window.umpReady')); i++) await sleep(100);
  console.log('ready ms', await ev('window.umpReady'), 'gpu', await ev(`(()=>{const g=document.createElement('canvas').getContext('webgl2'),e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_RENDERER_WEBGL)})()`));
  await ev(`(()=>{window.F={};let l=performance.now();(function f(){const n=performance.now(),s=(window.umpStat||'x').split(' ')[0];(F[s]=F[s]||[]).push(n-l);l=n;requestAnimationFrame(f)})()})()`);
  await sleep(3000); await shot('title'); const ck = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await sleep(500); };
  const u = W < H ? W / Math.min(480, Math.max(320, W)) : Math.max(Math.min(H / 640, W / 900), .8); await ck(W - 30 * u, 29 * u); await shot('help'); await ck(W / 2, H / 2 + (540 / 2 - 46) * Math.min(u, H / 560)); await shot('help_closed'); await ck(W - 68 * u, 29 * u); await shot('muted'); await ck(W - 68 * u, 29 * u);
  const st = async () => (await ev('window.umpStat') || '').split(' ')[0];
  const until = async (s, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const x = await st(); if (x === s) return true; await sleep(40); } console.log('timeout waiting', s, 'at', await ev('umpStat')); return false; };
  await key(' ', 'Space', 32);
  for (let i = 0; i < 10; i++) {
    if (!await until('Live')) break;
    if (i === 1) { await sleep(3000); await shot('live'); }
    if (!await until('Decide')) break;
    if (i === 5) await shot('decide');
    if (i === 3) await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: W * .62, y: H * .88, button: 'left', clickCount: 1 }), await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: W * .62, y: H * .88, button: 'left', clickCount: 1 });
    else if (i % 2) await key('ArrowRight', 'ArrowRight', 39); else await key('a', 'KeyA', 65);
    await sleep(500); if (i === 0 || i === 3) await shot('result' + i);
    console.log('play', i + 1, await ev('umpStat'));
    if (i === 2 || i === 4) { await until('Replay'); await sleep(i === 2 ? 2400 : 5000); await shot('replay' + (i === 2 ? '' : 2)); }
    await sleep(700); await key(' ', 'Space', 32);
  }
  await sleep(1500); await shot('summary'); console.log('end', await ev('umpStat'));
  console.log(await ev(`JSON.stringify(Object.fromEntries(Object.entries(F).map(([k,a])=>{const s=a.slice().sort((x,y)=>x-y);return [k,{n:s.length,fps:+(1000*s.length/s.reduce((x,y)=>x+y,0)).toFixed(1),p99:+s[Math.floor(s.length*.99)].toFixed(1),max:+s[s.length-1].toFixed(0)}]})))`));
  console.log('errors', [...new Set(errs)].slice(0, 8));
  await send('Browser.close'); await sleep(1000); edge.kill(); process.exit();
})().catch(e => { console.error(e); edge.kill(); process.exit(1); });
