const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 430, height: 760 }, deviceScaleFactor: 1 });
  pg.on('console', m => { if (m.type() === 'error' || m.text().startsWith('[rb]')) console.log(m.text()); });
  pg.on('pageerror', e => console.log('PAGEERR', e.message));
  await pg.goto('file:///home/user/firstbase-umpire/index.html');
  await pg.waitForFunction(() => window.__fbu, null, { timeout: 120000 });
  const cfg = JSON.parse(process.argv[2] || '{}');
  await pg.evaluate((cfg) => {
    const F = window.__fbu; F.startGame(); F.makePlay(cfg.play ?? 3, true, cfg.kind ?? 'normal');
    const p = F.play; const t = (cfg.tRel === 'tK' ? p.tK : p.tB) + (cfg.dt ?? -0.35);
    F.debugT(t); F.update(t);
    const R = F.fig()[cfg.who ?? 'R'];
    window.__shotTarget = [R.root.position.x, R.root.position.z, R.root.rotation.y];
    document.querySelectorAll('#countdown').forEach(e => e.style.display = 'none');
  }, cfg);
  const [x, z, h] = await pg.evaluate(() => window.__shotTarget);
  if (!cfg.live) {
    const d = cfg.dist ?? 4.2, ang = h + (cfg.side ?? Math.PI / 2);
    await pg.evaluate(v => window.__fbu.debugCam(v), [x + Math.sin(ang) * d, cfg.camY ?? 1.2, z + Math.cos(ang) * d, x, cfg.lookY ?? 0.95, z, cfg.fov ?? 32]);
  }
  await pg.waitForTimeout(2500);
  await pg.screenshot({ path: cfg.out });
  await b.close();
})();
