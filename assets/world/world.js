// Dojo World: an explorable 3D world where learning is the adventure.
// Walk the land, meet each land's elder spirit, take the lesson and pass the trial, earn gear,
// fight roaming monsters in real time, and break the guardian's shields with what you learned to open the next gate.
//
// Built like a small game engine: a fixed-step game loop, an event bus between systems, state machines for
// monsters and game modes, and data-driven content (every land, lesson and boss comes from the dojo's own data).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { loadCreature, makeCreature } from './creatures.js';
import { rng, fbm, BIOMES, groundTextures, stoneTextures, runeTexture, treeKit, addWind, scatterInstanced, ambientParticles, FX_MODE, burstPool, makeSprite, makeSpirit, WIND, OCCLUDE, addOccluderFade, addTranslucency, addFresnelAlpha, addFresnelRim, sunMotes } from './gfx.js';
import { makeHero } from './hero.js';
import { loadNinja, makeAnimeHero, addOutlines, outlineMaterial, loadHeroMaps, INK } from './anime.js';
import { makeAnimeSky, makeMountains, addCel, celMat, gatewayGeos, brazierPedestalGeo, brazierPostGeos, templeGeos, PEDESTAL_TOP, DOFShader, SanitizeShader, GradeShader } from './scenery.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from '../vendor/three-mesh-bvh/index.module.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import * as REALS from './realistic.js';
import { DUSTY_MOUNTAINS } from './scenery.js';
import { makeVFX } from './vfx.js';
import { makeImpact, ShockShader } from './impact.js';
import { makeElements } from './elements.js';
import { buildHeightfield, heightTexture, colorTexture, makeGrass, GodRaysShader, installAerialFog, makeCaustics } from './terrain.js';

const STEP = 1 / 60;
// The Blender-made ninja models load before the world is built; without them the older procedural hero is used.
const NINJA = {};
// One look: detailed anime. The world keeps its real materials, light and shadows, and the people and creatures in it
// are cel-shaded over their painted textures, with ink outlines and rim light. (The older plain-toon look can still be
// opened for testing with ?style=anime, but there is no switch for it any more.)
export const STYLE = (() => { try { return new URLSearchParams(location.search).get('style') === 'anime' ? 'anime' : 'realistic'; } catch (e) { return 'realistic'; } })();
const REAL = STYLE === 'realistic';
// low-spec devices start on the lowest quality tier: no cascaded shadows, no AO, 1K textures
const LOWSPEC = (() => { try { return (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || /Mobi|Android/i.test(navigator.userAgent); } catch (e) { return false; } })();
// monsters, guardians and elders are rigged 3D creatures; ?creatures=0 brings back the painted cut-outs
const CREATURES3D = (() => { try { return new URLSearchParams(location.search).get('creatures') !== '0'; } catch (e) { return true; } })();
export { LOAD } from './gltf.js';
import { uploadOne } from './gltf.js';
export function preload() {
  const heroes = REAL ? [loadNinja('armored').then(g => { NINJA.armored = g; }), loadHeroMaps(LOWSPEC).then(m => { NINJA.maps = m; })] : ['sd', 'dp'].map(k => loadNinja(k).then(g => { NINJA[k] = g; }));
  return Promise.all([...heroes.map(p => p.catch(e => console.warn('hero model', e))), REAL ? REALS.loadRealistic(LOWSPEC) : null]);
}
const ELDERS = ['Elder Kaito', 'Spirit Ren', 'Elder Mira', 'Sage Hoshi', 'Spirit Asha', 'Elder Taro', 'Sage Lumi', 'Spirit Kenji', 'Elder Noor', 'Sage Ishaan', 'Spirit Aiko', 'Elder Rohan', 'Sage Yuki', 'Spirit Dev', 'Elder Sora', 'Sage Priya', 'Spirit Arjun', 'Elder Hana', 'Sage Vikram'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------- tiny event bus ----------------
function bus() { const m = {}; return { on(e, f) { (m[e] = m[e] || []).push(f); }, emit(e, d) { (m[e] || []).forEach(f => { try { f(d); } catch (err) { console.warn(err); } }); } }; }

// ---------------- world layout from the dojo's data ----------------
function layout(regions) {
  const branches = { sd: [], dp: [] };
  regions.forEach(r => branches[r.tk].push(r));
  const out = { village: new THREE.Vector2(0, 0), branches: {}, regions: [] };
  let gi = 0;
  for (const tk of ['sd', 'dp']) {
    const sign = tk === 'sd' ? 1 : -1, phase = tk === 'sd' ? 0 : 1.7;
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(sign * 30, 0)];
    branches[tk].forEach((r, i) => {
      const c = new THREE.Vector2(sign * (85 + i * 78), Math.sin(i * 0.85 + phase) * 38);
      pts.push(c);
      out.regions.push(Object.assign(r, { center: c, idx: i, sign, biome: BIOMES[(i + (tk === 'dp' ? 3 : 0)) % BIOMES.length], elderName: ELDERS[gi++ % ELDERS.length] }));
    });
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + pts[k].distanceTo(pts[k - 1]));
    out.branches[tk] = { pts, cum, sign };
  }
  // gates sit between consecutive lands; the gate after land i opens when its guardian is beaten
  for (const tk of ['sd', 'dp']) {
    const B = out.branches[tk], R = out.regions.filter(r => r.tk === tk);
    R.forEach((r, i) => {
      const a = B.pts[i + 2], b = B.pts[i + 3];
      if (b) { const mid = a.clone().lerp(b, 0.5), dir = b.clone().sub(a).normalize(); r.gate = { pos: mid, dir, s: B.cum[i + 2] + a.distanceTo(b) / 2 }; }
      const fwd = b ? b.clone().sub(a).normalize() : new THREE.Vector2(B.sign, 0);
      r.guardPos = b ? r.gate.pos.clone().addScaledVector(fwd, -8) : a.clone().addScaledVector(fwd, 16);
      r.elderPos = a.clone().add(new THREE.Vector2(-B.sign * 5, -6));
    });
  }
  out.lake = new THREE.Vector2(0, -26);
  return out;
}
function segDist(p, a, b) { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return { d: p.distanceTo(a.clone().addScaledVector(ab, t)), t }; }

export function create(root, api) {
  const TIMES = [], T0 = performance.now(), mark = k => TIMES.push([k, Math.round(performance.now() - T0)]);
  const L = layout(api.regions());
  const events = bus();
  const tmp2 = new THREE.Vector2();

  // ---------------- terrain shape ----------------
  // Level design as distance fields: distance to the road, to a land's clearing and to the lake.
  function biomeAt(x, z) {
    let best = null, bd = 1e9; for (const r of L.regions) { const d = Math.hypot(x - r.center.x, z - r.center.y); if (d < bd) { bd = d; best = r; } }
    return Math.hypot(x, z) < bd ? BIOMES[0] : best.biome;
  }
  const SEGS = []; for (const tk of ['sd', 'dp']) { const B = L.branches[tk]; for (let k = 1; k < B.pts.length; k++) { const a = B.pts[k - 1], b = B.pts[k]; SEGS.push([a.x, a.y, b.x - a.x, b.y - a.y, (b.x - a.x) ** 2 + (b.y - a.y) ** 2, tk, B.cum[k - 1], Math.hypot(b.x - a.x, b.y - a.y)]); } }
  const CEN = L.regions.map(r => [r.center.x, r.center.y]);
  const wiOut = { dPath: 0, dReg: 0, dLake: 0, branch: null, s: 0, d: 0 };
  function walkInfo(x, z, o = wiOut) {
    let dPath = 1e9, branch = null, s = 0;
    for (const g of SEGS) { let t = ((x - g[0]) * g[2] + (z - g[1]) * g[3]) / g[4]; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = g[0] + g[2] * t - x, ez = g[1] + g[3] * t - z, d = Math.sqrt(ex * ex + ez * ez); if (d < dPath) { dPath = d; branch = g[5]; s = g[6] + t * g[7]; } }
    let dReg = Math.sqrt(x * x + z * z) - 26;
    for (const c of CEN) { const d = Math.sqrt((x - c[0]) ** 2 + (z - c[1]) ** 2) - 25; if (d < dReg) dReg = d; }
    const dLake = Math.hypot(x - L.lake.x, z - L.lake.y) - 10;
    o.dPath = dPath; o.dReg = dReg; o.dLake = dLake; o.branch = branch; o.s = s; o.d = Math.min(dPath - 6, dReg); return o;
  }
  function baseHeight(x, z, wi) {
    const base = (fbm(x * 0.018 + 10, z * 0.018 - 4) - 0.45) * 10;
    const ridge = 1 - Math.abs(fbm(x * 0.03 - 7, z * 0.03 + 3) * 2 - 1);
    const out = Math.max(0, Math.min(1, wi.d / 22));
    let h = base * (0.2 + 0.8 * out) + out * out * (13 + ridge * ridge * 9);
    if (wi.dLake < 4) h -= (4 - wi.dLake) * 0.6;
    return h;
  }
  const GRASS = { meadow: 1, bamboo: 0.85, canyon: 0.25, snow: 0.12, volcano: 0.05, crystal: 0.45, autumn: 0.9, swamp: 0.8 };
  const xs = L.regions.map(r => r.center.x);
  const hf = buildHeightfield({ x0: Math.min(-60, ...xs) - 64, x1: Math.max(60, ...xs) + 64, z0: -100, z1: 100 }, (x, z, o) => {
    const wi = walkInfo(x, z), h = baseHeight(x, z, wi);
    o[0] = h; o[1] = Math.max(0, Math.min(1, (wi.d - 2) / 14));
    const b = biomeAt(x, z); let dens = (GRASS[b.name] ?? 0.7) * (0.55 + fbm(x * 0.06, z * 0.06, 2) * 0.9);
    if (wi.dPath < 6) dens *= Math.max(0, (wi.dPath - 3.8) / 2.2);
    if (wi.dLake < 1.5) dens = 0; if (h > 10) dens *= Math.max(0, 1 - (h - 10) / 4);
    for (const r of L.regions) if (Math.hypot(x - r.elderPos.x, z - r.elderPos.y) < 5) dens = 0;
    o[2] = Math.min(1, dens);
  }, 1.5, Math.round(55000 * Math.max(1, xs.length / 19)));
  const height = (x, z) => hf.sample(x, z); mark('heightfield');
  const solids = [], stairSolids = [];   // the hero climbs stairs (walkable stone, below); monsters still walk around them
  // trees, rocks and props block movement too; they live in a coarse grid so each check only looks at a few
  const BLK = new Map(), bkey = (i, j) => i * 100003 + j;
  const addBlock = (x, z, r) => { for (let i = Math.floor((x - r) / 6); i <= Math.floor((x + r) / 6); i++) for (let j = Math.floor((z - r) / 6); j <= Math.floor((z + r) / 6); j++) { const k = bkey(i, j); let c = BLK.get(k); if (!c) BLK.set(k, c = []); c.push([x, z, r]); } };
  const blockedAt = (x, z, pad = 0) => { const c = BLK.get(bkey(Math.floor(x / 6), Math.floor(z / 6))); if (c) for (const o of c) if ((x - o[0]) ** 2 + (z - o[1]) ** 2 < (o[2] + pad) ** 2) return true; return false; };
  // buildings and walls are solid boxes that follow their real shape and turn (a circle leaves corners to walk through)
  const BOX = [];   // [x, z, cos, sin, half width, half depth]
  const addBox = (x, z, yaw, hx, hz) => { const b = [x, z, Math.cos(yaw), Math.sin(yaw), hx, hz]; b.r = Math.hypot(hx, hz); BOX.push(b); };
  const inBox = (x, z, pad = 0.32) => { for (const b of BOX) { const dx = x - b[0], dz = z - b[1]; if (dx * dx + dz * dz > (b.r + pad) ** 2) continue; const lx = dx * b[2] - dz * b[3], lz = dx * b[3] + dz * b[2]; if (Math.abs(lx) < b[4] + pad && Math.abs(lz) < b[5] + pad) return true; } return false; };
  let walkBVH = null; const wRay = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0)), RISE = 0.5;   // how high a step the ground probe looks above (named RISE so it never hides the game's fixed STEP)
  // the ground under (x, z) for something standing at height ref: the terrain, or the top of the stone below ref + RISE
  // (a stair tread or plinth it can step onto); a roof or a wall top far overhead is ignored, so is the underside of stone
  function surfaceAt(x, z, ref) {
    let y = height(x, z); if (!walkBVH) return y;
    const top = Math.max(ref, y) + RISE; wRay.origin.set(x, top, z);
    const h = walkBVH.raycastFirst(wRay, THREE.DoubleSide, 0, top - y + 0.02);
    if (h && h.point.y > y && Math.abs(h.face.normal.y) > 0.6) y = h.point.y;
    return y;
  }
  const walkable = (x, z) => { const w = walkInfo(x, z); if (!((w.dPath < 7.5 || w.dReg < 0) && w.dLake > 0.6)) return false; for (const o of solids) if ((x - o[0]) ** 2 + (z - o[1]) ** 2 < o[2] * o[2]) return false; return !blockedAt(x, z) && !inBox(x, z); };
  const mobWalkable = (x, z) => { if (inBox(x, z, 0.9)) return false; for (const o of stairSolids) if ((x - o[0]) ** 2 + (z - o[1]) ** 2 < o[2] * o[2]) return false; return walkable(x, z); };

  // ---------------- renderer, scene, post ----------------
  const canvas = document.createElement('canvas'); canvas.className = 'w-canvas'; root.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); renderer.localClippingEnabled = true;   // the sword's scabbard-mouth clip
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = REAL ? 0.9 : 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  let pixBase = Math.min(window.devicePixelRatio || 1, 1.5); renderer.setPixelRatio(pixBase);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1500);
  installAerialFog();
  const sky = makeAnimeSky(); scene.add(sky); sky.visible = !REAL;
  const mountains = makeMountains(REAL ? DUSTY_MOUNTAINS : undefined); scene.add(mountains);
  if (REAL && REALS.sky) { scene.background = REALS.sky; scene.backgroundIntensity = 1; }
  const FOG0 = REAL ? 0xd6a476 : 0xcfe3f2, fogColor = new THREE.Color(FOG0); scene.fog = new THREE.FogExp2(fogColor, REAL ? 0.0042 : 0.0058);   // golden hour: a warm dusty haze
  const fogOf = b => REAL ? tmpFog.set(b.fog).lerp(tmpFog2.set(0xd6a476), 0.75).getHex() : b.fog; const tmpFog = new THREE.Color(), tmpFog2 = new THREE.Color();
  // Image-based lighting: the sky is rendered into a prefiltered environment map that lights every PBR surface.
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (REAL && REALS.sky) { scene.environment = pmrem.fromEquirectangular(REALS.sky).texture; scene.environmentIntensity = 0.45; }
  else { const s2 = new THREE.Scene(); const sc = sky.clone(); sc.visible = true; s2.add(sc); scene.environment = pmrem.fromScene(s2, 0.02).texture; scene.environmentIntensity = 0.55; }
  const SUN_DIR = REAL ? REALS.sunDir.clone() : new THREE.Vector3(0.45, 0.62, -0.65).normalize(); sky.material.uniforms.uSunDir.value.copy(SUN_DIR);
  const sun = new THREE.DirectionalLight(REAL ? 0xffad62 : 0xfff0dc, REAL ? 3.6 : 3.1);   // golden hour: a low amber sun sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.layers.enable(1);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 140 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  if (REAL) { const fill = new THREE.DirectionalLight(0x5a6ad8, 0.5); fill.position.copy(SUN_DIR).multiplyScalar(-1).setY(Math.abs(SUN_DIR.y) + 0.4); scene.add(fill); }   // cool indigo light into the shadow sides, from opposite the sun
  // bounce light: sky from above, warm ground bounce from below (a cheap stand-in for global illumination, together with the IBL)
  const hemi = REAL ? new THREE.HemisphereLight(0x4656b8, 0x8a5a34, 0.9)   // cool indigo fill in the shadows, warm bounce off the sand
    : new THREE.HemisphereLight(0xbcd8ff, 0x7a6a4a, 0.85); scene.add(hemi);
  // cascaded shadow maps (realistic look): three shadow maps, sharp near the hero and wider further out
  let csm = null, csmOn = false;
  const csmMats = new Set();
  if (REAL) {
    csm = new CSM({ maxFar: 160, cascades: 3, mode: 'practical', parent: scene, shadowMapSize: 2048, lightDirection: SUN_DIR.clone().negate(), camera, lightIntensity: 3.6, lightNear: 1, lightFar: 420, lightMargin: 90, shadowBias: -0.0002 });
    csm.fade = true; csm.lights.forEach(l => { l.color.set(0xffad62); l.shadow.normalBias = 0.02; l.shadow.camera.layers.enable(1); }); csmOn = true; sun.visible = false;
  }
  const LIT = m => m && (m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshToonMaterial);
  function csmSetup(m) {
    if (!csm || !LIT(m) || m.userData.csmDone) return; m.userData.csmDone = true; csmMats.add(m);
    const prev = m.onBeforeCompile; csm.setupMaterial(m); const mine = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => { prev && prev.call(m, sh, r); mine.call(m, sh, r); };
    if (!csmOn) { delete m.defines.USE_CSM; delete m.defines.CSM_CASCADES; delete m.defines.CSM_FADE; }
  }
  // prime: build an object's shaders in the background exactly as the game will draw them, so they are ready before it
  // is seen. Two things must match or the work is thrown away and redone, with a hitch, on the frame it first shows:
  // the cascaded-shadow patch (added here first, not a second later by csmScan) and the target. The game draws into
  // the post-processing buffer, whose colour output differs from the screen's, so the build aims at that buffer.
  function prime(obj) {
    if (!renderer.compileAsync) return Promise.resolve();
    if (csm) obj.traverse(o => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) (Array.isArray(o.material) ? o.material : [o.material]).forEach(csmSetup); });
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(composer.readBuffer);
    let p; try { p = renderer.compileAsync(obj, camera, scene); } finally { renderer.setRenderTarget(prev); }
    return p.catch(() => {});
  }
  function csmScan() { if (!csm) return; scene.traverse(o => { if (o.isMesh || o.isInstancedMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(csmSetup); }); }
  function setCSM(on) {
    if (!csm || on === csmOn) return; csmOn = on;
    if (on) csm.lights.forEach(l => { scene.add(l, l.target); }); else csm.remove();
    sun.visible = !on;
    for (const m of csmMats) { if (on) { m.defines.USE_CSM = 1; m.defines.CSM_CASCADES = csm.cascades; m.defines.CSM_FADE = ''; } else { delete m.defines.USE_CSM; delete m.defines.CSM_CASCADES; delete m.defines.CSM_FADE; } m.needsUpdate = true; }
  }
  const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  // depth of field: the scene's depth buffer is kept so the background can be softened while the hero stays sharp
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) { rt.depthTexture = new THREE.DepthTexture(); rt.depthTexture.type = THREE.UnsignedIntType; }
  const dof = new ShaderPass(DOFShader); dof.uniforms.uFar.value = camera.far; dof.uniforms.uNear.value = camera.near; dof.uniforms.uHaze.value = REAL ? 1 : 0;   // it also lays the heat haze over the distance
  const dofRender = dof.render.bind(dof); dof.render = (r, w, rb, dt, mask) => { dof.uniforms.tDepth.value = rb.depthTexture; dofRender(r, w, rb, dt, mask); };
  composer.addPass(dof);
  // ambient occlusion: darkens creases, tree bases and corners where light cannot reach
  const gtao = new GTAOPass(scene, camera, 256, 256, undefined, { radius: 1.5, distanceExponent: 1.4, thickness: 2, scale: 1.35, samples: 12, distanceFallOff: 1 });
  gtao.blendIntensity = 0.9;
  gtao.overrideVisibility = function () { const cache = this._visibilityCache; this.scene.traverse(o => { cache.set(o, o.visible); if (o.isPoints || o.isLine || o.userData.noAO || (o.material && o.material.alphaTest > 0)) o.visible = false; }); };   // (alpha-tested leaf cards and lattices too: the AO pass would see their whole quads)
  composer.addPass(gtao);
  const godrays = new ShaderPass(GodRaysShader); composer.addPass(godrays);
  // impact effects (impact.js): shockwave rings that bend the picture behind them, an impact light, burn marks, blade
  // sparks, the smooth camera shake and the heavy-hit flash; the lens pass only runs while a ring is on screen
  const impact = makeImpact({ scene, camera, surfaceAt, real: REAL }); { const sp = new ShaderPass(ShockShader); composer.addPass(sp); impact.attach(sp); }
  // elements (elements.js): branching bolts on Awakened strikes, frost spreading over the snow lands, charge-up motes
  const elem = makeElements({ scene, surfaceAt, impact });
  const snowy = (x, z) => biomeAt(x, z).name === 'snow';
  composer.addPass(new ShaderPass(SanitizeShader));
  const bloom = REAL ? new UnrealBloomPass(new THREE.Vector2(256, 256), 0.25, 0.4, 0.95) : new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.45, 0.92); composer.addPass(bloom); composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader); composer.addPass(grade);
  // the realistic grade: gentler saturation, a little more contrast, warm highlights against cool shadows, light film grain
  // (PR A: the palette is held back so weathered sandstone, worn leather and dark iron lead, not bright colour)
  if (REAL) Object.assign(grade.uniforms, { uSat: { value: 0.86 }, uVig: { value: 0.24 }, uContrast: { value: 0.22 }, uWarmCool: { value: 1.2 }, uGrain: { value: 0.008 }, uTime: grade.uniforms.uTime, uAwaken: grade.uniforms.uAwaken });
  const smaa = new SMAAPass(256, 256); composer.addPass(smaa);

  // ---------------- terrain patches ----------------
  const ground = groundTextures(), stone = stoneTextures();
  const groundMat = REAL ? REALS.terrainPBR(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }))
    : addCel(new THREE.MeshStandardMaterial({ vertexColors: true, map: ground.map, roughnessMap: ground.roughnessMap, normalMap: ground.normalMap, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 1, metalness: 0 }));
  const patches = [];
  const cA = new THREE.Color(), cB = new THREE.Color(), cP = new THREE.Color();
  function makePatch(cx, cz, size) {
    const seg = 128, geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx, z = pos.getZ(i) + cz, wi = walkInfo(x, z), b = biomeAt(x, z);
      pos.setY(i, height(x, z, wi));
      const n = fbm(x * 0.08, z * 0.08, 3); cA.set(b.g1).lerp(cB.set(b.g2), n);
      if (wi.dPath < 5.5) cA.lerp(cP.set(b.path), Math.min(1, (5.5 - wi.dPath) / 2.5));
      if (wi.dLake < 2.5) cA.lerp(cP.set(0x3a5a4c), Math.min(1, (2.5 - wi.dLake) / 2.5));
      const hgt = pos.getY(i); if (hgt > 7) cA.lerp(cP.set(b.rock), Math.min(1, (hgt - 7) / 6));
      const wr = hf.wear(x, z); if (wr < -0.08) cA.lerp(cP.set(b.rock).multiplyScalar(0.7), Math.min(0.75, -wr * 1.4)); else if (wr > 0.08) cA.lerp(cP.set(b.path).multiplyScalar(1.1), Math.min(0.5, wr * 0.9));
      col.set([cA.r, cA.g, cA.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, groundMat); m.position.set(cx, 0, cz); m.receiveShadow = true; scene.add(m);
    patches.push({ mesh: m, c: new THREE.Vector2(cx, cz) });
  }
  mark('renderer');
  makePatch(0, 0, 112);
  L.regions.forEach(r => makePatch(r.center.x, r.center.y, 116)); mark('terrain');

  // ---------------- stone architecture plan (realistic look): ruins, arches, stairs, watchtowers and village houses ----------------
  // Pieces come from the Blender kit (tools/blender/world_kit.py). They are planned here, before the forests, so no tree
  // grows through a wall; they are built after the landmarks, where they also become solid so the hero walks around them.
  const ARCH = [];   // { kind, x, z, yaw }
  const BRAZIERS = [];   // { x, y, z } of every brass brazier; the two nearest the hero cast flickering firelight
  const FOOT = { house: [[-1.4, 0, 2.3], [1.4, 0, 2.3]], tower: [[0, 0, 2.4]], ruin_wall: [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map(x => [x, 0, 0.62]), ruin_arch: [[-4.6, 0, 0.85], [4.6, 0, 0.85]], stairs: [[0, 1.4, 2.0]] };
  const footR = { house: 4, tower: 3, ruin_wall: 3.4, ruin_arch: 5.4, stairs: 2.2 };
  function archFree(x, z, r) { for (const a of ARCH) if (Math.hypot(a.x - x, a.z - z) < r + footR[a.kind] + 1.5) return false; return true; }
  if (REAL && REALS.KIT.house) {
    const ar = rng(913);
    const avoid = [];
    for (const r of L.regions) { avoid.push([r.elderPos.x, r.elderPos.y, 9], [r.guardPos.x, r.guardPos.y, 9]); if (r.gate) avoid.push([r.gate.pos.x, r.gate.pos.y, 10]); for (let k = 0; k < 3; k++) avoid.push([r.center.x + Math.cos(k * 2.1 + r.idx) * 15, r.center.y + Math.sin(k * 2.1 + r.idx) * 13, 5]); }
    avoid.push([17, -15, 8], [L.lake.x, L.lake.y, 14]);
    const clear = (x, z, r) => avoid.every(a => Math.hypot(a[0] - x, a[1] - z) > a[2] + r) && archFree(x, z, r);
    const site = (cx, cz, kind, rmin, rmax, inside, tries = 40) => {
      for (let t = 0; t < tries; t++) {
        const ang = ar() * Math.PI * 2, rad = rmin + ar() * (rmax - rmin), x = cx + Math.cos(ang) * rad, z = cz + Math.sin(ang) * rad, wi = walkInfo(x, z);
        if (wi.dPath < 6 + footR[kind] || wi.dLake < 4 || (inside ? wi.dReg > -footR[kind] : wi.d < 2)) continue;
        if (!clear(x, z, footR[kind])) continue;
        ARCH.push({ kind, x, z, yaw: Math.atan2(cx - x, cz - z) + (kind === 'ruin_wall' ? (ar() - 0.5) * 0.8 : 0) }); return ARCH[ARCH.length - 1];
      }
      return null;
    };
    const lands = [{ c: L.village, r: 26 }, ...L.regions.map(r => ({ c: r.center, r: 25, reg: r }))];
    for (const ld of lands) {
      const cx = ld.c.x, cz = ld.c.y;
      site(cx, cz, 'house', 13, 22, true); site(cx, cz, 'house', 13, 22, true); if (!ld.reg) site(cx, cz, 'house', 14, 23, true);
      const w = site(cx, cz, 'ruin_wall', 12, 21, true); site(cx, cz, 'ruin_wall', 12, 21, true);
      if (w) for (const e of [4.4, -4.4]) { const sx = w.x + Math.cos(w.yaw) * e, sz = w.z - Math.sin(w.yaw) * e, wi = walkInfo(sx, sz); if (wi.dPath > 8 && clear(sx, sz, 1.6)) { ARCH.push({ kind: 'stairs', x: sx, z: sz, yaw: w.yaw }); break; } }
      site(cx, cz, 'tower', 29, 36, false, 60);
      if (ld.reg) {   // an old arch over the road, a little past the land's centre
        const B = L.branches[ld.reg.tk], k = B.pts.indexOf(ld.reg.center), nx = B.pts[k + 1];
        if (nx) { const d = nx.clone().sub(ld.reg.center).normalize(), at = ld.reg.center.clone().addScaledVector(d, 12); if (avoid.every(a => Math.hypot(a[0] - at.x, a[1] - at.y) > a[2] + 3)) ARCH.push({ kind: 'ruin_arch', x: at.x, z: at.y, yaw: Math.atan2(d.x, d.y) }); }
      }
    }
  }

  // ---------------- vegetation, rocks, lava ----------------
  const rand = rng(77), props = new THREE.Group(); scene.add(props);
  // realistic trees grown in Blender: a branching bark trunk and leaf cards, swaying in the wind
  const realKits = {};
  function realTreeKit(kind, biome) {
    const key = kind + biome.name; if (realKits[key]) return realKits[key];
    const bark = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: biome.name === 'snow' ? 0xd0ccc8 : 0xffffff, roughness: 1 }), 'bark', 0.7, 1.5);
    addOccluderFade(bark);
    if (kind === 'bamboo') { bark.color.set(0x86ad52); bark.roughness = 0.5; }
    if (kind === 'cactus') bark.color.set(0x6f9a4e);
    const crystalMat = kind === 'crystal' && new THREE.MeshStandardMaterial({ color: biome.leaf, emissive: 0x3a40c0, emissiveIntensity: 0.55, roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.86, envMapIntensity: 1.6 });
    const parts = [[REALS.KIT[`tree_${kind}_bark`], crystalMat || bark]];
    if (kind !== 'dead' && REALS.KIT[`tree_${kind}_leaves`]) {
      const leaf = new THREE.MeshStandardMaterial({ map: REALS.TEX[kind === 'pine' ? 'leaves_pine' : 'leaves_broad'], alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78,
        color: kind === 'bamboo' ? 0xb8e080 : biome.name === 'autumn' ? 0xffa060 : biome.name === 'snow' ? 0xc8d4cc : biome.name === 'swamp' ? 0x9aa070 : 0xffffff });
      addTranslucency(leaf, 0.55); addOccluderFade(leaf); addWind(leaf); parts.push([REALS.KIT[`tree_${kind}_leaves`], leaf]);
    }
    return (realKits[key] = { parts });
  }
  function scatterFor(cx, cz, biome, n) {
    const trees = [], rocks = [];
    for (let i = 0; i < n; i++) {
      const x = cx + (rand() - 0.5) * 112, z = cz + (rand() - 0.5) * 112, wi = walkInfo(x, z);
      if (wi.d < 1.5 || wi.dLake < 3) continue;
      if (ARCH.length && !archFree(x, z, 4)) continue;   // open ground round each building, no trees crowding it
      const y = height(x, z, wi) - 0.1;
      if (rand() < 0.82) { const t = { x, y, z, r: rand() * 6.28, s: 0.8 + rand() * 0.9 + Math.min(1, wi.d / 30) * 0.4 }; trees.push(t); addBlock(x, z, 0.3 + t.s * 0.22); }
      else { const t = { x, y, z, r: rand() * 6.28, s: 0.5 + rand() * 1.6, sy: 0.6 + rand() * 0.5 }; rocks.push(t); if (t.s > 0.7) addBlock(x, z, t.s * 0.85); }
    }
    const grp = new THREE.Group(); grp.userData.cx = cx; props.add(grp); propGroups.push(grp);
    const realKind = REAL && REALS.KIT.tree_broad_bark ? { round: 'broad', pine: 'pine', dead: 'dead', bamboo: REALS.KIT.tree_bamboo_bark && 'bamboo', cactus: REALS.KIT.tree_cactus_bark && 'cactus', crystal: REALS.KIT.tree_crystal_bark && 'crystal' }[biome.tree] : null;
    if (realKind) trees.forEach(t => { t.s *= { pine: 0.75, bamboo: 0.9, cactus: 0.75, crystal: 0.8 }[realKind] || 0.85; });
    if (REAL && REALS.KIT.prop_bush) groundDetail(cx, cz, biome, n, grp, rocks);
    const kit = realKind ? realTreeKit(realKind, biome) : treeKit(biome.tree, biome.leaf); if (!REAL) kit.parts.forEach(([, m]) => { if (!m.userData.cel) { m.userData.cel = true; addCel(m); } });
    const tg = scatterInstanced(kit, trees); grp.add(tg); if (!REAL) outlineInstances(tg, 0.045, biome.tree !== 'crystal');
    const scan = REAL && REALS.ROCK.geo;   // the scanned sandstone boulder, tinted to the land's own rock colour
    const rockMat = scan ? new THREE.MeshStandardMaterial({ map: REALS.ROCK.map, normalMap: REALS.ROCK.normalMap, color: new THREE.Color(biome.rock).lerp(new THREE.Color(0xffffff), 0.7), roughness: 0.92 })
      : REAL ? REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: new THREE.Color(biome.rock).lerp(new THREE.Color(0xffffff), 0.55), roughness: 1 }), 'rock', 0.4, 1.3)
      : addCel(new THREE.MeshStandardMaterial({ color: biome.rock, map: stone.map, roughnessMap: stone.roughnessMap, normalMap: stone.normalMap, roughness: 1 }));
    addOccluderFade(rockMat);
    const rg = scatterInstanced({ parts: [[scan || rockGeo, rockMat]] }, rocks); grp.add(rg); outlineInstances(rg, 0.04, false);
    if (biome.lava) for (let k = 0; k < 5; k++) {
      const x = cx + (rand() - 0.5) * 90, z = cz + (rand() - 0.5) * 90, wi = walkInfo(x, z); if (wi.d < 4) continue;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(2 + rand() * 3, 24), new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff4a10, emissiveIntensity: 3, roughness: 0.3 }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(x, height(x, z, wi) + 0.15, z); props.add(pool); lavaPools.push(pool);
    }
  }
  const lavaPools = [], propGroups = [];
  // the forest floor: bushes, flower patches, fallen logs and pebbles, chosen to suit each land
  const detailMats = {};
  function groundDetail(cx, cz, biome, n, grp, rocks) {
    const b = biome.name, K = REALS.KIT, dry = b === 'canyon' || b === 'volcano', cold = b === 'snow';
    const dm = detailMats[b] || (detailMats[b] = (() => {
      const leaf = new THREE.MeshStandardMaterial({ map: REALS.TEX.leaves_broad, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8, color: b === 'autumn' ? 0xe0a060 : dry ? 0xa8a060 : cold ? 0xb8c8c0 : b === 'swamp' ? 0x8a9a60 : 0xd8f0b0 });
      addTranslucency(leaf, 0.5); addWind(leaf); addOccluderFade(leaf);
      const bark = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xd8c8b8, roughness: 1 }), 'bark', 0.9, 1.4); addOccluderFade(bark);
      const flower = new THREE.MeshStandardMaterial({ vertexColors: false, color: b === 'crystal' ? 0x9ad8ff : b === 'autumn' ? 0xffc040 : b === 'bamboo' ? 0xffe0f0 : 0xff7fa8, roughness: 0.6, emissive: b === 'crystal' ? 0x3050ff : 0x000000, emissiveIntensity: 0.6 });
      return { leaf, bark, flower };
    })());
    const bushes = [], flowers = [], logs = [];
    for (let i = 0; i < n * (dry ? 0.25 : cold ? 0.35 : 0.7); i++) {
      const x = cx + (rand() - 0.5) * 112, z = cz + (rand() - 0.5) * 112, wi = walkInfo(x, z); if (wi.d < 1.2 || wi.dLake < 2) continue;
      if (ARCH.length && !archFree(x, z, 0.6)) continue;
      const y = height(x, z, wi) - 0.05, roll = rand();
      if (roll < 0.5) bushes.push({ x, y, z, r: rand() * 6.28, s: 0.6 + rand() * 0.8 });
      else if (roll < 0.8 && !dry && !cold && b !== 'volcano') flowers.push({ x, y, z, r: rand() * 6.28, s: 0.8 + rand() * 0.7 });
      else if (roll < 0.86 && wi.d > 3) { const t = { x, y: y + 0.05, z, r: rand() * 6.28, s: 0.7 + rand() * 0.5 }; logs.push(t); const c = Math.cos(t.r), sn = Math.sin(t.r); addBlock(x + c * 1.1 * t.s, z - sn * 1.1 * t.s, 0.35 * t.s); addBlock(x - c * 1.1 * t.s, z + sn * 1.1 * t.s, 0.35 * t.s); addBlock(x, z, 0.35 * t.s); }
      else rocks.push({ x, y: y - 0.05, z, r: rand() * 6.28, s: 0.12 + rand() * 0.3, sy: 0.5 + rand() * 0.4 });   // pebbles
    }
    if (bushes.length) grp.add(scatterInstanced({ parts: [[K.prop_bush, dm.leaf], [K.prop_bush_wood, dm.bark]] }, bushes));
    if (flowers.length) grp.add(scatterInstanced({ parts: [[K.prop_flowers, dm.flower]] }, flowers, false));
    if (logs.length) grp.add(scatterInstanced({ parts: [[K.prop_log, dm.bark]] }, logs));
  }
  // ink outlines for instanced props: an inflated back-face copy with smoothed normals so the line has no cracks
  // the outline fades with the same dither as the tree it belongs to, so nothing dark is left standing in front of the hero
  function propOutline(width, windy) {
    const m = new THREE.MeshBasicMaterial({ color: 0x14161c, side: THREE.BackSide });
    m.onBeforeCompile = sh => {
      sh.uniforms.uPlayerView = OCCLUDE.uPlayerView;
      sh.vertexShader = 'varying vec3 vVP, vIC;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normalize(normal) * ${width.toFixed(3)};`).replace('#include <project_vertex>', `#include <project_vertex>
        vVP = mvPosition.xyz;
        #ifdef USE_INSTANCING
          vIC = (modelViewMatrix * instanceMatrix * vec4(0.0, 2.0, 0.0, 1.0)).xyz;
        #else
          vIC = (modelViewMatrix * vec4(0.0, 2.0, 0.0, 1.0)).xyz;
        #endif`);
      sh.fragmentShader = 'uniform vec3 uPlayerView; varying vec3 vVP, vIC;\n' + sh.fragmentShader.replace('void main() {', `void main() {
        { vec3 pv = uPlayerView; float t = dot(vIC, pv) / dot(pv, pv); float lat = length(vIC - pv * clamp(t, 0.0, 1.0)); if (length(vIC) < 8.0 || (t > 0.0 && t < 1.2 && lat < 4.5)) discard; }
        { vec3 fp = vVP; vec3 pv = uPlayerView; float t = dot(fp, pv) / dot(pv, pv); float lat = length(fp - pv * clamp(t, 0.0, 1.0));
          float fade = max(1.0 - smoothstep(2.5, 6.0, length(fp)), (t > 0.05 && t < 0.9) ? 1.0 - smoothstep(1.8, 3.4, lat) : 0.0);
          vec2 dc = floor(gl_FragCoord.xy); if (fade > fract(dot(dc, vec2(0.0671, 0.00584)) * 52.98)) discard; }`);
    };
    m.userData.keys = ['pol' + width]; m.customProgramCacheKey = () => m.userData.keys.join('|');
    if (windy) addWind(m);
    return m;
  }
  const smoothGeo = new Map(), outlineMats = { still: propOutline(0.045, false), windy: propOutline(0.045, true) };
  function outlineInstances(group, width, windy) {
    if (!INK) return;   // no ink lines in the detailed look
    for (const im of [...group.children]) {
      if (!im.isInstancedMesh || im.userData.noInk) continue;
      let g = smoothGeo.get(im.geometry);
      if (!g) { g = im.geometry.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); g = mergeVertices(g, 1e-3); g.computeVertexNormals(); smoothGeo.set(im.geometry, g); }
      const ol = new THREE.InstancedMesh(g, windy ? outlineMats.windy : outlineMats.still, im.count); ol.instanceMatrix = im.instanceMatrix; ol.boundingSphere = im.boundingSphere; ol.userData.noAO = true; group.add(ol);
    }
  }
  // a procedurally modelled boulder: an icosphere pushed in and out by noise, then flattened a little
  const rockGeo = (() => { const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = fbm(v.x * 1.4 + 3, v.z * 1.4 + v.y, 4); v.multiplyScalar(0.75 + n * 0.6); v.y *= 0.7; p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; })();
  scatterFor(0, 0, BIOMES[0], 260);
  L.regions.forEach(r => scatterFor(r.center.x, r.center.y, r.biome, 300)); mark('forests');

  // Lake by the village with a planar reflection and a tinted water surface.
  const lakeGeo = new THREE.CircleGeometry(11, 48);
  const mirror = new Reflector(lakeGeo, { textureWidth: 512, textureHeight: 512, color: REAL ? 0x4e524c : 0x7a8a9a, clipBias: 0.003 });
  const waterY = height(L.lake.x + 10.5, L.lake.y) - 0.25;
  mirror.rotation.x = -Math.PI / 2; mirror.position.set(L.lake.x, waterY, L.lake.y); scene.add(mirror);
  // the mirror becomes real water: ripples bend the reflection, and fresnel lets you see the lake bed when looking down
  { const m = mirror.material; m.transparent = true; m.uniforms.uTime = WIND.uTime;
    m.vertexShader = m.vertexShader.replace('void main() {', 'varying vec3 vWP;\nvoid main() {\n vWP = (modelMatrix * vec4(position, 1.0)).xyz;');
    m.fragmentShader = m.fragmentShader.replace('void main() {', 'uniform float uTime; varying vec3 vWP;\nvoid main() {')
      .replace('vec4 base = texture2DProj( tDiffuse, vUv );', 'vec4 uvr = vUv; uvr.xy += vec2(sin(vWP.x * 1.7 + uTime * 1.3) + sin(vWP.z * 2.3 - uTime * 1.1), cos(vWP.z * 1.9 + uTime) + sin(vWP.x * 2.9 + uTime * 0.7)) * 0.01 * uvr.w;\n vec4 base = texture2DProj( tDiffuse, uvr );')
      .replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );', 'float fr = pow(1.0 - abs(normalize(cameraPosition - vWP).y), 3.0);\n vec3 wc = blendOverlay( base.rgb, color );' + (REAL ? '\n wc = min(mix(wc, vec3(0.15, 0.18, 0.17), 0.42), vec3(0.4, 0.42, 0.4));   // calm, murky water: no hard sky patches at the far bank' : '') + '\n gl_FragColor = vec4( wc, mix(0.5, ' + (REAL ? '0.78' : '0.96') + ', fr) );');
    m.needsUpdate = true; }
  const caustics = makeCaustics(10.5, WIND.uTime); caustics.position.set(L.lake.x, height(L.lake.x, L.lake.y) + 0.12, L.lake.y); scene.add(caustics);
  const waterMat = new THREE.MeshStandardMaterial({ color: REAL ? 0x2a443e : 0x1d5a6e, transparent: true, roughness: 0.04, metalness: 0.1 }); addFresnelAlpha(waterMat, 0.4, 0.04);
  { const ob = mirror.onBeforeRender; let mf = 0; mirror.onBeforeRender = function (...a) { if ((mf++ & 1) === 0) ob.apply(this, a); }; }   // the reflection is redrawn every other frame
  const mirrorNear = () => Math.hypot(mirror.position.x - player.pos.x, mirror.position.z - player.pos.z) < 110;
  const water = new THREE.Mesh(lakeGeo, waterMat); water.userData.noAO = true; mirror.userData.noAO = true;
  water.rotation.x = -Math.PI / 2; water.position.copy(mirror.position).y += 0.02; scene.add(water);

  // a closed gate's grille: forged bars in a carved jaali pattern (an eight-pointed star lattice), as an alpha mask
  let gateTex = null;
  function gateLattice() {
    if (gateTex) return gateTex;
    const c = document.createElement('canvas'); c.width = 512; c.height = 288; const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 288); g.strokeStyle = '#fff'; g.lineCap = 'square';
    g.lineWidth = 14; g.strokeRect(7, 7, 498, 274);                                       // the frame
    g.lineWidth = 6; for (let x = 0; x <= 512; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 288); g.stroke(); }   // upright bars
    g.lineWidth = 7; for (const y of [72, 144, 216]) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }     // cross rails
    g.lineWidth = 3; for (let x = 16; x < 512; x += 64) for (let y = 36; y < 288; y += 72) {   // a star in each panel
      g.beginPath(); for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, rr = k % 2 ? 9 : 20; g.lineTo(x + 16 + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.stroke(); }
    gateTex = new THREE.CanvasTexture(c); gateTex.anisotropy = 4; return gateTex;
  }
  // ---------------- shrines, elders, gates ----------------
  const runeTex = runeTexture(), stoneMat = REAL ? REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), 'stone', 0.32, 1.2)
    : addCel(new THREE.MeshStandardMaterial({ map: stone.map, roughnessMap: stone.roughnessMap, normalMap: stone.normalMap, roughness: 1, color: 0xc8c0b8 }));
  const elders = [], gates = [], chests = [];
  for (const r of L.regions) {
    const ex = r.elderPos.x, ez = r.elderPos.y, ey = height(ex, ez);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 0.5, 40), stoneMat); plat.position.set(ex, ey + 0.1, ez); plat.receiveShadow = plat.castShadow = true; scene.add(plat);
    const rune = new THREE.Mesh(new THREE.CircleGeometry(3.6, 48), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x7fe8ff, emissiveMap: runeTex, emissiveIntensity: 2.2, transparent: true, opacity: 0.95 }));
    rune.rotation.x = -Math.PI / 2; rune.position.set(ex, ey + 0.37, ez); rune.userData.noAO = true; scene.add(rune);
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.4, pil = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.2, 0.6), stoneMat); pil.position.set(ex + Math.cos(a) * 3.8, ey + 1.7, ez + Math.sin(a) * 3.8); addBlock(pil.position.x, pil.position.z, 0.42); pil.castShadow = true; scene.add(pil); const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), new THREE.MeshStandardMaterial({ color: 0, emissive: 0x7fe8ff, emissiveIntensity: 5 })); cap.position.set(pil.position.x, ey + 3.6, pil.position.z); scene.add(cap); }
    const sp = makeSpirit(REAL ? 0x8a7050 : 0x7fe8ff);
    // the spirit's own glow light leaves the group: two shared lights serve the nearest shrines (see spiritLights), so
    // every lit surface in the world is not shading 19 far-away lights, and the number of lights never changes
    { const sl = sp.group.children.find(o => o.isLight); if (sl) { sp.group.remove(sl); sp.lightAt = sl.position.clone(); sp.lightCol = sl.color.clone(); } } addFresnelRim(sp.robe.material, REAL ? 0xcbb894 : 0x9ff0ff, REAL ? 0.8 : 2.2, 2.4); sp.group.position.set(ex, ey + 0.35, ez); scene.add(sp.group);
    const el = { r, spirit: sp, pos: new THREE.Vector3(ex, ey, ez), rune }; elders.push(el);
    // the elder in person: an old master with a staff, who turns to face you and talks with his hands
    // (built when you come near the shrine, see streamActors; until then the spirit stands in)
    if (CREATURES3D) el.load = () => { el.load = null; return loadCreature('elder').then(g => { if (!g) return; const cre = makeCreature(g, { height: 1.95, toon: !REAL, cel: REAL, detail: REAL && !LOWSPEC });
      return prime(cre.root).then(() => { el.cre = cre; el.yaw = 0; sp.group.children.forEach(o => { if (o !== sp.halo && !o.isLight) o.visible = false; }); sp.halo.position.y = 2.35; sp.group.add(cre.root); }); }); };
    if (r.gate) {
      const gx = r.gate.pos.x, gz = r.gate.pos.y, gy = height(gx, gz), g = new THREE.Group(); g.position.set(gx, gy, gz); g.rotation.y = Math.atan2(r.gate.dir.x, r.gate.dir.y);
      for (const side of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9, 1.6), stoneMat); p.position.set(side * 8.5, 4.5, 0); p.castShadow = true; g.add(p); const yw = Math.atan2(r.gate.dir.x, r.gate.dir.y); addBox(gx + side * 8.5 * Math.cos(yw), gz - side * 8.5 * Math.sin(yw), yw, 0.8, 0.8); }
      const top = new THREE.Mesh(new THREE.BoxGeometry(19.5, 1.4, 2), stoneMat); top.position.y = 9.4; top.castShadow = true; g.add(top);
      const barrierMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime, uOpen; varying vec2 vUv; void main(){ float w = sin(vUv.x * 40.0 + uTime * 2.0) * sin(vUv.y * 30.0 - uTime * 3.0); float edge = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
          float hex = smoothstep(0.75, 1.0, abs(w)); vec3 c = vec3(0.3, 0.8, 1.0) * (0.35 + hex * 1.6); gl_FragColor = vec4(c * edge * (1.0 - uOpen), (0.35 + hex) * edge * (1.0 - uOpen)); }` });
      let barrier;
      if (REAL) {   // realistic look: a closed gate is a dark, weathered iron jaali grille between the stone posts; it rises when it opens
        const gm = new THREE.MeshStandardMaterial({ color: 0x3a332c, roughness: 0.72, metalness: 0.55, alphaMap: gateLattice(), alphaTest: 0.5, side: THREE.DoubleSide });
        gm.onBeforeCompile = sh => { sh.uniforms.uOpen = barrierMat.uniforms.uOpen; };   // keeps the shared uniform alive; the mesh itself moves
        barrier = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 8.6), gm); barrier.castShadow = true; barrier.receiveShadow = true;
        barrier.onBeforeRender = () => { const o = barrierMat.uniforms.uOpen.value; barrier.position.y = 4.3 + o * 8.4; barrier.visible = o < 0.98; };
      } else barrier = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 8.6), barrierMat);
      barrier.position.y = 4.3; barrier.userData.noAO = true; g.add(barrier);
      scene.add(g); gates.push({ r, group: g, mat: barrierMat, open: 0 });
    }
  }

  // ---------------- landmarks: a carved sandstone gateway on the road into each land, brass braziers by every elder and
  // round the village square, and a temple spire watching over the village (scenery.js models them all) ----------------
  const landmarks = new THREE.Group(); scene.add(landmarks);
  // carved sandstone for the gateways, the temple and the brazier pedestals: the weathered rock set (fine cracks and
  // pits) tinted warm, drifting from rose to pale gold across a piece, with faint bedding lines and darker crevices;
  // no masonry joints, so a pier or an arch reads as cut from one block
  const carvedStone = () => { const m = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xffe0c0, roughness: 1 }), 'rock', 0.42, 1.1), prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => { prev(sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb *= triTex(tA, tp, tw3).rgb;', `diffuseColor.rgb *= triTex(tA, tp, tw3).rgb;
        { float big = triTex(tA, vTW * 0.035 + 1.7, tw3).r, crev = smoothstep(0.8, 0.45, orm.r);
          diffuseColor.rgb *= mix(vec3(1.0, 0.84, 0.76), vec3(1.2, 1.12, 1.0), clamp((big - 0.69) * 10.0 + 0.5, 0.0, 1.0));   // rose to pale gold
          diffuseColor.rgb *= (1.0 + 0.05 * sin(vTW.y * 7.0 + big * 24.0)) * (1.0 - crev * 0.3); }`); };   // bedding lines, crevices
    m.userData.keys.push('carved'); return m; };
  const LM = REAL ? { stone: REALS.sandstonePBR(new THREE.MeshStandardMaterial({ color: 0xe8d2bc, roughness: 1 }), 0.45, 1.3),   // coursed ashlar plinths, as on the houses
      trim: carvedStone(), plaster: REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xe6d3b0, roughness: 0.9 }), 'sand', 0.35, 0.15),   // lime-plaster domes, as on the houses
      brass: REALS.brassMat(), dark: new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 1, emissive: 0x2a1206, emissiveIntensity: 1 }),   // the sanctum: dark, with a faint lamp glow
      glow: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffa040, emissiveIntensity: 2.6 }) }
    : { stone: celMat(0xc9956a), trim: celMat(0xe2bd92), plaster: celMat(0xf0e2c8), brass: celMat(0xd8a24a), dark: celMat(0x2a1c14), glow: celMat(0x332010, 0xffa040) };
  LM.glow.userData.noAO = true;
  // one instanced mesh per material for every copy of a landmark: a handful of draw calls however many there are
  const lmM = new THREE.Matrix4(), lmQ = new THREE.Quaternion(), lmY = new THREE.Vector3(0, 1, 0), lmS = new THREE.Vector3(1, 1, 1), lmP = new THREE.Vector3();
  // (near: only the copies within 170 m of the hero are drawn; they are re-packed twice a second in update)
  const lmNear = []; let lmT = 1;
  const instanced = (geos, list, near = false) => { for (const k in geos) { const im = new THREE.InstancedMesh(geos[k], LM[k], list.length);
    list.forEach((t, i) => { lmQ.setFromAxisAngle(lmY, t.r); im.setMatrixAt(i, lmM.compose(lmP.set(t.x, t.y, t.z), lmQ, lmS)); if (near) t.m = lmM.clone(); });
    im.castShadow = k !== 'glow' && k !== 'dark'; im.receiveShadow = true; im.computeBoundingSphere(); if (k === 'glow') im.userData.noAO = true; landmarks.add(im);
    if (near) lmNear.push({ im, list }); } };
  // a gateway 30 m before each land on the road, set on the lower of its two pillar spots so neither plinth floats
  const gws = [];
  for (const tk of ['sd', 'dp']) {
    const B = L.branches[tk];
    for (let k = 1; k < B.pts.length - 1; k++) {
      const a = B.pts[k], b = B.pts[k + 1], dirv = b.clone().sub(a).normalize(), at = b.clone().addScaledVector(dirv, -30), yw = Math.atan2(dirv.x, dirv.y);
      let gy = height(at.x, at.y);
      for (const sd of [-1, 1]) { const x = at.x + sd * 4.2 * Math.cos(yw), z = at.y - sd * 4.2 * Math.sin(yw); gy = Math.min(gy, height(x, z)); addBlock(x, z, 1.0); }   // its two pillars
      gws.push({ x: at.x, y: gy - 0.1, z: at.y, r: yw });
    }
  }
  instanced(gatewayGeos(), gws, true);   // there are many (one per land on both roads), so only the near ones draw
  // braziers on stone pedestals: a pair before each elder's shrine and four round the village square
  const brz = [];
  for (const e of elders) for (const sd of [-1, 1]) brz.push([e.pos.x + sd * 5.6, e.pos.z + 3.5]);
  for (const sd of [-1, 1]) for (const x of [-14, 14]) brz.push([x, sd * 6.2]);
  const peds = brz.map(([x, z]) => { addBlock(x, z, 0.62); return { x, y: height(x, z) - 0.06, z, r: x * 0.37 + z * 0.21, s: 1 }; });
  if (REAL && REALS.KIT.prop_brazier) {
    instanced({ trim: brazierPedestalGeo() }, peds);
    const tops = peds.map(p => ({ ...p, y: p.y + PEDESTAL_TOP }));
    const g = scatterInstanced({ parts: [[REALS.KIT.prop_brazier, LM.brass], [REALS.KIT.prop_brazier_fire, REALS.fireMat(WIND.uTime)]] }, tops);
    g.children[1].castShadow = false; g.children[1].userData.noAO = true; landmarks.add(g); BRAZIERS.push(...tops);   // they flicker and light up like the ones by the houses
  } else instanced(brazierPostGeos(), peds);   // the toon look (or no kit): a stone post with a brass bowl and a glow
  // the village temple, on the site the architecture plan keeps clear for it; its plinth and front steps are solid
  { solids.length = 0; const T = { x: 17, z: -15, r: 0.3 }, c = Math.cos(T.r), sn = Math.sin(T.r);
    T.y = Math.min(...[[0, 0], [-5, -5], [5, -5], [-5, 5], [5, 5]].map(([ox, oz]) => height(T.x + ox, T.z + oz))) - 0.1;
    instanced(templeGeos(), [T]); addBox(T.x, T.z, T.r, 5.2, 5.2); addBox(T.x + 5.85 * sn, T.z + 5.85 * c, T.r, 1.3, 0.55); }
  if (!REAL) {   // the toon look: ink outlines round every landmark (instanced outlines share their mesh's placements)
    const lm = propOutline(0.05, false), list = []; landmarks.traverse(o => { if (o.isMesh && o.material !== LM.glow) list.push(o); });
    for (const o of list) { const ol = new THREE.InstancedMesh(o.geometry, lm, o.count); ol.instanceMatrix = o.instanceMatrix; ol.boundingSphere = o.boundingSphere; ol.userData.noAO = true; ol.userData.isOutline = true; o.userData.outline = ol; landmarks.add(ol); }
  }
  { const seen = new Set(); landmarks.traverse(o => { if (o.isMesh && !o.userData.isOutline && !o.userData.noAO && !seen.has(o.material)) {   // (not the fire or the glow)
    seen.add(o.material); addOccluderFade(o.material); } }); }
  // build the planned architecture as instanced meshes (one draw call per piece) and make every footprint solid
  if (ARCH.length) {
    const tint = c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 });
    // the sandstone world (tools/blender/sandstone_kit.py): red-and-gold stone with moss in the cracks, carved jaali,
    // crimson and indigo banners in the wind, a carved wooden door, and plaster-pale domes
    const AM = { stone: REALS.sandstonePBR(tint(0xe8d2bc), 0.45, 1.3), wood: REALS.triplanarPBR(tint(0x8a5a3a), 'wood', 0.5, 1.1), tile: REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xe6d3b0, roughness: 0.9 }), 'sand', 0.35, 0.15),   // smooth lime-plaster domes
      trim: REALS.sandstonePBR(tint(0xf4e6d4), 0.7, 1.0, 0.4, false),   // the carved arches, string courses and rosettes: a paler, finer stone
      jaali: REALS.jaaliMat(), red: REALS.bannerMat(0x6e2620, WIND.uTime), indigo: REALS.bannerMat(0x2f3552, WIND.uTime) };   // faded dyes
    Object.values(AM).forEach(addOccluderFade);
    const ban = k => [[`${k}_banner_red`, 'red'], [`${k}_banner_indigo`, 'indigo']];
    const PIECES = { house: [['house', 'stone'], ['house_trim', 'trim'], ['house_roof', 'tile'], ['house_wood', 'wood'], ['house_jaali', 'jaali'], ...ban('house')], tower: [['tower', 'stone'], ['tower_trim', 'trim'], ['tower_roof', 'tile'], ['tower_posts', 'stone'], ['tower_jaali', 'jaali'], ...ban('tower')],
      ruin_wall: [['ruin_wall', 'stone'], ['ruin_wall_trim', 'trim'], ['ruin_wall_jaali', 'jaali']], ruin_arch: [['ruin_arch', 'stone'], ...ban('ruin_arch')], stairs: [['stairs', 'stone']] };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
    const archG = new THREE.Group(); landmarks.add(archG); const walkParts = [];
    for (const kind in PIECES) {
      const list = ARCH.filter(a => a.kind === kind); if (!list.length) continue;
      for (const [name, mk] of PIECES[kind]) {
        const geo = REALS.KIT[name]; if (!geo) continue;
        const im = new THREE.InstancedMesh(geo, AM[mk], list.length);
        list.forEach((a, i) => {
          let gy = 1e9; for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2], [0, 0]]) gy = Math.min(gy, height(a.x + ox, a.z + oz));
          q.setFromAxisAngle(up, a.yaw); m4.compose(pv.set(a.x, gy - 0.23, a.z), q, one); im.setMatrixAt(i, m4);
          if (mk === 'stone') walkParts.push(geo.clone().applyMatrix4(m4));
        });
        im.castShadow = mk !== 'red' && mk !== 'indigo'; im.receiveShadow = true; im.userData.noInk = mk === 'jaali' || mk === 'red' || mk === 'indigo';   // banners move, so they cast no fixed shadow
        im.computeBoundingSphere(); archG.add(im);
      }
      // solid boxes from the real model: walls, towers and houses use their outline; an arch keeps its gateway open
      const g0 = REALS.KIT[PIECES[kind][0][0]];
      for (const a of list) {
        const c = Math.cos(a.yaw), sn = Math.sin(a.yaw);
        if (!g0 || kind === 'ruin_arch' || kind === 'stairs') { for (const [ox, oz, r] of FOOT[kind]) (kind === 'stairs' && g0 ? stairSolids : solids).push([a.x + ox * c + oz * sn, a.z - ox * sn + oz * c, r]); continue; }
        if (!g0.boundingBox) g0.computeBoundingBox(); const bb = g0.boundingBox, ox = (bb.min.x + bb.max.x) / 2, oz = (bb.min.z + bb.max.z) / 2;
        const inset = kind === 'house' || kind === 'tower' ? 0.75 : 0;   // the plinth and door step around a house or tower are walkable stone
        addBox(a.x + ox * c + oz * sn, a.z - ox * sn + oz * c, a.yaw, (bb.max.x - bb.min.x) / 2 - inset, (bb.max.z - bb.min.z) / 2 - inset);
      }
    }
    // walkable stone (grounding): every stair, plinth, wall and arch in one BVH (three-mesh-bvh), so a short ray down
    // finds the stone under the hero's feet: the body climbs stairs and plinths, and each foot finds its own step
    if (walkParts.length) {
      const flat = walkParts.map(g => { const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); if (g.index) o.setIndex(g.index); return o; });
      const wg = mergeGeometries(flat, false); if (wg) walkBVH = new MeshBVH(wg, { maxLeafTris: 8 });
    }
    // around each house: braziers by the door, clay pots against the walls and a bit of fence
    // (no ink lines on the architecture: they flattened the stone; the hero keeps his)
    if (REALS.KIT.prop_lantern) {
      const lan = [], pots = [], fen = [];
      for (const a of ARCH) {
        if (a.kind !== 'house') continue; const c = Math.cos(a.yaw), sn = Math.sin(a.yaw);
        const at = (ox, oz, list, yaw = 0, s = 1, r = 0) => { const x = a.x + ox * c + oz * sn, z = a.z - ox * sn + oz * c, wi = walkInfo(x, z); if (wi.dLake < 1) return; list.push({ x, y: height(x, z) - 0.05, z, r: a.yaw + yaw, s }); if (r) addBlock(x, z, r); };
        at(-1.9, 3.3, lan, 0, 1, 0.35); at(1.9, 3.3, lan, 0, 1, 0.35);
        at(3.05, 1.3, pots, 0.3, 1.1, 0.3); at(3.1, 0.5, pots, 1.4, 0.8, 0.25); at(-3.05, -1.5, pots, 2, 1, 0.3);
        at(-4.3, 0.2, fen, Math.PI / 2, 1); at(4.6, -1.8, fen, Math.PI / 2, 1);
      }
      const potMat = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xc87850, roughness: 1 }), 'sand', 1.4, 0.8);
      const glowMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb050, emissiveIntensity: 2.6 }); glowMat.userData.noAO = true;
      // brass braziers flank each door (stone lanterns only if the kit has no braziers); their fire flickers out of step
      if (lan.length && REALS.KIT.prop_brazier) { const g = scatterInstanced({ parts: [[REALS.KIT.prop_brazier, REALS.brassMat()], [REALS.KIT.prop_brazier_fire, REALS.fireMat(WIND.uTime)]] }, lan); g.children[1].castShadow = false; g.children[1].userData.noAO = true; landmarks.add(g); BRAZIERS.push(...lan); }
      else if (lan.length) landmarks.add(scatterInstanced({ parts: [[REALS.KIT.prop_lantern, AM.stone], [REALS.KIT.prop_lantern_glow, glowMat]] }, lan));
      if (pots.length) landmarks.add(scatterInstanced({ parts: [[REALS.KIT.prop_pot, potMat]] }, pots));
      if (fen.length) landmarks.add(scatterInstanced({ parts: [[REALS.KIT.prop_fence, AM.wood]] }, fen));
    }
  }

  // ---------------- sprites: player, monsters, guardians ----------------
  const loader = new THREE.TextureLoader(); const texCache = {};
  const tex = src => texCache[src] || (texCache[src] = new Promise(res => loader.load(src, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; res(t); }, undefined, () => res(null))));
  const texData = src => texCache[src] || (texCache[src] = new Promise(res => loader.load(src, t => { t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; res(t); }, undefined, () => res(null))));
  // a soft round shadow under each monster's feet, so it stands on the ground instead of floating
  const contactGeo = new THREE.CircleGeometry(1, 32), contactMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0x000000,
    alphaMap: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#999'); gr.addColorStop(0.6, '#444'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })() });
  const player = { pos: new THREE.Vector3(0, 0, 6), vel: new THREE.Vector2(), face: 1, sprite: null, hp: 100, maxHp: 100, ki: 0, inv: 0, atkCd: 0, combo: 0, comboT: 0, actT: 0, heavyCd: 0, blastCd: 0, awakenT: 0, hits: 0, hitsT: 0, dashT: 0, dashCd: 0, dashDir: new THREE.Vector2(1, 0), mvel: new THREE.Vector2(), air: 0, vy: 0, rollT: 0, rollCd: 0, skidCd: 0, runT: 0, speedNow: 0, bob: 0, lunge: 0, hurt: 0, dead: false };
  const saved = api.ninja().world || {};
  if (Number.isFinite(saved.x) && Number.isFinite(saved.z) && walkable(saved.x, saved.z)) player.pos.set(saved.x, 0, saved.z);
  const playerGroup = new THREE.Group(); scene.add(playerGroup);
  // your ninja walks the System Design road; on the Design Patterns road you take your flame-sword form
  // realistic look: the armoured ninja, with blue-violet energy lines on the System Design road and ember lines on the Patterns road
  // footfalls kick up a little sand-coloured dust, more at a run (realism PR B)
  const onStep = (p, k) => { if (vfx) vfx.spawn('smoke', p.setY(p.y - 0.04), 0.35 + 0.4 * k, 0xa8906c, 0.7 + 0.3 * k, 0.18); };
  const heroes = REAL && NINJA.armored && NINJA.maps ? { sd: makeAnimeHero('sd', scene, NINJA.armored, { realistic: true, maps: NINJA.maps, glow: 0x9a8f7a, onStep }), dp: makeAnimeHero('dp', scene, NINJA.armored, { realistic: true, maps: NINJA.maps, glow: 0xb0683a, onStep }) }
    : NINJA.sd && NINJA.dp ? { sd: makeAnimeHero('sd', scene, NINJA.sd, { realistic: REAL }), dp: makeAnimeHero('dp', scene, NINJA.dp, { realistic: REAL }) } : { sd: makeHero('sd', scene), dp: makeHero('dp', scene) };
  playerGroup.add(heroes.sd.root, heroes.dp.root); heroes.dp.setVisible(false);
  player.faceDir = new THREE.Vector2(0, 1); player.atkT = -1; const heroPlay = n => { const h = heroes[player.formKey || 'sd']; return h.play ? h.play(n) : 0; };
  function setForm() { const want = player.pos.x < -20 ? 'dp' : 'sd'; if (player.formKey === want) return; heroes.sd.setVisible(want === 'sd'); heroes.dp.setVisible(want === 'dp'); if (player.formKey) bursts.fire(player.pos.clone().setY(player.pos.y + 1.3), want === 'dp' ? 0xff7a30 : 0x7fe8ff, 1.4); player.formKey = want; }
  const ring = (radius, color) => { const m = new THREE.Mesh(new THREE.RingGeometry(radius * 0.9, radius, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); m.rotation.x = -Math.PI / 2; m.visible = false; m.userData.noAO = true; scene.add(m); return m; };

  // guardian shield: a fresnel energy shell, clear in the middle and bright at the rim, with a moving hex pattern
  const shieldMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: WIND.uTime },
    vertexShader: `varying vec3 vN, vV, vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; varying vec3 vN, vV, vP; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
      vec2 h = vec2(atan(vP.z, vP.x) * 6.0, vP.y * 3.0 - uTime * 0.8); vec2 g = abs(fract(h) - 0.5); float hex = smoothstep(0.42, 0.5, max(g.x, g.y));
      vec3 c = ${REAL ? 'vec3(0.62, 0.55, 0.44)' : 'vec3(0.35, 0.8, 1.0)'}; gl_FragColor = vec4(c * (f * ${REAL ? '0.9' : '2.2'} + hex * ${REAL ? '0.1' : '0.35'} * (0.3 + f)), 1.0); }` });   // realistic look: a faint dusty heat shimmer, not a neon bubble
  // every shrine is a sanctuary: monsters do not follow you onto the ground around it, do not start a chase while you
  // stand there and keep their camps outside it, so rising again at a shrine never drops you into a fight
  const SAFE_R = 12;
  const shrineAt = (x, z, pad = 0) => { for (const r of L.regions) if (Math.hypot(x - r.elderPos.x, z - r.elderPos.y) < SAFE_R + pad) return r; return null; };
  function campOutside(home) {   // a camp inside (or at the edge of) a sanctuary moves out, to walkable ground nearby
    const r = shrineAt(home.x, home.y, 6); if (!r) return home;
    const a0 = Math.atan2(home.y - r.elderPos.y, home.x - r.elderPos.x);
    for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) for (const rad of [SAFE_R + 6, SAFE_R + 9, SAFE_R + 12]) {
      const x = r.elderPos.x + Math.cos(a0 + da) * rad, z = r.elderPos.y + Math.sin(a0 + da) * rad;
      if (!shrineAt(x, z, 5) && mobWalkable(x, z)) return new THREE.Vector2(x, z);
    }
    return home;
  }
  // a monster that was knocked or shoved onto shrine ground is set back on its edge
  function keepOffShrine(m) {
    if (m.guardian) return; const r = shrineAt(m.pos.x, m.pos.z); if (!r) return;
    const ex = m.pos.x - r.elderPos.x, ez = m.pos.z - r.elderPos.y, e = Math.hypot(ex, ez) || 1e-4, x = r.elderPos.x + ex / e * SAFE_R, z = r.elderPos.y + ez / e * SAFE_R;
    if (mobWalkable(x, z)) { m.pos.x = x; m.pos.z = z; }
  }
  const mobs = [], preKinds = new Set();
  function addMob(r, k, guardian) {
    const art = r.boss.art, base = r.boss.rot || 0, hue = guardian ? base : base + [12, -14, 24][k % 3];
    const home = guardian ? r.guardPos.clone() : campOutside(r.center.clone().add(new THREE.Vector2(Math.cos(k * 2.1 + r.idx) * 15, Math.sin(k * 2.1 + r.idx) * 13)));
    const lvl = r.idx + (r.tk === 'dp' ? 1 : 0);
    const m = {
      r, guardian, home, pos: new THREE.Vector3(home.x, 0, home.y), state: guardian ? 'hidden' : 'idle', t: 0, target: home.clone(), face: -1, sprite: null, flash: 0,
      maxHp: guardian ? api.bossHp(r) : 45 + lvl * 16, atk: guardian ? 14 + lvl * 4 : 7 + lvl * 2.6, def: lvl * 0.8, hp: 0, telegraph: ring(guardian ? 3.8 : 2.3, 0xff3344), respawn: 0, shield: false, shieldsLeft: guardian ? 2 : 0, charge: null, atkCount: 0, kb: new THREE.Vector2()
    };
    m.hp = m.maxHp;
    // realistic look: the monster picture is lit with a normal map made from it, sits on a soft contact shadow and takes real shadows
    const normalUrl = REAL && art ? new URL('./monsters/' + art.split('/').pop().replace(/\.webp$/, '_n.webp'), import.meta.url).href : null;
    const kind = String(art || '').replace(/^.*boss-/, '').replace(/\.webp$/, '');
    const SIZE = { colossus: 1.25, wolf: 0.8, chimera: 0.95, serpent: 0.55, swarm: 0.6, wraith: 1.05, assassin: 1.0 }[kind] || 1;   // a coiled serpent and a hovering wasp are wide for their height
    const addContact = () => { if (REAL || CREATURES3D) { m.contact = new THREE.Mesh(contactGeo, contactMat); m.contact.rotation.x = -Math.PI / 2; m.contact.scale.setScalar((guardian ? 2.4 : 1.2) * SIZE); m.contact.renderOrder = 2; m.contact.userData.noAO = true; scene.add(m.contact); } };
    const addBubble = () => { if (guardian) { m.bubble = new THREE.Mesh(new THREE.SphereGeometry(3.2 * SIZE, 48, 32), shieldMat); m.bubble.visible = false; m.bubble.userData.noAO = true; scene.add(m.bubble); } };
    m.radius = (guardian ? 1.4 : 0.7) * SIZE;
    // load as you go: a monster's model is fetched and built only when you come near its land (see streamActors), and
    // it joins the scene once its shaders are built, so it never stalls the frame it first shows on
    m.load = () => { m.load = null; return (CREATURES3D ? loadCreature(kind) : Promise.resolve(null)).then(g => {
      if (g) {   // a real 3D monster: rigged, animated, lit by the scene and casting a true shadow
        const cre = makeCreature(g, { hue, height: (guardian ? 3.7 : 1.9) * SIZE, toon: !REAL, cel: REAL, detail: REAL && !LOWSPEC, shadows: guardian || !LOWSPEC });
        return prime(cre.root).then(() => {
          m.ckind = kind; m.cre = cre; m.sprite = { mesh: cre.root }; m.yaw = 0; scene.add(cre.root); cre.root.visible = m.state !== 'hidden' && m.state !== 'dead';
          if (m.state === 'dead') cre.die && cre.die();
          addContact(); addBubble(); });
      }
      return Promise.all([tex(art), normalUrl ? texData(normalUrl) : null]).then(([t, nt]) => { if (!t) return; m.sprite = makeSprite(t, guardian ? 4.6 : 2.2, hue, { normal: nt });
      if (REAL) { m.contact = new THREE.Mesh(contactGeo, contactMat); m.contact.rotation.x = -Math.PI / 2; m.contact.scale.setScalar(guardian ? 2.4 : 1.2); m.contact.renderOrder = 2; m.contact.userData.noAO = true; scene.add(m.contact); } addTranslucency(m.sprite.mesh.material, 0.35); m.sprite.mesh.userData.noAO = true; scene.add(m.sprite.mesh); m.sprite.mesh.visible = m.state !== 'hidden' && m.state !== 'dead';
      if (guardian) { m.bubble = new THREE.Mesh(new THREE.SphereGeometry(3.2, 48, 32), shieldMat); m.bubble.visible = false; m.bubble.userData.noAO = true; scene.add(m.bubble); } }); }); };
    mobs.push(m); return m;
  }
  L.regions.forEach(r => { for (let k = 0; k < 3; k++) addMob(r, k, false); r.guardian = addMob(r, 0, true); });
  // load as you go: monsters and elders within STREAM_R metres are fetched and built; the rest wait until you come near
  // (the monsters' own thinking already stops past 95 m, so they are loaded well before they can matter)
  const STREAM_R = 170;
  function streamActors() {
    const out = [];
    for (const a of mobs) if (a.load && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < STREAM_R) out.push(a.load());
    for (const a of elders) if (a.load && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < STREAM_R) out.push(a.load());
    return out;
  }
  const firstActors = Promise.all(streamActors().map(p => p.catch(() => {})));

  // chests appear at the elder when a lesson is cleared for the first time
  function spawnChest(r, item) {
    const e = elders.find(x => x.r === r); const a = Math.random() * Math.PI * 2, x = e.pos.x + Math.cos(a) * 2.6, z = e.pos.z + 3.2;
    const g = new THREE.Group(); g.position.set(x, height(x, z) + 0.05, z);
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a4422, roughness: 0.75, map: stone.map }), gold = new THREE.MeshStandardMaterial({ color: 0xe0b050, roughness: 0.25, metalness: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.75, 0.9), wood); body.position.y = 0.4; body.castShadow = true; g.add(body);
    const lid = new THREE.Group(); lid.position.set(0, 0.78, -0.45); g.add(lid);
    const lidM = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.4, 20, 1, false, 0, Math.PI), wood); lidM.rotation.z = Math.PI / 2; lidM.position.z = 0.45; lidM.castShadow = true; lid.add(lidM);
    for (const x of [-0.55, 0, 0.55]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.035, 6, 20, Math.PI), gold); band.rotation.y = Math.PI / 2; band.position.set(x, 0, 0.45); lid.add(band); const vb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.77, 0.94), gold); vb.position.set(x, 0.4, 0); g.add(vb); }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.08), new THREE.MeshStandardMaterial({ color: 0x302010, emissive: 0xffc860, emissiveIntensity: 3 })); lock.position.set(0, 0.62, 0.47); g.add(lock);
    scene.add(g); chests.push({ g, lid, item, r, open: false });
    bursts.fire(g.position.clone().setY(g.position.y + 1), 0xffd070, 1.2);
  }

  // ---------------- grass ----------------
  // no grass growing through the plinths: clear it inside each building's footprint and a little beyond
  for (const a of ARCH) { const r = footR[a.kind] + 0.6, i0 = Math.floor((a.x - r - hf.x0) / hf.res), i1 = Math.ceil((a.x + r - hf.x0) / hf.res), j0 = Math.floor((a.z - r - hf.z0) / hf.res), j1 = Math.ceil((a.z + r - hf.z0) / hf.res);
    for (let j = Math.max(0, j0); j <= Math.min(hf.nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(hf.nx - 1, i1); i++) { const x = hf.x0 + i * hf.res, z = hf.z0 + j * hf.res, d = Math.hypot(x - a.x, z - a.z);
      if (d < r) hf.D[j * hf.nx + i] = 0; else if (d < r + 1.2) hf.D[j * hf.nx + i] *= (d - r) / 1.2; } }
  // and inside every solid building box (its real outline, which can sit off the building's centre), with a margin for the plinth
  for (const b of BOX) { const ext = b.r + 1.4, i0 = Math.floor((b[0] - ext - hf.x0) / hf.res), i1 = Math.ceil((b[0] + ext - hf.x0) / hf.res), j0 = Math.floor((b[1] - ext - hf.z0) / hf.res), j1 = Math.ceil((b[1] + ext - hf.z0) / hf.res);
    for (let j = Math.max(0, j0); j <= Math.min(hf.nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(hf.nx - 1, i1); i++) {
      const dx = hf.x0 + i * hf.res - b[0], dz = hf.z0 + j * hf.res - b[1], lx = Math.abs(dx * b[2] - dz * b[3]) - b[4], lz = Math.abs(dx * b[3] + dz * b[2]) - b[5];
      const out = Math.max(lx, lz); if (out < 1.1) hf.D[j * hf.nx + i] = 0; else if (out < 2) hf.D[j * hf.nx + i] *= Math.min(1, (out - 1.1) / 0.9); } }
  const ht = heightTexture(hf);
  const colTex = colorTexture(hf, (x, z, c) => { const b = biomeAt(x, z); c.set(b.g2).lerp(cB.set(b.leaf), 0.35); c.offsetHSL(0, 0.05, 0.03); if (REAL) c.lerp(cB.set(0x8f8a4a), 0.3); });
  const grass = makeGrass(ht, colTex, REAL && !LOWSPEC ? 70000 : 26000, 64, REAL ? { width: 0.032, dry: 0.75, tall: 0.85 } : {}); scene.add(grass); mark('grass');
  grass.material.uniforms.uSunDir.value.copy(SUN_DIR); grass.material.uniforms.uSunCol.value.set(0xffc38a).multiplyScalar(1.1);

  // ---------------- particles ----------------
  const ambient = ambientParticles(1600); ambient.userData.noAO = true; scene.add(ambient); if (REAL) { ambient.geometry.setDrawRange(0, 400); ambient.material.uniforms.uGlow.value = 1; }   // the detailed look: fewer, dimmer specks
  const fireLights = REAL && BRAZIERS.length ? [0, 1].map(() => { const l = new THREE.PointLight(0xff8a3a, 7, 8, 2); scene.add(l); return l; }) : [];
  // fixedLights: every shader is built for an exact number of lights, so a light that is added, removed, shown or
  // hidden during play makes the GPU rebuild every lit surface's shader on that frame (the first Ki blast froze the game
  // for seconds). So the lights below are made once, always stay in the scene and visible, and are dimmed to 0 when idle.
  const spiritLights = [0, 1].map(() => { const l = new THREE.PointLight(0x8a7050, 0, 9, 1.8); scene.add(l); return l; });
  const chestLight = new THREE.PointLight(0xffc060, 0, 6, 2); scene.add(chestLight);
  const blastLights = [0, 1].map(() => { const l = new THREE.PointLight(0x66ddff, 0, 7, 2); scene.add(l); return l; });
  const motes = REAL ? sunMotes(900) : null; if (motes) { motes.material.uniforms.uSunDir.value.copy(SUN_DIR); scene.add(motes); }   // golden dust in the sunbeams
  const bursts = burstPool(8, 160); scene.add(bursts.group);
  // Blender-simulated fire, flame and smoke flipbooks on every burst (hits, kills, Ki blast impacts) in the realistic look
  const vfx = REAL ? makeVFX(scene) : null;
  if (vfx) { const fire0 = bursts.fire; bursts.fire = (p, c, s = 1) => { fire0(p, c, s); vfx.spawn('fire', p, 1.5 * s + 0.4, c, 0.5 + s * 0.15, 0.6); if (s >= 1) vfx.spawn('smoke', p.clone().setY(p.y - 0.2), 2.2 * s, 0x8a8278, 1.3, 0.9); }; }

  // glowing crescent slash arcs: a ring sector whose brightness peaks at the blade's leading edge and fades behind it
  const slashes = (() => {
    const geo = new THREE.RingGeometry(1.0, 1.75, 40, 1, -Math.PI * 0.55, Math.PI * 1.1);
    const pool = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
        uniforms: { uLife: { value: 0 }, uCol: { value: new THREE.Color() } },
        vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uLife; uniform vec3 uCol; varying vec2 vP;
          void main(){ float a = atan(vP.y, vP.x) / 3.1416 + 0.55; float r = length(vP); float sweep = 1.0 - uLife;
            float lead = smoothstep(sweep * 1.3 - 0.6, sweep * 1.3, a) * (1.0 - smoothstep(sweep * 1.3, sweep * 1.3 + 0.05, a));
            float band = smoothstep(1.0, 1.25, r) * (1.0 - smoothstep(1.55, 1.75, r)); float core = 1.0 - smoothstep(0.0, 0.12, abs(r - 1.5));
            float k = lead * band * uLife; gl_FragColor = vec4(mix(uCol, vec3(1.0), core * 0.7) * k * 2.2, k); }` });
      const m = new THREE.Mesh(geo, mat); m.visible = false; m.userData.noAO = true; scene.add(m); pool.push({ m, life: 0 });
    }
    // arc styles: 0 diagonal down, 1 rising, 2 vertical finisher, 3 wide heavy
    const TILT = [[0.5, 1, 1], [-0.6, -1, 1], [1.45, 1, 1.05], [0.08, 1, 1.45]];
    let k = 0;
    return {
      fire(pos, fd, style, gold) {
        const s = pool[k++ % pool.length], [tilt, flip, sc] = TILT[style];
        s.m.position.set(pos.x + fd.x * 0.5, pos.y + 1.15, pos.z + fd.y * 0.5);
        s.m.rotation.set(0, 0, 0); s.m.rotation.order = 'YXZ'; s.m.rotation.y = Math.atan2(fd.x, fd.y) - Math.PI / 2; s.m.rotation.x = -Math.PI / 2 + 0; s.m.rotation.z = 0;
        s.m.rotateX(tilt); s.m.scale.set(sc, sc * flip, sc);
        s.m.material.uniforms.uCol.value.set(gold ? 0xffd860 : heroColor()); s.life = 1; s.m.visible = true;
      },
      update(dt) { for (const s of pool) if (s.life > 0) { s.life -= dt * 4.2; s.m.material.uniforms.uLife.value = Math.max(0, s.life); s.m.scale.multiplyScalar(1 + dt * 0.8); if (s.life <= 0) s.m.visible = false; } }
    };
  })();
  const heroColor = () => (player.formKey === 'dp' ? 0xff8a3a : 0x7fe8ff);
  // Ki blasts: a bright core with a fading trail; they fly straight and burst on the first foe they touch
  const blasts = (() => {
    const pool = [], coreGeo = new THREE.SphereGeometry(0.32, 16, 12), trailGeo = new THREE.SphereGeometry(0.22, 10, 8);
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group(), core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })), halo = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: 0x66ddff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      halo.scale.setScalar(1.9); g.add(core, halo); g.visible = false; g.userData.noAO = true; scene.add(g);
      const trail = []; for (let j = 0; j < 8; j++) { const t = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ color: 0x66ddff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); t.visible = false; t.userData.noAO = true; scene.add(t); trail.push(t); }
      pool.push({ g, halo, trail, light: null, life: 0, vel: new THREE.Vector3(), tt: 0, ti: 0 });   // its light comes from blastLights when it flies
    }
    let k = 0;
    return {
      fire(pos, fd, gold) {
        const b = pool[k++ % pool.length], col = gold ? 0xffd860 : heroColor();
        b.g.position.copy(pos); b.vel.set(fd.x, 0, fd.y).normalize().multiplyScalar(24); b.life = 1.1; b.g.visible = true; b.gold = gold;
        b.light = blastLights[k % blastLights.length]; b.light.userData.owner = b; b.light.position.copy(pos);
        b.halo.material.color.set(col); b.light.color.set(col); b.light.intensity = 30; b.trail.forEach(t => { t.material.color.set(col); t.material.opacity = 0; t.visible = false; });
        api.sound('swish'); bursts.fire(pos.clone(), col, 0.5);
      },
      update(dt) {
        for (const b of pool) {
          for (const t of b.trail) if (t.visible) { t.material.opacity -= dt * 2.4; t.scale.multiplyScalar(1 - dt * 2); if (t.material.opacity <= 0) t.visible = false; }
          if (b.life <= 0) continue;
          b.life -= dt; b.g.position.addScaledVector(b.vel, dt); if (b.light.userData.owner === b) b.light.position.copy(b.g.position); b.halo.scale.setScalar(1.8 + Math.sin(time * 40) * 0.25);
          if ((b.tt -= dt) <= 0) { b.tt = 0.025; const t = b.trail[b.ti++ % b.trail.length]; t.position.copy(b.g.position); t.scale.setScalar(1.3); t.material.opacity = 0.6; t.visible = true; if (vfx && b.ti % 2) vfx.spawn('flame', b.g.position, 1.1, b.halo.material.color.getHex(), 0.3, 0.4); }
          const gy = height(b.g.position.x, b.g.position.z);
          let hitM = null; for (const m of mobs) { if (m.state === 'dead' || m.state === 'hidden') continue; if (Math.hypot(m.pos.x - b.g.position.x, m.pos.z - b.g.position.z) < (m.guardian ? 2.4 : 1.4)) { hitM = m; break; } }
          if (hitM || b.life <= 0 || gy > b.g.position.y - 0.2) {
            const at = b.g.position.clone(); b.life = 0; b.g.visible = false; if (b.light.userData.owner === b) b.light.intensity = 0; bursts.fire(at, b.halo.material.color.getHex(), 1.3); shake = Math.max(shake, 0.25);
            impact.shock(at, { size: 5, life: 0.5, color: b.halo.material.color.getHex(), energy: true, lens: 1.2, light: 24, lightColor: b.halo.material.color.getHex() });
            if (at.y - gy < 1.6) { if (snowy(at.x, at.z)) elem.frostSpread(v3.set(at.x, gy, at.z), 4.5); else impact.burn(v3.set(at.x, gy, at.z), 2.7); }   // a blast that bursts near the ground scorches it, or frosts it in the snow
            if (b.gold) awakenedBolts(at);
            if (phys) phys.impulse(at.x, at.y, at.z, 4.5, 14);
            for (const m of mobs) { if (m.state === 'dead' || m.state === 'hidden') continue; const d = Math.hypot(m.pos.x - at.x, m.pos.z - at.z); if (d < (m.guardian ? 3.6 : 2.4)) hurtMob(m, player.atk * 1.9 * atkMul(), tmp2.set(m.pos.x - at.x, m.pos.z - at.z).normalize(), false, 'blast'); }
          }
        }
      }
    };
  })();

  mark('actors');
  // ---------------- HUD (DOM) ----------------
  const hud = document.createElement('div'); hud.className = 'w-hud';
  hud.innerHTML = `<div class="w-stats"><div class="w-name"></div><div class="w-bar hp"><i></i><span></span></div><div class="w-bar fo"><i></i><span></span></div><div class="w-bar xp"><i></i><span></span></div><div class="w-inv"></div><div class="w-quest"></div></div>
  <canvas class="w-map" width="180" height="180" aria-label="Map (press M for the full map)"></canvas><div class="w-goal"><small>NEXT</small><b></b><span></span><em></em></div><div class="w-big" hidden><canvas width="900" height="640"></canvas><p>Press M or click to close</p></div>
  <div class="w-banner"></div><div class="w-combo"><b></b><small>HITS</small></div><div class="w-prompt"></div><div class="w-dmg"></div>
  <div class="w-dialog" hidden><div class="w-dname"></div><div class="w-dtext"></div><div class="w-dbtns"></div></div>
  <div class="w-modal" hidden></div>
  <div class="w-keys">WASD move · M map · J or click light combo · K heavy · L or Shift dash · R roll · X jump · Space Ki blast · E talk, break shields, Awaken · Q potion · C character · Esc leave</div>
  <div class="w-touch"><div class="w-stick"><i></i></div><div class="w-btns"><button data-k="atk" aria-label="Light attack">⚔</button><button data-k="heavy" aria-label="Heavy attack">💥</button><button data-k="dash" aria-label="Dash">💨</button><button data-k="roll" aria-label="Dodge roll">🌀</button><button data-k="jump" aria-label="Jump">⤴</button><button data-k="blast" aria-label="Ki blast">✺</button><button data-k="potion" aria-label="Potion">🧪</button><button data-k="use" aria-label="Talk or Awaken">✦</button></div></div>
  <div class="w-top"><button class="btn ghost" data-k="char">🎒 Character</button><button class="btn ghost" data-k="exit">✕ Leave world</button></div>`;
  root.appendChild(hud);
  const $ = s => hud.querySelector(s);
  // switch looks: the world is rebuilt with the other style after a reload, and the page reopens the world
  const dialog = $('.w-dialog'), modal = $('.w-modal'), dmgLayer = $('.w-dmg');

  // ---------------- input ----------------
  const keys = {}, pressed = new Set(); let stick = null;
  const keyMap = { KeyJ: 'atk', Enter: 'atk', KeyK: 'heavy', KeyL: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash', Space: 'blast', KeyQ: 'potion', KeyR: 'roll', KeyX: 'jump', KeyE: 'use', KeyF: 'use', KeyC: 'char', Escape: 'esc', KeyI: 'char' };
  function onKey(e, down) {
    if (!running || (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
    if (document.body.classList.contains('learn-open')) return;
    const k = e.code; if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
    keys[k] = down; if (down && keyMap[k] && !e.repeat) pressed.add(keyMap[k]);
  }
  const kd = e => onKey(e, true), ku = e => onKey(e, false);
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  hud.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => pressed.add(b.dataset.k)));
  const st = $('.w-stick'), knob = st.querySelector('i');
  st.addEventListener('pointerdown', e => { stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; st.setPointerCapture(e.pointerId); });
  st.addEventListener('pointermove', e => { if (!stick || e.pointerId !== stick.id) return; stick.dx = Math.max(-1, Math.min(1, (e.clientX - stick.x) / 45)); stick.dy = Math.max(-1, Math.min(1, (e.clientY - stick.y) / 45)); knob.style.transform = `translate(${stick.dx * 30}px,${stick.dy * 30}px)`; });
  const endStick = () => { stick = null; knob.style.transform = ''; };
  st.addEventListener('pointerup', endStick); st.addEventListener('pointercancel', endStick);
  let camZoom = 0.3, qaCam = null;
  canvas.addEventListener('wheel', e => { e.preventDefault(); camZoom = Math.max(0, Math.min(1.6, camZoom + Math.sign(e.deltaY) * 0.12)); }, { passive: false });
  canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) pressed.add('atk'); });

  // ---------------- game state machine: explore, dialog, question, modal, lesson ----------------
  let slowT = 0, slowK = 1; let mode = 'explore', running = false, raf = 0, acc = 0, lastT = 0, time = 0, hitStop = 0, shake = 0, punch = 0, curRegion = null, saveT = 0;
  const S = () => api.stats();
  function refreshStats(keepRatio = true) { const s = S(), ratio = player.maxHp ? player.hp / player.maxHp : 1; player.maxHp = s.hp; player.atk = s.atk; player.def = s.def; player.lv = s.lv; player.hp = keepRatio ? Math.max(1, Math.round(s.hp * ratio)) : s.hp; }
  refreshStats(false); if (Number.isFinite(saved.hp) && saved.hp > 0) player.hp = Math.min(player.maxHp, saved.hp);

  function regionOf(x, z) { let best = null, bd = 34; for (const r of L.regions) { const d = Math.hypot(x - r.center.x, z - r.center.y); if (d < bd) { bd = d; best = r; } } return best; }
  const lessonsLeft = r => r.lessons.filter(l => !l.done);
  const gateOpen = r => !!r.beaten;
  function maxProgress(tk) { let lim = 1e9; for (const r of L.regions) if (r.tk === tk && r.gate && !gateOpen(r)) lim = Math.min(lim, r.gate.s - 2.2); return lim; }

  function showDialog(name, text, buttons) {
    mode = 'dialog'; dialog.hidden = false; dialog.querySelector('.w-dname').textContent = name;
    const t = dialog.querySelector('.w-dtext'); t.textContent = ''; let i = 0; clearInterval(showDialog.iv);
    showDialog.iv = setInterval(() => { i += 2; t.textContent = text.slice(0, i); if (i >= text.length) clearInterval(showDialog.iv); }, 16);
    const bx = dialog.querySelector('.w-dbtns'); bx.innerHTML = '';
    buttons.forEach(([label, fn, primary]) => { const b = document.createElement('button'); b.className = 'btn' + (primary ? '' : ' ghost'); b.textContent = label; b.onclick = () => { closeDialog(); fn && fn(); }; bx.appendChild(b); });
    const f = bx.querySelector('button'); f && f.focus();
  }
  function closeDialog() { dialog.hidden = true; clearInterval(showDialog.iv); if (mode === 'dialog') mode = 'explore'; }

  function talk(e) {
    const r = e.r, left = lessonsLeft(r), total = r.lessons.length, done = total - left.length; meet(r);
    const intro = `I am ${r.elderName}, keeper of the land of ${r.title}. `;
    if (left.length) {
      const l = left[0];
      showDialog(r.elderName, `${done ? '' : intro}Lesson ${done + 1} of ${total}: ${l.t}. ${l.teaser} Learn it, then pass my trial, and I will reward you.`,
        [['📜 Learn and take the trial', () => openLesson(r, l), true], ['Later', null]]);
    } else if (!r.beaten) {
      showDialog(r.elderName, `You have learned everything I can teach here. ${r.boss.name} guards the way forward. It hides behind shields of confusion: break them with what you know. Press E near it when its shield is up.`,
        [['⚔ I am ready', () => { mode = 'explore'; banner(`${r.boss.name} awaits at the gate`); }, true], ['📖 Review a lesson', () => reviewPick(r)]]);
    } else {
      showDialog(r.elderName, `You mastered ${r.title}. Keep the knowledge fresh: review a lesson now and then, the trials get harder the longer you wait.`,
        [['📖 Review a lesson', () => reviewPick(r), true], ['Farewell', null]]);
    }
  }
  function reviewPick(r) {
    mode = 'modal'; modal.hidden = false;
    modal.innerHTML = `<div class="w-card"><h3>Review with ${esc(r.elderName)}</h3><div class="w-list">${r.lessons.map((l, i) => `<button class="btn ghost" data-i="${i}">${l.done ? '✓' : '○'} ${esc(l.t)}</button>`).join('')}</div><button class="btn" data-x>Close</button></div>`;
    modal.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { closeModal(); openLesson(r, r.lessons[+b.dataset.i], 'replay'); });
    modal.querySelector('[data-x]').onclick = closeModal;
  }
  // closing any overlay (menu, loot, character sheet or a concept question) hands control back to the world
  function closeModal() { modal.hidden = true; modal.innerHTML = ''; if (mode === 'modal' || mode === 'question') mode = 'explore'; }
  let pendingLesson = null;
  function openLesson(r, l, m) { pendingLesson = { r, l }; mode = 'lesson'; api.openLesson(r.tk, l.id, m); }

  // ---------------- concept questions (skill, guardian shields) ----------------
  function askQuestion(r, onDone, title = 'CONCEPT STRIKE · answer to unleash it', okLabel = 'Strike!') {
    const qs = api.questions(r.tk, r.w);
    if (!qs.length) { onDone(true); return; }
    const q = qs[Math.floor(Math.random() * qs.length)], opts = q.opts.slice().sort(() => Math.random() - 0.5);
    mode = 'question'; modal.hidden = false;
    modal.innerHTML = `<div class="w-card w-q"><small>${esc(title)}</small>${q.code ? api.codeBlock(q.code, q.codeCpp) : ''}<p>${esc(q.q)}</p><div class="w-list">${opts.map((o, i) => `<button class="btn ghost" data-i="${i}">${esc(o)}</button>`).join('')}</div><div class="w-why" hidden></div></div>`;
    modal.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
      const pick = opts[+b.dataset.i], ok = pick === q.right;
      modal.querySelectorAll('[data-i]').forEach(x => { x.disabled = true; if (opts[+x.dataset.i] === q.right) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); });
      const w = modal.querySelector('.w-why'); w.hidden = false; w.innerHTML = `<b>${ok ? 'Correct!' : 'Not quite.'}</b> ${esc(q.why || '')}<br><button class="btn" data-c>${ok ? esc(okLabel) : 'Back to the fight'}</button>`;
      api.sound(ok ? 'solve' : 'wrong');
      w.querySelector('[data-c]').onclick = () => { closeModal(); onDone(ok); };
      w.querySelector('[data-c]').focus();
    });
  }

  // ---------------- combat ----------------
  const v3 = new THREE.Vector3();
  function floatText(pos, text, cls) {
    v3.copy(pos).project(camera); const rect = canvas.getBoundingClientRect();
    const d = document.createElement('div'); d.className = 'w-ft ' + (cls || ''); d.textContent = text;
    d.style.left = ((v3.x + 1) / 2 * rect.width) + 'px'; d.style.top = ((1 - v3.y) / 2 * rect.height) + 'px'; dmgLayer.appendChild(d); setTimeout(() => d.remove(), 900);
  }
  function hurtMob(m, dmg, kbDir, crit, kind = 'light') {
    if (m.shield) { floatText(v3.copy(m.pos).setY(m.pos.y + 3), 'SHIELDED', 'blk'); bursts.fire(m.pos.clone().setY(m.pos.y + 2), 0x66ccff, 0.6); return; }
    dmg = Math.max(1, Math.round(dmg - m.def)); m.hp -= dmg; m.flash = 1; (m.lastKb = m.lastKb || new THREE.Vector2()).set(kbDir.x, kbDir.y);
    if (m.cre && m.cre.push && m.hp > 0) m.cre.push(kbDir.x, kbDir.y, (kind === 'heavy' || kind === 'finisher' ? 1.6 : kind === 'blast' ? 1.3 : crit ? 1.1 : 0.7) / (m.guardian ? 2.5 : 1));   // the body reels from the blow (hit reaction springs)
    hitStop = Math.max(hitStop, kind === 'heavy' ? 0.075 : kind === 'finisher' ? 0.06 : 0.035); punch = Math.max(punch, kind === 'heavy' ? 1 : kind === 'finisher' ? 0.8 : crit ? 0.6 : 0.3);
    // a heavy blow or finisher breaks a normal monster's attack: its wind-up is lost and it reels back
    if ((kind === 'heavy' || kind === 'finisher') && !m.guardian && (m.state === 'windup' || m.state === 'chase')) { m.state = 'stagger'; m.t = kind === 'heavy' ? 0.55 : 0.4; m.telegraph.visible = false; } shake = Math.max(shake, kind === 'heavy' ? 0.5 : crit ? 0.32 : kind === 'finisher' ? 0.28 : 0.14);
    m.kb.set(kbDir.x, kbDir.y).multiplyScalar((m.guardian ? 3.2 : 9) / Math.max(1, (m.radius || 0.7) / 0.7) * (kind === 'heavy' || kind === 'finisher' ? 1.9 : kind === 'blast' ? 1.5 : 1));
    player.hits = player.hitsT > 0 ? player.hits + 1 : 1; player.hitsT = 2.2;
    floatText(v3.copy(m.pos).setY(m.pos.y + (m.guardian ? 4.5 : 2.6)), (crit ? 'CRIT ' : '') + dmg, crit ? 'crit' : '');
    bursts.fire(m.pos.clone().setY(m.pos.y + (m.guardian ? 2.5 : 1.3)), crit ? 0xfff0a0 : 0xffa040, crit ? 1.3 : 0.9);
    { const big = kind === 'heavy' || kind === 'finisher' || kind === 'blast', at = v3.copy(m.pos).setY(m.pos.y + (m.guardian ? 2.2 : 1.2));
      impact.flashLight(at, big ? 14 : crit ? 10 : 7, kind === 'blast' ? heroColor() : crit ? 0xfff0c0 : 0xffc080);   // the contact lights the monster and the ground for a blink
      impact.kickFrom(kbDir.x, kbDir.y, kind === 'heavy' ? 1.6 : big ? 1.1 : crit ? 0.8 : 0.45);                     // and jolts the camera along the blow
      if (kind === 'heavy' || kind === 'finisher') { impact.shock(m.pos, { size: m.guardian ? 5 : 3.6, life: 0.42, lens: kind === 'heavy' ? 0.9 : 0.6 }); impact.flash(kind === 'heavy' ? 0.55 : 0.35); } }
    if (!player.awakenT) player.ki = Math.min(100, player.ki + (kind === 'heavy' ? 12 : kind === 'blast' ? 0 : 7)); api.sound('hit');
    if (m.guardian && m.shieldsLeft > 0 && m.hp / m.maxHp < (m.shieldsLeft === 2 ? 0.66 : 0.33)) { m.shield = true; m.shieldsLeft--; banner('Shield up! Press E to break it with a concept'); }
    if (m.hp <= 0) killMob(m);
  }
  function killMob(m) {
    slowT = m.guardian ? 0.9 : 0.22; slowK = m.guardian ? 0.25 : 0.4;   // the killing blow lands in slow motion for a beat
    if (m.cre && m.cre.push && m.lastKb) m.cre.push(m.lastKb.x, m.lastKb.y, m.guardian ? 1.2 : 2.2, true);   // and the body is thrown away from it
    m.state = 'dead'; m.respawn = m.guardian ? 0 : 75; m.telegraph.visible = false; if (m.cre) { m.cre.die(); m.fadeT = 2.2; } else if (m.sprite) m.sprite.mesh.visible = false; if (m.contact) m.contact.visible = false; if (m.bubble) m.bubble.visible = false;
    bursts.fire(m.pos.clone().setY(m.pos.y + 1.5), 0xff6a3a, m.guardian ? 2.2 : 1.2); bursts.fire(m.pos.clone().setY(m.pos.y + 1), 0xffe080, 1);
    impact.shock(m.pos, { size: m.guardian ? 9 : 4.5, life: m.guardian ? 0.8 : 0.5, color: 0xffb060, energy: true, lens: m.guardian ? 1.6 : 0.8, light: m.guardian ? 30 : 16, lightColor: 0xffa050 }); if (m.guardian) { impact.flash(0.8); if (snowy(m.pos.x, m.pos.z)) elem.frostSpread(m.pos, 9, { life: 12 }); else impact.burn(m.pos, 3.2, 20); }
    if (!player.awakenT) player.ki = Math.min(100, player.ki + 15);
    if (m.guardian) { const res = api.guardianBeaten(m.r); m.r.beaten = true; refreshStats(); celebrate(`${m.r.boss.name} defeated!`, `+${res.xp} XP · +${res.gold} gold · the gate is open`); api.sound('win'); }
    else { const xp = 6 + m.r.idx * 2, gold = 4 + m.r.idx * 2; api.reward(xp, gold); floatText(v3.copy(m.pos).setY(m.pos.y + 2), `+${xp} XP`, 'xp'); if (Math.random() < 0.12) { api.reward(0, 0, 1); floatText(v3.copy(m.pos).setY(m.pos.y + 3), '+1 potion', 'xp'); } refreshStats(); }
  }
  function hurtPlayer(dmg, from) {
    if (player.inv > 0 || player.dead) return;
    dmg = Math.max(2, Math.round(dmg - player.def * 0.5)); player.hp -= dmg; player.inv = 0.6; player.hurt = 0.25; shake = Math.max(shake, 0.3);
    if (from && !player.dead && player.hp - 0 > 0) { const fx = from.x - player.pos.x, fz = from.z - player.pos.z; heroPlay(fx * player.faceDir.x + fz * player.faceDir.y < 0 ? 'hitBack' : 'hit'); }
    floatText(v3.copy(player.pos).setY(player.pos.y + 3), '-' + dmg, 'hurt'); api.sound('wrong');
    if (from) { const d = tmp2.set(player.pos.x - from.x, player.pos.z - from.z).normalize(); player.vel.addScaledVector(d, 10); hitStop = Math.max(hitStop, 0.05); punch = Math.max(punch, 0.5); impact.kickFrom(d.x, d.y, 1.2);
      if (vfx) for (let i = 0; i < 3; i++) vfx.spawn('smoke', v3.set(player.pos.x - d.x * 0.3 * i, player.pos.y + 0.05, player.pos.z - d.y * 0.3 * i), 0.5, 0xa8906c, 0.8, 0.3); }   // the blow lands: a beat of stillness, then the hero skids back
    if (player.hp <= 0) die();
  }
  function die() {
    { const h = heroes[player.formKey || 'sd']; if (phys && h.ragdoll) h.ragdoll(phys, v3.set(player.vel.x * 0.5, 2.5, player.vel.y * 0.5)); }
    player.dead = true; player.hp = 0; mode = 'modal'; modal.hidden = false; const lost = api.loseGold(0.1);
    modal.innerHTML = `<div class="w-card"><h3>You fell in battle</h3><p>Your spirit returns to the nearest shrine${lost ? `, and you dropped ${lost} gold` : ''}. Monsters keep off shrine ground, so catch your breath there. Train, gear up, and try again.</p><button class="btn" data-x>Rise again</button></div>`;
    modal.querySelector('[data-x]').onclick = () => { closeModal(); respawn(); };
  }
  function respawn() {
    const r = curRegion || L.regions[0], e = elders.find(x => x.r === r);
    player.pos.set(e ? e.pos.x : 0, 0, e ? e.pos.z + 5 : 6); refreshStats(false); player.dead = false; player.inv = 1.5; player.ki = 0; player.awakenT = 0;
    mobs.forEach(m => { if (!m.guardian && m.state !== 'dead') { m.state = 'idle'; m.pos.set(m.home.x, 0, m.home.y); } if (m.guardian && m.state !== 'dead' && m.state !== 'hidden') { m.hp = m.maxHp; m.shieldsLeft = 2; m.shield = false; m.state = 'idle'; m.pos.set(m.home.x, 0, m.home.y); } });
  }
  // ---------------- fighter moves ----------------
  // Every attack has anticipation (wind-up), action (the hit lands a beat after the key press) and follow-through,
  // so the damage arrives on the animation's strike frame, not on the key press.
  const atkMul = () => player.awakenT > 0 ? 1.5 : 1;
  function lockOn(range) {
    let lock = null, ld = range; for (const m of mobs) { if (m.state === 'dead' || m.state === 'hidden') continue; const d = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z); if (d < ld) { ld = d; lock = m; } }
    if (lock) player.faceDir.set(lock.pos.x - player.pos.x, lock.pos.z - player.pos.z).normalize();
    return lock;
  }
  const pending = [];
  // motion warping: through the wind-up, the hero glides to the distance at which the swing actually connects with
  // the locked-on foe (closing a gap or backing off a crowding one), eased so it reads as a committed step-in
  function warpTo(m, gap, dur) {
    player.warpT = 0; if (!m) return;
    const d = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z), want = (m.radius || 0.7) * (m.guardian ? 1.6 : 1) + gap, D = THREE.MathUtils.clamp(d - want, -0.5, 2.4);
    if (Math.abs(D) < 0.08) return;
    player.warpD = D; player.warpDur = Math.max(0.12, dur); player.warpT = player.warpDur; player.warpDir = (player.warpDir || new THREE.Vector2()).copy(player.faceDir); player.warpM = m; player.warpGap = want;
  }
  function strikeArc(reach, cone, mul, kind, arcStyle) {
    const fd = player.faceDir; let hit = false;
    for (const m of mobs) {
      if (m.state === 'dead' || m.state === 'hidden') continue;
      const dx = m.pos.x - player.pos.x, dz = m.pos.z - player.pos.z, d = Math.hypot(dx, dz), rr = reach + (m.guardian ? 1.2 : 0);
      if (d < rr && (d < 1.6 || (dx * fd.x + dz * fd.y) / d > cone)) { const crit = Math.random() < (kind === 'heavy' ? 0.25 : 0.1); hurtMob(m, player.atk * mul * atkMul() * (0.85 + Math.random() * 0.3) * (crit ? 1.8 : 1), tmp2.set(dx, dz).normalize(), crit, kind); hit = true;
        if (!m.shield) impact.sparks(v3.set(m.pos.x - dx / d * (m.radius || 0.7) * 0.8, m.pos.y + (m.guardian ? 2.0 : 1.15), m.pos.z - dz / d * (m.radius || 0.7) * 0.8), bladePath(fd, arcStyle), player.awakenT > 0 ? 0xffe070 : crit ? 0xfff0c0 : 0xffc890, kind === 'heavy' ? 14 : 11); }
    }
    slashes.fire(player.pos, fd, arcStyle, player.awakenT > 0);
    if (phys) phys.impulse(player.pos.x, player.pos.y + 0.8, player.pos.z, reach, kind === 'heavy' ? 10 : kind === 'finisher' ? 8 : 5, fd.x, fd.y);
    if (vfx) for (let i = -1; i <= 1; i++) vfx.spawn('flame', v3.set(player.pos.x + fd.x * 1.7 - fd.y * i * 0.9, player.pos.y + 1.1 + i * 0.15, player.pos.z + fd.y * 1.7 + fd.x * i * 0.9), 0.9, player.awakenT > 0 ? 0xffd060 : heroColor(), 0.28, 0.5);
    return hit;
  }
  // the way the blade is travelling when it meets a foe, per arc style (0 diagonal down, 1 rising, 2 vertical, 3 wide):
  // the sparks fly on along it, out of the far side of the cut
  const bladeV = new THREE.Vector3();
  function bladePath(fd, style) { const sx = -fd.y, sz = fd.x; const [a, b, c] = [[-0.85, -0.5, 0.35], [0.85, 0.55, 0.35], [0, -0.9, 0.45], [-1, 0.05, 0.45]][style] || [0, 0, 1];
    return bladeV.set(sx * a + fd.x * c, b, sz * a + fd.y * c).normalize(); }
  // Awakened lightning: one bolt from the sky into the strike point, then forks to up to three foes within 7 m
  const boltA = new THREE.Vector3(), boltB = new THREE.Vector3();
  function awakenedBolts(at) {
    elem.bolt(boltA.set(at.x + (Math.random() - 0.5) * 2, at.y + 9, at.z + (Math.random() - 0.5) * 2), boltB.set(at.x, surfaceAt(at.x, at.z, at.y), at.z), { color: 0xfff0b0, spread: 0.22, life: 0.35 });
    const near = mobs.filter(m => m.state !== 'dead' && m.state !== 'hidden' && Math.hypot(m.pos.x - at.x, m.pos.z - at.z) < 7).slice(0, 3);
    for (const m of near) elem.bolt(boltA.set(at.x, surfaceAt(at.x, at.z, at.y) + 0.4, at.z), boltB.set(m.pos.x, m.pos.y + (m.guardian ? 2.2 : 1.1), m.pos.z), { color: 0xfff0b0, spread: 0.35, life: 0.28 });
  }
  const COMBO = [
    { anim: 'slash1', at: 0.17, reach: 3.0, cone: 0.15, mul: 1, kind: 'light', arc: 0, lock: 0.32 },
    { anim: 'slash2', at: 0.17, reach: 3.1, cone: 0.1, mul: 1.1, kind: 'light', arc: 1, lock: 0.32 },
    { anim: 'slash3', at: 0.24, reach: 3.4, cone: 0, mul: 1.7, kind: 'finisher', arc: 2, lock: 0.5 }];
  function playerAttack() {
    if (player.dead || player.actT > 0.12 || player.atkCd > 0) return;
    const step = player.comboT > 0 && player.combo < 3 ? player.combo + 1 : 1, c = COMBO[step - 1];
    player.combo = step; player.comboT = step === 3 ? 0 : 0.8; player.actT = c.lock; player.atkCd = step === 3 ? 0.55 : 0.2; player.atkT = 0; player.lunge = 0.15;
    warpTo(lockOn(4.6), 0.95, c.at); heroPlay(c.anim); api.sound('swish');
    pending.push({ t: c.at, fn: () => strikeArc(c.reach, c.cone, c.mul, c.kind, c.arc) });
  }
  function heavyAttack() {
    if (player.dead || player.heavyCd > 0 || player.actT > 0.12) return;
    player.heavyCd = 1.1; player.actT = 0.62; player.combo = 0; player.comboT = 0; player.atkT = 0;
    warpTo(lockOn(5), 1.15, 0.3); heroPlay('heavy'); api.sound('swish');
    { const h = heroes[player.formKey || 'sd']; elem.charge(h.bones && (h.bones.sword || h.bones.handR) || (() => v3.copy(player.pos).setY(player.pos.y + 1.4)), { dur: 0.3, color: player.awakenT > 0 ? 0xffe070 : heroColor(), radius: 1.5 }); }   // anticipation: energy gathers into the blade
    pending.push({ t: 0.3, fn: () => { strikeArc(3.8, -0.2, 2.5, 'heavy', 3); shake = Math.max(shake, 0.4);
      { const at = v3.set(player.pos.x + player.faceDir.x * 1.8, player.pos.y, player.pos.z + player.faceDir.y * 1.8); impact.shock(at, { size: 4.2, life: 0.45, lens: 0.7, light: 12, lightColor: player.awakenT > 0 ? 0xffe070 : 0xbfefff }); if (player.awakenT > 0) impact.burn(at, 2.6);
        if (player.awakenT > 0) awakenedBolts(at);                            // Awakened: lightning strikes the point and forks to the foes around it
        if (snowy(at.x, at.z)) elem.frostSpread(at, 5.5); } bursts.fire(player.pos.clone().add(v3.set(player.faceDir.x * 1.8, 0.3, player.faceDir.y * 1.8)), player.awakenT > 0 ? 0xffe070 : 0xbfefff, 1.1); } });
  }
  function kiBlast() {
    if (player.dead || player.blastCd > 0 || player.actT > 0.12) return;
    if (player.ki < 25 && !player.awakenT) { banner('Not enough Ki: land hits to charge it'); return; }
    if (!player.awakenT) player.ki -= 25;
    player.blastCd = 0.7; player.actT = 0.45; lockOn(14); heroPlay('blast');
    { const h = heroes[player.formKey || 'sd']; elem.charge(h.bones && h.bones.handR || (() => v3.copy(player.pos).setY(player.pos.y + 1.25)), { dur: 0.3, color: player.awakenT > 0 ? 0xffe070 : heroColor(), radius: 1.2 }); }
    pending.push({ t: 0.3, fn: () => blasts.fire(player.pos.clone().add(v3.set(player.faceDir.x * 0.9, 1.25, player.faceDir.y * 0.9)), player.faceDir, player.awakenT > 0) });
  }
  // the transformation: he gathers power into his chest, then it bursts out of him
  function awakenNow() {
        player.ki = 0; player.awakenT = 15; heroPlay('awaken'); player.actT = 1.1; shake = 0.15;
        const bn = heroes[player.formKey || 'sd'].bones || {}, col = heroColor();
        elem.charge(bn.chest || (() => v3.copy(player.pos).setY(player.pos.y + 1.3)), { dur: 0.6, color: col, radius: 2.6 });
        pending.push({ t: 0.6, fn: () => {
          shake = 0.8; hitStop = 0.12; impact.flash(1);
          const c = bn.chest ? bn.chest.getWorldPosition(new THREE.Vector3()) : player.pos.clone().setY(player.pos.y + 1.3);
          bursts.fire(c, col, 2.4); bursts.fire(c.clone().setY(c.y + 0.5), 0xffffff, 1.3);
          // dust and grit thrown off the ground all round him, and a blast of light up through him
          if (vfx) for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + Math.random() * 0.3, r = 0.8 + Math.random() * 1.4;
            vfx.spawn('smoke', v3.set(player.pos.x + Math.cos(a) * r, player.pos.y + 0.15, player.pos.z + Math.sin(a) * r), 1.6 + Math.random(), 0xcfbd9c, 1.1, 0.6);
            vfx.spawn('flame', v3.set(player.pos.x + Math.cos(a) * 0.3, player.pos.y + 0.3 + Math.random() * 1.5, player.pos.z + Math.sin(a) * 0.3), 1.2, col, 0.7, 3.5); }
          for (let i = 0; i < 4; i++) { const a = Math.random() * Math.PI * 2; elem.bolt(c, v3.set(c.x + Math.cos(a) * 1.6, c.y + 0.6 + Math.random() * 1.4, c.z + Math.sin(a) * 1.6).clone(), { life: 0.35, color: col, spread: 0.25 }); }
          celebrate('AWAKENED', 'Faster and stronger for 15 seconds');
          for (const m of mobs) if (m.state !== 'dead' && m.state !== 'hidden' && m.pos.distanceTo(player.pos) < 6.5) hurtMob(m, player.atk * 2.5, tmp2.set(m.pos.x - player.pos.x, m.pos.z - player.pos.z).normalize(), true, 'heavy');
        } });
  }
  // E: break a guardian's shield with a concept, or Awaken when Ki is full
  function awakenOrBreak() {
    const near = mobs.filter(m => m.state !== 'dead' && m.state !== 'hidden' && m.pos.distanceTo(player.pos) < 9);
    const g = near.find(m => m.guardian && m.shield);
    if (g) { askQuestion(g.r, ok => { if (ok) { g.shield = false; g.state = 'stagger'; g.t = 2.2; bursts.fire(g.pos.clone().setY(g.pos.y + 2.5), 0x66ccff, 2.4); shake = 0.5; banner('Shield broken! Strike now'); } else { g.hp = Math.min(g.maxHp, g.hp + g.maxHp * 0.08); banner('The guardian feeds on the mistake'); } }, 'BREAK THE SHIELD · answer to shatter it', 'Shatter it!'); return; }
    if (player.awakenT > 0) { banner('Already Awakened'); return; }
    if (player.ki < 100) { banner('Fill Ki to 100 by fighting, then press E to Awaken'); return; }
    const r = curRegion || (near[0] && near[0].r) || L.regions[0];
    askQuestion(r, ok => {
      if (ok) awakenNow();
      else { player.ki = 50; banner('The power slips away. Learn it and try again'); }
    }, 'AWAKENING · answer right to awaken your power', 'Awaken!');
  }
  const conceptStrike = awakenOrBreak;
  // Z-vanish: dashing in the middle of a combo blinks you behind the nearest foe, ready for the next hit
  function zVanish() {
    let tgt = null, td = 7; for (const m of mobs) { if (m.state === 'dead' || m.state === 'hidden') continue; const d = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z); if (d < td) { td = d; tgt = m; } }
    if (!tgt) return false;
    const dx = tgt.pos.x - player.pos.x, dz = tgt.pos.z - player.pos.z, d = Math.hypot(dx, dz) || 1, back = tgt.guardian ? 3.2 : 1.9;
    let nx = 0, nz = 0, found = false;
    for (const [b, side] of [[back, 0], [back * 0.7, 0.8], [back * 0.7, -0.8], [back * 0.5, 0]]) { const ux = dx / d, uz = dz / d; nx = tgt.pos.x + ux * b - uz * side; nz = tgt.pos.z + uz * b + ux * side; if (walkable(nx, nz)) { found = true; break; } }
    if (!found) return false;
    bursts.fire(player.pos.clone().setY(player.pos.y + 1.1), heroColor(), 0.9);
    player.pos.x = nx; player.pos.z = nz; player.faceDir.set(-dx, -dz).normalize(); player.mvel.set(0, 0);
    player.dashCd = 0.5; player.inv = Math.max(player.inv, 0.3); player.comboT = 0.8; player.actT = 0; tgt.state = tgt.state === 'windup' ? 'recover' : tgt.state; tgt.telegraph.visible = false; if (tgt.state === 'recover') tgt.t = 0.5;
    bursts.fire(player.pos.clone().setY(height(nx, nz) + 1.1), heroColor(), 0.9); api.sound('swish'); floatText(v3.set(nx, height(nx, nz) + 2.6, nz), 'VANISH', 'xp');
    return true;
  }
  function usePotion() {
    if (player.hp >= player.maxHp) { banner('Already at full health'); return; }
    if (!api.usePotion()) { banner('No potions. Buy them in Ninja Quest, or find them on monsters'); return; }
    player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.45)); bursts.fire(player.pos.clone().setY(player.pos.y + 1.2), 0x6de0ae, 1); api.sound('quest');
  }

  // ---------------- UI helpers ----------------
  let bannerT = 0;
  function banner(t) { const b = $('.w-banner'); b.textContent = t; b.classList.add('show'); bannerT = 2.6; }
  function bannerRich(title, sub) { const b = $('.w-banner'); b.innerHTML = `<b>${esc(title)}</b><small>${esc(sub)}</small>`; b.classList.remove('big'); b.classList.add('show', 'land'); bannerT = 3; }
  function celebrate(title, sub) { const b = $('.w-banner'); b.innerHTML = `<b>${esc(title)}</b><small>${esc(sub)}</small>`; b.classList.add('show', 'big'); bannerT = 4; }
  function charSheet() {
    const s = S(), n = api.ninja(); mode = 'modal'; modal.hidden = false;
    const row = (it, stat) => `<li><span>${it.i}</span> ${esc(it.name)} <small>${stat}</small></li>`;
    modal.innerHTML = `<div class="w-card w-char"><h3>${esc(api.name())} <span class="pill">Lv ${s.lv}</span></h3>
      <div class="w-grid"><div><b>${s.hp}</b><small>Max HP</small></div><div><b>${s.atk}</b><small>Attack</small></div><div><b>${s.def}</b><small>Defence</small></div><div><b>${n.gold}</b><small>Gold</small></div><div><b>${n.potions}</b><small>Potions</small></div><div><b>${s.items.length}</b><small>Items found</small></div></div>
      <h4>Equipped weapons</h4><ul>${s.weapons.map(w => row(w, '+' + w.atk + ' attack')).join('') || '<li><small>None yet. Clear a lesson to earn one.</small></li>'}</ul>
      <h4>Equipped armour</h4><ul>${s.armor.map(a => row(a, '+' + a.def + ' defence, +' + a.hp + ' HP')).join('') || '<li><small>None yet.</small></li>'}</ul>
      <h4>Scrolls</h4><ul>${s.skills.slice(0, 6).map(k => row(k, '')).join('') || '<li><small>None yet.</small></li>'}</ul>
      <p class="mini">Your best 3 weapons and 3 armour pieces are equipped automatically. Every lesson you clear adds gear.</p><button class="btn" data-x>Back to the world</button></div>`;
    modal.querySelector('[data-x]').onclick = closeModal;
  }
  function questText() {
    const r = curRegion;
    if (!r) return 'Explore: the road east leads to System Design lands, west to Design Pattern lands.';
    const left = lessonsLeft(r).length;
    if (left) return `${r.title}: talk to ${r.elderName} at the shrine (${r.lessons.length - left}/${r.lessons.length} lessons)`;
    if (!r.beaten && !heard(r)) return `${r.title}: hear ${r.elderName} at the shrine`;
    if (!r.beaten) return `${r.title}: defeat ${r.boss.name} at the gate`;
    return `${r.title} cleared. Move on through the open gate`;
  }
  // ---------------- where to go next: the goal, a glowing trail on the ground, a marker, the minimap and the full map ----------------
  const firstOpen = tk => L.regions.filter(r => r.tk === tk).sort((a, b) => a.idx - b.idx).find(r => !r.beaten);
  const locked = r => L.regions.some(o => o.tk === r.tk && o.idx < r.idx && !o.beaten);
  // the elder of each land is heard before the way points past him: lessons done elsewhere (the Levels tab) do not
  // send you straight on to the boss until you have stood at the shrine and listened to what he has to say
  const metKey = 'nj3dEldersHeard', met = (() => { try { return new Set(JSON.parse(localStorage.getItem(metKey) || '[]')); } catch (e) { return new Set(); } })();
  const rid = r => r.tk + ':' + r.w, heard = r => met.has(rid(r));
  function meet(r) { if (heard(r)) return; met.add(rid(r)); try { localStorage.setItem(metKey, JSON.stringify([...met])); } catch (e) {} routeT = 0; }
  function goal() {
    let r = curRegion && !curRegion.beaten ? curRegion : null, next = false;
    if (!r) { const tk = curRegion ? curRegion.tk : (Math.abs(player.pos.x) < 1 ? 'sd' : player.pos.x < 0 ? 'dp' : 'sd'); r = firstOpen(tk) || firstOpen(tk === 'sd' ? 'dp' : 'sd'); next = !!r && r !== curRegion; }
    if (!r) return null;
    const left = lessonsLeft(r).length, total = r.lessons.length;
    if (left) return { r, x: r.elderPos.x, z: r.elderPos.y, kind: 'elder', title: (next ? 'Next land: ' : '') + r.title, text: `Talk to ${r.elderName} at the shrine · ${total - left} of ${total} lessons done` };
    if (!heard(r)) return { r, x: r.elderPos.x, z: r.elderPos.y, kind: 'elder', title: (next ? 'Next land: ' : '') + r.title, text: `Hear ${r.elderName} at the shrine before you face ${r.boss.name}` };
    return { r, x: r.guardPos.x, z: r.guardPos.y, kind: 'boss', title: r.title, text: `Defeat ${r.boss.name} at the gate to open the way on` };
  }
  let G = null, route = [], routeT = 0;
  // the way on: golden dust drifting low along the route, as if a warm wind were blowing toward the next shrine.
  // Soft motes in loose drifting clumps, a metre or less off the ground, from a few metres ahead of you to about 25 m.
  const DUST = 90, dustPos = new Float32Array(DUST * 3), dustA = new Float32Array(DUST);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3)); dustGeo.setAttribute('alpha', new THREE.BufferAttribute(dustA, 1));
  const dustMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float alpha; varying float vA; void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(90.0 / -mv.z, 2.0, 9.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5 || vA <= 0.0) discard;
      gl_FragColor = vec4(vec3(1.0, 0.72, 0.32) * smoothstep(0.5, 0.0, d) * vA * 0.9, 1.0); }` });
  const dust = new THREE.Points(dustGeo, dustMat); dust.frustumCulled = false; dust.userData.noAO = true; dust.renderOrder = 4; scene.add(dust);
  const dustM = Array.from({ length: DUST }, (_, i) => ({ s: 3 + (i / DUST) * 22, off: (Math.random() - 0.5) * 1.4, h: 0.08 + Math.random() * 0.7, sp: 2.2 + Math.random() * 1.2, ph: Math.random() * 6.28 }));
  const routeAt = (d, out) => {   // the point d metres along the route from the player, and the way it runs there
    let px = player.pos.x, pz = player.pos.z;
    for (let i = 1; i < route.length; i++) {
      const [qx, qz] = route[i], sl = Math.hypot(qx - px, qz - pz);
      if (d <= sl || i === route.length - 1) { const t = Math.min(1, d / Math.max(sl, 1e-3)); out.x = px + (qx - px) * t; out.z = pz + (qz - pz) * t; out.dx = (qx - px) / Math.max(sl, 1e-3); out.dz = (qz - pz) / Math.max(sl, 1e-3); out.end = d > sl; return out; }
      d -= sl; px = qx; pz = qz;
    }
    out.x = px; out.z = pz; out.dx = 0; out.dz = 1; out.end = true; return out;
  };
  const RA = {};
  function updateDust(dt, show) {
    dust.visible = show; if (!show) return;
    for (let i = 0; i < DUST; i++) {
      const m = dustM[i]; m.s += m.sp * dt;
      if (m.s > 26) { m.s = 3 + Math.random() * 2; m.off = (Math.random() - 0.5) * 1.4; m.h = 0.08 + Math.random() * 0.7; }
      const fade = Math.min(1, (m.s - 3) / 3) * Math.min(1, (26 - m.s) / 6);
      routeAt(m.s, RA); const sw = Math.sin(time * 1.3 + m.ph) * 0.35, x = RA.x - RA.dz * (m.off + sw), z = RA.z + RA.dx * (m.off + sw);
      dustPos.set([x, height(x, z) + m.h + Math.sin(time * 2.1 + m.ph) * 0.12, z], i * 3);
      dustA[i] = RA.end ? 0 : fade * (0.55 + 0.45 * Math.sin(time * 3 + m.ph * 3));
    }
    dustGeo.attributes.position.needsUpdate = true; dustGeo.attributes.alpha.needsUpdate = true;
  }
  // ---------- the way on, made plain ----------
  // gold chevrons on the ground just ahead of the hero, following the path to the next goal and pulsing toward it;
  // a slim beam of light standing over the goal itself; and a jade check over every shrine whose lessons are done
  const CHEV = 6, chevShape = new THREE.Shape();
  chevShape.moveTo(-0.75, -0.3); chevShape.lineTo(0, 0.42); chevShape.lineTo(0.75, -0.3); chevShape.lineTo(0.75, 0.02); chevShape.lineTo(0, 0.74); chevShape.lineTo(-0.75, 0.02); chevShape.closePath();
  const chevGeo = new THREE.ShapeGeometry(chevShape); chevGeo.rotateX(-Math.PI / 2);   // flat on the ground, tip toward -z
  // each chevron's brightness rides on its own value, so they can pulse one after another toward the goal; they are
  // drawn untoned in warm gold with a darker rim, so they read on sunlit sand and on dark grass alike
  const chevA = new THREE.InstancedBufferAttribute(new Float32Array(CHEV), 1); chevA.setUsage(THREE.DynamicDrawUsage); chevGeo.setAttribute('aA', chevA);
  const chevs = new THREE.InstancedMesh(chevGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: `attribute float aA; varying float vA; varying vec2 vP; void main(){ vA = aA; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying float vA; varying vec2 vP; void main(){ if (vA <= 0.002) discard; vec3 gold = mix(vec3(1.0, 0.62, 0.16), vec3(1.25, 0.98, 0.55), smoothstep(-0.4, 0.6, -vP.y)); gl_FragColor = vec4(gold * (0.7 + vA * 0.35), vA * 0.92); }` }), CHEV);
  chevs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); chevs.frustumCulled = false; chevs.userData.noAO = true; chevs.renderOrder = 4; chevs.visible = false; scene.add(chevs);
  const chevO = new THREE.Object3D(), CA = {}, CB = {};
  const beamMat = (col) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uCol: { value: new THREE.Color(col) }, uA: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uA; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float core = pow(abs(dot(normalize(vN), vV)), 1.2); float up = pow(1.0 - vUv.y, 1.3) * smoothstep(0.0, 0.04, vUv.y); gl_FragColor = vec4(uCol * (0.35 + 1.6 * core) * up * uA, 1.0); }` });
  const beamGeo = new THREE.CylinderGeometry(0.6, 0.6, 1, 20, 1, true); beamGeo.translate(0, 0.5, 0);
  const beam = new THREE.Mesh(beamGeo, beamMat(0xffc75a)); beam.scale.set(1, 46, 1); beam.frustumCulled = false; beam.userData.noAO = true; beam.renderOrder = 4; beam.visible = false; scene.add(beam);
  const beamRing = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.35, 48), new THREE.MeshBasicMaterial({ color: 0xffc75a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beamRing.rotation.x = -Math.PI / 2; beamRing.userData.noAO = true; beamRing.renderOrder = 4; beamRing.visible = false; scene.add(beamRing);
  const checkTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.fillStyle = 'rgba(20,60,40,0.55)'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.strokeStyle = '#7ff0b0'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke();
    g.lineWidth = 13; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(38, 66); g.lineTo(56, 84); g.lineTo(92, 44); g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const doneMarks = elders.map(e => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: checkTex, transparent: true, depthWrite: false })); sp.scale.setScalar(1.3); sp.position.set(e.pos.x, e.pos.y + 4.6, e.pos.z); sp.visible = false; sp.userData.noAO = true; scene.add(sp); return { e, sp, done: false }; });
  function doneLine(gg) {   // what is already behind you, for the NEXT card
    const r = gg.r, same = L.regions.filter(o => o.tk === r.tk && o.idx < r.idx && o.beaten).sort((a, b) => b.idx - a.idx)[0];
    const did = r.lessons.length - lessonsLeft(r).length;
    if (gg.kind === 'boss') return `✓ Done: all ${r.lessons.length} lessons at ${r.elderName}'s shrine`;
    if (did) return `✓ Done: ${did} lesson${did > 1 ? 's' : ''} here`;
    return same ? `✓ Done: ${same.title} cleared` : '';
  }
  function updateWay(dt, gd) {
    const show = !!(G && mode === 'explore' && route.length > 1 && gd > 6 && !player.dead);
    chevs.visible = show;
    if (show) {
      for (let i = 0; i < CHEV; i++) {
        // the first sits right by the hero's feet and stays lit, so the way is plain even when the path runs off
        // the side of the screen; the rest run on ahead along the path, pulsing toward the goal
        const sAt = i ? 2.2 + i * 2.3 : 1.45; routeAt(sAt, CA); routeAt(sAt + 0.8, CB);
        const y0 = height(CA.x, CA.z), slope = (height(CB.x, CB.z) - y0) / 0.8;
        chevO.position.set(CA.x, y0 + 0.07, CA.z); chevO.rotation.set(Math.atan(slope), Math.atan2(-CA.dx, -CA.dz), 0, 'YXZ'); chevO.scale.setScalar(i ? 1.15 : 0.9); chevO.updateMatrix(); chevs.setMatrixAt(i, chevO.matrix);
        const wave = Math.max(0, Math.sin(sAt * 0.55 - time * 5.2)), near = Math.min(1, (sAt - 1.6) / 2), far = Math.min(1, (gd - sAt - 1) / 3);
        chevA.array[i] = CA.end || far <= 0 ? 0 : i ? (0.35 + 0.65 * wave) * near * Math.max(0, far) : 0.7 + 0.15 * Math.sin(time * 3);
      }
      chevs.instanceMatrix.needsUpdate = true; chevA.needsUpdate = true;
    }
    const bShow = !!(G && mode === 'explore' && gd > 9);
    beam.visible = beamRing.visible = bShow;
    if (bShow) { const gy = height(G.x, G.z), col = G.kind === 'boss' ? 0xff6a4d : 0xffc75a; beam.position.set(G.x, gy, G.z); beamRing.position.set(G.x, gy + 0.45, G.z);
      beam.material.uniforms.uCol.value.set(col); beamRing.material.color.set(col);
      beam.material.uniforms.uA.value = (0.75 + 0.25 * Math.sin(time * 2)) * Math.min(1, (gd - 9) / 8); beamRing.scale.setScalar(1 + 0.12 * Math.sin(time * 3)); beamRing.material.opacity = 0.55 + 0.25 * Math.sin(time * 3); }
    for (const d of doneMarks) {
      const done = d.e.r.lessons.length > 0 && !lessonsLeft(d.e.r).length, dd = Math.hypot(d.e.pos.x - player.pos.x, d.e.pos.z - player.pos.z);
      if (done !== d.done) { d.done = done; d.e.rune.material.emissive.set(done ? 0x6fe7a4 : 0x7fe8ff); }
      d.sp.visible = done && mode === 'explore' && dd < 90; if (d.sp.visible) d.sp.position.y = d.e.pos.y + 4.6 + Math.sin(time * 1.4) * 0.12;
    }
  }
  // the compass bar across the top of the screen: the four directions as you turn, and the next goal as a gold mark on it
  const compass = document.createElement('canvas'); compass.className = 'w-compass'; compass.width = 520; compass.height = 44; hud.appendChild(compass);
  const cctx = compass.getContext('2d'), camDir = new THREE.Vector3();
  function drawCompass(gd) {
    const g = cctx, W = compass.width, H = compass.height, span = Math.PI;   // the bar shows half the horizon
    camera.getWorldDirection(camDir); const head = Math.atan2(camDir.x, -camDir.z);
    g.clearRect(0, 0, W, H);
    const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, '#0000'); grad.addColorStop(0.15, '#0e0a0699'); grad.addColorStop(0.85, '#0e0a0699'); grad.addColorStop(1, '#0000');
    g.fillStyle = grad; g.fillRect(0, 10, W, 20);
    g.strokeStyle = '#d9c3954d'; g.lineWidth = 1; g.beginPath(); g.moveTo(W * 0.1, 30.5); g.lineTo(W * 0.9, 30.5); g.stroke();
    const X = a => { let r = a - head; r = Math.atan2(Math.sin(r), Math.cos(r)); return W / 2 + r / span * W; };
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, x = X(a), edge = Math.min(1, Math.min(x, W - x) / (W * 0.18)); if (x < 0 || x > W) continue;
      g.globalAlpha = edge;
      if (k % 6 === 0) { g.font = '600 13px Georgia, serif'; g.fillStyle = k === 0 ? '#f2d38a' : '#e8dcc4'; g.fillText('NESW'[k / 6], x, 20); }
      else { g.strokeStyle = '#e8dcc4'; g.globalAlpha = edge * (k % 3 === 0 ? 0.7 : 0.35); g.beginPath(); g.moveTo(x + 0.5, k % 3 === 0 ? 14 : 17); g.lineTo(x + 0.5, 26); g.stroke(); }
    }
    g.globalAlpha = 1;
    if (G && mode === 'explore') {
      let x = X(Math.atan2(G.x - player.pos.x, -(G.z - player.pos.z))); const off = x < W * 0.08 || x > W * 0.92; x = Math.max(W * 0.08, Math.min(W * 0.92, x));
      g.fillStyle = G.kind === 'boss' ? '#d8644f' : '#f2c36a'; g.beginPath();
      if (off) { const d = x < W / 2 ? -1 : 1; g.moveTo(x + 7 * d, 20); g.lineTo(x - 3 * d, 13); g.lineTo(x - 3 * d, 27); }
      else { g.moveTo(x, 12); g.lineTo(x + 6, 20); g.lineTo(x, 28); g.lineTo(x - 6, 20); }
      g.fill(); g.font = '600 10px system-ui'; g.fillStyle = '#f4ead6'; g.fillText(`${Math.round(gd)} m`, x, 39);
    }
  }
  function updateGuide(dt) {
    if ((routeT -= dt) <= 0) {
      routeT = 0.6; G = goal(); route = [];
      if (G) { const p = nav && nav.path({ x: player.pos.x, y: player.pos.y, z: player.pos.z }, { x: G.x, y: height(G.x, G.z), z: G.z }); route = p && p.length > 1 ? p.map(q => [q.x, q.z]) : [[player.pos.x, player.pos.z], [G.x, G.z]]; }
    }
    const gd = G ? Math.hypot(G.x - player.pos.x, G.z - player.pos.z) : 0;
    updateDust(dt, !!(G && gd > 7 && mode === 'explore' && route.length > 1)); drawCompass(gd); updateWay(dt, gd);
    // the compass bar carries the goal now, in place of a marker floating over the world
  }
  const mapCtx = $('.w-map').getContext('2d');
  const regionStatus = r => r.beaten ? 'cleared' : locked(r) ? 'locked' : lessonsLeft(r).length ? `${r.lessons.length - lessonsLeft(r).length}/${r.lessons.length} lessons` : 'boss awake';
  function drawWorld(g, W, H, P, sc, full) {
    g.strokeStyle = '#c9a77a'; g.lineWidth = full ? 6 : 3; g.lineCap = 'round';
    for (const tk of ['sd', 'dp']) { g.beginPath(); L.branches[tk].pts.forEach((p, i) => { const [x, y] = P(p.x, p.y); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
    for (const r of L.regions) {
      const [x, y] = P(r.center.x, r.center.y), lk = locked(r), isGoal = G && G.r === r;
      g.fillStyle = r.beaten ? '#6de0ae44' : lk ? '#ffffff14' : lessonsLeft(r).length ? '#7fe8ff33' : '#ff829655'; g.beginPath(); g.arc(x, y, 25 * sc, 0, Math.PI * 2); g.fill();
      if (isGoal) { g.strokeStyle = '#ffe27a'; g.lineWidth = full ? 3 : 2; g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]); }
      const [ex, ey] = P(r.elderPos.x, r.elderPos.y); g.fillStyle = '#7fe8ff'; g.fillRect(ex - 2.5, ey - 2.5, 5, 5);
      if (r.gate && !r.beaten) { const [gx, gy] = P(r.gate.pos.x, r.gate.pos.y); g.fillStyle = '#ff5566'; g.fillRect(gx - 3, gy - 3, 6, 6); }
      if (full) { g.textAlign = 'center'; g.font = '600 14px system-ui'; g.fillStyle = lk ? '#9aa4b8' : '#fff'; g.fillText((r.beaten ? '✓ ' : lk ? '🔒 ' : '') + r.title, x, y - 25 * sc - 14);
        g.font = '12px system-ui'; g.fillStyle = r.beaten ? '#6de0ae' : lk ? '#8090a8' : lessonsLeft(r).length ? '#8ff6ff' : '#ff8296'; g.fillText(regionStatus(r), x, y - 25 * sc + 2 - 14 + 16); }
    }
    if (route.length > 1) { g.strokeStyle = '#ffe27a'; g.lineWidth = full ? 3 : 2; g.setLineDash([4, 6]); g.beginPath(); route.forEach(([qx, qz], i) => { const [x, y] = P(qx, qz); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]); }
    if (G) { const [x, y] = P(G.x, G.z); g.fillStyle = '#ffe27a'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? (full ? 5 : 3) : (full ? 12 : 7); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }
  }
  function drawMap() {
    const g = mapCtx, W = 180, sc = 0.55, cx = player.pos.x, cz = player.pos.z, P = (x, z) => [W / 2 + (x - cx) * sc, W / 2 + (z - cz) * sc];
    g.clearRect(0, 0, W, W); g.fillStyle = 'rgba(8,14,24,0.72)'; g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); g.fill(); g.save(); g.clip();
    drawWorld(g, W, W, P, sc, false);
    for (const m of mobs) if (m.state !== 'dead' && m.state !== 'hidden') { const [x, y] = P(m.pos.x, m.pos.z); g.fillStyle = m.guardian ? '#ff3344' : '#ff9a5a'; g.beginPath(); g.arc(x, y, m.guardian ? 4 : 2, 0, Math.PI * 2); g.fill(); }
    for (const c of chests) if (!c.open) { const [x, y] = P(c.g.position.x, c.g.position.z); g.fillStyle = '#ffd070'; g.fillRect(x - 3, y - 3, 6, 6); }
    g.restore(); youArrow(g, W / 2, W / 2, 7);
    // when the goal is off the minimap, a pointer on its rim shows the way
    if (G) { const dx = G.x - cx, dz = G.z - cz, d = Math.hypot(dx, dz); if (d * sc > W / 2 - 8) { const a = Math.atan2(dz, dx); g.fillStyle = '#ffe27a'; g.save(); g.translate(W / 2 + Math.cos(a) * (W / 2 - 10), W / 2 + Math.sin(a) * (W / 2 - 10)); g.rotate(a); g.beginPath(); g.moveTo(8, 0); g.lineTo(-6, -6); g.lineTo(-6, 6); g.fill(); g.restore(); } }
    if ($('.w-big').hidden === false) drawBig();
  }
  function youArrow(g, x, y, r) { const a = Math.atan2(player.faceDir.y, player.faceDir.x); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#fff'; g.strokeStyle = '#0b1020'; g.lineWidth = 2; g.beginPath(); g.moveTo(r * 1.4, 0); g.lineTo(-r, -r); g.lineTo(-r * 0.4, 0); g.lineTo(-r, r); g.closePath(); g.stroke(); g.fill(); g.restore(); }
  // the full map is a journey chart: both roads as a line of lands in order, each with its state, where you are and
  // where to go next, so it reads at a glance instead of squeezing a long, thin world into one picture
  function drawBig() {
    const cv = $('.w-big canvas'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(8,14,24,0.95)'; g.fillRect(0, 0, W, H);
    g.textAlign = 'left'; g.font = '700 20px system-ui'; g.fillStyle = '#fff'; g.fillText('Your journey', 28, 40);
    g.font = '13px system-ui'; g.fillStyle = '#9fb0cc'; g.fillText('Clear a land by finishing its lessons with the elder, then beat its guardian to open the gate to the next one.', 28, 62);
    const here = curRegion;
    [['sd', 'System Design road (east of the village)', 190], ['dp', 'Design Patterns road (west of the village)', 430]].forEach(([tk, name, y]) => {
      const list = L.regions.filter(r => r.tk === tk).sort((a, b) => a.idx - b.idx), n = list.length, x0 = 70, x1 = W - 50, step = n > 1 ? (x1 - x0) / (n - 1) : 0;
      g.font = '600 14px system-ui'; g.fillStyle = '#c9d6ee'; g.textAlign = 'left'; g.fillText(name, 28, y - 78);
      g.strokeStyle = '#c9a77a66'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      const done = list.filter(r => r.beaten).length; if (done) { g.strokeStyle = '#6de0ae'; g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + step * Math.min(n - 1, done), y); g.stroke(); }
      list.forEach((r, k) => {
        const x = x0 + step * k, lk = locked(r), isGoal = G && G.r === r, up = k % 2 === 0;
        g.beginPath(); g.arc(x, y, isGoal ? 15 : 12, 0, Math.PI * 2); g.fillStyle = r.beaten ? '#6de0ae' : lk ? '#2a3346' : lessonsLeft(r).length ? '#65e7e8' : '#ff8296'; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#0b1020'; g.stroke();
        if (isGoal) { g.strokeStyle = '#ffe27a'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 21 + Math.sin(time * 4) * 2, 0, Math.PI * 2); g.stroke(); }
        g.textAlign = 'center'; g.font = '700 12px system-ui'; g.fillStyle = '#0b1020'; g.fillText(r.beaten ? '✓' : lk ? '🔒' : String(k + 1), x, y + 4);
        const ty = up ? y - 32 : y + 40; g.font = (isGoal ? '700 ' : '600 ') + '13px system-ui'; g.fillStyle = lk ? '#8090a8' : isGoal ? '#ffe27a' : '#fff';
        const words = r.title.split(' '), lines = []; let cur = ''; for (const w_ of words) { if ((cur + ' ' + w_).trim().length > 16) { lines.push(cur); cur = w_; } else cur = (cur + ' ' + w_).trim(); } lines.push(cur);
        lines.forEach((ln, li) => g.fillText(ln, x, up ? ty - (lines.length - 1 - li) * 15 : ty + li * 15));
        g.font = '11px system-ui'; g.fillStyle = r.beaten ? '#6de0ae' : lk ? '#6a7890' : lessonsLeft(r).length ? '#8ff6ff' : '#ff8296'; g.fillText(regionStatus(r), x, up ? ty - lines.length * 15 : ty + lines.length * 15);
        if (here === r) { g.fillStyle = '#fff'; g.font = '700 11px system-ui'; g.fillText('▼ YOU', x, y - 18 - (up ? 0 : 0)); }
      });
    });
    if (!here) { g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '700 12px system-ui'; g.fillText('You are in the village, where both roads begin', W / 2, 312); }
    if (G) { g.textAlign = 'center'; g.font = '700 16px system-ui'; g.fillStyle = '#ffe27a'; g.fillText(`Next: ${G.title}`, W / 2, H - 46); g.font = '13px system-ui'; g.fillStyle = '#e9efff'; g.fillText(G.text + ' · follow the golden dust', W / 2, H - 24); }
  }
  const big = $('.w-big'); big.addEventListener('click', () => { big.hidden = true; }); $('.w-map').addEventListener('click', () => { big.hidden = false; drawBig(); });
  window.addEventListener('keydown', e => { if (running && e.code === 'KeyM' && !(e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) { big.hidden = !big.hidden; if (!big.hidden) drawBig(); } });
  function hudUpdate() {
    const n = api.ninja(), s = S();
    $('.w-name').innerHTML = `${esc(api.name())} <span>Lv ${s.lv}</span>`;
    const bar = (sel, v, max, label) => { const b = $(sel); b.querySelector('i').style.width = Math.max(0, Math.min(100, v / max * 100)) + '%'; b.querySelector('span').textContent = label; };
    bar('.hp', player.hp, player.maxHp, `HP ${Math.max(0, Math.round(player.hp))} / ${player.maxHp}`);
    bar('.fo', player.awakenT > 0 ? player.awakenT : player.ki, player.awakenT > 0 ? 15 : 100, player.awakenT > 0 ? `AWAKENED · ${Math.ceil(player.awakenT)}s` : player.ki >= 100 ? 'KI FULL · press E to Awaken' : `Ki ${Math.round(player.ki)}%`); $('.fo').classList.toggle('full', player.ki >= 100 || player.awakenT > 0);
    const lvXp = api.lvXp(s.lv), nxt = api.lvXp(s.lv + 1); bar('.xp', n.xp - lvXp, nxt - lvXp, `XP ${n.xp - lvXp} / ${nxt - lvXp}`);
    $('.w-inv').textContent = `🪙 ${n.gold}   🧪 ${n.potions}   ⚔ ${s.atk}   🛡 ${s.def}`;
    $('.w-quest').textContent = questText();
    const gg = G || goal(); $('.w-goal').style.display = gg && mode === 'explore' ? '' : 'none'; if (gg) { $('.w-goal b').textContent = gg.title; $('.w-goal span').textContent = gg.text; const dn = doneLine(gg); $('.w-goal em').textContent = dn; $('.w-goal em').style.display = dn ? '' : 'none'; }
  }

  // ---------------- update (fixed step) ----------------
  const dir = new THREE.Vector2();
  function nearestInteract() {
    let best = null, bd = 4.2;
    for (const e of elders) { const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z); if (d < bd) { bd = d; best = { kind: 'elder', e }; } }
    for (const c of chests) if (!c.open) { const d = Math.hypot(c.g.position.x - player.pos.x, c.g.position.z - player.pos.z); if (d < 2.6 && d < bd) { bd = d; best = { kind: 'chest', c }; } }
    return best;
  }
  function openChest(c) {
    c.open = true; c.lid.rotation.x = -1.9; bursts.fire(c.g.position.clone().setY(c.g.position.y + 1.2), 0xffd070, 1.6); api.sound('quest');
    const it = c.item; if (!it) return;
    mode = 'modal'; modal.hidden = false;
    modal.innerHTML = `<div class="w-card w-loot"><div class="w-li">${it.i}</div><small>YOU FOUND</small><h3>${esc(it.name)}</h3><p>${it.kind === 'weapon' ? `+${it.atk} attack` : it.kind === 'armor' ? `+${it.def} defence, +${it.hp} HP` : esc(it.desc || 'A power-up scroll for Ninja Quest duels')}</p><small>Earned by learning: ${esc(it.src)}</small><button class="btn" data-x>Equip and continue</button></div>`;
    modal.querySelector('[data-x]').onclick = closeModal; refreshStats();
  }
  function update(dt) {
    time += dt;
    for (const g of gates) { g.open += ((gateOpen(g.r) ? 1 : 0) - g.open) * Math.min(1, dt * 2); g.mat.uniforms.uOpen.value = g.open; g.mat.uniforms.uTime.value = time; }
    lavaPools.forEach((p, i) => p.material.emissiveIntensity = 2.6 + Math.sin(time * 1.6 + i) * 0.7);
    elders.forEach((e, i) => { const ed = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      if (e.cre) e.cre.root.visible = ed < 110;   // a far shrine's elder is not drawn (each is a 14k-triangle skinned model)
      if (e.cre && ed < 70) { e.cre.update(dt, 0); if (ed < 6 && (e.talkT = (e.talkT || 0) - dt) <= 0) { e.talkT = 5 + Math.random() * 3; e.cre.act('talk'); } }
      e.spirit.group.position.y = height(e.pos.x, e.pos.z) + (e.cre ? 0.35 : 0.45 + Math.sin(time * 1.5 + i) * 0.12); e.spirit.halo.rotation.z = time * 0.6; e.spirit.orb.material.emissiveIntensity = 6 + Math.sin(time * 3 + i) * 2; e.rune.rotation.z = time * 0.15; e.spirit.group.lookAt(player.pos.x, e.spirit.group.position.y, player.pos.z); });
    chests.forEach(c => { if (!c.open) c.g.rotation.y = Math.sin(time * 2) * 0.08; });

    // guardians appear when their land's lessons are done
    for (const m of mobs) if (m.guardian && m.state === 'hidden' && !lessonsLeft(m.r).length && !m.r.beaten) { m.state = 'idle'; m.hp = m.maxHp; if (m.sprite) m.sprite.mesh.visible = true; bursts.fire(new THREE.Vector3(m.home.x, height(m.home.x, m.home.y) + 2, m.home.y), 0xff3344, 2); }

    if (mode === 'explore' && !player.dead) {
      // movement
      dir.set(0, 0);
      if (keys.KeyW || keys.ArrowUp) dir.y -= 1; if (keys.KeyS || keys.ArrowDown) dir.y += 1; if (keys.KeyA || keys.ArrowLeft) dir.x -= 1; if (keys.KeyD || keys.ArrowRight) dir.x += 1;
      if (stick) dir.set(stick.dx, stick.dy);
      if (dir.lengthSq() > 1) dir.normalize();
      if (dir.lengthSq() > 0.01) { player.faceDir.set(dir.x, dir.y).normalize(); if (dir.x) player.face = Math.sign(dir.x); }
      if (pressed.has('dash') && player.dashCd <= 0 && player.comboT > 0 && zVanish()) { /* teleported behind the foe */ }
      else if (pressed.has('dash') && player.dashCd <= 0) { player.actT = 0; player.combo = 0; player.dashT = 0.2; player.dashCd = 0.65; player.inv = Math.max(player.inv, 0.32); player.dashDir.copy(dir.lengthSq() ? dir : player.faceDir).normalize(); api.sound('swish'); }
      // momentum: the hero accelerates and slows over a fraction of a second instead of snapping to full speed
      const atkSlow = (player.actT > 0 ? 0.3 : 1) * (player.awakenT > 0 ? 1.3 : 1);
      // jump, dodge roll and a skid when a sprint stops suddenly
      if (pressed.has('jump') && player.air <= 0 && player.rollT <= 0) { player.vy = 7.2; player.air = 0.001; heroPlay('jump'); api.sound('swish'); }
      if (pressed.has('roll') && player.rollCd <= 0 && player.air <= 0) { player.rollT = 0.5; player.rollCd = 0.8; player.inv = Math.max(player.inv, 0.4); player.actT = 0; player.combo = 0; player.dashDir.copy(dir.lengthSq() ? dir : player.faceDir).normalize(); heroPlay('roll'); api.sound('swish'); }
      if (player.speedNow > 5.5) player.runT += dt; else if (dir.lengthSq() > 0.01) player.runT = 0;
      if (!dir.lengthSq() && player.runT > 0.5 && player.skidCd <= 0 && player.air <= 0 && player.actT <= 0 && player.rollT <= 0) { heroPlay('skid'); player.skidCd = 1; player.runT = 0; player.vel.addScaledVector(player.faceDir, 3); }
      if (player.dashT > 0) player.mvel.copy(player.dashDir).multiplyScalar(22);
      else if (player.rollT > 0) player.mvel.copy(player.dashDir).multiplyScalar(9);
      else {
        // real footing: the body has weight, so it gathers speed, brakes and turns with a limited push from the
        // ground (harder when reversing), climbs slower uphill, runs a little faster downhill, and slides less on grass
        let slopeK = 1; if (dir.lengthSq() > 0.01 && player.air <= 0) { const g = (height(player.pos.x + dir.x * 0.6, player.pos.z + dir.y * 0.6) - height(player.pos.x, player.pos.z)) / 0.6; slopeK = THREE.MathUtils.clamp(1 - g * 0.9, 0.55, 1.15); }
        tmp2.copy(dir).multiplyScalar(7 * atkSlow * slopeK);
        const brake = tmp2.x * player.mvel.x + tmp2.y * player.mvel.y < 0, A = (player.air > 0 ? 9 : dir.lengthSq() ? (brake ? 36 : 24) : 30) * dt;
        const dvx = tmp2.x - player.mvel.x, dvz = tmp2.y - player.mvel.y, dl = Math.hypot(dvx, dvz), k = dl > A ? A / dl : 1;
        player.mvel.x += dvx * k; player.mvel.y += dvz * k;
      }
      player.acc = player.acc || new THREE.Vector2(); player.acc.lerp(tmp2.set((player.mvel.x - (player.pmx || 0)) / dt, (player.mvel.y - (player.pmz || 0)) / dt), Math.min(1, dt * 10)); player.pmx = player.mvel.x; player.pmz = player.mvel.y;
      const ox = player.pos.x, oz = player.pos.z;
      let nx = player.pos.x + (player.mvel.x + player.vel.x) * dt, nz = player.pos.z + (player.mvel.y + player.vel.y) * dt;
      if (player.warpT > 0 && (player.rollT > 0 || player.dashT > 0 || player.hurt > 0 || !player.warpM || player.warpM.state === 'dead' || (player.warpD > 0 && Math.hypot(player.warpM.pos.x - player.pos.x, player.warpM.pos.z - player.pos.z) <= player.warpGap))) player.warpT = 0;   // a roll, a dash, a hit or reaching the foe ends the step-in
      if (player.warpT > 0) { const u = 1 - player.warpT / player.warpDur, v = player.warpD * 6 * u * (1 - u) / player.warpDur;   // smoothstep's speed curve: ease in, ease out
        nx += player.warpDir.x * v * dt; nz += player.warpDir.y * v * dt; player.warpT -= dt; }
      const ok = (x, z) => { if (!walkable(x, z)) return false; const w = walkInfo(x, z); return !(w.branch && w.dPath < 40 && w.s > maxProgress(w.branch)); };
      // crates and barrels are solid: walking into one slows you and shoves it along instead of passing through
      if (phys && phys.props.length && player.dashT <= 0) {
        const mvx = nx - ox, mvz = nz - oz, ml = Math.hypot(mvx, mvz);
        if (ml > 1e-4) for (const pr of phys.props) { const P = pr.mesh.position, ddx = P.x - nx, ddz = P.z - nz, dd = Math.hypot(ddx, ddz);
          if (dd < 0.85 && P.y < player.pos.y + player.air + 1.4 && (ddx * mvx + ddz * mvz) > 0) { phys.shove(pr, ddx / dd, ddz / dd, Math.min(ml / dt, 7)); nx = ox + mvx * 0.35; nz = oz + mvz * 0.35; break; } }
      }
      if (ok(nx, nz)) { player.pos.x = nx; player.pos.z = nz; } else if (ok(nx, player.pos.z)) player.pos.x = nx; else if (ok(player.pos.x, nz)) player.pos.z = nz;
      player.vel.multiplyScalar(Math.max(0, 1 - dt * 8));
      player.speedNow = Math.hypot(player.pos.x - ox, player.pos.z - oz) / dt;
      player.bob += (dir.lengthSq() ? dt * 11 : dt * 2);
      // the sword comes out for a fight (an attack, or a monster coming for you) and goes back a few seconds after it
      player.fightT = Math.max(0, (player.fightT || 0) - dt);
      if (pressed.has('atk') || pressed.has('heavy') || pressed.has('blast')) player.fightT = 4;
      for (const m of mobs) if ((m.state === 'chase' || m.state === 'windup' || m.state === 'charge') && Math.abs(m.pos.x - player.pos.x) < 12 && Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) < 12) { player.fightT = Math.max(player.fightT, 3); break; }
      if (pressed.has('atk')) playerAttack();
      if (pressed.has('heavy')) heavyAttack();
      if (pressed.has('blast')) kiBlast();
      if (pressed.has('potion')) usePotion();
      if (pressed.has('char')) charSheet();
      if (pressed.has('exit') || pressed.has('esc')) { pressed.clear(); api.exit(); return; }
      const near = nearestInteract();
      $('.w-prompt').textContent = near ? (near.kind === 'elder' ? `Press E to talk to ${near.e.r.elderName}` : 'Press E to open the chest') : '';
      $('.w-prompt').classList.toggle('show', !!near);
      if (pressed.has('use')) { if (near) { if (near.kind === 'elder') talk(near.e); else openChest(near.c); } else awakenOrBreak(); }
      // standing on a shrine heals
      for (const e of elders) if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 4 && player.hp < player.maxHp) player.hp = Math.min(player.maxHp, player.hp + player.maxHp * 0.12 * dt);
    } else if ((mode === 'modal' || mode === 'question') && pressed.has('esc')) { if (!player.dead) closeModal(); }
    else if (mode === 'dialog' && pressed.has('esc')) closeDialog();
    pressed.clear();
    player.atkCd -= dt; if (player.atkT >= 0) { player.atkT += dt / 0.42; if (player.atkT > 1) player.atkT = -1; }
    player.actT = Math.max(0, player.actT - dt); player.comboT -= dt; player.heavyCd -= dt; player.blastCd -= dt; player.hitsT -= dt;
    if (player.awakenT > 0 && (player.awakenT -= dt) <= 0) { player.awakenT = 0; banner('Awakening faded'); }
    if (mode === 'explore' && !player.awakenT) player.ki = Math.min(100, player.ki + dt * 1.5);
    for (let i = pending.length - 1; i >= 0; i--) { const pd = pending[i]; if ((pd.t -= dt) <= 0) { pending.splice(i, 1); if (!player.dead && mode === 'explore') pd.fn(); } }
    blasts.update(dt); if (phys) phys.step(dt, player.dead ? null : player.pos); if (vfx) vfx.update(dt);
    // Awakened: wisps of blue fire lift off his shoulders, arms and head (not a ring round his feet), and now and
    // then a spark of lightning crackles between two points on his body
    if (vfx && player.awakenT > 0 && !player.dead && (player.auraT = (player.auraT || 0) - dt) <= 0) { player.auraT = 0.09;
      const bn = heroes[player.formKey || 'sd'].bones || {}, pts = ['head', 'chest', 'upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R', 'spine'].map(n => bn[n]).filter(Boolean);
      if (pts.length) { const b = pts[(Math.random() * pts.length) | 0].getWorldPosition(v3); vfx.spawn('flame', b.set(b.x + (Math.random() - 0.5) * 0.2, b.y + 0.05, b.z + (Math.random() - 0.5) * 0.2), 0.55, heroColor(), 0.45, 1.6);
        if (Math.random() < 0.12 && pts.length > 1) { const p1 = pts[(Math.random() * pts.length) | 0].getWorldPosition(new THREE.Vector3()), p2 = pts[(Math.random() * pts.length) | 0].getWorldPosition(new THREE.Vector3()); if (p1.distanceTo(p2) > 0.25) elem.bolt(p1, p2, { life: 0.14, color: heroColor(), spread: 0.12 }); } } }
    if (mode !== 'explore') player.speedNow = 0; player.dashT -= dt; player.dashCd -= dt; player.rollT -= dt; player.rollCd -= dt; player.skidCd -= dt; player.inv -= dt;
    // hang time: a snappy rise, a float at the top of the jump, a quick drop
    if (player.air > 0) { player.air += player.vy * dt; player.vy -= (player.vy > 2.2 ? 24 : player.vy > -2.2 ? 9 : 30) * dt; if (player.air <= 0) { player.air = 0; player.vy = 0; } } player.lunge -= dt; player.hurt -= dt;
    { const jump = Math.hypot(player.pos.x - (player.lastX ?? player.pos.x), player.pos.z - (player.lastZ ?? player.pos.z)) > 2;   // a teleport or respawn starts from the ground, not from where it was
      if (jump) player.pos.y = height(player.pos.x, player.pos.z); player.lastX = player.pos.x; player.lastZ = player.pos.z;
      const gy = surfaceAt(player.pos.x, player.pos.z, player.pos.y);   // up a step at once, down off a ledge with gravity
      if (gy >= player.pos.y - 0.03 || !(player.pos.y > -1e6)) { player.pos.y = gy; player.fallV = 0; }
      else { player.fallV = (player.fallV || 0) + 22 * dt; player.pos.y = Math.max(gy, player.pos.y - player.fallV * dt); } }

    // region change
    const r = regionOf(player.pos.x, player.pos.z);
    setForm();
    if (r !== curRegion) { curRegion = r; if (r) { bannerRich(r.title, r.sub); const fx = FX_MODE[r.biome.fx]; ambient.material.uniforms.uMode.value = fx[0]; ambient.material.uniforms.uColor.value.set(fx[1]); ambient.material.uniforms.uGlow.value = fx[2] * (REAL ? 0.4 : 1); } else { banner('Village of Beginnings'); const fx = FX_MODE.fireflies; ambient.material.uniforms.uMode.value = fx[0]; ambient.material.uniforms.uColor.value.set(fx[1]); } }
    fogColor.lerp(tmp3.set(r ? fogOf(r.biome) : FOG0), Math.min(1, dt * 0.8)); scene.fog.color.copy(fogColor); if (!REAL) sky.material.uniforms.uHorizon.value.copy(fogColor);

    // monsters
    // monsters far from the hero (most of the map) wait where they are: thinking, path-finding and colliding for all of
    // them every step made the browser stop to clean up memory several times a second. Their respawn clocks still run.
    if (mode === 'explore') for (const m of mobs) {
      if (Math.abs(m.pos.x - player.pos.x) > 95 || Math.abs(m.pos.z - player.pos.z) > 95) { if (m.state === 'dead' && !m.guardian) m.respawn -= dt; continue; }
      mobUpdate(m, dt);
    }
  }
  const tmp3 = new THREE.Color();
  // ---------------- physics: Jolt for the hero's ragdoll and the crates and barrels by the houses ----------------
  let phys = null;
  if (REAL) setTimeout(() => {
    import('./physics.js').then(M => M.createPhysics(height)).then(P => {
      phys = P;
      const HALF = { house: [2.95, 2.2, 2.25], tower: [2.0, 4.5, 1.85], ruin_wall: [3.1, 1.5, 0.45], stairs: [2.1, 0.8, 1.6] };
      for (const a of ARCH) {
        const h = HALF[a.kind]; if (!h) continue; const c = Math.cos(a.yaw), sn = Math.sin(a.yaw), oz = a.kind === 'stairs' ? 1.4 : 0;
        P.staticBox(a.x + oz * sn, height(a.x, a.z) + h[1] - 0.3, a.z + oz * c, h[0], h[1], h[2], a.yaw);
      }
      const crateGeo = new THREE.BoxGeometry(0.84, 0.84, 0.84), barrelGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.0, 18);
      const crateMat = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xc8a27c, roughness: 1 }), 'wood', 1.1, 1.2), barrelMat = REALS.triplanarPBR(new THREE.MeshStandardMaterial({ color: 0x8a6a4c, roughness: 1 }), 'wood', 1.4, 1.2);
      const spots = [[3.7, 2.7], [-3.5, 2.9], [4.0, -1.0], [-4.0, -1.4], [3.7, 3.7]];
      for (const a of ARCH) {
        if (a.kind !== 'house') continue; const c = Math.cos(a.yaw), sn = Math.sin(a.yaw);
        spots.forEach(([ox, oz], i) => {
          const x = a.x + ox * c + oz * sn, z = a.z - ox * sn + oz * c; if (!mobWalkable(x, z)) return;
          const barrel = i % 2 === 1, mesh = new THREE.Mesh(barrel ? barrelGeo : crateGeo, barrel ? barrelMat : crateMat); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
          P.addProp(mesh, barrel ? 'barrel' : 'crate', x, z, a.yaw + i);
        });
      }
      console.info('[dojo] physics ready:', P.props.length, 'props');
    }).catch(e => console.warn('[dojo] physics unavailable', e));
  }, 1800);

  // ---------------- navigation: Recast builds a navigation mesh around every solid, Detour finds monster paths ----------------
  let nav = null; const steerOut = new THREE.Vector2(), navA = { x: 0, y: 0, z: 0 }, navB = { x: 0, y: 0, z: 0 };
  setTimeout(() => {
    if (!running && !root.isConnected) return;
    const xsN = L.regions.map(r => r.center.x), area = { x0: Math.min(-60, ...xsN) - 40, x1: Math.max(60, ...xsN) + 40, z0: -90, z1: 90 };
    const zone = (x, z) => { const w = walkInfo(x, z); return (w.dPath < 7.5 || w.dReg < 0) && w.dLake > 0.6; };
    const solidAt = (x, z) => { for (const o of stairSolids) if ((x - o[0]) ** 2 + (z - o[1]) ** 2 < (o[2] + 0.2) ** 2) return true; for (const o of solids) if ((x - o[0]) ** 2 + (z - o[1]) ** 2 < (o[2] + 0.2) ** 2) return true; return inBox(x, z, 0.5) || blockedAt(x, z, 0.2); };
    import('./nav.js').then(N => N.buildNav(area, zone, solidAt, height)).then(n => { nav = n; if (n) console.info('[dojo] navigation mesh ready:', n.tris, 'triangles'); }).catch(e => console.warn('[dojo] navigation unavailable', e));
  }, 1200);
  // head for (tx, tz) along a Detour path when the navigation mesh is ready, else straight; result in steerOut
  function steer(m, tx, tz, speed, dt) {
    // a route is worth finding only for a monster closing in on the hero; one wandering near its home walks straight
    if (nav && m.state === 'chase') {
      m.pathT = (m.pathT || 0) - dt; m.pathGoal = m.pathGoal || new THREE.Vector2(1e9, 0);
      if (m.pathT <= 0 || Math.hypot(tx - m.pathGoal.x, tz - m.pathGoal.y) > 1.5) {
        m.pathT = 0.5 + Math.random() * 0.3; m.pathGoal.set(tx, tz);
        navA.x = m.pos.x; navA.y = m.pos.y; navA.z = m.pos.z; navB.x = tx; navB.y = height(tx, tz); navB.z = tz;
        m.path = nav.path(navA, navB); m.pathI = 1;
      }
      const P = m.path; while (P && m.pathI < P.length - 1 && Math.hypot(P[m.pathI].x - m.pos.x, P[m.pathI].z - m.pos.z) < 0.7) m.pathI++;
      if (P && P.length > 1 && m.pathI < P.length) { tx = P[m.pathI].x; tz = P[m.pathI].z; }
    }
    const ddx = tx - m.pos.x, ddz = tz - m.pos.z, dd = Math.hypot(ddx, ddz);
    return dd > 0.3 ? steerOut.set(ddx / dd * speed, ddz / dd * speed) : steerOut.set(0, 0);
  }
  function mobUpdate(m, dt) {
    if (m.state === 'hidden') return;
    if (m.state === 'dead') { if (!m.guardian && (m.respawn -= dt) <= 0) { m.state = 'idle'; m.hp = m.maxHp; m.pos.set(m.home.x, 0, m.home.y); if (m.cre) m.cre.revive(); if (m.sprite) m.sprite.mesh.visible = true; } return; }
    const dx = player.pos.x - m.pos.x, dz = player.pos.z - m.pos.z, d = Math.hypot(dx, dz), homeD = Math.hypot(m.pos.x - m.home.x, m.pos.z - m.home.y);
    const spd = m.guardian ? 4.2 : 3.6, aggro = m.guardian ? 16 : 10, reach = m.guardian ? 3.2 : 2.0;
    m.t -= dt; m.flash = Math.max(0, m.flash - dt * 5);
    let mx = 0, mz = 0;
    if (m.shield && m.bubble) { m.bubble.visible = true; m.bubble.position.set(m.pos.x, m.pos.y + 2.4, m.pos.z); m.bubble.scale.setScalar(1 + Math.sin(time * 6) * 0.03); } else if (m.bubble) m.bubble.visible = false;
    switch (m.state) {
      case 'idle':
        if (d < aggro && !player.dead && homeD < 26 && (m.guardian || !shrineAt(player.pos.x, player.pos.z))) { m.state = 'chase'; break; }
        if (m.t <= 0) { m.t = 2 + Math.random() * 3; m.target.set(m.home.x + (Math.random() - 0.5) * 12, m.home.y + (Math.random() - 0.5) * 12); if (!m.guardian && shrineAt(m.target.x, m.target.y, 1)) m.target.copy(m.home); }
        if (Math.hypot(m.target.x - m.pos.x, m.target.y - m.pos.z) > 0.5) { steer(m, m.target.x, m.target.y, 1.6, dt); mx = steerOut.x; mz = steerOut.y; }
        break;
      case 'chase':
        if (d > aggro * 1.6 || homeD > 30 || player.dead || (!m.guardian && shrineAt(player.pos.x, player.pos.z))) { m.state = 'idle'; m.target.copy(m.home); m.t = 2.5; break; }
        if (d < reach + 0.4) { if (m.guardian) { const mm = m; elem.charge(() => v3.copy(mm.pos).setY(mm.pos.y + 2.4), { dur: 1.0, color: 0xff5a3a, radius: 3.2 }); }   // a guardian draws its power in before it slams
          m.state = 'windup'; m.t = m.guardian ? 1.0 : 0.75; m.atkCount++; m.charge = m.guardian && m.atkCount % 3 === 0 ? new THREE.Vector2(dx, dz).normalize() : null; m.telegraph.visible = true; break; }
        steer(m, player.pos.x, player.pos.z, spd, dt); mx = steerOut.x; mz = steerOut.y; break;
      case 'windup': {
        const k = 1 - Math.max(0, m.t) / (m.guardian ? 1.0 : 0.75);
        m.telegraph.position.set(m.pos.x, m.pos.y + 0.12, m.pos.z); m.telegraph.scale.setScalar(0.3 + k * 0.7); m.telegraph.material.opacity = 0.3 + k * 0.5;
        if (m.t <= 0) {
          m.telegraph.visible = false;
          if (m.charge) { m.state = 'charge'; m.t = 0.45; }
          else { m.state = 'recover'; m.t = m.guardian ? 0.9 : 0.7; shake = Math.max(shake, m.guardian ? 0.3 : 0.12); bursts.fire(m.pos.clone().setY(m.pos.y + 0.3), 0xff6a3a, m.guardian ? 1.4 : 0.6);
            impact.shock(m.pos, { size: m.guardian ? 6.5 : 3, life: m.guardian ? 0.55 : 0.4, lens: m.guardian ? 1 : 0.35, light: m.guardian ? 14 : 0, lightColor: 0xff7a40 }); if (snowy(m.pos.x, m.pos.z)) elem.frostSpread(m.pos, m.guardian ? 8 : 4.5); else if (m.guardian) impact.burn(m.pos, 3.4); if (d < (m.guardian ? 3.8 : 2.3)) hurtPlayer(m.atk * (0.85 + Math.random() * 0.3), m.pos); }
        }
        break; }
      case 'charge':
        mx = m.charge.x * 20; mz = m.charge.y * 20; if (d < 2.2) { hurtPlayer(m.atk * 1.3, m.pos); }
        if (m.t <= 0) { m.state = 'recover'; m.t = 1.0; } break;
      case 'stagger': if (m.t <= 0) m.state = 'chase'; break;
      case 'recover': if (m.t <= 0) m.state = 'chase'; break;
    }
    if (m.shield && m.state === 'chase' && d < 6) { mx *= 0.3; mz *= 0.3; }
    // monsters have weight too: they speed up, slow down and turn with a limited push, heavier guardians most of all
    if (!m.vel) m.vel = new THREE.Vector2();
    { const A = (m.state === 'charge' ? 60 : m.guardian ? 11 : 18) * dt, dvx = mx - m.vel.x, dvz = mz - m.vel.y, dl = Math.hypot(dvx, dvz), k = dl > A ? A / dl : 1; m.vel.x += dvx * k; m.vel.y += dvz * k; mx = m.vel.x; mz = m.vel.y; }
    let nx = m.pos.x + (mx + m.kb.x) * dt, nz = m.pos.z + (mz + m.kb.y) * dt;
    if (!m.guardian && shrineAt(nx, nz) && !shrineAt(m.pos.x, m.pos.z)) { nx = m.pos.x; nz = m.pos.z; }   // the sanctuary's edge stops it
    if (mobWalkable(nx, nz)) { m.pos.x = nx; m.pos.z = nz; } else if (mobWalkable(nx, m.pos.z)) m.pos.x = nx; else if (mobWalkable(m.pos.x, nz)) m.pos.z = nz;   // slide along walls
    // knocked back hard, the monster's feet skid and kick up dust behind them
    if (vfx && m.kb.lengthSq() > 16 && (m.skidT = (m.skidT || 0) - dt) <= 0) { m.skidT = 0.05; vfx.spawn('smoke', v3.set(m.pos.x, m.pos.y + 0.05, m.pos.z), (m.guardian ? 0.9 : 0.55) * (m.radius || 0.7) / 0.7, 0xa8906c, 0.8, 0.35); }
    m.kb.multiplyScalar(Math.max(0, 1 - dt * 7));
    if (d < 40) {
      const rr = m.radius || 1;
      for (const o of mobs) { if (o === m || o.state === 'dead' || o.state === 'hidden') continue; const ox = m.pos.x - o.pos.x, oz = m.pos.z - o.pos.z, od = Math.hypot(ox, oz), need = rr + (o.radius || 1);
        if (od < need && od > 1e-4) { const push = (need - od) * 0.5, px = m.pos.x + ox / od * push, pz = m.pos.z + oz / od * push; if (mobWalkable(px, pz)) { m.pos.x = px; m.pos.z = pz; } } }
      // hero and monster are two solid capsules: measured after this frame's moves, any overlap is split between them by
      // weight (a guardian barely gives way), and whichever side is against a wall takes none, so the other one does
      { const ex = player.pos.x - m.pos.x, ez = player.pos.z - m.pos.z, e = Math.hypot(ex, ez), need = rr + 0.45;
        if (e < need && !player.dead) {
          const ux = e > 1e-4 ? ex / e : player.faceDir.x, uz = e > 1e-4 ? ez / e : player.faceDir.y, over = need - e;
          let share = m.guardian ? 0.15 : 0.5;   // the monster's part of the push
          const mx2 = m.pos.x - ux * over * share, mz2 = m.pos.z - uz * over * share;
          if (share > 0 && mobWalkable(mx2, mz2)) { m.pos.x = mx2; m.pos.z = mz2; } else share = 0;
          const px2 = player.pos.x + ux * over * (1 - share), pz2 = player.pos.z + uz * over * (1 - share);
          if (walkable(px2, pz2)) { player.pos.x = px2; player.pos.z = pz2; }
          else if (share === 0 && mobWalkable(m.pos.x - ux * over, m.pos.z - uz * over)) { m.pos.x -= ux * over; m.pos.z -= uz * over; }
        } }
    }
    keepOffShrine(m);
    m.mvx = mx; m.mvz = mz;
    if (mx) m.face = Math.sign(mx);
    m.pos.y = height(m.pos.x, m.pos.z);
  }

  // ---------------- render ----------------
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), hpos = new THREE.Vector3();
  const footGround = (x, z) => surfaceAt(x, z, player.pos.y);   // each foot finds its own stair tread
  function render(dt) {
    // the 3D hero: procedural walk, run, dodge, slash, hurt and fall, with feet kept on the ground
    hpos.copy(player.pos); hpos.y += player.air;
    let look = null, lookD = 12; for (const m of mobs) { if (m.state === 'hidden' || m.state === 'dead') continue; const d = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z); if (d < lookD) { lookD = d; look = m.pos; } }
    const hs = { armed: (player.fightT || 0) > 0, accX: player.acc ? player.acc.x : 0, accZ: player.acc ? player.acc.y : 0, look, air: player.air, pos: hpos, faceX: player.faceDir.x, faceZ: player.faceDir.y, speed: player.dashT > 0 ? 9 : player.speedNow, dash: player.dashT, atk: heroes.sd.play ? -1 : player.atkT, awaken: player.awakenT > 0 ? 1 : 0, hurt: player.hurt, dead: player.dead, blink: player.inv > 0 && player.hurt > -0.4 && Math.floor(time * 20) % 2 === 0, ground: footGround };
    heroes[player.formKey || 'sd'].update(dt, hs);
    for (const m of mobs) {
      if (m.contact) { const on = !!m.sprite && m.state !== 'hidden' && m.state !== 'dead' && Math.abs(m.pos.x - player.pos.x) < 130; m.contact.visible = on; if (on) m.contact.position.set(m.pos.x, height(m.pos.x, m.pos.z) + 0.05, m.pos.z + 0.15); }
      if (m.cre) {
        const C = m.cre;
        if (m.state === 'dead') { if (m.fadeT > 0) { m.fadeT -= dt; C.update(dt, 0); if (m.fadeT <= 0) C.root.visible = false; } continue; }
        const md = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z);
        if (m.state === 'hidden' || md > (m.guardian ? 120 : 90)) { m.prevState = m.state; C.root.visible = false; continue; }
        C.root.visible = true; if (C.setShadow) C.setShadow(md < 45 || m.guardian); C.root.position.copy(m.pos);
        // face where it walks, or the hero once it is fighting
        const fighting = m.state !== 'idle', fx = fighting ? player.pos.x - m.pos.x : m.mvx || 0, fz = fighting ? player.pos.z - m.pos.z : m.mvz || 0;
        if (m.state !== 'charge' && Math.hypot(fx, fz) > 0.05) { let want = Math.atan2(fx, fz), dy = want - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); m.yaw += dy * Math.min(1, dt * (fighting ? 8 : 4)); }
        C.root.rotation.order = 'YXZ'; C.root.rotation.y = m.yaw;
        // surface normal: four-legged and crawling creatures lie along the slope under them; upright ones lean only a little
        { const sy = Math.sin(m.yaw), cy = Math.cos(m.yaw), r = 0.6, hf = height(m.pos.x + sy * r, m.pos.z + cy * r) - height(m.pos.x - sy * r, m.pos.z - cy * r), hs = height(m.pos.x + cy * r, m.pos.z - sy * r) - height(m.pos.x - cy * r, m.pos.z + sy * r);
          const kk = /wolf|chimera|serpent|swarm/.test(m.ckind || '') ? 0.9 : 0.25; m.slopeF = (m.slopeF || 0) + (THREE.MathUtils.clamp(-Math.atan2(hf, 2 * r) * kk, -0.32, 0.32) - (m.slopeF || 0)) * Math.min(1, dt * 8);
          m.slopeS = (m.slopeS || 0) + (THREE.MathUtils.clamp(Math.atan2(hs, 2 * r) * kk, -0.32, 0.32) - (m.slopeS || 0)) * Math.min(1, dt * 8); }
        // lean into acceleration and bank through turns, like a heavy body would
        if (m.vel && dt > 0) { const ax = (m.vel.x - (m.pvx || 0)) / dt, az = (m.vel.y - (m.pvz || 0)) / dt; m.pvx = m.vel.x; m.pvz = m.vel.y;
          const sy = Math.sin(m.yaw), cy = Math.cos(m.yaw), aF = ax * sy + az * cy, aL = ax * cy - az * sy, kk = m.guardian ? 0.004 : 0.007;
          m.leanF = (m.leanF || 0) + (THREE.MathUtils.clamp(aF * kk, -0.15, 0.15) - (m.leanF || 0)) * Math.min(1, dt * 6); m.leanL = (m.leanL || 0) + (THREE.MathUtils.clamp(-aL * kk, -0.15, 0.15) - (m.leanL || 0)) * Math.min(1, dt * 6);
          C.root.rotation.x = m.leanF + (m.slopeF || 0); C.root.rotation.z = m.leanL + (m.slopeS || 0); }
        if (m.state === 'windup' && m.prevState !== 'windup') C.attack(0.47 / (m.guardian ? 1.0 : 0.75));
        if (m.state === 'charge' && m.prevState !== 'charge') C.act('walk', 3);
        if (m.flash > 0.85 && !m.flashSeen) { C.hit(); m.flashSeen = true; } if (m.flash < 0.5) m.flashSeen = false;
        m.prevState = m.state;
        // past 40 m a monster's animation steps at half rate (every other frame, twice the time): it is a few pixels tall there
        if (md > 40) { m.animAcc = (m.animAcc || 0) + dt; if ((m.animTick = (m.animTick || 0) + 1) % 2 === 0) { C.update(m.animAcc, Math.hypot(m.mvx || 0, m.mvz || 0)); m.animAcc = 0; } }
        else { C.update(dt + (m.animAcc || 0), Math.hypot(m.mvx || 0, m.mvz || 0)); m.animAcc = 0; }
        const wind = m.state === 'windup' ? 1 - Math.max(0, m.t) : 0;
        if (m.flash > 0.05) C.setFlash(m.flash * 0.5);   // the hit flash: a warm pulse on the body, not a white-out else C.setFlash(m.state === 'windup' ? wind * 0.5 : m.state === 'charge' ? 0.6 : 0, 1, 0.15, 0.1);
        continue;
      }
      if (!m.sprite || m.state === 'hidden' || m.state === 'dead') continue;
      const s = m.sprite, wob = Math.sin(time * 4 + m.home.x) * 0.04, wind = m.state === 'windup' ? 1 - Math.max(0, m.t) : 0;
      s.mesh.position.copy(m.pos); s.mesh.scale.set(s.baseW * -m.face * (1 + wind * 0.12), s.baseH * (1 + wob - wind * 0.1), 1);
      s.mesh.rotation.z = m.state === 'charge' ? 0.25 * m.face : 0;
      if (m.flash > 0.05) { s.flashCol.value.setRGB(1, 0.92, 0.8); s.flash.value = m.flash * 0.7; } else { s.flashCol.value.setRGB(1, 0.15, 0.1); s.flash.value = m.state === 'windup' ? wind * 0.9 : m.state === 'charge' ? 0.9 : 0; }
      s.tint.value.setRGB(1, 1, 1);
    }
    // camera follows with damping and shake
    // lock-on framing: with a foe close by, the camera eases toward the space between you and it
    let lockM = null, lockD = 9; if (mode === 'explore') for (const m of mobs) { if (m.state === 'dead' || m.state === 'hidden' || m.state === 'idle') continue; const d = Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z); if (d < lockD) { lockD = d; lockM = m; } }
    tmpLook.set(0, 1.45, 0); if (lockM) tmpLook.add(v3.set((lockM.pos.x - player.pos.x) * 0.3, 0, (lockM.pos.z - player.pos.z) * 0.3));
    camLook.lerp(v3.copy(player.pos).add(tmpLook), Math.min(1, dt * 6));
    camPos.copy(camLook).add(tmpOff.set(0, 0.45 + camZoom * 3.8, 5.0 + camZoom * 5.4));
    camera.position.copy(camPos); camera.lookAt(camLook);
    // shake: smooth noise on position and roll (impact.js), strongest right after the blow; it trembles on through a hit-stop
    impact.shakeCamera(camera, shake, dt); shake = Math.max(0, shake - dt * 1.8);
    { const f = 40 - punch * 2.2; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); } punch = Math.max(0, punch - dt * 5); }   // an impact pulls the frame in a touch
    if (qaCam && player.faceDir) {   // QA capture framing (scripts/qa-capture.mjs): a fixed shot relative to where the hero faces
      const fx = player.faceDir.x, fz = player.faceDir.y, sx = -fz, sz = fx;
      camera.position.set(player.pos.x + fx * qaCam.dist + sx * qaCam.side, player.pos.y + qaCam.h, player.pos.z + fz * qaCam.dist + sz * qaCam.side);
      camera.lookAt(player.pos.x, player.pos.y + qaCam.look, player.pos.z);
    }
    camera.updateMatrixWorld();
    updateGuide(dt);
    if (csm && csmOn) csm.update(); if ((csmScanT -= dt) <= 0) { csmScanT = 1; csmScan(); } grade.uniforms.uTime.value = time % 10;
    OCCLUDE.uPlayerView.value.copy(player.pos).setY(player.pos.y + 1.3).applyMatrix4(camera.matrixWorldInverse);
    sky.position.copy(camera.position); mountains.position.set(camera.position.x, 0, camera.position.z); sky.material.uniforms.uTime.value = time;
    dof.uniforms.uFocus.value = camera.position.distanceTo(camLook); { const pr = renderer.getPixelRatio(); dof.uniforms.uTexel.value.set(1 / Math.max(1, canvas.clientWidth * pr), 1 / Math.max(1, canvas.clientHeight * pr)); dof.uniforms.uMax.value = (REAL ? 3 : 5) * pr * canvas.clientHeight / 800; }
    grade.uniforms.uAwaken.value += ((player.awakenT > 0 ? 1 : 0) - grade.uniforms.uAwaken.value) * Math.min(1, dt * 4);
    sun.position.copy(player.pos).addScaledVector(SUN_DIR, 60); sun.target.position.copy(player.pos);
    WIND.uTime.value = time; const gu = grass.material.uniforms; gu.uTime.value = time; gu.uCenter.value.set(camLook.x, camLook.z - 4); gu.uPush.value.copy(player.pos);
    gu.fogColor.value.copy(scene.fog.color); gu.fogDensity.value = scene.fog.density;
    // god rays: project the sun to the screen and fade the effect when it is off screen or behind the camera
    v3.copy(camera.position).addScaledVector(SUN_DIR, 500).project(camera);
    const onScreen = v3.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(v3.x), Math.abs(v3.y) * 0.8) * 0.55) : 0;
    godrays.uniforms.uSun.value.set((v3.x + 1) / 2, (v3.y + 1) / 2); godrays.uniforms.uStrength.value = godrays.enabled ? onScreen * 1.1 : 0;
    slashes.update(dt); impact.update(dt); elem.update(dt, renderer.getPixelRatio() * (canvas.clientHeight / 500), canvas.clientWidth, canvas.clientHeight);
    { const cb = $('.w-combo'); const on = player.hits >= 2 && player.hitsT > 0; cb.classList.toggle('show', on); if (on && cb.firstChild.textContent !== String(player.hits)) { cb.firstChild.textContent = player.hits; cb.classList.remove('pop'); void cb.offsetWidth; cb.classList.add('pop'); } }
    ambient.material.uniforms.uTime.value = time; ambient.material.uniforms.uCenter.value.copy(player.pos); dof.uniforms.uTime.value = time;
    if (fireLights.length) {   // firelight: the two lights sit in the braziers nearest the hero and flicker
      const near = BRAZIERS.map(b => [b, (b.x - player.pos.x) ** 2 + (b.z - player.pos.z) ** 2]).sort((a, b) => a[1] - b[1]);
      fireLights.forEach((l, i) => { const b = near[i] && near[i][0]; if (!b || near[i][1] >= 900) { l.intensity = 0; return; } l.position.set(b.x, b.y + 1.35, b.z);   // a far light is dimmed, never hidden (see fixedLights)
        l.intensity = 7 * (0.82 + 0.1 * Math.sin(time * 17 + i * 3) + 0.08 * Math.sin(time * 7.3 + i)); });
    }
    {   // the shared shrine lights sit at the two nearest spirits, and the chest light over the nearest closed chest
      let a = null, b = null, da = 3600, db = 3600;
      for (const e of elders) { if (!e.spirit.lightAt) continue; const d = (e.pos.x - player.pos.x) ** 2 + (e.pos.z - player.pos.z) ** 2; if (d < da) { b = a; db = da; a = e; da = d; } else if (d < db) { b = e; db = d; } }
      [a, b].forEach((e, i) => { const l = spiritLights[i]; if (!e) { l.intensity = 0; return; } l.color.copy(e.spirit.lightCol); l.position.copy(e.spirit.lightAt); e.spirit.group.localToWorld(l.position); l.intensity = 6; });
      let c = null, dc = 1600; for (const ch of chests) { if (ch.open) continue; const d = (ch.g.position.x - player.pos.x) ** 2 + (ch.g.position.z - player.pos.z) ** 2; if (d < dc) { c = ch; dc = d; } }
      if (c) { chestLight.position.copy(c.g.position); chestLight.position.y += 1.6; chestLight.intensity = 5; } else chestLight.intensity = 0;
    }
    if (motes) { motes.material.uniforms.uTime.value = time; motes.material.uniforms.uCenter.value.copy(player.pos); motes.material.uniforms.uPix.value = renderer.getPixelRatio() * (canvas.clientHeight / 500); }
    const pix = renderer.getPixelRatio() * (canvas.clientHeight / 500); ambient.material.uniforms.uPix.value = pix; bursts.update(dt, pix);
    patches.forEach(p => p.mesh.visible = Math.abs(p.c.x - player.pos.x) < 150);
    propGroups.forEach(g => g.visible = Math.abs(g.userData.cx - player.pos.x) < 130);
    if ((streamT += dt) > 0.5) { streamT = 0; streamActors(); }
    if ((lmT += dt) > 0.5) { lmT = 0;   // the near gateways (see instanced): pack the copies within 170 m to the front and draw only those
      for (const { im, list } of lmNear) { let c = 0; for (const t of list) if ((t.x - player.pos.x) ** 2 + (t.z - player.pos.z) ** 2 < 170 * 170) im.setMatrixAt(c++, t.m);
        im.count = c; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
        const ol = im.userData.outline; if (ol) { ol.count = c; ol.boundingSphere = im.boundingSphere; } } }
    // the lake's mirror redraws the world from below the water: only worth it while the lake is close enough to see
    mirror.visible = mirror.userData.on !== false && mirrorNear();
    // shadow maps are drawn once a frame, by the first pass that needs them; the mirror and the normals pass for the
    // ambient occlusion reuse them instead of redrawing every cascade again
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
    composer.render();
  }
  const tmpLook = new THREE.Vector3(), tmpOff = new THREE.Vector3(); let csmScanT = 0, streamT = 0;

  // ---------------- loop with auto quality ----------------
  let slow = 0, quality = LOWSPEC ? 0 : 2, hudT = 0, fAvg = 0.016, resT = 0, resScale = 1;
  function applyQuality() { setCSM(quality > 0); REALS.setTextureRes(quality === 0); smaa.enabled = quality > 0; renderer.setPixelRatio(quality === 2 ? pixBase : quality === 1 ? Math.min(pixBase, 1) : 0.7); bloom.enabled = quality > 0; mirror.userData.on = quality > 0; mirror.visible = quality > 0 && mirrorNear(); gtao.enabled = quality > 0; dof.enabled = quality > 0; godrays.enabled = quality > 0; grass.geometry.instanceCount = quality === 2 ? 26000 : quality === 1 ? 14000 : 6000; sun.shadow.mapSize.set(quality ? 2048 : 1024, quality ? 2048 : 1024); if (csm) csm.updateFrustums(); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } resize(); }
  // the composer keeps a pixel ratio of its own: it must follow the renderer's, or the scene is always drawn at the starting
  // size (1.5x) whatever the auto quality and the adaptive resolution choose
  function resize() { const w = root.clientWidth, h = root.clientHeight; if (!w || !h) return; camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); bloom.resolution.set(w / 2, h / 2); if (csm) csm.updateFrustums(); }
  const ro = new ResizeObserver(resize); ro.observe(root); if (quality < 2) applyQuality();
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dtReal = Math.min(0.1, (now - (lastT || now)) / 1000); lastT = now;
    // adaptive resolution: at the top quality the render scale eases between 70% and 100% to hold a smooth frame rate
    if (quality === 2 && !window.NJ3D_NOAUTO) { fAvg = fAvg * 0.95 + dtReal * 0.05; resHold -= dtReal; if ((resT += dtReal) > 2.5) { resT = 0; const want = fAvg > 0.024 ? Math.max(0.6, resScale - 0.15) : fAvg < 0.0175 && resHold <= 0 ? Math.min(1, resScale + 0.1) : resScale;   // each change re-sizes every buffer (a hitch), so it changes seldom: down when slow, up only after 12 s settled
      if (want < resScale) resHold = 12;
      if (want !== resScale) { resScale = want; renderer.setPixelRatio(pixBase * resScale); resize(); } } }
    if (dtReal > 0.04 && !window.NJ3D_NOAUTO) { slow = slow * 0.97 + 0.03; if (slow > 0.55 && quality > 0) { quality--; slow = 0; applyQuality(); } } else slow *= 0.97;
    if (document.body.classList.contains('learn-open')) { lastT = now; return; }
    if (window.NJ3D_FREEZE) { render(0); return; }   // QA captures (scripts, previews): hold the moment still while it is photographed
    if (hitStop > 0) { hitStop -= dtReal; render(0); return; }
    const tsc = slowT > 0 ? slowK : 1; if (slowT > 0) slowT -= dtReal;
    acc += dtReal * tsc; let n = 0;
    // the game steps at a fixed 60 a second; each drawn frame shows the hero and the monsters between their last two
    // steps, so on a 90 or 120 Hz screen (or a frame that falls between steps) they glide instead of hopping
    const pt0 = performance.now();
    while (acc >= STEP && n < 8) { lerpSave(); update(STEP); acc -= STEP; n++; }
    const pt1 = performance.now();
    if (n === 8) acc = 0;
    lerpApply(acc / STEP);
    cullInstances(dtReal);
    if (bannerT > 0 && (bannerT -= dtReal) <= 0) $('.w-banner').classList.remove('show', 'big');
    if ((saveT += dtReal) > 3) { saveT = 0; api.savePos(player.pos.x, player.pos.z, player.hp); }
    if ((hudT += dtReal) > 0.2) { hudT = 0; hudUpdate(); drawMap(); }
    uploadOne(renderer);   // the 2K swap sends one big texture to the GPU per frame, not thirty in one (a stall)
    render(dtReal * tsc); lerpRestore();
    const pt2 = performance.now(); perf.upd = perf.upd * 0.95 + (pt1 - pt0) * 0.05; perf.ren = perf.ren * 0.95 + (pt2 - pt1) * 0.05; perf.steps = n; perf.dt = perf.dt * 0.95 + dtReal * 50;
  }
  const perf = { upd: 0, ren: 0, steps: 0, dt: 0 }; let resHold = 0;
  const lerpP = new THREE.Vector3(), lerpNow = new THREE.Vector3(); let lerpOn = false;
  function lerpSave() { lerpP.copy(player.pos); for (const m of mobs) { if (!m._lp) m._lp = new THREE.Vector3(); m._lp.copy(m.pos); } }
  function lerpApply(a) {
    lerpOn = a > 0.001 && a < 0.999; if (!lerpOn) return;
    lerpNow.copy(player.pos); if (lerpP.distanceToSquared(player.pos) < 4) player.pos.lerpVectors(lerpP, lerpNow, a);
    for (const m of mobs) if (m._lp) { if (!m._ln) m._ln = new THREE.Vector3(); m._ln.copy(m.pos); if (m._lp.distanceToSquared(m.pos) < 4) m.pos.lerpVectors(m._lp, m._ln, a); }
  }
  function lerpRestore() { if (!lerpOn) return; lerpOn = false; player.pos.copy(lerpNow); for (const m of mobs) if (m._ln) m.pos.copy(m._ln); }

  // ---------- distance culling of the scattered trees, rocks and props ----------
  // they are instanced across the whole map, and drawing every one each frame (and again for each shadow cascade) came
  // to millions of triangles. Every few tenths of a second each instanced set keeps only the copies near the hero; the
  // dusty haze hides what lies past them. A set's outline shares its instance buffer, so the two move together.
  const CULL = [], culled = new Set(); let scanT = 99;
  function cullScan() {   // models load in the background, so new sets are picked up as they arrive
    const byBuf = new Map();
    scene.traverse(o => { if (o.isInstancedMesh && o.count >= 8 && !culled.has(o.instanceMatrix)) { const k = o.instanceMatrix; if (!byBuf.has(k)) byBuf.set(k, []); byBuf.get(k).push(o); } });
    for (const [buf, list] of byBuf) {
      culled.add(buf); const n = list[0].count, src = buf.array.slice(0, n * 16), col = list[0].instanceColor ? list[0].instanceColor.array.slice(0, n * 3) : null;
      const P = new Float32Array(n * 2); for (let i = 0; i < n; i++) { P[i * 2] = src[i * 16 + 12]; P[i * 2 + 1] = src[i * 16 + 14]; }
      list.forEach(o => { if (!o.boundingSphere) o.computeBoundingSphere(); });
      // shadows: every cascade would draw every kept copy again, so a set's shadow comes from a twin that holds only the
      // copies close to the hero and is seen by the shadow cameras alone (layer 1); far copies are drawn without one
      const shadows = [];
      for (const o of list) if (o.castShadow && o.parent) { const t = new THREE.InstancedMesh(o.geometry, o.material, n); t.layers.set(1); t.castShadow = true; t.receiveShadow = false;
        if (o.customDepthMaterial) t.customDepthMaterial = o.customDepthMaterial; t.position.copy(o.position); t.quaternion.copy(o.quaternion); t.scale.copy(o.scale); t.frustumCulled = false; t.count = 0; o.parent.add(t); o.castShadow = false; shadows.push(t); }
      CULL.push({ list, buf, n, src, col, P, shadows });
    }
    return byBuf.size;
  }
  let cullT = 1, cullX = 1e9, cullZ = 1e9;
  function cullInstances(dt, force) {
    if ((scanT += dt) > 3) { scanT = 0; if (cullScan()) force = true; }
    if (!CULL.length) return; cullT += dt;
    const px = player.pos.x, pz = player.pos.z; if (!force && (cullT < 0.35 || Math.hypot(px - cullX, pz - cullZ) < 3)) return;
    cullT = 0; cullX = px; cullZ = pz; const R = quality === 0 ? 120 : quality === 1 ? 150 : 185, R2 = R * R;
    for (const c of CULL) {
      const a = c.buf.array, ca = c.col && c.list[0].instanceColor ? c.list[0].instanceColor.array : null; let k = 0;
      for (let i = 0; i < c.n; i++) { const dx = c.P[i * 2] - px, dz = c.P[i * 2 + 1] - pz; if (dx * dx + dz * dz > R2) continue;
        for (let q = 0, i16 = i * 16, k16 = k * 16; q < 16; q++) a[k16 + q] = c.src[i16 + q]; if (ca) { ca[k * 3] = c.col[i * 3]; ca[k * 3 + 1] = c.col[i * 3 + 1]; ca[k * 3 + 2] = c.col[i * 3 + 2]; }
        k++; }
      c.buf.needsUpdate = true; if (ca) c.list[0].instanceColor.needsUpdate = true;
      for (const o of c.list) o.count = k;
      if (c.shadows.length) { const SR2 = (quality === 2 ? 75 : 55) ** 2; let j = 0; const sa = c.shadows[0].instanceMatrix.array;
        for (let i = 0; i < c.n; i++) { const dx = c.P[i * 2] - px, dz = c.P[i * 2 + 1] - pz; if (dx * dx + dz * dz > SR2) continue; for (let q = 0, i16 = i * 16, j16 = j * 16; q < 16; q++) sa[j16 + q] = c.src[i16 + q]; j++; }
        c.shadows.forEach((t, q) => { if (q) { const ta = t.instanceMatrix.array; for (let z = 0; z < j * 16; z++) ta[z] = sa[z]; } t.count = j; t.instanceMatrix.needsUpdate = true; }); }
    }
  }
  cullInstances(0, true);
  mark('ready');
  return {
    start() { if (running) return; running = true; lastT = 0; resize(); hudUpdate(); raf = requestAnimationFrame(frame); canvas.focus && canvas.focus(); },
    stop() { running = false; cancelAnimationFrame(raf); raf = 0; api.savePos(player.pos.x, player.pos.z, player.hp); },
    get running() { return running; },
    // Called by the page when the lesson player closes. first = the lesson was cleared for the first time.
    lessonClosed(tk, id, first, item) {
      const fresh = api.regions(); L.regions.forEach(r => { const f = fresh.find(x => x.tk === r.tk && x.w === r.w); if (f) { r.lessons = f.lessons; r.beaten = f.beaten; } });
      if (mode === 'lesson') mode = 'explore';
      const pl = pendingLesson; pendingLesson = null;
      refreshStats();
      if (first && pl) { spawnChest(pl.r, item); banner('Trial passed! A chest appeared by the shrine'); if (!lessonsLeft(pl.r).length) setTimeout(() => banner(`${pl.r.boss.name} has woken at the gate`), 2800); }
    },
    times: TIMES,
    // compile every shader up front (in parallel where the GPU driver allows) so the first frames do not stutter
    // Before the loading bar goes: every shader the game can need is built now, not mid-fight. Effects, far monsters,
    // the other hero form and the lake mirror are hidden at the start, so for a moment everything is shown (lights
    // excepted: their number is part of every shader, see fixedLights), built in parallel aimed at the real target, and
    // then one frame of all of it is drawn behind the loading bar, which also builds the shadow, ambient-occlusion and
    // mirror versions of each shader. Then everything goes back as it was.
    warm() {
      csmScan(); resize(); camera.position.set(player.pos.x, player.pos.y + 7, player.pos.z + 12); camera.lookAt(player.pos);
      const lit = new Set(); scene.traverseVisible(o => { if (o.isLight) lit.add(o); });
      const shown = [], dark = [], culled = [];
      const reveal = () => { scene.traverse(o => { if (!o.visible && !o.isLight) { o.visible = true; shown.push(o); } }); scene.traverseVisible(o => { if (o.isLight && !lit.has(o)) { o.visible = false; dark.push(o); } }); };
      const undo = () => { shown.forEach(o => o.visible = false); dark.forEach(o => o.visible = true); culled.forEach(o => o.frustumCulled = true); shown.length = dark.length = culled.length = 0; };
      return Promise.race([Promise.all([vfx && vfx.ready, firstActors]), new Promise(r => setTimeout(r, 6000))])   // the effects' pictures and the nearby monsters first
        .then(() => { reveal(); return prime(scene).finally(undo); })
        .then(() => { mark('compiled');
          reveal(); scene.traverse(o => { if (o.frustumCulled && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.frustumCulled = false; culled.push(o); } });
          const on = composer.passes.map(p => p.enabled); composer.passes.forEach(p => p.enabled = true);   // (the shockwave lens pass is off until a ring shows)
          try { renderer.shadowMap.needsUpdate = true; composer.render(0); } catch (e) { console.warn('[dojo] warm-up frame', e); } finally { undo(); composer.passes.forEach((p, i) => p.enabled = on[i]); }
          mark('primed'); }); },
    debug() { return { style: STYLE, csm: csmOn, mode, pos: player.pos.toArray().map(v => +v.toFixed(1)), region: curRegion && curRegion.title, hp: player.hp, ki: player.ki, focus: player.ki, awaken: player.awakenT, mobs: mobs.length, quality }; },
    _t: { qaCam(c) { qaCam = c || null; }, awakenNow() { awakenNow(); }, stepFrame(d, draw = true) { update(d); if (draw) render(d); }, walkable, goal: () => goal(), setQuality(q) { quality = q; applyQuality(); }, get quality() { return quality; },
      get fx() { return { gtao: gtao.enabled, bloom: bloom.enabled, csm: csmOn, dofHaze: dof.enabled, sunElevationDeg: +(Math.asin(SUN_DIR.y) * 180 / Math.PI).toFixed(1) }; }, get phys() { return phys; }, get nav() { return nav; }, get walkBVH() { return walkBVH; }, surfaceAt, height, ARCH, solids, vfx, impact, elem, biomeAt, hurtMob, killMob, die, player, mobs, elders, talk, playerAttack, heavyAttack, kiBlast, awakenOrBreak, conceptStrike, slashes, blasts, pending, update, chests, openChest, L, hurtPlayer, heroes, scene, renderer, camera, perf }
  };
}
