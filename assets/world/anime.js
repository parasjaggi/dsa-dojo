// The anime ninja: a model sculpted, rigged and animated in Blender (tools/blender/ninja.py), drawn here in an anime style.
//   - cel shading: a 4-step toon ramp instead of smooth light, so light and shadow read as flat painted bands
//   - ink outlines: an "inverted hull", a slightly inflated copy of each mesh drawn back-faces-only in near black
//   - rim light: a bright edge on the side facing away from the camera, so the hero separates from any background
//   - animation blending: idle, walk and run are mixed by speed (feet stay in sync), and attacks play over them
//   - foot IK on slopes, squash and stretch on dash and landing, and dash afterimages
import * as THREE from 'three';
import { gltfLoader, LOAD, queueSwap } from './gltf.js';
import * as SU from 'three/addons/utils/SkeletonUtils.js';
import { makeSwordDraw, solveArm } from './sworddraw.js';

const cache = {};
export function loadNinja(kind) {
  return cache[kind] || (cache[kind] = LOAD.track(gltfLoader().loadAsync(new URL(`./models/ninja-${kind}.glb`, import.meta.url).href)));
}
// the armoured hero's baked textures: three sets (body, armour, head), each colour / normal / ORM / glow, plus tiling
// detail normals (cloth weave, leather grain, brushed metal) that keep surfaces crisp up close. Slow devices get 1K maps.
let heroMaps = null;
export function loadHeroMaps(low = false) {
  if (heroMaps) return heroMaps;
  const L = new THREE.TextureLoader(), base = new URL('./models/hero/', import.meta.url).href, sfx = '_1k';
  const ld = (n, srgb) => LOAD.track(L.loadAsync(base + n + '.jpg').then(t => { t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; }));
  const det = n => L.loadAsync(base + 'detail_' + n + '.jpg').then(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t; });
  const R = ['body', 'armor', 'head'];
  // the hair cards' strand mask (fine tapered strands), read through the cards' second UV set
  const strand = LOAD.track(L.loadAsync(base + 'strand_alpha.png').then(t => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.channel = 1; t.anisotropy = 8; return t; }));
  // the gear set (polish PR 2): the gloves, the boots and the shoulder mantle at an even texel density; no glow map
  const gear = ['albedo', 'normal', 'orm'].map(k => ld('gear_' + k + sfx, k === 'albedo'));
  heroMaps = Promise.all([...R.flatMap(r => [ld(r + '_albedo' + sfx, true), ld(r + '_normal' + sfx), ld(r + '_orm' + sfx), ld(r + '_glow' + sfx, true)]), det('weave'), det('grain'), det('brushed'), strand, ...gear])
    .then(a => { const M = { low }; R.forEach((r, i) => { M[r] = { albedo: a[i * 4], normal: a[i * 4 + 1], orm: a[i * 4 + 2], glow: a[i * 4 + 3] }; }); M.detail = { weave: a[12], grain: a[13], brushed: a[14] }; M.strand = a[15];
      M.gear = { albedo: a[16], normal: a[17], orm: a[18], glow: null };
      // the hero opens with 1K maps; a capable device swaps in the 2K ones a few seconds later, in place
      if (!low) setTimeout(() => [...R, 'gear'].forEach(r => ['albedo', 'normal', 'orm', 'glow'].forEach(k => { const t = M[r][k]; if (t) queueSwap(t, base + r + '_' + k + '.jpg'); })), 6000);
      return M; });
  return heroMaps;
}
// surface by surface: cloth has a soft sheen, leather a thin clear coat, metal a stretched (anisotropic) brushed highlight
const SURF = {
  cloth: { detail: 'weave', scale: 38, k: 0.8, phys: m => { m.sheen = 1; m.sheenColor = new THREE.Color(0x58688c); m.sheenRoughness = 0.55; } },
  strand: { detail: null, phys: m => { m.sheen = 0.1; m.sheenColor = new THREE.Color(0x2a2420); m.sheenRoughness = 0.5; m.specularIntensity = 0.2; m.envMapIntensity = 0.4; } },
  spark: { detail: null, phys: () => {} },
  hair: { detail: 'weave', scale: 6, k: 0.2, phys: m => { m.sheen = 0.1; m.sheenColor = new THREE.Color(0x2a2420); m.sheenRoughness = 0.5; m.specularIntensity = 0.2; m.envMapIntensity = 0.4; } },
  leather: { detail: 'grain', scale: 30, k: 0.8, phys: m => { m.clearcoat = 0.35; m.clearcoatRoughness = 0.38; } },
  armor: { detail: 'brushed', scale: 22, k: 0.35, phys: m => { m.anisotropy = 0.45; m.anisotropyRotation = Math.PI / 2; } },
  blade: { detail: 'brushed', scale: 40, k: 0.25, phys: m => { m.anisotropy = 0.8; } },
  glow: { detail: null, phys: () => {} },
  accent: { detail: 'weave', scale: 38, k: 0.5, phys: m => { m.sheen = 1; m.sheenColor = new THREE.Color(0xc04848); m.sheenRoughness = 0.5; } },
  skin: { detail: null, phys: m => { m.sheen = 0.35; m.sheenColor = new THREE.Color(0xffb8a0); m.sheenRoughness = 0.6; m.envMapIntensity = 0.7; } },
  // polish PR: dark leather gloves (the hands) and a woven cloth half-mask
  glove: { detail: 'grain', scale: 30, k: 0.6, phys: m => { m.clearcoat = 0.2; m.clearcoatRoughness = 0.45; m.envMapIntensity = 0.8; } },
  mask: { detail: 'weave', scale: 60, k: 0.7, phys: m => { m.sheen = 0.6; m.sheenColor = new THREE.Color(0x3a3a40); m.sheenRoughness = 0.6; m.envMapIntensity = 0.5; } },
  // polish PR 2 (the gear set): worn leather boots, and the hood's shoulder mantle in the same twill
  boot: { detail: 'grain', scale: 26, k: 0.6, phys: m => { m.clearcoat = 0.12; m.clearcoatRoughness = 0.55; m.envMapIntensity = 0.8; } },
  mantle: { detail: 'weave', scale: 45, k: 0.45, phys: m => { m.sheen = 0.8; m.sheenColor = new THREE.Color(0x4a4e5c); m.sheenRoughness = 0.5; m.envMapIntensity = 0.6; } },
  eye: { detail: null, phys: m => { m.clearcoat = 1; m.clearcoatRoughness = 0.04; } },
  iris: { detail: null, phys: m => { m.clearcoat = 1; m.clearcoatRoughness = 0.04; } },
};
export function heroMaterial(name, M, glow, U) {
  const [reg, type] = (name || 'body.cloth').split('.'), T = M[reg] || M.body, S = SURF[type] || SURF.cloth;
  const P = { map: T.albedo, normalMap: T.normal, roughnessMap: T.orm, metalnessMap: T.orm, aoMap: T.orm, roughness: 1, metalness: 1, emissiveMap: T.glow, emissive: new THREE.Color(T.glow ? glow : 0), emissiveIntensity: !T.glow ? 0 : type === 'glow' ? 4 : type === 'strand' ? 1.3 : type === 'skin' || type === 'eye' || type === 'iris' || type === 'glove' || type === 'mask' ? 0 : 2.2 };
  if (type === 'strand' && M.strand) Object.assign(P, { alphaMap: M.strand, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide });   // see-through hair cards: fine strands, soft tips
  if (type === 'iris') P.color = new THREE.Color(0.28, 0.25, 0.24);   // deep, dark-brown irises for a sharp gaze
  if (type === 'spark') Object.assign(P, { emissive: new THREE.Color(0xffffff), emissiveMap: null, emissiveIntensity: 3.2 });   // the catchlight in each eye, crisp even in the hood's shade
  const m = M.low ? new THREE.MeshStandardMaterial(P) : new THREE.MeshPhysicalMaterial(P);
  if (!M.low) S.phys(m);
  m.aoMapIntensity = reg === 'head' ? 0.0 : 0.6;   // the face and mask use their lighting alone (no baked occlusion patches); cloth and armour keep a soft contact shade
  m.userData.surface = type; m.userData.baseGlow = P.emissiveIntensity;
  const detail = !M.low && S.detail ? M.detail[S.detail] : null;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uRim: U.rim, uRimStr: U.rimStr, uFlash: U.flash, uDetail: { value: detail }, uDetailScale: { value: S.scale || 1 }, uDetailK: { value: S.k || 0 } });
    let f = 'uniform vec3 uRim; uniform float uRimStr, uFlash, uDetailScale, uDetailK; uniform sampler2D uDetail;\n' + sh.fragmentShader;
    if (detail) f = f.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale; vec3 dN = texture2D(uDetail, vNormalMapUv * uDetailScale).xyz * 2.0 - 1.0; mapN = normalize(vec3(mapN.xy + dN.xy * uDetailK, mapN.z));');
    sh.fragmentShader = f.replace('#include <opaque_fragment>', `float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
       outgoingLight += uRim * smoothstep(0.35, 0.6, rimF) * uRimStr; outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);
       #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hero-' + type + (detail ? 'd' : '') + (M.low ? 'l' : '');
  return celPBR(m);
}
// spring bones: each chain (scarf, sash, helmet ribbons, ponytail) swings with the body's motion and settles under gravity
export function makeSprings(bones, root) {
  const chains = [], CH = { scarf: [0.55, 0.12, 1.6], sash: [0.5, 0.18, 1.6], ribbon: [0.35, 0.1, 1.6], hair: [0.3, 0.12, 1.2], coatf: [0.62, 0.16, 0.85], coatb: [0.5, 0.1, 1.25], tunicf: [0.7, 0.18, 0.7], tunicb: [0.6, 0.12, 1.1], mantle: [0.75, 0.22, 0.3] };   // [stiffness, drag, widest swing from rest (radians)]
  // coatf/coatb: the four tails of Killer Paras's long coat; tunicf/tunicb: the tunic's hem panels under it
  // mantle (B: the centre of the back, S: over the scabbard): the shoulder mantle's back hem, a small sway that only
  // ever lifts away from the body (never swings in through the back or the scabbard)
  for (const c of ['scarfL', 'scarfR', 'sashL', 'sashR', 'ribbonL', 'ribbonR', 'hairC', 'coatfL', 'coatfR', 'coatbL', 'coatbR', 'tunicfC', 'tunicbC', 'mantleB', 'mantleS']) {
    const base = c.slice(0, -1), side = c.slice(-1), list = [];
    for (let i = 1; bones[base + i + side]; i++) list.push(bones[base + i + side]);
    if (!list.length) continue;
    const [stiff, drag, maxA] = CH[base];
    const out = base === 'mantle' ? new THREE.Vector3(list[0].position.x, 0, list[0].position.z).normalize() : null;   // outward from the chest, in the chest's frame
    chains.push({ name: c, stiff, drag, cosMax: Math.cos(maxA), out, joints: list.map((b, i) => ({ b, len: (list[i + 1] ? list[i + 1].position.length() : list[i].position.length() || 0.1) || 0.1, tail: null, prev: null, rest: b.quaternion.clone() })) });
  }
  const cols = [['chest', 0.2, 0.02], ['spine', 0.18, 0], ['hips', 0.19, -0.02], ['thighL', 0.12, -0.18], ['thighR', 0.12, -0.18], ['shinL', 0.1, 0.0], ['shinR', 0.1, 0.0]].filter(c => bones[c[0]]).map(([n, r, dy]) => ({ b: bones[n], r, dy }));
  const _root = new THREE.Vector3(), _rootPrev = new THREE.Vector3(), _d = new THREE.Vector3(); let rooted = false;
  const _o = new THREE.Vector3(), _oq = new THREE.Quaternion();
  const _c = new THREE.Vector3(), _h = new THREE.Vector3(), _t = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), G = new THREE.Vector3(0, -1, 0);
  // cloth: the back panel (left tail, centre panel, right tail) and the front panel are each one sheet of cloth, not
  // three loose strips. Their joints at the same height are tied together by distance constraints (the cloth's width),
  // so the sheet trails, billows and folds as one piece and never splits or folds in between its strips.
  const byName = Object.fromEntries(chains.map(ch => [ch.name, ch]));
  const sheets = [['coatbL', 'tunicbC', 'coatbR'], ['coatfL', 'tunicfC', 'coatfR']].map(l => l.map(n => byName[n]).filter(Boolean)).filter(l => l.length > 1);
  const depth = chains.reduce((m, ch) => Math.max(m, ch.joints.length), 0);
  function solveJoint(ch, j, dt) {
    const b = j.b; b.quaternion.copy(j.rest); b.updateMatrixWorld(true);
    if (ch.out) ch.joints[0].b.parent.getWorldQuaternion(_oq), _o.copy(ch.out).applyQuaternion(_oq);
    b.getWorldPosition(_h); b.parent.getWorldQuaternion(_pq); j.head = (j.head || new THREE.Vector3()).copy(_h); j.pq = (j.pq || new THREE.Quaternion()).copy(_pq);
    _r.copy(Y).applyQuaternion(_q.copy(_pq).multiply(j.rest)).multiplyScalar(j.len);   // where the tail would rest
    j.restDir = (j.restDir || new THREE.Vector3()).copy(_r).normalize();
    if (!j.tail) { j.tail = _h.clone().add(_r); j.prev = j.tail.clone(); }
    const carry = ch.sheet ? 0.55 : 0.8;   // cloth carries less of the body's travel than hair, so it trails behind a run
    j.tail.addScaledVector(_d, carry); j.prev.addScaledVector(_d, carry);
    _v.copy(j.tail).sub(j.prev).multiplyScalar(1 - ch.drag);
    j.prev.copy(j.tail);
    j.tail.add(_v).addScaledVector(_r.normalize(), ch.stiff * dt * 6).addScaledVector(G, (ch.sheet ? 1.6 : 0.9) * dt);
  }
  function limitJoint(ch, j) {
    for (const c of ch.out ? [] : cols) {   // keep cloth outside the body (the mantle has its own one-sided limit below)
      c.b.getWorldPosition(_c); _c.y += c.dy; _v.copy(j.tail).sub(_c); const d = _v.length();
      if (d < c.r) j.tail.copy(_c).addScaledVector(_v.normalize(), c.r);
    }
    _t.copy(j.tail).sub(j.head).normalize(); if (_t.y > 0.5) { _t.y = 0.5; _t.normalize(); }
    // a coat tail or hem panel swings within a cone round where it hangs, so a sprint never kicks it out sideways like a board
    { const ca = _t.dot(j.restDir); if (ca < ch.cosMax) { _v.copy(_t).addScaledVector(j.restDir, -ca); if (_v.lengthSq() < 1e-8) _v.set(1, 0, 0); _v.normalize(); _t.copy(j.restDir).multiplyScalar(ch.cosMax).addScaledVector(_v, Math.sqrt(1 - ch.cosMax * ch.cosMax)); } }
    if (ch.out) { const inw = _t.dot(_o) - j.restDir.dot(_o); if (inw < 0) { _t.addScaledVector(_o, -inw).normalize(); } }   // never in toward the body
    j.tail.copy(j.head).addScaledVector(_t, j.len);
  }
  function aimJoint(j) {   // rotate the bone so its +Y points at the simulated tail
    _t.copy(j.tail).sub(j.head).normalize(); _v.copy(_t).applyQuaternion(_q.copy(j.pq).invert());
    j.b.quaternion.setFromUnitVectors(Y, _v); j.b.updateMatrixWorld(true);
  }
  for (const sh of sheets) for (const ch of sh) ch.sheet = true;
  function update(dt) {
    if (!chains.length) return;
    dt = Math.min(dt, 1 / 30); root.updateMatrixWorld(true);
    // cloth and hair carry most of the body's own travel, so a sprint only bends them back instead of trailing them flat
    root.getWorldPosition(_root); _d.copy(_root).sub(_rootPrev); if (!rooted || _d.length() > 2) _d.set(0, 0, 0); _rootPrev.copy(_root); rooted = true;
    // level by level down every chain, so each joint starts from where its parent now hangs
    for (let k = 0; k < depth; k++) {
      for (const ch of chains) { const j = ch.joints[k]; if (j) solveJoint(ch, j, dt); }
      for (const sh of sheets) {
        const js = sh.map(ch => ch.joints[k]).filter(Boolean); if (js.length < 2) continue;
        if (!js[0].wSet) { js[0].wSet = true; for (let i = 0; i + 1 < js.length; i++) js[i].w = js[i].tail.distanceTo(js[i + 1].tail); }   // the cloth's width here, from the rest pose
        for (let it = 0; it < 3; it++) for (let i = 0; i + 1 < js.length; i++) {
          const A = js[i], B = js[i + 1]; _v.copy(B.tail).sub(A.tail); const d = _v.length() || 1e-6, e = (d - A.w) / d * 0.5;
          A.tail.addScaledVector(_v, e); B.tail.addScaledVector(_v, -e);
          A.tail.sub(A.head).setLength(A.len).add(A.head); B.tail.sub(B.head).setLength(B.len).add(B.head);
        }
      }
      for (const ch of chains) { const j = ch.joints[k]; if (j) { limitJoint(ch, j); aimJoint(j); } }
    }
  }
  function reset() { rooted = false; for (const ch of chains) for (const j of ch.joints) { j.tail = null; j.wSet = false; } }
  return { update, reset, chains };
}
let ramp = null;
// The detailed-anime look: keep the physical material (painted textures, normal maps, metal and sky reflections) but
// light it in two soft bands like a cel animation, so faces, cloth and armour read as drawn while staying detailed.
export function celPBR(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      'vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = (smoothstep(0.0, 0.2, dotNL) * 0.55 + smoothstep(0.25, 0.7, dotNL) * 0.45) * directLight.color;'));
  };
  mat.customProgramCacheKey = () => key() + '|cel';
  return mat;
}
export function toonRamp() {
  if (ramp) return ramp;
  const d = new Uint8Array([46, 46, 46, 255, 120, 120, 120, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
  ramp = new THREE.DataTexture(d, 4, 1, THREE.RGBAFormat); ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.generateMipmaps = false; ramp.needsUpdate = true;
  return ramp;
}
// rim light and hit flash for any toon material
export function toonExtras(mat, U) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uRim: U.rim, uRimStr: U.rimStr, uFlash: U.flash });
    sh.fragmentShader = 'uniform vec3 uRim; uniform float uRimStr, uFlash;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      `float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
       outgoingLight += uRim * smoothstep(0.35, 0.6, rimF) * uRimStr; outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);
       #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'toonx';
}
export function outlineMaterial(width = 0.012, color = 0x0a0a12) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normalize(normal) * ${width.toFixed(4)};`); };
  m.customProgramCacheKey = () => 'outline' + width;
  return m;
}
// Ink outlines are off in the detailed look (docs/ART_DIRECTION.md: the baked normal maps and the rim light carry the
// shapes); the old toon look (?style=anime) and ?ink=1 keep them
const _q = typeof location !== 'undefined' ? location.search : '';
export const INK = /[?&]ink=1/.test(_q) || /[?&]style=anime/.test(_q);
// adds an outline twin to every mesh under obj (works for skinned, instanced and plain meshes)
export function addOutlines(obj, width, color) {
  if (!INK) return;
  const mat = outlineMaterial(width, color), list = [];
  obj.traverse(o => { if (o.isMesh && !o.userData.isOutline && !o.userData.noOutline) list.push(o); });
  for (const o of list) {
    let ol;
    if (o.isSkinnedMesh) { ol = new THREE.SkinnedMesh(o.geometry, mat); ol.bind(o.skeleton, o.bindMatrix); ol.bindMode = o.bindMode; }
    else if (o.isInstancedMesh) { ol = new THREE.InstancedMesh(o.geometry, mat, o.count); ol.instanceMatrix = o.instanceMatrix; }
    else ol = new THREE.Mesh(o.geometry, mat);
    ol.userData.isOutline = true; ol.userData.noAO = true; ol.castShadow = false; ol.receiveShadow = false; ol.frustumCulled = o.frustumCulled;
    o.add(ol);
  }
  return mat;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LOOPS = ['idle', 'walk', 'run', 'dash'];
// (the slashes, heavy, hit, death and jump are motion-captured clips, longer than the old hand-keyed ones: played faster to keep combat's pace)
const SHOTS = { slash1: { speed: 1.7 }, slash2: { speed: 1.7 }, slash3: { speed: 1.75 }, heavy: { speed: 1.6 }, blast: { speed: 1.2 }, hit: { speed: 1.8 }, hitBack: { speed: 1.2 }, awaken: { speed: 1 }, death: { speed: 1.4, hold: true },
  jump: { speed: 1.0, full: true }, roll: { speed: 1.3, full: true }, skid: { speed: 1.1, full: true } };

export function makeAnimeHero(kind, scene, gltf, opts = {}) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const model = SU.clone(gltf.scene); body.add(model);
  const U = { rim: { value: new THREE.Color(kind === 'dp' ? 0xffb070 : 0x9ff0ff) }, rimStr: { value: 0.9 }, flash: { value: 0 } };
  const grad = toonRamp(), mats = [], blades = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    const src = o.material;
    if (/blade/.test(src.name || '')) blades.push(o);   // the katana's steel, hidden while it is in the sheath
    // realistic style: keep the model's own PBR materials, no toon bands or ink lines (the armoured hero arrives in PR 2)
    if (opts.realistic) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; o.userData.noAO = true;
      const M = opts.maps;
      if (/^cc\./.test(src.name || '')) {   // a modelled part with its own maps (the CC-BY katana and scabbard): keep its material, give steel a crisp polish
        if (/blade/.test(src.name)) { Object.assign(src, { metalness: 1, roughness: 0.3, metalnessMap: null, roughnessMap: null, map: null, envMapIntensity: 1.8 }); src.color.set(0xc9ced4); }   // polished steel: light, catching the sky along its length
        else src.envMapIntensity = 1.0;
        src.userData.baseGlow = src.emissiveMap ? src.emissiveIntensity : 0; mats.push(src); return;   // the spectral hero's own blue glow keeps its strength, and flares when he awakens
      }
      if (M) {  // armoured hero: per-surface physical materials over the three baked texture sets
        const m = heroMaterial(src.name, M, opts.glow || 0x4fb8ff, U); U.rimStr.value = 0.12; o.material = m; mats.push(m);
        if (m.userData.surface === 'glow') { m.emissiveIntensity *= 0.3; m.userData.baseGlow = m.emissiveIntensity; }   // worn inlay that catches the light, not neon
        return;
      }
      if (src.metalness < 0.5) src.roughness = Math.max(src.roughness, 0.6); mats.push(src); return;
    }
    const m = new THREE.MeshToonMaterial({ color: src.color, map: src.map, gradientMap: grad, emissive: src.emissive, emissiveIntensity: src.emissiveIntensity ?? 1 });
    if (src.name === 'blade' && kind === 'dp') m.emissiveIntensity = 2.2;
    if (/^(EyeW|Iris|Brow)/.test(o.name) || /^(EyeW|Iris|Brow)/.test(o.parent && o.parent.name || '')) o.userData.noOutline = true;
    toonExtras(m, U); o.material = m; mats.push(m); o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; o.userData.noAO = true;
  });
  addOutlines(model, opts.realistic ? 0.0055 : 0.011);   // ink lines: thin on the detailed hero, bold on the toon one
  const bones = {}, auraMeshes = []; model.traverse(o => { if (o.isBone) bones[o.name] = o; });
  { const g = new Set(blades.map(m => m.geometry)); model.traverse(o => { if (o.userData.isOutline && g.has(o.geometry)) blades.push(o); }); }   // and its ink line
  const springs = makeSprings(bones, root);
  // the katana rests in its sheath on the back and is drawn for a fight: the sword bone moves between the hand and
  // a socket bone on the sheath, so the same blade is either in the hand or sheathed, never both
  const swordRest = bones.sword && bones.sheath ? { parent: bones.sword.parent, p: bones.sword.position.clone(), q: bones.sword.quaternion.clone() } : null;
  let armed = true, grip = 0;
  const GRIP = [['index1R', 1.1], ['index2R', 1.2], ['middle1R', 1.2], ['middle2R', 1.25], ['ring1R', 1.25], ['ring2R', 1.25], ['pinky1R', 1.3], ['pinky2R', 1.2], ['thumb2R', 0.5]];
  function setArmed(on) {
    if (!swordRest || on === armed) return; armed = on; const b = bones.sword;
    if (on) { swordRest.parent.add(b); b.position.copy(swordRest.p); b.quaternion.copy(swordRest.q); }
    else { bones.sheath.add(b); b.position.set(0, 0, 0); b.quaternion.identity(); }
    // the curved steel is a little longer than the straight scabbard, so it is hidden while sheathed: only the grip
    // and guard show above the mouth of the sheath, as on a real sword
    for (const m of blades) m.visible = on;
    drawFlash = 1;
  }
  let drawFlash = 0;
  // the over-the-shoulder draw and sheathe (sworddraw.js): the hero starts with the katana in its scabbard
  const sd = swordRest ? makeSwordDraw({ bones, scene, root, heldP: swordRest.p, heldQ: swordRest.q, place: on => setArmed(on), isArmed: () => armed }) : null;
  if (sd) { setArmed(false); for (const m of blades) if (m.material) m.material.clippingPlanes = [sd.clipPlane]; }   // steel inside the scabbard stays hidden
  const lookQ = new THREE.Quaternion(), lookE = new THREE.Euler(), lookV = new THREE.Vector3(); let lookYaw = 0, lookPitch = 0;
  // soft contact shadow under the feet so the hero never looks like it floats
  // a soft contact shadow under the feet (the sun's own shadow does the rest): feathered from the centre out
  const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64);   // the alpha map reads the colour, so paint grey on black, not white on clear
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.4, 24), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, alphaMap: blobTex, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.renderOrder = 2; blob.userData.noAO = true; scene.add(blob);
  // Awakening aura: two glowing shells that hug the hero's own body (his skinned meshes, pushed out along their
  // normals), not a shape around him. The inner one is a tight, bright rim; the outer one is torn into tongues of blue
  // fire that flow up his body and lick off his shoulders and head. Both follow every limb because they share his
  // skeleton. uOn fades them in and out.
  const auraU = { uTime: { value: 0 }, uCol: { value: new THREE.Color(0x66e0ff) }, uOn: { value: 0 } };
  function auraShell(push, flames) {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, auraU);
      sh.vertexShader = 'uniform float uTime, uOn; varying vec3 vWp, vVn, vVv;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float n_ = sin(position.y * 23.0 - uTime * 8.0 + position.x * 11.0) * 0.5 + sin(position.y * 41.0 - uTime * 13.0 + position.z * 17.0) * 0.5;
          transformed += normalize(objectNormal) * (${push.toFixed(3)} + ${flames ? '0.035' : '0.004'} * (n_ * 0.5 + 0.5)) * uOn;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vVn = normalize(normalMatrix * objectNormal); vVv = -mvPosition.xyz;`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>');
      sh.fragmentShader = 'uniform float uTime, uOn; uniform vec3 uCol; varying vec3 vWp, vVn, vVv;\n' + sh.fragmentShader
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          float rim = pow(1.0 - abs(dot(normalize(vVn), normalize(vVv))), ${flames ? '1.4' : '2.6'});
          ${flames ? `float up = vWp.y * 3.2 - uTime * 2.6;
          float tongues = sin(vWp.x * 19.0 + up * 2.0) * sin(vWp.z * 17.0 - up * 1.7) + sin(up * 5.0 + vWp.x * 7.0) * 0.6;
          float fire = smoothstep(-0.2, 0.9, tongues) * smoothstep(0.0, 0.5, rim);` : `float fire = rim;`}
          vec3 col = mix(uCol, vec3(1.0), ${flames ? '0.15' : '0.3'} * fire);
          gl_FragColor = vec4(col * fire * ${flames ? '1.6' : '1.3'} * uOn, 1.0);`);
    };
    m.customProgramCacheKey = () => 'aura' + push + flames;
    return m;
  }
  const auraIn = auraShell(0.008, false), auraOut = auraShell(0.03, true), auraMat = { uniforms: auraU };
  { const list = []; model.traverse(o => { if (o.isSkinnedMesh && !o.userData.isOutline && !o.userData.noAura) list.push(o); });
    for (const o of list) for (const mat of [auraIn, auraOut]) { const sm = new THREE.SkinnedMesh(o.geometry, mat); sm.bind(o.skeleton, o.bindMatrix); sm.bindMode = o.bindMode;
      sm.userData.isAura = true; sm.userData.noAO = true; sm.userData.noOutline = true; sm.castShadow = false; sm.receiveShadow = false; sm.frustumCulled = false; sm.renderOrder = 3; sm.visible = false; o.parent.add(sm); auraMeshes.push(sm); } }
  scene.add(root);

  // ---------- animation ----------
  const mixer = new THREE.AnimationMixer(model), A = {}, W = {};
  // the sword and sheath bones are rigid: their keys only repeat the rest pose, and would pull a sheathed sword back to
  // its in-hand offset every frame, so they are dropped and setArmed alone places the sword
  for (const c of gltf.animations) c.tracks = c.tracks.filter(t => !/^(sword|sheath)\./.test(t.name));
  for (const c of gltf.animations) { const a = mixer.clipAction(c); A[c.name] = a; W[c.name] = 0; }
  for (const n of LOOPS) { A[n].play(); A[n].setEffectiveWeight(0); }
  for (const n in SHOTS) if (A[n]) { A[n].setLoop(THREE.LoopOnce, 1); A[n].clampWhenFinished = true; }
  let spS = 0, shot = null, yaw = 0, t = 0, squash = 0, wasDash = false, wasDead = false, lean = 0, bank = 0;
  const stepH = [0, 0], stepV = [0, 0], stepT = [-1, -1];
  const walkDur = A.walk.getClip().duration, runDur = A.run.getClip().duration;
  function play(name) {
    const a = A[name]; if (!a) return 0;
    // inertialization: the new move takes over at once, and the gap between the pose on screen and the new pose
    // is carried as an offset that decays to zero, instead of blending two animations (no mushy in-between)
    if (shot && shot.name !== name) shot.a.stop();
    inert.capture();
    a.reset(); a.timeScale = SHOTS[name].speed; a.setEffectiveWeight(1); a.play();
    shot = { name, a, dur: a.getClip().duration / a.timeScale };
    return shot.dur;
  }
  // ---------- afterimages ----------
  const ghosts = [], ghostBones = [];
  for (let i = 0; i < 4; i++) {
    const g = SU.clone(gltf.scene), gm = new THREE.MeshBasicMaterial({ color: opts.maps ? 0x6a6258 : kind === 'dp' ? 0xff8a40 : 0x66e8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });   // in the realistic look a dash leaves a faint dusty blur, not a neon copy
    g.traverse(o => { if (o.isMesh) { o.material = gm; o.frustumCulled = false; o.userData.noAO = true; if (o.userData.isAura) o.visible = false; } });   // (no aura shells in an afterimage)
    const bmap = {}; g.traverse(o => { if (o.isBone) bmap[o.name] = o; });
    g.visible = false; scene.add(g); ghosts.push({ g, gm, life: 0 }); ghostBones.push(bmap);
  }
  let ghostI = 0, ghostT = 0;
  function spawnGhost() {
    const k = ghostI++ % ghosts.length, gh = ghosts[k], bm = ghostBones[k];
    for (const n in bones) { const b = bm[n]; if (b) { b.position.copy(bones[n].position); b.quaternion.copy(bones[n].quaternion); b.scale.copy(bones[n].scale); } }
    root.updateMatrixWorld(); gh.g.position.setFromMatrixPosition(model.matrixWorld); gh.g.quaternion.setFromRotationMatrix(model.matrixWorld); gh.g.scale.setScalar(1);
    gh.life = 1; gh.g.visible = true;
  }

  // ---------- foot IK: on uneven ground the body sinks to the lower foot and the other knee bends ----------
  const wp = new THREE.Vector3(), LEG = 0.83, fwdV = new THREE.Vector3(), rightV = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0), qW = new THREE.Quaternion(), qT = new THREE.Quaternion(), qP = new THREE.Quaternion();
  function footIK(ground) {
    const thL = bones.thighL, thR = bones.thighR, shL = bones.shinL, shR = bones.shinR, fL = bones.footL, fR = bones.footR;
    if (!thL || !fL) return 0;
    root.updateMatrixWorld(true);
    fL.getWorldPosition(wp); const dL = ground(wp.x, wp.z) - root.position.y;
    fR.getWorldPosition(wp); const dR = ground(wp.x, wp.z) - root.position.y;
    const low = clamp(Math.min(dL, dR), -0.35, 0.1), up = (d, th, sh) => { const raise = clamp(d - low, 0, 0.45); if (raise < 0.005) return; const a = Math.acos(clamp(1 - raise / LEG, 0, 1)); th.rotateX(a); sh.rotateX(-2 * a); };
    up(dL, thL, shL); up(dR, thR, shR);
    // each foot lies along the slope under it (a stair tread stays flat: a step edge between the samples is ignored)
    root.getWorldDirection(fwdV); fwdV.y = 0; fwdV.normalize(); rightV.crossVectors(UPV, fwdV);
    for (const f of [fL, fR]) {
      root.updateMatrixWorld(true); f.getWorldPosition(wp);
      const a = ground(wp.x + fwdV.x * 0.07, wp.z + fwdV.z * 0.07), b = ground(wp.x - fwdV.x * 0.07, wp.z - fwdV.z * 0.07);
      if (Math.abs(a - b) > 0.06 || Math.abs(a - b) < 0.004) continue;
      const ang = clamp(Math.atan2(a - b, 0.14), -0.35, 0.35);
      f.getWorldQuaternion(qW).premultiply(qT.setFromAxisAngle(rightV, -ang)); f.parent.getWorldQuaternion(qP); f.quaternion.copy(qP.invert().multiply(qW));
    }
    return low;
  }

  // ---------- inertialization ----------
  const inertBones = Object.values(bones).filter(b => b !== bones.sword && b !== bones.sheath), lastMix = inertBones.map(b => b.quaternion.clone()), offs = inertBones.map(() => new THREE.Quaternion());
  const INERT_T = 0.18; let inertT = INERT_T, inertPending = false; const _iq = new THREE.Quaternion(), _id = new THREE.Quaternion();
  const inert = {
    capture() { inertPending = true; },
    apply(dt) {
      if (inertPending) { inertPending = false; inertT = 0; inertBones.forEach((b, i) => offs[i].copy(lastMix[i]).multiply(_iq.copy(b.quaternion).invert())); }   // offset = shown pose * inverse(new pose)
      if (inertT < INERT_T) { inertT += dt; const x = Math.min(1, inertT / INERT_T), f = 1 - x * x * x * (x * (x * 6 - 15) + 10);   // quintic ease to zero, no overshoot
        inertBones.forEach((b, i) => { _iq.copy(_id).slerp(offs[i], f); b.quaternion.premultiply(_iq); }); }
      inertBones.forEach((b, i) => lastMix[i].copy(b.quaternion));
    }
  };
  // ---------- stride warping: scale the thighs' and shins' swing about their rest pose ----------
  const strideBones = [[bones.thighL, 1], [bones.thighR, 1], [bones.shinL, 0.5], [bones.shinR, 0.5]].filter(([b]) => b).map(([b, k]) => [b, b.quaternion.clone(), k]);
  const _wq1 = new THREE.Quaternion(), _we = new THREE.Euler();
  function warpPitch(b, rest, k) { _wq1.copy(rest).invert().multiply(b.quaternion); _we.setFromQuaternion(_wq1, 'XYZ'); _we.x *= k; b.quaternion.copy(rest).multiply(_wq1.setFromEuler(_we)); }
  let strideK = 1, airPrev = 0, airV = 0, landK = 0, landT = 0, gripW = 0, snapLoops = false;
  // which way each swing turns the body (the kinetic chain's twist)
  const CHAIN = { slash1: 1, slash2: -1, slash3: 1, heavy: 1 };
  // the blade's direction in the sword bone's own frame, from the steel mesh (for the left hand's grip point)
  const _gp = new THREE.Vector3(), _gd = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gh = new THREE.Vector3(), _go = new THREE.Vector3(), _tq = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
  const bladeDir = (() => { const m = blades.find(o => o.isMesh && !o.userData.isOutline); if (!m || !bones.sword) return null;
    if (!m.isSkinnedMesh) { model.updateMatrixWorld(true); m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld).applyMatrix4(bones.sword.matrixWorld.clone().invert()); return c.lengthSq() > 1e-6 ? c.normalize() : null; }   // a rigid blade on the bone
    const i = m.skeleton.bones.indexOf(bones.sword); if (i < 0) return null;
    m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.bindMatrix).applyMatrix4(m.skeleton.boneInverses[i]);   // the steel's middle in the sword bone's frame
    return c.lengthSq() > 1e-6 ? c.normalize() : null; })();
  // ---------- foot locking ----------
  const locks = [bones.footL, bones.footR].map((f, i) => ({ f, th: i ? bones.thighR : bones.thighL, sh: i ? bones.shinR : bones.shinL, on: false, armed: true, w: 0, p: new THREE.Vector3(), prevY: 0 }));
  const _fp = new THREE.Vector3(), _ft = new THREE.Vector3(), _fq = new THREE.Quaternion(), _fpq = new THREE.Quaternion();
  function footLock(dt, sp, allowed, ground) {
    root.updateMatrixWorld(true);
    for (const L of locks) {
      if (!L.f || !L.th || !L.sh) continue;
      L.f.getWorldPosition(_fp);
      const h = allowed ? _fp.y - ground(_fp.x, _fp.z) : 9, vy = dt > 0 ? (_fp.y - L.prevY) / dt : 0; L.prevY = _fp.y;
      if (h > 0.09) L.armed = true;                                                        // a real step: the next touch-down may lock
      if (!allowed || h > 0.09) L.on = false;                                              // lifted (or locking not wanted): let go
      else if (!L.on && L.armed && h < 0.045 && vy < 0.3) { L.on = true; L.armed = false; L.p.copy(_fp); L.w = 1; }   // touched down: pin it here
      if (L.on && _ft.copy(L.p).setY(_fp.y).distanceTo(_fp) > 0.15) L.on = false;         // turning in place stretched it: let go (it re-arms on the next step)
      if (!L.on) L.w = Math.max(0, L.w - dt / 0.2);                                         // a released foot eases back to the animation
      if (L.w > 0.001) {
        L.f.getWorldQuaternion(_fq);                                                       // keep the foot's slope tilt from foot IK
        _ft.copy(L.p).setY(_fp.y); solveArm(L.th, L.sh, L.f, _ft, L.w);
        L.f.parent.getWorldQuaternion(_fpq); L.f.quaternion.copy(_fpq.invert().multiply(_fq));
      }
    }
  }
  function setVisible(v) { root.visible = v; blob.visible = v; }
  // ragdoll: on a fall, Jolt bodies take over the skeleton (physics.js); getting up hands it back to the animations
  let rag = null;
  function ragdoll(phys, push) {
    body.rotation.set(0, 0, 0); body.scale.set(1, 1, 1); body.position.y = 0; root.updateMatrixWorld(true);
    if (!phys.ragdollStart(bones, push)) return false;
    rag = phys; if (shot) { shot.a.stop(); shot = null; } for (const n of LOOPS) A[n].setEffectiveWeight(0); return true;
  }
  const S = { awaken: 0 };
  function update(dt, s) {
    // s: { pos, faceX, faceZ, speed, dash, hurt, dead, blink, ground(x,z), awaken (0..1) }
    t += dt;
    if (rag) {
      if (!s.dead) { rag.ragdollStop(); rag = null; wasDead = false; springs.reset(); }
      else { springs.update(dt); rag.ragdollApply(); U.flash.value = 0; model.visible = true; if (s.ground) { blob.position.set(s.pos.x, s.ground(s.pos.x, s.pos.z) + 0.04, s.pos.z); blob.material.opacity = 0.2; } return; }
    }
    if (s.armed !== undefined) {
      const urgent = !!(shot && /slash|heavy|blast|awaken/.test(shot.name)) || !!s.dead, want = !!s.armed || urgent;
      if (!sd) setArmed(want);
      else if (urgent) { if (!armed) sd.snap(true); }          // an attack is already swinging: the blade comes out at once
      else if (want && !armed) sd.draw();                       // a fight starts: reach over the shoulder and draw
      else if (!want && armed && !sd.busy) sd.sheathe();        // the fight is over: slide it home
    }
    root.position.copy(s.pos);
    const targetYaw = Math.atan2(s.faceX, s.faceZ); let dy = targetYaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * Math.min(1, dt * 11);
    root.rotation.y = yaw;
    // the measured speed jumps a little from step to step (a wall, a push from a monster): ease it so the stride rate
    // and the walk-run blend never flicker
    spS += ((s.speed || 0) - spS) * Math.min(1, dt * 9); const sp = spS, dash = s.dash > 0;
    if (s.dead && !wasDead) play('death'); wasDead = s.dead;
    // locomotion weights by speed; walk and run share one phase so the feet never skip
    const wRun = clamp((sp - 3.2) / 2.6, 0, 1), wMove = clamp(sp / 1.2, 0, 1);
    const loopT = { idle: 1 - wMove, walk: wMove * (1 - wRun), run: wMove * wRun, dash: dash ? 1 : 0 };
    if (dash) { loopT.idle = loopT.walk = loopT.run = 0; }
    const shotActive = shot && (shot.a.isRunning() || shot.name === 'death') && !(shot.name !== 'death' && shot.a.time * 1 >= shot.a.getClip().duration * 0.97);
    if (shot && !shotActive) { if (shot.name === 'death') shot.a.fadeOut(0.12); else { shot.a.stop(); inert.capture(); snapLoops = true; } shot = null; }   // back to moving: inertialized too
    // attacks own the upper body, but while moving the legs keep stepping underneath
    const shotW = shotActive ? (shot.name === 'death' || shot.name === 'awaken' || shot.name === 'heavy' || SHOTS[shot.name].full ? 1 : wMove > 0.3 ? 0.75 : 1) : 0;
    // after an inertialized switch the weights jump straight to their targets (the offset smooths the pose), so the
    // mixer never drops below full weight and blends in the rest pose
    for (const n of LOOPS) { const want = loopT[n] * (1 - shotW); W[n] = snapLoops ? want : W[n] + (want - W[n]) * Math.min(1, dt * 14); A[n].setEffectiveWeight(W[n]); } snapLoops = false;
    // one shared phase: its rate blends from the walk's stride to the run's, so the feet match the ground at every speed
    // one stride cycle (two steps) covers about 1.7 m walking and 3.4 m running, so at the top running speed of 7 m/s
    // the legs and arms cycle about twice a second (four steps), not three times as before, when they pumped faster
    // than the ground passed under them
    const cyc = 1.7 + (3.4 - 1.7) * wRun, hz = sp / cyc;
    // stride warping: the clip plays within a natural band of its own speed, and the legs swing wider or shorter to
    // cover the rest, so a slow walk is short steps (not slow motion) and a fast one is long strides (not a blur)
    const tsWant = hz * walkDur, tsPlay = clamp(tsWant, 0.82, 1.3); strideK = wMove > 0.05 ? clamp(tsWant / tsPlay, 0.6, 1.45) : 1;
    A.walk.timeScale = tsPlay; A.run.timeScale = A.walk.timeScale * runDur / walkDur;
    A.run.time = (A.walk.time / walkDur) * runDur;
    mixer.update(dt);
    inert.apply(dt);
    // kinetic chain: a swing starts in the hips, then the spine, then the chest, each a beat after the last, so the
    // power visibly travels up the body into the blade (a small twist layered on the captured swing)
    if (shotActive && CHAIN[shot.name] && !s.dead) { const p = shot.a.time / shot.a.getClip().duration, sd = CHAIN[shot.name], pulse = (c, w) => Math.exp(-(((p - c) / w) ** 2));
      if (bones.hips) { const a = sd * 0.16 * pulse(0.16, 0.1); bones.hips.rotateY(a); _tq.setFromAxisAngle(_Y, -a); if (bones.thighL) bones.thighL.quaternion.premultiply(_tq); if (bones.thighR) bones.thighR.quaternion.premultiply(_tq); } if (bones.spine) bones.spine.rotateY(sd * 0.13 * pulse(0.24, 0.1)); if (bones.chest) bones.chest.rotateY(sd * 0.11 * pulse(0.32, 0.1)); }
    const strideW = (1 - shotW) * wMove * (dash || s.dead ? 0 : 1);
    if (strideW > 0.01 && Math.abs(strideK - 1) > 0.01) for (const [b, r, k] of strideBones) warpPitch(b, r, 1 + (Math.pow(strideK, k) - 1) * strideW);
    // head and neck turn toward a nearby foe (or ahead), within what a neck can do
    let ly = 0, lp = 0;
    if (s.look && bones.head && !s.dead) {
      lookV.set(s.look.x - s.pos.x, 0, s.look.z - s.pos.z); const d = lookV.length();
      if (d > 0.5 && d < 12) { ly = Math.atan2(lookV.x, lookV.z) - yaw; ly = Math.atan2(Math.sin(ly), Math.cos(ly)); ly = clamp(ly, -1.1, 1.1); lp = clamp(-Math.atan2((s.look.y || s.pos.y) + 1.2 - (s.pos.y + 1.7), d), -0.4, 0.4); }
    }
    lookYaw += (ly - lookYaw) * Math.min(1, dt * 6); lookPitch += (lp - lookPitch) * Math.min(1, dt * 6);
    if (bones.head && Math.abs(lookYaw) + Math.abs(lookPitch) > 0.002) {
      lookQ.setFromEuler(lookE.set(lookPitch * 0.6, lookYaw * 0.6, 0)); bones.head.quaternion.multiply(lookQ);
      if (bones.neck) { lookQ.setFromEuler(lookE.set(lookPitch * 0.4, lookYaw * 0.4, 0)); bones.neck.quaternion.multiply(lookQ); }
    }
    // forward lean into speed and a little bank into turns (secondary motion)
    // and the body answers forces: it leans forward as it speeds up, back as it brakes, and banks against turns
    const aF = (s.accX || 0) * Math.sin(yaw) + (s.accZ || 0) * Math.cos(yaw), aL = (s.accX || 0) * Math.cos(yaw) - (s.accZ || 0) * Math.sin(yaw);
    lean += ((dash ? 0 : clamp(sp / 9, 0, 1) * 0.07 + clamp((sp - 6) / 3, 0, 1) * 0.16 + clamp(aF * 0.006, -0.1, 0.12)) - lean) * Math.min(1, dt * 8);   // a sprint leans well into the run
    bank += (clamp(-dy * 0.25, -0.12, 0.12) * clamp(sp / 5, 0, 1) + clamp(aL * 0.006, -0.12, 0.12) - bank) * Math.min(1, dt * 8);
    body.rotation.x = lean; body.rotation.z = bank;
    if (bones.head && lean > 0.12) bones.head.rotateX((lean - 0.12) * 0.5);   // at a full sprint the head drops a little with the body
    // the sword hand closes round the grip while the blade is out: fingers curl, the thumb wraps over
    grip += ((armed && sd && !sd.busy ? 1 : 0) - grip) * Math.min(1, dt * 14);
    if (grip > 0.01) for (const [n, a] of GRIP) { const b = bones[n]; if (b) b.rotateX(a * grip); }
    // hips swing and the shoulders counter-turn with each step, so the walk reads as a body and not a machine
    if (bones.hips && bones.spine && !shotActive && !s.dead && sp > 0.3) { const ph = A.walk.time / walkDur * Math.PI * 2, amp = clamp(sp / 7, 0.2, 1);
      lookQ.setFromEuler(lookE.set(0, Math.sin(ph) * 0.09 * amp, Math.sin(ph) * 0.05 * amp)); bones.hips.quaternion.multiply(lookQ);
      lookQ.setFromEuler(lookE.set(0, -Math.sin(ph) * 0.14 * amp, 0)); bones.spine.quaternion.multiply(lookQ); }
    // squash on dash start and landing, stretch while dashing
    if (dash && !wasDash) squash = 1; if (!dash && wasDash) squash = -0.8; wasDash = dash;
    squash *= Math.exp(-dt * 9); const sq = squash > 0 ? squash * 0.16 : squash * 0.12;
    body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    // landing recovery: on touching down, both knees give and the hips sink (feet stay planted), then rise back
    const airNow = s.air > 0 ? s.air : 0;
    if (dt > 0) { if (airNow > 0) airV = (airNow - airPrev) / dt; else if (airPrev > 0 && !s.dead) { landK = clamp(-airV / 9, 0.25, 1); landT = 0; squash = Math.max(squash, 0.55 * landK);
      if (opts.onStep) for (const f of [bones.footL, bones.footR]) if (f) { f.getWorldPosition(wp); opts.onStep(wp.clone(), 0.6 + 0.5 * landK); } } airPrev = airNow; }
    let drop = 0;
    if (landK > 0 && !s.dead) { landT += dt; const env = landT < 0.05 ? landT / 0.05 : Math.exp(-(landT - 0.05) * 6); const a = landK * 0.65 * env;
      if (env < 0.01 && landT > 0.1) landK = 0;
      else if (bones.thighL && bones.shinL && !(s.air > 0)) { for (const [th, sh] of [[bones.thighL, bones.shinL], [bones.thighR, bones.shinR]]) if (th && sh) { th.rotateX(a); sh.rotateX(-2 * a); }
        if (bones.spine) bones.spine.rotateX(a * 0.35); drop = -LEG * (1 - Math.cos(a)); } }
    body.position.y = ((!dash && !shotActive && !s.dead && s.ground && !(s.air > 0)) ? footIK(s.ground) : 0) + drop;
    // foot locking: while walking or standing, a foot that is down stays exactly where it landed (two-bone IK on the
    // leg) until it lifts, so the soles never skate; a lock that has to stretch too far lets go smoothly
    footLock(dt, sp, !dash && !shotActive && !s.dead && !!s.ground && !(s.air > 0) && sp < 4.5 && landK === 0, s.ground);
    // footfalls: each foot's lowest point in its stride, on the ground and moving, puffs a little dust (opts.onStep)
    if (opts.onStep && s.ground && sp > 1.5 && !(s.air > 0) && !s.dead) {
      for (const [i, f] of [[0, bones.footL], [1, bones.footR]]) { if (!f) continue;
        f.getWorldPosition(wp); const hgt = wp.y - s.ground(wp.x, wp.z), v = hgt - stepH[i];
        if (stepV[i] < -0.0005 && v >= 0 && hgt < 0.2 && t - stepT[i] > 0.18) { stepT[i] = t; opts.onStep(wp.clone(), clamp(sp / 8, 0.3, 1)); }
        stepV[i] = v; stepH[i] = hgt; }
    }
    if (sd) sd.update(dt);
    // hand IK: on a heavy strike or a finisher the left hand comes onto the grip below the right, a true two-handed
    // cut; it lets go smoothly as the swing recovers
    { const two = !!(shotActive && armed && /heavy|slash3/.test(shot.name) && !s.dead), p = two ? shot.a.time / shot.a.getClip().duration : 1;
      gripW += ((two && p > 0.04 && p < 0.82 ? 1 : 0) - gripW) * Math.min(1, dt * 16);
      if (gripW > 0.01 && bones.upperarmL && bones.forearmL && bones.handL && bones.handR && bones.sword && bladeDir) {
        root.updateMatrixWorld(true); bones.sword.getWorldPosition(_gp); bones.sword.getWorldQuaternion(_gq); _gd.copy(bladeDir).applyQuaternion(_gq);
        _gp.addScaledVector(_gd, -0.1);   // a hand's width below the right fist, toward the pommel
        bones.handL.getWorldQuaternion(_gq); _go.set(0.015, 0.062, 0).applyQuaternion(_gq); _gp.sub(_go);   // aim the palm, not the wrist, at it
        solveArm(bones.upperarmL, bones.forearmL, bones.handL, _gp, gripW, _gh.set(0, -1, 0), 0.6);
        for (const [n, a] of GRIP) { const b = bones[n.replace(/R$/, 'L')]; if (b) b.rotateX(a * gripW); }   // and the fingers close round the grip
      } }
    springs.update(dt);
    // ghosts
    if (dash && (ghostT -= dt) <= 0) { ghostT = 0.045; spawnGhost(); }
    for (const gh of ghosts) if (gh.life > 0) { gh.life -= dt * 3.2; gh.gm.opacity = Math.max(0, gh.life) * 0.45; if (gh.life <= 0) gh.g.visible = false; }
    // rim colour, hit flash and Awakening aura
    U.flash.value = s.hurt > 0 ? clamp(s.hurt * 3, 0, 0.7) : 0;
    const aw = s.awaken || 0; S.awaken += (aw - S.awaken) * Math.min(1, dt * 5);
    auraMat.uniforms.uOn.value = S.awaken; auraMat.uniforms.uTime.value = t; for (const m of auraMeshes) m.visible = S.awaken > 0.02;
    U.rim.value.set(aw > 0 ? (kind === 'dp' ? 0xffd040 : 0xffffff) : opts.maps ? 0xe0d2b8 : (kind === 'dp' ? 0xffb070 : 0x9ff0ff)); U.rimStr.value = (opts.maps ? 0.12 : 0.9) + S.awaken * (opts.maps ? 0.5 : 1.1);
    if (opts.maps) for (const m of mats) m.emissiveIntensity = (m.userData.baseGlow || 2.2) + S.awaken * 4;
    model.visible = !s.blink;
    if (s.ground) { blob.position.set(s.pos.x, s.ground(s.pos.x, s.pos.z) + 0.04, s.pos.z); blob.material.opacity = s.dead ? 0.2 : 0.35; blob.visible = root.visible; }
  }
  return { root, update, setVisible, play, setArmed, swordDraw: sd, get armed() { return armed; }, ragdoll, has: n => !!A[n], aura: auraMat, bones, mixer, springs, _ghosts: ghosts, mats };
}
