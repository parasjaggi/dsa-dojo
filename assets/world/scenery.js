// Anime-style scenery and the final look of the frame:
//   - a painted sky: clear blue gradient with soft, cel-shaded clouds that drift
//   - layered mountain silhouettes that fade into the haze (atmospheric perspective, like a painted backdrop)
//   - landmarks that make each road memorable: carved sandstone gateways, braziers on stone pedestals and a temple spire
//   - cel shading for PBR materials (light falls off in bands, not gradients)
//   - depth of field that keeps the hero sharp and softens the far background, then colour grading
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- sky ----------
export function makeAnimeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color(0x2f6fd0) }, uHorizon: { value: new THREE.Color(0xcfe6f7) }, uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.75).normalize() }, uSun: { value: new THREE.Color(0xfff1d8) }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 uTop, uHorizon, uSun, uSunDir; uniform float uTime; varying vec3 vDir;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float h = clamp(d.y, -0.2, 1.0);
        vec3 c = mix(uHorizon, uTop, pow(max(h, 0.0), 0.5));
        float s = max(dot(d, normalize(uSunDir)), 0.0); c += uSun * (smoothstep(0.9993, 0.9996, s) * 2.5 + pow(s, 12.0) * 0.35);
        // clouds live on a plane above the world; two tones and a bright rim give them the painted anime look
        if (d.y > 0.02) {
          vec2 p = d.xz / (d.y + 0.08) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
          float base = fbm(p * 0.9), detail = fbm(p * 3.1 + 4.0);
          float m = smoothstep(0.52, 0.6, base + detail * 0.18 - 0.05);
          float shade = smoothstep(0.55, 0.75, fbm(p * 0.9 + vec2(0.05, 0.12)) + detail * 0.15);
          vec3 lit = vec3(1.0, 0.99, 0.97), dark = mix(uTop, vec3(0.78, 0.82, 0.95), 0.75);
          vec3 cc = mix(lit, dark, smoothstep(0.45, 0.6, shade) * 0.8);
          float fade = smoothstep(0.02, 0.18, d.y);
          c = mix(c, cc, m * fade * 0.95);
        }
        gl_FragColor = vec4(c, 1.0); }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat); sky.frustumCulled = false; sky.renderOrder = -2; sky.userData.noAO = true;
  return sky;
}

// ---------- layered mountains ----------
function h1(x) { return Math.sin(x * 1.7 + 1.3) * 0.5 + Math.sin(x * 4.3 + 0.7) * 0.25 + Math.sin(x * 9.1 + 2.1) * 0.12 + Math.sin(x * 19.7) * 0.05; }
export const DUSTY_MOUNTAINS = [
    { r: 700, h: 150, base: 50, col: 0xc8bba6, top: 0xe2d8c6, snow: 2, seed: 3 },
    { r: 560, h: 105, base: 25, col: 0xa8957a, top: 0xc7b597, snow: 2, seed: 9 },
    { r: 430, h: 62, base: 6, col: 0x8a7558, top: 0xa48c6a, snow: 2, seed: 17 }];
export function makeMountains(custom) {
  const g = new THREE.Group(); g.userData.noAO = true;
  const layers = custom || [
    { r: 700, h: 150, base: 50, col: 0xa8c2dc, top: 0xe9f1fa, snow: 0.72, seed: 3 },
    { r: 560, h: 105, base: 25, col: 0x7d9cba, top: 0xb7cbe0, snow: 0.86, seed: 9 },
    { r: 430, h: 62, base: 6, col: 0x5d7f86, top: 0x8eaaa8, snow: 2, seed: 17 }];
  for (const L of layers) {
    const N = 360, pos = [], col = [], idx = [], c1 = new THREE.Color(L.col), c2 = new THREE.Color(L.top), cs = new THREE.Color(0xffffff), tmp = new THREE.Color();
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      let n = h1(a * 3 + L.seed) * 0.6 + h1(a * 7 + L.seed * 2) * 0.4; n = Math.max(0, n * 0.8 + 0.45);
      const peak = Math.pow(n, 1.6) * L.h + L.base;
      pos.push(x * L.r, -30, z * L.r, x * L.r, peak, z * L.r);
      col.push(c1.r, c1.g, c1.b);
      tmp.copy(c1).lerp(c2, 0.85); if (n > L.snow) tmp.lerp(cs, Math.min(1, (n - L.snow) * 6)); col.push(tmp.r, tmp.g, tmp.b);
      if (i < N) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, depthWrite: false }));
    m.renderOrder = -1; m.frustumCulled = false; m.userData.noAO = true; g.add(m);
  }
  return g;
}

// ---------- cel shading for MeshStandardMaterial ----------
// Light on a surface steps between a shadow band and a lit band instead of a smooth gradient.
const CEL_CHUNK = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
  'float dotNLr = dot( geometryNormal, directLight.direction ); float dotNL = smoothstep( 0.0, 0.08, dotNLr ) * 0.62 + smoothstep( 0.42, 0.5, dotNLr ) * 0.38;');
export function addCel(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { prev && prev(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', CEL_CHUNK); };
  const keys = (mat.userData.keys = mat.userData.keys || []); keys.push('cel'); mat.customProgramCacheKey = () => keys.join('|');
  return mat;
}

// ---------- landmarks ----------
// Original sandstone landmarks for the ancient Indian/Persian world, all modelled here in code:
//   gatewayGeos()  a carved gateway over the road into each land: two tiered piers carrying a thick cusped (scalloped)
//                  arch, a frieze on corbels, a sloping stone eave, a parapet of stepped merlons, and a small domed
//                  pavilion with a brass finial on each pier
//   brazierPedestalGeo()  the stepped stone pedestal a brass brazier stands on
//   brazierPostGeos()     a simple stone post with a brass bowl and a glow, for the toon look (or if the kit fails to load)
//   templeGeos()   the village's landmark: a small stepped-plinth temple with a curved, banded spire (shikhara),
//                  four half-spires against its faces, a ribbed crowning stone and a brass finial, and a pillared porch
// Each returns one merged geometry per material ({ stone, trim, brass, ... }), so a whole set of them draws in a few calls.
const toonCache = {};
export function celMat(color, emissive) {
  const k = color + ':' + (emissive || 0); if (toonCache[k]) return toonCache[k];
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, emissive: emissive || 0, emissiveIntensity: emissive ? 2.5 : 0 }); addCel(m);
  return (toonCache[k] = m);
}
// every part is reduced to position + normal and made non-indexed, so any mix of parts merges into one geometry
function clean(g) { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; }
function merged(list) { const g = mergeGeometries(list.map(clean)); g.computeBoundingBox(); g.computeBoundingSphere(); return g; }
function box(w, h, d, x, y, z, ws = 1) { const g = new THREE.BoxGeometry(w, h, d, ws, 1, 1); g.translate(x, y, z); return g; }
function cyl(r1, r2, h, x, y, z, seg = 10, rotY = 0) { const g = new THREE.CylinderGeometry(r1, r2, h, seg); if (rotY) g.rotateY(rotY); g.translate(x, y, z); return g; }
function lathe(prof, seg, x = 0, y = 0, z = 0) { const g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), seg); g.translate(x, y, z); return g; }
// a disc whose face looks down the z axis (scroll ends, rosettes)
function disc(r, depth, x, y, z, seg = 14) { const g = new THREE.CylinderGeometry(r, r, depth, seg); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; }
// bend a beam so its ends lift (a lintel that rises gently towards its tips)
function lift(g, k) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + x * x * k); } g.computeVertexNormals(); return g; }
// a brass pot finial (a round pot, a lotus collar and a short spire)
const POT = [[0.0, 0], [0.16, 0], [0.2, 0.05], [0.12, 0.1], [0.24, 0.22], [0.27, 0.34], [0.22, 0.46], [0.1, 0.52], [0.16, 0.57], [0.06, 0.62], [0.08, 0.7], [0.03, 0.9], [0.0, 0.98]];
function potFinial(s, x, y, z, seg = 12) { return lathe(POT.map(([r, h]) => [r * s, h * s]), seg, x, y, z); }

// a plan outline: a square of half-size 1 whose faces step out towards the middle (the stepped "ratha" plan of a temple);
// steps = [[from, out], ...] with from the half-width where each projection starts (largest first) and out how far it stands proud
function planOutline(steps) {
  const face = [[-1, 1]]; for (const [w, o] of steps) face.push([-w, face[face.length - 1][1]], [-w, 1 + o]);
  for (let i = steps.length - 1; i >= 0; i--) { const [w] = steps[i]; const z0 = i ? 1 + steps[i - 1][1] : 1; face.push([w, 1 + steps[i][1]], [w, z0]); }
  const pts = []; for (let q = 0; q < 4; q++) { const a = q * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); for (const [x, z] of face) pts.push([x * c + z * s, -x * s + z * c]); }
  return pts;   // corners repeat where faces meet; the zero-area strip they make is harmless
}
// loft an outline through rings [y, scale]: side walls (flat-shaded, like cut stone) and, if asked, a flat cap on top
function loft(outline, rings, half, cap = false) {
  const pos = [], n = outline.length, P = (r, i) => [outline[i % n][0] * r[1] * half, r[0], outline[i % n][1] * r[1] * half];
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) {
    const a = P(rings[k], i), b = P(rings[k], i + 1), c = P(rings[k + 1], i), d = P(rings[k + 1], i + 1);
    pos.push(...a, ...b, ...c, ...b, ...d, ...c);
  }
  if (cap) { const r = rings[rings.length - 1]; for (let i = 0; i < n; i++) pos.push(0, r[0], 0, ...P(r, i), ...P(r, i + 1)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

// the gateway: two piers at x = ±4.2 (the road runs along z between them) carry a thick cusped arch, a carved frieze
// on small corbels, a sloping stone eave, a parapet of stepped merlons with a raised centre panel, and a little domed
// pavilion on each pier; about 11.6 m to the tip of the finials
export function gatewayGeos() {
  const stone = [], trim = [], plaster = [], brass = [];
  for (const sx of [-1, 1]) {
    const x = sx * 4.2;
    stone.push(box(1.9, 0.5, 1.9, x, 0.25, 0), box(1.6, 0.35, 1.6, x, 0.675, 0));                 // stepped plinth
    trim.push(box(1.3, 1.35, 1.3, x, 1.525, 0), box(1.44, 0.14, 1.44, x, 2.27, 0),                 // square foot of the pier and a moulding
      cyl(0.7, 0.7, 2.3, x, 3.49, 0, 8, Math.PI / 8), cyl(0.76, 0.76, 0.14, x, 4.7, 0, 16),          // octagonal shaft, then a band
      box(1.5, 0.3, 1.5, x, 4.92, 0), box(1.3, 2.6, 1.3, x, 6.37, 0));                               // the impost the arch springs from, and the upper pier
    // a domed pavilion on the pier: a base, four slender posts, a slab eave, a drum and a plaster dome with a brass finial
    trim.push(box(1.5, 0.2, 1.5, x, 8.75, 0), box(1.8, 0.12, 1.8, x, 10.0, 0), cyl(0.6, 0.62, 0.16, x, 10.14, 0, 12));
    for (const px of [-0.56, 0.56]) for (const pz of [-0.56, 0.56]) trim.push(cyl(0.075, 0.09, 1.1, x + px, 9.4, pz, 8));
    plaster.push(lathe([[0.6, 0], [0.7, 0.15], [0.69, 0.36], [0.54, 0.6], [0.3, 0.79], [0.1, 0.9], [0.0, 0.93]], 12, x, 10.22, 0));
    brass.push(potFinial(0.62, x, 11.1, 0, 10));
  }
  // the arch: a stone screen 1 m thick between the upper piers, its opening cut in seven scallops
  {
    const x0 = 3.55, y0 = 5.07, y1 = 7.6, rise = 1.95, N = 7, P = t => new THREE.Vector2(-x0 + 2 * x0 * t, y0 + rise * Math.pow(Math.sin(Math.PI * t), 0.7));
    const sh = new THREE.Shape(); sh.moveTo(-x0, y1); sh.lineTo(-x0, y0);
    for (let i = 0; i < N; i++) {
      const a = P(i / N), b = P((i + 1) / N), m = P((i + 0.5) / N), tg = b.clone().sub(a).normalize(), out = new THREE.Vector2(-tg.y, tg.x);   // away from the opening
      sh.quadraticCurveTo(m.x + out.x * 0.46, m.y + out.y * 0.46, b.x, b.y);
    }
    sh.lineTo(x0, y1); sh.lineTo(-x0, y1);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 1.0, bevelEnabled: false, curveSegments: 5 }); g.translate(0, 0, -0.5); trim.push(g);
  }
  for (const x of [-2.35, 2.35]) trim.push(disc(0.3, 1.12, x, 7.0, 0, 14), disc(0.15, 1.2, x, 7.0, 0, 10));   // rosettes in the spandrels
  // the frieze on its corbels, the sloping eave over it and the parapet on top
  trim.push(box(10.0, 0.55, 1.4, 0, 7.875, 0));
  for (let x = -4.5; x <= 4.51; x += 1.5) for (const z of [-0.82, 0.82]) trim.push(box(0.2, 0.32, 0.3, x, 7.72, z));
  { const g = new THREE.BoxGeometry(10.8, 0.14, 2.3, 1, 1, 4); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - Math.abs(p.getZ(i)) * 0.28); g.computeVertexNormals(); g.translate(0, 8.3, 0); trim.push(g); }
  trim.push(box(9.8, 0.42, 1.0, 0, 8.52, 0));
  for (const x of [-3.0, -2.33, -1.66, 1.66, 2.33, 3.0]) trim.push(box(0.44, 0.32, 0.3, x, 8.89, 0), box(0.28, 0.22, 0.3, x, 9.16, 0), cyl(0.0, 0.15, 0.24, x, 9.39, 0, 4, Math.PI / 4));   // stepped merlons
  trim.push(box(2.3, 0.85, 1.0, 0, 9.15, 0), box(2.5, 0.14, 1.12, 0, 9.64, 0), disc(0.3, 1.1, 0, 9.12, 0, 14));   // the raised centre panel with a rosette
  brass.push(potFinial(1.0, 0, 9.71, 0));
  return { stone: merged(stone), trim: merged(trim), plaster: merged(plaster), brass: merged(brass) };
}
// a brazier's stone pedestal; the brazier stands on its top, 0.87 m up
export const PEDESTAL_TOP = 0.87;
export function brazierPedestalGeo() { return merged([box(1.05, 0.22, 1.05, 0, 0.11, 0), box(0.8, 0.53, 0.8, 0, 0.485, 0), box(0.96, 0.12, 0.96, 0, 0.81, 0)]); }
// the toon look's brazier: a stone pedestal, a shallow brass bowl and a warm glow in it
export function brazierPostGeos() {
  return { trim: brazierPedestalGeo(), brass: merged([cyl(0.12, 0.2, 0.3, 0, PEDESTAL_TOP + 0.15, 0, 10), lathe([[0.1, 0], [0.42, 0.12], [0.55, 0.34], [0.5, 0.36], [0.0, 0.3]], 12, 0, PEDESTAL_TOP + 0.28, 0)]),
    glow: merged([lathe([[0.0, 0], [0.4, 0.02], [0.22, 0.32], [0.0, 0.55]], 8, 0, PEDESTAL_TOP + 0.6, 0)]) };
}
// the village temple: plinth 10 m square, spire tip about 17 m up; the door faces +z
export function templeGeos() {
  const stone = [], trim = [], brass = [], dark = [];
  const plan3 = planOutline([[0.36, 0.08]]), plan5 = planOutline([[0.62, 0.06], [0.3, 0.13]]);
  // the plinth: three stepped tiers, and steps up to the door
  stone.push(loft(plan3, [[0, 1], [0.5, 1], [0.5, 0.92], [0.98, 0.92], [0.98, 0.84], [1.45, 0.84]], 5.0, true));
  for (let k = 0; k < 3; k++) stone.push(box(2.4, 0.49 * (k + 1), 0.55, 0, 0.245 * (k + 1), 5.95 - k * 0.5));
  // the sanctum's walls, with mouldings at the foot and a cornice at the top
  stone.push(loft(plan5, [[1.45, 1.1], [1.72, 1.1], [1.72, 1.04], [1.95, 1.04], [1.95, 1.0], [5.0, 1.0]], 2.9));
  trim.push(loft(plan5, [[5.0, 1.0], [5.0, 1.08], [5.36, 1.08], [5.36, 0.98]], 2.9));
  // the spire: nine bands, each with a small projecting ledge, curving inwards towards the top
  const H = 7.8, NB = 9, sc = t => 0.98 - 0.56 * Math.pow(t, 1.6), rings = [];
  for (let b = 0; b < NB; b++) {
    const t0 = b / NB, t1 = (b + 1) / NB, y0 = 5.36 + t0 * H, y1 = 5.36 + t1 * H;
    rings.push([y0, sc(t0) * 1.045], [y0 + 0.1, sc(t0)], [y1 - 0.16, sc(t1)], [y1 - 0.16, sc(t1) * 1.045]);
  }
  rings.push([5.36 + H, sc(1) * 1.045], [5.36 + H, sc(1) * 0.8]);
  trim.push(loft(planOutline([[0.4, 0.12]]), rings, 2.9, true));
  const top = 5.36 + H;
  // four half-spires leaning on the main one, over the middle of each face
  for (let q = 0; q < 4; q++) {
    const rr = [], h = 3.6, s = t => 1 - 0.5 * Math.pow(t, 1.5);
    for (let b = 0; b < 4; b++) { const t0 = b / 4, t1 = (b + 1) / 4; rr.push([5.36 + t0 * h, s(t0) * 1.06], [5.36 + t0 * h + 0.08, s(t0)], [5.36 + t1 * h - 0.1, s(t1)]); }
    rr.push([5.36 + h, s(1) * 1.06], [5.36 + h, 0]);
    const g = loft(planOutline([]), rr, 0.95); const a = q * Math.PI / 2; g.translate(0, 0, 2.55); g.rotateY(a); trim.push(g);
    const am = lathe([[0.0, 0], [0.3, 0.02], [0.42, 0.14], [0.3, 0.27], [0.0, 0.3]], 10); am.translate(0, 5.36 + h, 2.55); am.rotateY(a); trim.push(am);
  }
  // the crowning stone: a neck, then a flat ribbed disc, then the brass pot finial
  trim.push(cyl(0.85, 0.95, 0.35, 0, top + 0.17, 0, 12));
  { const g = lathe([[0.7, 0], [1.15, 0.08], [1.38, 0.3], [1.38, 0.42], [1.15, 0.64], [0.7, 0.72]], 40), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const seg = Math.round((Math.atan2(v.x, v.z) / (Math.PI * 2) + 1) * 40) % 2; const k = seg ? 0.93 : 1.0; p.setXYZ(i, v.x * k, v.y, v.z * k); }
    g.computeVertexNormals(); g.translate(0, top + 0.35, 0); trim.push(g); }
  trim.push(cyl(0.5, 0.62, 0.22, 0, top + 1.18, 0, 12));
  brass.push(potFinial(2.0, 0, top + 1.28, 0, 14));
  // the doorway and its pillared porch on the front
  const fz = 2.9 * 1.13;
  dark.push(box(1.3, 2.2, 0.05, 0, 3.05, fz + 0.01));
  trim.push(box(0.26, 2.45, 0.3, -0.78, 3.17, fz + 0.06), box(0.26, 2.45, 0.3, 0.78, 3.17, fz + 0.06), box(1.9, 0.3, 0.34, 0, 4.42, fz + 0.06));
  for (const x of [-1.05, 1.05]) trim.push(box(0.5, 0.28, 0.5, x, 1.59, 4.25), cyl(0.2, 0.2, 2.3, x, 2.88, 4.25, 8, Math.PI / 8),
    lathe([[0.2, 0], [0.3, 0.1], [0.32, 0.22], [0.22, 0.3], [0.36, 0.36]], 10, x, 4.0, 4.25), box(0.62, 0.16, 0.62, x, 4.44, 4.25));
  trim.push(box(3.0, 0.3, 1.9, 0, 4.67, 3.95), box(2.6, 0.22, 1.5, 0, 4.93, 3.95));
  brass.push(potFinial(0.7, 0, 5.04, 3.95, 10));
  return { stone: merged(stone), trim: merged(trim), brass: merged(brass), dark: merged(dark) };
}

// ---------- post: depth of field, grading, NaN guard ----------
export const DOFShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 1500 }, uFocus: { value: 8 }, uRange: { value: 45 }, uMax: { value: 5 }, uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) }, uTime: { value: 0 }, uHaze: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse, tDepth; uniform float uNear, uFar, uFocus, uRange, uMax, uTime, uHaze; uniform vec2 uTexel; varying vec2 vUv;
    float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
    float coc(float d){ return clamp((d - uFocus - 3.0) / uRange, 0.0, 1.0) * uMax; }
    vec4 safe(vec4 c){ return (any(isnan(c)) || any(isinf(c))) ? vec4(0.0, 0.0, 0.0, 1.0) : c; }
    void main(){
      float d = lin(texture2D(tDepth, vUv).x);
      // heat haze: a faint shimmer over the distance, strongest in a band round the horizon; near things stay sharp
      vec2 uv0 = vUv;
      if (uHaze > 0.0) {
        float k = smoothstep(35.0, 120.0, d) * (1.0 - smoothstep(700.0, 1300.0, d)) * smoothstep(0.15, 0.45, vUv.y) * (1.0 - smoothstep(0.55, 0.75, vUv.y)) * uHaze;
        vec2 off = vec2(sin(vUv.y * 160.0 + uTime * 5.0) * 0.6 + sin(vUv.x * 90.0 - uTime * 3.1) * 0.4, sin(vUv.x * 120.0 + uTime * 4.3)) * 0.0011 * k;
        if (lin(texture2D(tDepth, vUv + off).x) > 30.0) uv0 = vUv + off;
      }
      vec4 c = safe(texture2D(tDiffuse, uv0)); float r = coc(d);
      if (r < 0.4) { gl_FragColor = c; return; }
      vec4 acc = c; float wsum = 1.0;
      for (int i = 0; i < 16; i++) {
        float fi = float(i), a = fi * 2.39996, rr = sqrt((fi + 0.5) / 16.0) * r;
        vec2 uv = vUv + vec2(cos(a), sin(a)) * rr * uTexel;
        float sd = lin(texture2D(tDepth, uv).x), sr = coc(sd);
        float w = sd < uFocus + 2.0 ? 0.0 : smoothstep(0.0, 1.0, sr / max(r, 0.001) + 0.3);
        acc += safe(texture2D(tDiffuse, uv)) * w; wsum += w;
      }
      gl_FragColor = acc / wsum; }`
};
export const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = (any(isnan(c)) || any(isinf(c))) ? vec4(0.0, 0.0, 0.0, 1.0) : max(c, vec4(0.0)); }`
};
// colour grade in display space: richer colour, cool shadows, warm highlights, a soft vignette
export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.14 }, uVig: { value: 0.28 }, uAwaken: { value: 0 }, uContrast: { value: 0.18 }, uWarmCool: { value: 1 }, uGrain: { value: 0 }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uVig, uAwaken, uContrast, uWarmCool, uGrain, uTime; varying vec2 vUv;
    void main(){ vec4 t = texture2D(tDiffuse, vUv); vec3 c = t.rgb; float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat);
      c += (vec3(-0.012, 0.0, 0.03) * (1.0 - smoothstep(0.0, 0.5, l)) + vec3(0.025, 0.012, -0.01) * smoothstep(0.55, 1.0, l)) * uWarmCool;
      c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
      c += (fract(sin(dot(vUv * 731.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uGrain;
      vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * uVig * 2.2; c *= v;
      c = mix(c, c * vec3(1.06, 1.02, 0.9), uAwaken * 0.5);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a); }`
};
