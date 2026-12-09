const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 430, height: 760 }, deviceScaleFactor: 1 });
  pg.on('console', m => { if (m.type() === 'error' || m.text().startsWith('[rb]')) console.log(m.text()); });
  pg.on('pageerror', e => console.log('PAGEERR', e.message));
  await pg.goto('file:///home/user/firstbase-umpire/index.html');
  await pg.waitForFunction(() => window.__fbu, null, { timeout: 120000 });
  const cfg = JSON.parse(process.argv[2] || '{}');
  const glb = fs.readFileSync(cfg.glb || '/home/user/work/out/rb_player.glb').toString('base64');
  if (cfg.tex) cfg.texData = 'data:image/jpeg;base64,' + fs.readFileSync(cfg.tex).toString('base64');
  await pg.evaluate(async ({ glb, cfg }) => {
    const F = window.__fbu; F.startGame(); F.makePlay(cfg.play ?? 3, true, cfg.kind ?? 'normal');
    const p = F.play; const t = (cfg.tRel === 'tK' ? p.tK : p.tB) + (cfg.dt ?? -0.35);
    F.debugT(t); F.update(t);
    const fig = F.fig(); const R = fig[cfg.who ?? 'R'];
    const pos = R.root.position;
    window.__shotTarget = [pos.x, pos.z, R.root.rotation.y];
    document.querySelectorAll('#countdown').forEach(e => e.style.display = 'none');
    if (!cfg.rb) return;
    const T = window.THREE;
    const buf = Uint8Array.from(atob(glb), c => c.charCodeAt(0)).buffer;
    const g = await new Promise((res, rej) => new T.GLTFLoader().parse(buf, '', res, rej));
    const model = g.scene; model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    // old headwear to clone before hiding
    const old = []; R.root.traverse(o => { if (o.isMesh) old.push(o); });
    const MP = window.__MODELS.players; MP.updateMatrixWorld(true);
    const hwNames = cfg.helmet === false ? ['cap', 'brim', 'button'] : ['helmet', 'helmetbrim', 'earflap'];
    const hw = cfg.noOldHw ? [] : hwNames.map(n => MP.getObjectByName(n)).filter(Boolean);
    let oldHeadBone; MP.traverse(o => { if (o.isSkinnedMesh && !oldHeadBone) oldHeadBone = o.skeleton.bones.find(b => b.name === 'head'); });
    if (cfg.hideCountdown !== false) document.querySelectorAll('#countdown').forEach(e => e.style.display = 'none');
    old.forEach(o => o.visible = false);
    R.root.add(model); model.rotation.y = cfg.rot ?? Math.PI; R.root.updateMatrixWorld(true);
    const head = model.getObjectByName('Bip01_Head') || model.getObjectByName('Bip01 Head');
    // put headwear: align old head bone world pos to new head
    // old rest head pos, expressed as if the old figure stood at R.root
    const oh = new T.Vector3().setFromMatrixPosition(oldHeadBone.matrixWorld);
    const off = new T.Vector3().setFromMatrixPosition(head.matrixWorld).sub(R.root.localToWorld(oh.clone()));
    console.log('[rb] head off', off.toArray().map(v => v.toFixed(3)).join(','));
    const inv = new T.Matrix4().copy(head.matrixWorld).invert();
    const nh = R.root.worldToLocal(new T.Vector3().setFromMatrixPosition(head.matrixWorld));
    for (const o of hw) {
      const c = new T.Mesh(o.geometry, o.material.clone()); if (cfg.hwColor) c.material.color.set(cfg.hwColor); c.castShadow = true;
      const w = R.root.matrixWorld.clone().multiply(new T.Matrix4().makeTranslation(nh.x + (cfg.hx ?? 0), nh.y + (cfg.hy ?? 0), nh.z + (cfg.hz ?? 0)))
        .multiply(new T.Matrix4().compose(o.position, o.quaternion, o.scale));
      w.premultiply(inv); w.decompose(c.position, c.quaternion, c.scale); head.add(c);
    }
    if (cfg.texData) { const tx = await new T.TextureLoader().loadAsync(cfg.texData); tx.flipY = false; tx.colorSpace = T.SRGBColorSpace; model.traverse(o => { if (o.isMesh && o.material.name === 'rb_body') { o.material.map = tx; o.material.needsUpdate = true; } }); }
    const mixer = new T.AnimationMixer(model);
    const clip = g.animations.find(a => a.name === cfg.clip) || g.animations[0];
    for (const tr of clip.tracks) if (/Pelvis\.position$/.test(tr.name)) { const v = tr.values; for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; } }
    console.log('[rb] clips', g.animations.map(a => a.name + ':' + a.duration.toFixed(2)).join(' '));
    const a = mixer.clipAction(clip); a.play(); mixer.setTime(clip.duration * (cfg.phase ?? 0.3));
    R.root.updateMatrixWorld(true);
    const pel = model.getObjectByName('Bip01_Pelvis'); const lp = R.root.worldToLocal(new T.Vector3().setFromMatrixPosition(pel.matrixWorld));
    model.position.x -= lp.x; model.position.z -= lp.z; R.root.updateMatrixWorld(true); console.log('[rb] head w', new T.Vector3().setFromMatrixPosition(head.matrixWorld).toArray().map(v=>v.toFixed(2)), 'hw', head.children.map(c=>c.name+':'+new T.Vector3().setFromMatrixPosition(c.matrixWorld).toArray().map(v=>v.toFixed(2))).join(' '), 'hwn', hw.length); console.log('[rb] pelvis local', lp.toArray().map(v=>v.toFixed(2)).join(','));
  }, { glb, cfg });
  const [x, z, h] = await pg.evaluate(() => window.__shotTarget);
  const d = cfg.dist ?? 4.2, ang = h + (cfg.side ?? Math.PI / 2);
  await pg.evaluate(v => window.__fbu.debugCam(v), [x + Math.sin(ang) * d, cfg.camY ?? 1.2, z + Math.cos(ang) * d, x, cfg.lookY ?? 0.95, z, cfg.fov ?? 32]);
  await pg.waitForTimeout(2500);
  await pg.screenshot({ path: cfg.out });
  await b.close();
})();
