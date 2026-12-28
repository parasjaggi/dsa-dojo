// Live browser capture and FPS check for Dojo World (the QA gate in CLAUDE.md).
//
// Serves the site locally, opens the world in headless Chromium at 1440x900, measures the frame rate over 3 seconds of
// running, and saves eight screenshots to .qa-renders/:
//   live-idle-closeup.png   the hero's face, hair, mask and armour lighting
//   live-draw.png           the over-the-shoulder sword draw mid-pull, with its wind-slash and sparks
//   live-sprint.png         a side shot mid-sprint: coat tails, leg clearance, foot contact
//   live-combat.png         just after an attack: the sword in hand and the scabbard on the back
//   live-environment.png    a wide shot of the land, light and shadows
//   live-route.png          facing the next goal: the golden dust drifting along the route and the compass bar
//   live-architecture.png   the nearest sandstone pavilion past the hero: stone, jaali, banners, braziers, golden light
//   live-stagger.png        a heavy blow breaking a monster's wind-up: it reels back and skids in dust (grounding)
//   live-steps.png          the hero on a house's stone door step, low from the side: feet on the tread (grounding)
//   live-courtyard.png      the nearest gate tower or grand gateway across the low sun, with its long shadow
// It also writes .qa-renders/report.json (FPS, frame time, hero triangles and texture size) and exits with code 1 when the
// average FPS is under QA_FPS_MIN (default 50).
//
// Usage:  node scripts/qa-capture.mjs
//   Browser: Playwright if installed (npm i -D playwright && npx playwright install chromium), else Puppeteer.
//   Env: QA_PORT (4173), QA_FPS_MIN (50), QA_OUT (.qa-renders), QA_CHROME (path to a Chrome/Chromium binary),
//        QA_GL (auto | metal | swiftshader | gpu). On a Mac "auto" uses ANGLE on Metal, so the FPS is the real GPU's;
//        on a machine without a GPU it falls back to SwiftShader (software), where the FPS is not meaningful.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +(process.env.QA_PORT || 4173), FPS_MIN = +(process.env.QA_FPS_MIN || 50);
const OUT = resolve(ROOT, process.env.QA_OUT || '.qa-renders');
const GL = process.env.QA_GL || 'auto';
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

function glArgs() {
  const mode = GL === 'auto' ? (process.platform === 'darwin' ? 'metal' : 'swiftshader') : GL;
  if (mode === 'metal') return { mode, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] };
  if (mode === 'gpu') return { mode, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'] };
  return { mode, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
}

// one small adapter over Playwright or Puppeteer, whichever is installed
async function launch() {
  const req = createRequire(join(ROOT, 'package.json'));
  const { mode, args } = glArgs();
  const common = ['--window-size=1440,900', '--autoplay-policy=no-user-gesture-required', ...args];
  try {
    const { chromium } = await import(req.resolve('playwright'));
    const browser = await chromium.launch({ headless: true, args: common, executablePath: process.env.QA_CHROME || undefined });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    return { kind: 'playwright', mode, browser, page, key: { down: k => page.keyboard.down(k), up: k => page.keyboard.up(k) } };
  } catch (e) { if (process.env.QA_DEBUG) console.error('playwright:', e.message); }
  let puppeteer, exe = process.env.QA_CHROME;
  try { puppeteer = (await import(req.resolve('puppeteer'))).default; } catch {
    puppeteer = (await import(req.resolve('puppeteer-core'))).default;
    if (!exe) { const sc = (await import(req.resolve('@sparticuz/chromium'))).default; exe = await sc.executablePath(); common.unshift(...sc.args.filter(a => !a.startsWith('--use-gl') && !a.startsWith('--use-angle'))); }
  }
  const browser = await puppeteer.launch({ headless: true, args: common, executablePath: exe, defaultViewport: { width: 1440, height: 900 }, protocolTimeout: 900000 });
  const page = await browser.newPage();
  return { kind: 'puppeteer', mode, browser, page, key: { down: k => page.keyboard.down(k), up: k => page.keyboard.up(k) } };
}

async function serve() {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/index.html`); if (r.ok) return srv; } catch {}
    await sleep(200);
  }
  srv.kill(); throw new Error('the local server did not start on port ' + PORT);
}

const srv = await serve();
let B, code = 0;
try {
  B = await launch();
  const { page } = B, errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  page.on('console', m => { const t = typeof m.type === 'function' ? m.type() : m.type; if (t === 'error') errors.push(m.text().slice(0, 300)); });
  console.log(`browser: ${B.kind}, WebGL: ${B.mode}`);
  // capture as a desktop-class machine (a Mac has 8+ cores), so a small CI box still gets the 2K hero maps
  // and keep the game from lowering its own quality because the capture machine is slow (NJ3D_NOAUTO)
  const desktop = 'window.NJ3D_NOAUTO = true; Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 }); Object.defineProperty(navigator, "deviceMemory", { get: () => 8 });';
  if (page.addInitScript) await page.addInitScript(desktop); else await page.evaluateOnNewDocument(desktop);
  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'load', timeout: 600000 });
  await page.addStyleTag({ content: '.w-touch{display:none!important}' }).catch(() => {});   // touch buttons are for phones
  const waitFn = (fn, opts) => B.kind === 'playwright' ? page.waitForFunction(fn, null, opts) : page.waitForFunction(fn, opts);
  await waitFn(() => typeof nav === 'function' && document.getElementById('worldEnter'), { timeout: 120000 }).catch(() => {});
  await page.evaluate(() => { nav('world'); document.getElementById('worldEnter').click(); });
  await waitFn(() => typeof world !== 'undefined' && world && world._t, { timeout: 900000, polling: 500 });
  await page.evaluate(() => world._t.setQuality(2));   // full quality: ambient occlusion, bloom, cascaded shadows, haze, 2K textures
  await sleep(11000);   // let the 2K maps (swapped in 6 s after load), shadows and creatures settle
  // wait for real rendered frames, not wall time: on a slow software renderer one frame can take seconds
  const frames = n => page.evaluate(n => new Promise(res => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const shot = async (name, cam, before, settle = 3) => {
    if (before) await before();
    await page.evaluate(c => world._t.qaCam(c), cam);
    await frames(settle);
    const clip = await page.evaluate(() => { const c = world._t && document.querySelector('.w-wrap canvas, #world canvas, canvas'); const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    await page.screenshot({ path: join(OUT, name), clip });   // the game view only, not the page around it
    console.log('saved', name);
  };

  // FPS over 3 seconds of running, after a second to get up to speed
  await page.click('canvas').catch(() => {});
  await B.key.down('KeyW'); await sleep(1000);
  const perf = await page.evaluate(() => new Promise(res => {
    const t0 = performance.now(), dts = []; let last = t0;
    const tick = now => { dts.push(now - last); last = now; if (now - t0 < 3000) requestAnimationFrame(tick); else { const n = dts.length - 1, avg = (now - t0) / Math.max(1, n); dts.sort((a, b) => a - b); res({ frames: n, fps: 1000 / avg, frameMs: avg, p95Ms: dts[Math.floor(dts.length * 0.95)] || 0 }); } };
    requestAnimationFrame(tick);
  }));
  await shot('live-sprint.png', { dist: 0.6, side: 4.2, h: 1.25, look: 0.95 });   // side-on, still running
  await B.key.up('KeyW');
  await page.evaluate(() => world._t.qaCam(null)); await sleep(1500);
  // the portrait is of the hero at rest: sword sheathed (the click that focused the game counted as an attack)
  await shot('live-idle-closeup.png', { dist: 1.05, side: 0.28, h: 1.74, look: 1.68 }, async () => { await page.evaluate(() => { world._t.player.fightT = 0; }); }, 10);   // 10 frames: the idle clip fully blends in
  await shot('live-combat.png', { dist: 3.0, side: 1.7, h: 1.55, look: 1.15 }, async () => {
    await page.evaluate(() => world._t.qaCam({ dist: 3.0, side: 1.7, h: 1.55, look: 1.15 }));
    await B.key.down('KeyJ'); await sleep(60); await B.key.up('KeyJ'); await sleep(250);
  });
  // impact (realism PR D): a heavy blow on a normal monster in its wind-up, caught as it reels back and skids in dust
  await shot('live-stagger.png', { dist: 2.4, side: 3.2, h: 1.5, look: 1.0 }, async () => {
    await page.evaluate(() => { const t = world._t, p = t.player, ms = t.mobs.filter(m => !m.guardian && m.state !== 'dead' && m.cre);
      if (!ms.length) return; const m = ms.reduce((b, c) => (Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) < Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) ? c : b));
      m.pos.set(p.pos.x + p.faceDir.x * 2.0, m.pos.y, p.pos.z + p.faceDir.y * 2.0); m.home.set(m.pos.x, m.pos.z); m.hp = m.maxHp * 3; m.state = 'windup'; m.t = 2;
      p.heavyCd = 0; p.actT = 0; t.heavyAttack(); });
    await frames(14);
  }, 2);
  // the over-the-shoulder draw, caught mid-pull: a fight starts with the sword sheathed
  await shot('live-draw.png', { dist: 1.3, side: -1.2, h: 1.7, look: 1.45 }, async () => {
    await page.evaluate(() => { const p = world._t.player; p.fightT = 0; });
    await frames(10);   // sheathe first if it was drawn
    await page.evaluate(() => { world._t.player.fightT = 4; });
  }, 6);
  await shot('live-environment.png', { dist: -11, side: 5, h: 5.5, look: 2.0 });
  // the way on: facing the next goal, the golden dust drifting along the route ahead (realism PR A)
  await shot('live-route.png', { dist: -4.2, side: 0.8, h: 2.3, look: 1.0 }, async () => {
    await page.evaluate(() => { const t = world._t, p = t.player, g = t.goal(); if (!g) return; const dx = g.x - p.pos.x, dz = g.z - p.pos.z, L = Math.hypot(dx, dz) || 1; p.faceDir.set(dx / L, dz / L); });
    await sleep(900);
  }, 8);
  // the sandstone architecture at golden hour: walk up to the nearest pavilion and look at it past the hero
  await shot('live-architecture.png', { dist: -4.5, side: 3, h: 2.4, look: 2.2 }, async () => {
    await page.evaluate(() => { const t = world._t, p = t.player, hs = t.ARCH.filter(a => a.kind === 'house'); if (!hs.length) return;
      const a = hs.reduce((b, c) => (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < Math.hypot(b.x - p.pos.x, b.z - p.pos.z) ? c : b));
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw); p.pos.set(a.x + fx * 10, p.pos.y, a.z + fz * 10); p.faceDir.set(-fx, -fz); });
    await frames(4);
  }, 8);
  // grounding (realism PR D): the hero standing on a house's stone step, seen low from the side, so the feet show
  // whether they rest on the tread and the ground instead of floating or sinking
  await shot('live-steps.png', { dist: 2.6, side: 1.4, h: 1.0, look: 0.55 }, async () => {
    await page.evaluate(() => { const t = world._t, p = t.player, hs = t.ARCH.filter(a => a.kind === 'house'); if (!hs.length || !t.surfaceAt) return;
      // the nearest house's side plinth: the first spot outward from the wall where the hero can stand on stone and the
      // ground just beyond is lower, so one foot rests on the plinth and the camera looks back at it from outside
      const near = hs.slice().sort((b, c) => Math.hypot(b.x - p.pos.x, b.z - p.pos.z) - Math.hypot(c.x - p.pos.x, c.z - p.pos.z));
      for (const a of near.slice(0, 6)) for (const turn of [1, -1, 0]) {
        let fx = Math.sin(a.yaw), fz = Math.cos(a.yaw); if (turn) { const q = fx; fx = fz * turn; fz = -q * turn; }
        for (let f = 2.5; f < 4.2; f += 0.05) { const x = a.x + fx * f, z = a.z + fz * f, g = t.height(x, z);
          if (t.walkable(x, z) && t.walkable(x + fx * 0.3, z + fz * 0.3) && t.surfaceAt(x, z, g) > g + 0.08) { p.pos.set(x, p.pos.y, z); p.faceDir.set(fx, fz); return; } } } });
    await frames(8);
  }, 8);
  // the gate tower or grand gateway across the low sun, with its long shadow: try a few sides and take the first one
  // whose line of sight to the building is clear of trees and rocks (the world's solid circles)
  await shot('live-courtyard.png', { dist: -5, side: 1.5, h: 1.7, look: 2.2 }, async () => {
    await page.evaluate(() => { const t = world._t, p = t.player, ts = t.ARCH.filter(a => a.kind === 'tower' || a.kind === 'ruin_arch'); if (!ts.length) return;
      const a = ts.reduce((b, c) => (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < Math.hypot(b.x - p.pos.x, b.z - p.pos.z) ? c : b));
      const clear = (cx, cz) => t.solids.every(([sx, sz, r]) => { if (Math.hypot(sx - a.x, sz - a.z) < 6) return true;
        const dx = a.x - cx, dz = a.z - cz, L = Math.hypot(dx, dz), u = Math.max(0, Math.min(1, ((sx - cx) * dx + (sz - cz) * dz) / (L * L)));
        return Math.hypot(cx + dx * u - sx, cz + dz * u - sz) > r + 0.4; });
      let off = 0.9;
      for (const o of [0.9, -0.9, 1.6, -1.6, 0.3, 2.4, -2.4, 3.1]) { const cx = a.x + Math.sin(a.yaw + o) * 15, cz = a.z + Math.cos(a.yaw + o) * 15; if (clear(cx, cz) && t.walkable(a.x + Math.sin(a.yaw + o) * 10, a.z + Math.cos(a.yaw + o) * 10)) { off = o; break; } }
      const fx = Math.sin(a.yaw + off), fz = Math.cos(a.yaw + off); p.pos.set(a.x + fx * 10, p.pos.y, a.z + fz * 10); p.faceDir.set(-fx, -fz); });
    await frames(4);
  }, 8);
  await page.evaluate(() => world._t.qaCam(null));

  // what the hero costs: triangles in its meshes and the size of its textures
  const budget = await page.evaluate(() => {
    const h = world._t.heroes && (world._t.heroes.sd || Object.values(world._t.heroes)[0]); let tris = 0, tex = 0;
    if (h && h.root) h.root.traverse(o => {
      if (!o.isMesh || o.userData.isOutline || !o.visible && !/blade/.test((o.material && o.material.name) || '')) return;
      const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      for (const k of ['map', 'normalMap', 'roughnessMap']) { const t = o.material && o.material[k]; if (t && t.image) tex = Math.max(tex, t.image.width || 0); }
    });
    return { heroTriangles: Math.round(tris), heroTextureMax: tex };
  });
  const quality = await page.evaluate(() => ({ quality: world._t.quality, ...world._t.fx }));
  const report = { date: new Date().toISOString(), browser: B.kind, webgl: B.mode, ...quality, ...perf, fps: +perf.fps.toFixed(1), frameMs: +perf.frameMs.toFixed(1), p95Ms: +perf.p95Ms.toFixed(1), fpsMin: FPS_MIN, ...budget, errors: errors.slice(0, 10) };
  report.fpsPass = report.fps >= FPS_MIN;
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`FPS ${report.fps} (frame ${report.frameMs} ms, p95 ${report.p95Ms} ms) over ${report.frames} frames: ${report.fpsPass ? 'PASS' : 'FAIL'} (minimum ${FPS_MIN})`);
  console.log(`hero: ${report.heroTriangles} triangles, textures up to ${report.heroTextureMax}px`);
  if (B.mode === 'swiftshader') console.log('note: software WebGL (no GPU), so this FPS says nothing about a real Mac; run it on the Mac for a real number');
  if (errors.length) console.log('page errors:', errors.slice(0, 5));
  if (!report.fpsPass) code = 1;
} catch (e) {
  console.error('qa-capture failed:', e.message); code = 2;
} finally {
  if (B) await B.browser.close().catch(() => {});
  srv.kill();
}
process.exit(code);
