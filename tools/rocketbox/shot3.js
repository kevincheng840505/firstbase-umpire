const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 430, height: 760 } });
  pg.on('pageerror', e => console.log('PAGEERR', e.message));
  await pg.goto('file:///home/user/firstbase-umpire/index.html');
  await pg.waitForFunction(() => window.__fbu, null, { timeout: 120000 });
  const cfg = JSON.parse(process.argv[2]);
  const tgt = await pg.evaluate((cfg) => {
    const T = window.THREE, F = window.__fbu; F.startGame(); F.makePlay(3, true, 'normal');
    const p = F.play; const t = p[cfg.t] + (cfg.dt || 0); F.debugT(t); F.update(t);
    const P = F.fig()[cfg.who];
    for (const s of ['L', 'R']) { const m = new T.Mesh(new T.SphereGeometry(0.025), new T.MeshBasicMaterial({ color: s === 'L' ? 0xff0000 : 0x00ff00, depthTest: false })); m.renderOrder = 99; P.tip[s].getWorldPosition(m.position); P.root.parent.add(m); }
    document.querySelectorAll('#countdown').forEach(e => e.style.display = 'none');
    const a = P.tip[cfg.s].getWorldPosition(new T.Vector3()); return [a.x, a.y, a.z, P.root.rotation.y];
  }, cfg);
  const [x, y, z, h] = tgt; const ang = h + (cfg.side ?? Math.PI / 2), d = cfg.d || 1.3;
  await pg.evaluate(v => window.__fbu.debugCam(v), [x + Math.sin(ang) * d, cfg.cy || 0.3, z + Math.cos(ang) * d, x, cfg.ly ?? y, z, 32]);
  await pg.waitForTimeout(2000); await pg.screenshot({ path: cfg.out }); await b.close();
})();
