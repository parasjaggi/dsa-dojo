// Ninja Quest duels on Dojo World's own engine: the armoured Blender hero against the region's guardian, drawn as a
// lit, normal-mapped monster, in a ruined stone courtyard under the same Blender HDRI sky, sun, soft shadows,
// physical materials, bloom and colour grade as the world. A right answer plays the hero's real attacks (a dash in,
// a three-hit combo, a heavy blow or a Ki blast on a critical); a wrong one lets the guardian charge and strike.
// Same interface as the older picture arena (assets/nj3d.js), plus heroStrike / bossStrike / ko.
// The guardian is the same rigged 3D creature as in the world. opts.style 'anime' draws the same duel in the anime
// look: toon-shaded hero, creature and courtyard with ink outlines under a painted gradient sky.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import * as REALS from './realistic.js';
import { loadNinja, loadHeroMaps, makeAnimeHero, toonRamp, addOutlines } from './anime.js';
import { loadCreature, makeCreature } from './creatures.js';
import { makeSprite, addTranslucency } from './gfx.js';
import { GradeShader } from './scenery.js';
import { makeVFX } from './vfx.js';

const LOWSPEC = (() => { try { return (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || /Mobi|Android/i.test(navigator.userAgent); } catch (e) { return false; } })();
const THEMES = {
  sd: { sun: 0xffd2a0, sunI: 3.0, hemi: [0x9fb8d8, 0xb08a60, 0.45], fog: 0xd9c4a0, fogD: 0.018, exposure: 0.8, glow: 0x9a8f7a, lava: false },
  dp: { sun: 0xffa070, sunI: 2.4, hemi: [0x8a6a9a, 0x5a2a14, 0.4], fog: 0x6a3a30, fogD: 0.026, exposure: 0.82, glow: 0xb0683a, lava: true },
};
const HERO_X = -2.3, BOSS_X = 2.5;

export function create(opts = {}) {
  const ANIME = opts.style === 'anime';
  const canvas = document.createElement('canvas'); canvas.className = 'nj-3dc'; canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  let pixBase = Math.min(window.devicePixelRatio || 1, 1.5); renderer.setPixelRatio(pixBase);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 2, 0.1, 400);
  camera.position.set(0, 1.55, 9.2); camera.lookAt(0, 1.15, 0);
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.mapSize.set(LOWSPEC ? 1024 : 2048, LOWSPEC ? 1024 : 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 }); scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.4); scene.add(hemi);
  const lavaLights = [-5, 5].map(x => { const l = new THREE.PointLight(0xff6a20, 0, 14, 1.6); l.position.set(x, 0.8, -2.5); scene.add(l); return l; });
  const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 128), 0.28, 0.45, 0.92); composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader); Object.assign(grade.uniforms.uSat, { value: 0.88 }); grade.uniforms.uContrast.value = 0.14; grade.uniforms.uVig.value = 0.32; composer.addPass(grade);
  const smaa = new SMAAPass(1, 1); composer.addPass(smaa); composer.addPass(new OutputPass());
  const vfx = makeVFX(scene, 40);

  let ready = null, arena = null, theme = null, raf = 0, last = 0, W = 0, H = 0, t = 0, hero = null, heroes = {}, boss = null, bossSrc = '', groundMat = null;
  const pmrem = new THREE.PMREMGenerator(renderer);
  // ---------- the courtyard: flagstones, ruined walls, an arch, a watchtower, houses and trees, all from the Blender kit ----------
  async function build() {
    await REALS.loadRealistic(LOWSPEC);
    if (ANIME) return buildAnime();
    if (REALS.sky) { scene.background = REALS.sky; scene.backgroundIntensity = 0.9; scene.environment = pmrem.fromEquirectangular(REALS.sky).texture; scene.environmentIntensity = 0.55; }
    sun.position.copy(REALS.sunDir).multiplyScalar(30); sun.target.position.set(0, 0, 0);
    groundMat = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 1 }), 'stone', 0.32, 1.3);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), groundMat); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    const K = REALS.KIT, stone = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xe4dccf, roughness: 1 }), 'stone', 0.45, 1.3);
    const wood = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xb08a6a, roughness: 1 }), 'wood', 0.5, 1.1), tile = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xb4664a, roughness: 1 }), 'stone', 0.9, 1.4);
    const put = (name, mat, x, z, yaw, s = 1) => { if (!K[name]) return; const m = new THREE.Mesh(K[name], mat); m.position.set(x, -0.12, z); m.rotation.y = yaw; m.scale.setScalar(s); m.castShadow = m.receiveShadow = true; scene.add(m); };
    put('ruin_arch', stone, 0, -9, 0, 1.1); put('ruin_wall', stone, -8, -7, 0.25); put('ruin_wall', stone, 8.5, -7.5, -0.3); put('stairs', stone, -11.5, -6, 0.35);
    for (const [n, m] of [['tower', stone], ['tower_roof', tile], ['tower_posts', wood]]) put(n, m, 13, -15, -0.4);
    for (const [n, m] of [['house', stone], ['house_roof', tile], ['house_wood', wood]]) { put(n, m, -15, -16, 0.5); put(n, m, 4, -22, 0.1); }
    if (K.tree_broad_bark) {
      const bark = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), 'bark', 0.7, 1.5);
      const leaf = new THREE.MeshStandardMaterial({ map: REALS.TEX.leaves_broad, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78 }); addTranslucency(leaf, 0.55);
      for (const [x, z, s] of [[-20, -10, 1.1], [19, -9, 1.0], [-6, -26, 1.3], [24, -24, 1.2], [-27, -22, 1.0]]) { put('tree_broad_bark', bark, x, z, x, s); put('tree_broad_leaves', leaf, x, z, x, s); }
    }
    const [gArm, maps] = await Promise.all([loadNinja('armored'), loadHeroMaps(LOWSPEC)]);
    for (const k of ['sd', 'dp']) { const h = makeAnimeHero(k, scene, gArm, { realistic: true, maps, glow: THEMES[k].glow }); h.setVisible(false); heroes[k] = h; }
  }
  // ---------- the anime courtyard: the same kit, toon-shaded with ink lines, under a painted sky ----------
  async function buildAnime() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#3f78c8'); gr.addColorStop(0.45, '#8ec0ea'); gr.addColorStop(0.62, '#ffd9b0'); gr.addColorStop(1, '#ffe8cc'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const skyT = new THREE.CanvasTexture(c); skyT.colorSpace = THREE.SRGBColorSpace; scene.background = skyT;
    sun.position.set(12, 22, 14); sun.target.position.set(0, 0, 0);
    const ramp = toonRamp(), toon = (color, map, rep = 1) => { const m = new THREE.MeshToonMaterial({ color, gradientMap: ramp }); if (map) { m.map = map.clone(); m.map.needsUpdate = true; m.map.repeat.set(rep, rep); m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping; } return m; };
    groundMat = toon(0xd9cdb8, REALS.TEX.stone && REALS.TEX.stone.albedo, 14);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), groundMat); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    const K = REALS.KIT, stone = toon(0xe8dfd0), wood = toon(0x9a6a46), tile = toon(0xc0503a), ink = [];
    const put = (name, mat, x, z, yaw, s = 1) => { if (!K[name]) return; const m = new THREE.Mesh(K[name], mat); m.position.set(x, -0.12, z); m.rotation.y = yaw; m.scale.setScalar(s); m.castShadow = m.receiveShadow = true; scene.add(m); ink.push(m); };
    put('ruin_arch', stone, 0, -9, 0, 1.1); put('ruin_wall', stone, -8, -7, 0.25); put('ruin_wall', stone, 8.5, -7.5, -0.3); put('stairs', stone, -11.5, -6, 0.35);
    for (const [n, m] of [['tower', stone], ['tower_roof', tile], ['tower_posts', wood]]) put(n, m, 13, -15, -0.4);
    for (const [n, m] of [['house', stone], ['house_roof', tile], ['house_wood', wood]]) { put(n, m, -15, -16, 0.5); put(n, m, 4, -22, 0.1); }
    if (K.tree_broad_bark) {
      const leaf = new THREE.MeshToonMaterial({ color: 0x7fc060, map: REALS.TEX.leaves_broad, alphaTest: 0.42, side: THREE.DoubleSide, gradientMap: ramp });
      for (const [x, z, s] of [[-20, -10, 1.1], [19, -9, 1.0], [-6, -26, 1.3], [24, -24, 1.2], [-27, -22, 1.0]]) { put('tree_broad_bark', toon(0x7a5238), x, z, x, s); const n = ink.length; put('tree_broad_leaves', leaf, x, z, x, s); if (ink.length > n) ink.pop(); }
    }
    for (const m of ink) addOutlines(m, 0.03, 0x14161c);
    grade.uniforms.uSat.value = 0.88; grade.uniforms.uContrast.value = 0.12; bloom.strength = 0.35;
    const [gSd, gDp] = await Promise.all([loadNinja('sd'), loadNinja('dp')]);
    for (const [k, gl] of [['sd', gSd], ['dp', gDp]]) { const h = makeAnimeHero(k, scene, gl, { realistic: false }); h.setVisible(false); heroes[k] = h; }
  }
  // ---------- the guardian: the same rigged 3D creature as in the world (the painted picture if it cannot load) ----------
  const texL = new THREE.TextureLoader();
  function setBoss(img) {
    const src = img && (img.currentSrc || img.src); if (!src || src === bossSrc) return; bossSrc = src;
    const name = src.split('/').pop().replace(/\.webp.*$/, ''), m = /hue-rotate\((-?[\d.]+)deg\)/.exec(img.style.filter || ''), hue = m ? +m[1] : 0;
    const nUrl = new URL('./monsters/' + name + '_n.webp', import.meta.url).href;
    const kind = name.replace(/^boss-/, ''), SIZE = { colossus: 1.15, wolf: 0.85, swarm: 0.95 }[kind] || 1;
    loadCreature(kind).then(g => {
      if (bossSrc !== src) return;
      if (!g) return pictureBoss();
      if (boss) { scene.remove(boss.mesh); if (!boss.cre) { boss.mesh.geometry.dispose(); boss.mesh.material.dispose(); } }
      const C = makeCreature(g, { hue, height: 3.3 * SIZE, toon: ANIME, cel: !ANIME, detail: !ANIME && !LOWSPEC });
      C.root.rotation.y = -Math.PI / 2 + 0.35; scene.add(C.root);
      boss = { cre: C, mesh: C.root, x: BOSS_X, lunge: 0, hit: 0, ko: 0, charge: 0, flash: { value: 0 } };
    });
    function pictureBoss() { Promise.all([texL.loadAsync(src), texL.loadAsync(nUrl).catch(() => null)]).then(([tx, nt]) => {
      if (bossSrc !== src) return; tx.colorSpace = THREE.SRGBColorSpace; if (nt) nt.colorSpace = THREE.NoColorSpace;
      if (boss) { scene.remove(boss.mesh); boss.mesh.geometry.dispose(); boss.mesh.material.dispose(); }
      boss = makeSprite(tx, 3.6, hue, { normal: nt }); boss.mesh.rotation.y = 0; boss.x = BOSS_X; boss.lunge = 0; boss.hit = 0; boss.ko = 0; scene.add(boss.mesh);
    }); }
  }
  // ---------- choreography ----------
  const S = { x: HERO_X, face: 1, speed: 0, dash: 0, act: [], dead: false, hurt: 0, awaken: 0 };
  const at = (delay, fn) => S.act.push({ t: delay, fn });
  function heroStrike(fx = {}) {
    if (!hero || !boss) return;
    const crit = !!fx.crit, start = S.x;
    S.dash = 0.22; at(0, () => { hero.play('slash1'); });
    S.moveTo = BOSS_X - 1.9; S.moveFrom = start; S.moveT = 0; S.moveDur = 0.25;
    at(0.18, () => bossHit(crit, 'slash'));
    at(0.36, () => hero.play(crit ? 'slash3' : 'slash2'));
    at(0.52, () => bossHit(crit, 'slash'));
    if (crit) { at(0.75, () => hero.play('heavy')); at(1.05, () => { bossHit(true, 'heavy'); vfx.spawn('fire', new THREE.Vector3(BOSS_X, 1.2, 0.3), 3.4, THEMES[theme].glow, 0.8, 0.8); }); }
    at(crit ? 1.45 : 0.95, () => { S.moveTo = start; S.moveFrom = S.x; S.moveT = 0; S.moveDur = 0.45; hero.play('roll'); });
  }
  function bossHit(crit, kind) {
    if (!boss) return; boss.hit = 1; boss.flash.value = 0.85; boss.lunge = -0.35; if (boss.cre) boss.cre.hit();
    const p = new THREE.Vector3(boss.x - 0.4, 1.5, 0.3);
    vfx.spawn('fire', p, crit ? 2.4 : 1.6, THEMES[theme].glow, 0.5, 0.6); vfx.spawn('smoke', p.clone().setY(0.6), 2.4, 0x8a8278, 1.2, 0.8);
    shake = Math.max(shake, crit ? 0.35 : 0.18);
  }
  function bossStrike(fx = {}) {
    if (!hero || !boss) return;
    boss.charge = 0.001;   // lunge across, hit, return
    if (boss.cre) { boss.cre.act('walk', 2.6); at(0.22, () => boss && boss.cre && boss.cre.attack(1.4)); }
    at(0.36, () => {
      const p = new THREE.Vector3(S.x + 0.3, 1.3, 0.3);
      if (fx.blocked) { hero.play('heavy'); vfx.spawn('flame', p, 1.6, 0x65e7e8, 0.45, 0.6); }
      else { hero.play('hit'); S.hurt = 0.3; vfx.spawn('fire', p, 1.4, 0xff5a40, 0.45, 0.5); shake = Math.max(shake, 0.3); }
    });
  }
  function ko(won) {
    if (won) { if (boss) { boss.ko = 0.001; if (boss.cre) boss.cre.die(); } vfx.spawn('fire', new THREE.Vector3(BOSS_X, 1.4, 0.3), 4, THEMES[theme].glow, 0.9, 1); vfx.spawn('smoke', new THREE.Vector3(BOSS_X, 0.6, 0.3), 5, 0x7a7068, 1.8, 1); hero && hero.play('awaken'); }
    else { S.dead = true; }
  }
  // the page's ← → ↑ controls move the 3D hero too
  function onKey(e) {
    if (!arena || !hero) return;
    if (e.key === 'ArrowUp') hero.play('jump');
  }
  document.addEventListener('keydown', onKey);

  let shake = 0; const look = new THREE.Vector3(), cam0 = new THREE.Vector3(0, 1.55, 9.2);
  function frame(now) {
    raf = 0; if (!arena || !canvas.isConnected || document.hidden) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now; t += dt;
    resize();
    if (!hero) { composer.render(); return; }
    // scripted actions
    for (let i = S.act.length - 1; i >= 0; i--) { const a = S.act[i]; if ((a.t -= dt) <= 0) { S.act.splice(i, 1); a.fn(); } }
    const pos = arena.querySelector('#njHeroPos'); const hx = pos ? parseFloat(getComputedStyle(pos).getPropertyValue('--hx')) || 0 : 0;
    const homeX = HERO_X + hx / 90; let prev = S.x;
    if (S.moveTo != null) { S.moveT += dt / S.moveDur; const k = Math.min(1, S.moveT); S.x = S.moveFrom + (S.moveTo - S.moveFrom) * (k * k * (3 - 2 * k)); if (k >= 1) S.moveTo = null; }
    else S.x += (homeX - S.x) * Math.min(1, dt * 8);
    const speed = Math.abs(S.x - prev) / dt; S.dash -= dt; S.hurt -= dt;
    const dead = S.dead;
    hero.update(dt, { pos: new THREE.Vector3(S.x, 0, 0.2), faceX: 1, faceZ: 0, speed: Math.min(speed, 8), dash: S.dash > 0 ? S.dash : 0, hurt: S.hurt, dead, look: boss ? new THREE.Vector3(boss.x, 1.6, 0) : null, ground: () => 0, awaken: 0 });
    if (boss) {
      const b = boss; b.hit = Math.max(0, b.hit - dt * 3); b.flash.value = Math.max(0, b.flash.value - dt * 4); b.lunge += (0 - b.lunge) * Math.min(1, dt * 6);
      let bx = BOSS_X;
      if (b.charge) { b.charge += dt; const k = b.charge / 0.75; bx = BOSS_X - Math.sin(Math.min(1, k) * Math.PI) * (BOSS_X - S.x - 1.6); if (k >= 1) b.charge = 0; }
      b.x = bx + b.lunge; const wob = Math.sin(t * 3) * 0.03;
      if (b.cre) { b.mesh.position.set(b.x, 0, 0); b.cre.setFlash(b.flash.value * 1.3); b.cre.update(dt, 0); if (b.ko) b.ko += dt; }
      else { b.mesh.position.set(b.x, 0, 0); b.mesh.scale.set(b.baseW * (1 - b.hit * 0.08), b.baseH * (1 + wob - b.hit * 0.06), 1);
      if (b.ko) { b.ko += dt; b.mesh.rotation.z = -Math.min(1.3, b.ko * 2.2); b.mesh.position.y = -Math.min(0.6, b.ko * 0.5); b.mesh.material.opacity = Math.max(0, 1 - b.ko * 0.6); b.mesh.material.transparent = true; } }
    }
    vfx.update(dt);
    if (THEMES[theme].lava) lavaLights.forEach((l, i) => { l.intensity = 6 + Math.sin(t * 2 + i) * 1.5; });
    shake = Math.max(0, shake - dt * 1.6); const sh = shake * shake * 0.25;
    camera.position.set(cam0.x + (Math.random() - 0.5) * sh, cam0.y + (Math.random() - 0.5) * sh, cam0.z); look.set((S.x + (boss ? boss.x : 2)) * 0.12, 1.15, 0); camera.lookAt(look);
    grade.uniforms.uTime.value = t;
    composer.render();
  }
  function resize() {
    if (!arena) return; const w = arena.clientWidth, h = arena.clientHeight; if (!w || !h || (w === W && h === H)) return;
    W = w; H = h; renderer.setSize(W, H, false); composer.setSize(W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
    camera.fov = W / H < 1.3 ? 42 : 32; camera.updateProjectionMatrix();
  }
  function setTheme(tk) {
    if (theme === tk) return; theme = tk; const T = THEMES[tk];
    sun.color.set(T.sun); sun.intensity = T.sunI; hemi.color.set(T.hemi[0]); hemi.groundColor.set(T.hemi[1]); hemi.intensity = T.hemi[2];
    scene.fog = new THREE.FogExp2(T.fog, T.fogD); renderer.toneMappingExposure = T.exposure; lavaLights.forEach(l => { l.intensity = T.lava ? 6 : 0; });
    if (hero) hero.setVisible(false); hero = heroes[tk] || null; if (hero) { hero.setVisible(true); hero.root.position.set(S.x, 0, 0.2); }
  }
  return {
    attach(el, tk) {
      if (arena !== el || canvas.parentNode !== el) { arena = el; W = H = 0; el.insertBefore(canvas, el.firstChild); }
      el.classList.add('nj-3d', 'nj-duel3d'); S.dead = false; S.x = HERO_X; S.act.length = 0;
      (ready = ready || build()).then(() => { theme = null; setTheme(tk === 'dp' ? 'dp' : 'sd'); setBoss(el.querySelector('#njBoss img')); if (!raf) raf = requestAnimationFrame(frame); })
        .catch(e => { console.warn('duel 3D failed', e); opts.onFail && opts.onFail(e); });
      setBoss(el.querySelector('#njBoss img'));
      if (!raf) raf = requestAnimationFrame(frame);
    },
    detach() { if (raf) cancelAnimationFrame(raf); raf = 0; if (arena) arena.classList.remove('nj-3d', 'nj-duel3d'); canvas.remove(); arena = null; },
    burst(side, color) { if (!arena) return; vfx.spawn('fire', new THREE.Vector3(side === 'left' ? S.x : (boss ? boss.x : BOSS_X), 1.4, 0.3), 1.2, new THREE.Color(color || '#ffb347').getHex(), 0.45, 0.6); },
    heroStrike, bossStrike, ko,
    get canvas() { return canvas; }, get quality() { return 2; },
    _t: { get hero() { return hero; }, get boss() { return boss; }, S },
  };
}
