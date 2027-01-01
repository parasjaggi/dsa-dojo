// Dojo World's monsters and elders as real 3D creatures (tools/blender/monsters.py): rigged bodies with idle, walk,
// attack, hit and death animations. Colour is painted into the vertices with ambient occlusion baked in; the
// realistic look adds fine surface relief from the shared PBR sets (scales on skin, cracks on stone, pitting on
// armour), measured on the creature's own body so it moves with it. The anime look draws them as toon creatures
// with ink outlines. Each instance has its own hue turn (so one body plan serves several bosses), hit flash and glow.
import * as THREE from 'three';
import { gltfLoader } from './gltf.js';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { TEX } from './realistic.js';
import { hueMatrix } from './gfx.js';
import { toonRamp, addOutlines, celPBR } from './anime.js';

export const KINDS = ['demon', 'oni', 'knight', 'colossus', 'wolf', 'chimera', 'serpent', 'wraith', 'swarm', 'elder', 'assassin'];
// kinds whose glb carries its own textures (realism PR C: modelled, rigged and re-textured CC-BY creatures, see CREDITS.md)
const MODELLED = new Set(['demon', 'wraith', 'oni', 'knight', 'colossus', 'wolf', 'chimera', 'serpent', 'swarm', 'elder', 'assassin']);
const cache = {};
// each creature also has two maps baked from its sculpted high-detail version: colour and surface normals
const TL = new THREE.TextureLoader();
const map = (kind, k, srgb) => TL.loadAsync(new URL(`./models/creatures/${kind}_${k}.jpg`, import.meta.url).href).catch(() => null).then(t => { if (!t) return null; t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; }).catch(() => null);
export function loadCreature(kind) {
  if (!KINDS.includes(kind)) kind = 'demon';
  return cache[kind] || (cache[kind] = Promise.all([gltfLoader().loadAsync(new URL(`./models/creatures/${kind}.glb`, import.meta.url).href), MODELLED.has(kind) ? null : map(kind, 'albedo', true), MODELLED.has(kind) ? null : map(kind, 'normal', false)])
    .then(([g, albedo, normal]) => { g.userData.maps = albedo && normal ? { albedo, normal } : null; return g; }).catch(() => null));
}

// per surface: roughness, metalness, relief texture set, relief size (repeats per metre), relief strength
const SURF = {
  skin: { r: 0.62, m: 0, set: 'rock', k: 7, b: 0.9 }, horn: { r: 0.38, m: 0, set: 'stone', k: 5, b: 0.6 },
  armor: { r: 0.32, m: 0.85, set: 'metal', k: 3, b: 0.7 }, rock: { r: 0.88, m: 0, set: 'rock', k: 2.2, b: 1.6 },
  cloth: { r: 0.82, m: 0, set: 'sand', k: 9, b: 0.5 }, glow: { r: 0.3, m: 0, glow: 4 },
  // dark-fantasy surfaces (PR 4): wing leather, both sides, with its blood-red glowing faintly through; a tattered hem
  // cut away by the shader into long tongues and holes (the vertex colour's alpha says how far down the hem a point is)
  membrane: { r: 0.55, m: 0, glow: 0.35, both: true }, wisp: { r: 0.85, m: 0, set: 'sand', k: 9, b: 0.5, both: true, wisp: true }
};
const WISP = `
  float wHash(float n){ return fract(sin(n * 127.1) * 43758.5453); }
  float wNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float n = i.x + i.y * 57.0 + i.z * 113.0;
    return mix(mix(mix(wHash(n), wHash(n + 1.0), f.x), mix(wHash(n + 57.0), wHash(n + 58.0), f.x), f.y),
               mix(mix(wHash(n + 113.0), wHash(n + 114.0), f.x), mix(wHash(n + 170.0), wHash(n + 171.0), f.x), f.y), f.z); }
`;
const PARS = `
  varying vec3 vBind; varying vec3 vBindN;
  vec3 crPerturb(vec3 sp, vec3 sn, vec2 dh, float fd){ vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp)); vec3 r1 = cross(sy, sn), r2 = cross(sn, sx);
    float det = dot(sx, r1) * fd; vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); return normalize(abs(det) * sn - g); }`;
let ramp = null;
function material(kind, inst, toon, detail, cel, maps) {
  const S = SURF[kind] || SURF.skin;
  // a modelled creature (realism PR C) carries its own maps in its glb: colour, normal, roughness and metal, glow
  const src = maps && maps.src;
  const P = src ? { map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, emissiveMap: src.emissiveMap,
      emissive: src.emissiveMap ? new THREE.Color(0xffffff) : new THREE.Color(0), emissiveIntensity: src.emissiveMap ? 0.8 : 0 }
    : maps ? { map: maps.albedo, normalMap: maps.normal } : { vertexColors: true };
  if (S.wisp) P.vertexColors = true;   // only the alpha is used: it holds the cut
  const mat = toon ? new THREE.MeshToonMaterial({ ...P, gradientMap: ramp || (ramp = toonRamp()) })
    : new THREE.MeshStandardMaterial({ ...P, roughness: src ? src.roughness : S.r, metalness: src ? src.metalness : S.m, envMapIntensity: src ? 1.2 : 0.8 });
  if (src && kind === 'cloth' && !toon) { mat.metalness = 0; mat.metalnessMap = null; mat.roughnessMap = null; mat.roughness = 0.94; mat.envMapIntensity = 0.32; if ("sheen" in mat) { mat.sheen = 0.35; mat.sheenColor = new THREE.Color(0x3a3530); mat.sheenRoughness = 0.7; } }   // a modelled robe is cloth, never polished metal
  if (S.both || (src && src.side === THREE.DoubleSide)) mat.side = THREE.DoubleSide;
  if (src && src.transparent) { mat.transparent = true; mat.depthWrite = false; }   // see-through insect wings: blended over the body, never hiding what is behind them
  const relief = !maps && !toon && detail && S.set && TEX[S.set];
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uHue: inst.hue, uFlash: inst.flash, uFlashCol: inst.flashCol, uGlow: { value: S.glow || 0 } });
    if (relief) Object.assign(sh.uniforms, { uRel: { value: TEX[S.set].albedo }, uRelK: { value: S.k }, uRelB: { value: S.b } });
    if (relief) sh.vertexShader = 'varying vec3 vBind; varying vec3 vBindN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBind = position; vBindN = normal;');
    if (S.wisp) {
      sh.vertexShader = 'varying vec3 vWisp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWisp = position;');
      sh.fragmentShader = 'varying vec3 vWisp;\n' + WISP + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float wh = vColor.a, wa = atan(vWisp.x, vWisp.z) / 6.28318 + 0.5, ws = wa * 22.0, wf = fract(ws), we = pow(abs(wf * 2.0 - 1.0), 2.0);
        float wl = (0.35 + 0.6 * wHash(floor(ws) + 3.0)) * (1.0 - 0.7 * we);                     // tongues of different lengths, pointed
        if (wh > wl || wNoise(vWisp * 9.0) > 1.05 - 0.45 * wh) discard;                       // and holes, more of them lower down
        diffuseColor.rgb *= 1.0 - 0.35 * wh;`);
    }
    sh.fragmentShader = 'uniform mat3 uHue; uniform float uFlash, uGlow; uniform vec3 uFlashCol;\n' + (relief ? 'uniform sampler2D uRel; uniform float uRelK, uRelB;' + PARS : '') + '\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = clamp(uHue * diffuseColor.rgb, 0.0, 1.0);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (src ? ' roughnessFactor = max(roughnessFactor, 0.45);' : ''))   // sculpted armour reads as worn metal, not chrome
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uGlow + uFlashCol * uFlash * (uFlashCol.g < 0.5 ? 0.12 + 1.5 * pow(1.0 - clamp(dot(normal, normalize(-vViewPosition)), 0.0, 1.0), 2.0) : 1.0);   // a wind-up glows red round the rim, a hit flashes the whole body' +
        (src ? '\n totalEmissiveRadiance += vec3(1.0, 0.69, 0.44) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0) * 0.25;' : ''))   // a warm rim, so dark armour never turns into a cut-out
      .replace('#include <normal_fragment_maps>', relief ? `#include <normal_fragment_maps>
        { vec3 w = pow(abs(normalize(vBindN)), vec3(4.0)); w /= w.x + w.y + w.z; vec3 p = vBind * uRelK;
          float h = dot(texture2D(uRel, p.zy).rgb * w.x + texture2D(uRel, p.xz).rgb * w.y + texture2D(uRel, p.xy).rgb * w.z, vec3(0.33));
          normal = crPerturb(-vViewPosition, normal, vec2(dFdx(h), dFdy(h)) * uRelB, faceDirection); }` : '#include <normal_fragment_maps>');
  };
  mat.customProgramCacheKey = () => 'creature' + kind + (S.wisp ? 'w' : '') + (toon ? 't' : '') + (relief ? 'r' : '') + (maps ? 'm' : '') + (src ? 's' + (src.emissiveMap ? 'e' : '') + (src.metalnessMap ? 'k' : '') : '');
  return cel && !toon ? celPBR(mat) : mat;
}

// make one creature. opts: hue (degrees), height (metres), toon, detail (surface relief), shadows
export function makeCreature(gltf, opts = {}) {
  const root = new THREE.Group(), body = SU.clone(gltf.scene); root.add(body);
  // a sculpted (cc.) model keeps its own colours: a hue turn made for the painted body plans would turn its brown
  // cloth coral or its steel green, so only the hand-painted creatures take the region's hue
  let sculpted = false; gltf.scene.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => /^cc\./.test(m.name || '') && m.map)) sculpted = true; });
  const inst = { hue: { value: hueMatrix(sculpted && !opts.toon ? 0 : opts.hue || 0) }, flash: { value: 0 }, flashCol: { value: new THREE.Color(1, 1, 1) } };
  const mats = {};
  body.traverse(o => {
    if (!o.isMesh) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const nm = list.map(m => {
      if (/^cc\./.test(m.name || '') && m.map) { const k = m.name; return mats[k] || (mats[k] = material(k.split('.')[1].replace(/\d+$/, ''), inst, opts.toon, opts.detail, opts.cel, { src: m })); }
      const k = (m.name || 'skin').split('.')[0]; return mats[k] || (mats[k] = material(k, inst, opts.toon, opts.detail, opts.cel, gltf.userData.maps)); });
    o.material = Array.isArray(o.material) ? nm : nm[0];
    o.castShadow = opts.shadows !== false && !(Array.isArray(o.material) ? o.material : [o.material]).some(m => m.transparent); o.receiveShadow = true; o.frustumCulled = false;
  });
  if (opts.toon || opts.cel) addOutlines(body, opts.cel ? 0.012 : 0.02, 0x0a0a12);
  // stand it on its feet at the wanted size
  const box = new THREE.Box3().setFromObject(body), h = Math.max(0.1, box.max.y - box.min.y);
  if (opts.height) body.scale.multiplyScalar(opts.height / h);
  // frustum culling: each skinned part gets a bounding sphere measured in its standing pose and grown to hold a lunge,
  // a swing or a fall, so a monster behind the camera is not drawn (it used to be drawn always, with culling off). The
  // shadow cameras cull with the same sphere, so a monster just off screen still casts its shadow into view.
  // One sphere for the whole creature: round its standing pose's box, grown so a lunge, a tail strike, wings in
  // flight and a fall all stay inside it (checked against every frame of every clip), written into each part's own space.
  root.updateMatrixWorld(true);
  { const bb = new THREE.Box3().setFromObject(body), ctr = bb.getCenter(new THREE.Vector3()), R = bb.getSize(new THREE.Vector3()).length() * 0.5 * 2.2;
    const c = new THREE.Vector3(), inv = new THREE.Matrix4(), sc = new THREE.Vector3();
    body.traverse(o => { if (!o.isSkinnedMesh) return; inv.copy(o.matrixWorld).invert(); c.copy(ctr).applyMatrix4(inv); o.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc);
      o.boundingSphere = new THREE.Sphere(c.clone(), R / Math.max(1e-6, Math.min(sc.x, sc.y, sc.z))); o.frustumCulled = true; }); }
  const mixer = new THREE.AnimationMixer(body), acts = {};
  for (const c of gltf.animations) { const a = mixer.clipAction(c); acts[c.name.split('.')[0]] = a; }
  for (const n of ['attack', 'hit', 'death', 'talk']) if (acts[n]) { acts[n].setLoop(THREE.LoopOnce); acts[n].clampWhenFinished = true; }
  let cur = null, base = 'idle', busy = 0, dead = false;
  // hit reactions (the spring half of an active ragdoll): a blow throws the torso, neck and head back along its
  // direction, and damped angular springs pull them back to the animation, so each hit reads from the side it came
  const HB = {}; body.traverse(o => { if (o.isBone) HB[o.name] = o; });
  const hitBones = (HB.leg1fL ? [['chest', 0.1], ['neck', 0.45], ['head', 0.35]] : [['spine', 0.45], ['chest', 0.35], ['neck', 0.25], ['head', 0.2]]).map(([n, w]) => [HB[n], w]).filter(([b]) => b);
  const spring = { a: 0, v: 0, ax: new THREE.Vector3(1, 0, 0), k: 140, c: 13 }, _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _hax = new THREE.Vector3();
  const go = (n, fade = 0.2) => { const a = acts[n]; if (!a || a === cur) return a; a.reset().setEffectiveWeight(1).play(); if (cur) cur.crossFadeTo(a, fade, false); cur = a; return a; };
  go('idle', 0);
  const C = {
    root, mixer, inst, height: opts.height || h,
    // a one-off move; the creature goes back to idle or walking when it ends
    act(n, speed = 1) { if (dead || !acts[n]) return; const a = go(n, 0.1); a.timeScale = speed; busy = a.getClip().duration / speed; cur = a; },
    attack(speed = 1) { C.act('attack', speed); }, hit() { if (!busy || cur !== acts.attack) C.act('hit', 1.4); },
    die() { if (dead) return; dead = true; busy = 99; const a = go('death', 0.12); if (a) a.timeScale = 1.1; },
    revive() { dead = false; busy = 0; cur = null; mixer.stopAllAction(); go('idle', 0); },
    // speed: metres a second along the ground; the walk plays faster or slower to match
    update(dt, speed = 0) {
      if (busy > 0) busy -= dt;
      if (busy <= 0 && !dead) {
        base = speed > 0.4 && acts.walk ? 'walk' : 'idle'; const a = go(base, 0.25);
        if (a && base === 'walk') a.timeScale = THREE.MathUtils.clamp(speed / (C.height * 1.1), 0.5, 2.2); else if (a) a.timeScale = 1;
      }
      mixer.update(dt);
      if (hitBones.length && (Math.abs(spring.a) > 1e-3 || Math.abs(spring.v) > 1e-3)) {
        spring.v += (-spring.k * spring.a - spring.c * spring.v) * dt; spring.a += spring.v * dt; if (Math.abs(spring.a) > 0.7) { spring.a = Math.sign(spring.a) * 0.7; spring.v = 0; }
        for (const [b, w] of hitBones) {   // the same world-space tilt on each bone, shared out along the chain
          b.parent.getWorldQuaternion(_hq2); _hax.copy(spring.ax).applyQuaternion(_hq2.invert());
          b.quaternion.premultiply(_hq.setFromAxisAngle(_hax.normalize(), spring.a * w));
        }
      }
    },
    // a blow from world direction (dx, dz): strength ~1 for a normal hit; a death blow is slower and heavier
    push(dx, dz, strength = 1, death = false) {
      if (!hitBones.length) return; const L = Math.hypot(dx, dz) || 1;
      _hax.set(dz / L, 0, -dx / L); const keep = _hax.dot(spring.ax); spring.a *= keep; spring.v *= keep; spring.ax.copy(_hax);   // a blow from a new side carries over only the part of the old sway that agrees with it
      spring.v += strength * 7; spring.k = death ? 45 : 140; spring.c = death ? 9 : 13;
    },
    setFlash(v, r = 1, g = 1, b = 1) { inst.flash.value = v; inst.flashCol.value.setRGB(r, g, b); },
    setShadow(on) { if (root.userData.sh === on) return; root.userData.sh = on; body.traverse(o => { if (o.isMesh && o.userData.cs === undefined) o.userData.cs = o.castShadow; if (o.isMesh) o.castShadow = on && o.userData.cs; }); },
    setHue(deg) { inst.hue.value = hueMatrix(sculpted && !opts.toon ? 0 : deg); },
    get dead() { return dead; }
  };
  return C;
}
