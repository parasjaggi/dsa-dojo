// Dojo World graphics: procedural textures, terrain, sky, vegetation, props, particles and sprites.
// Everything here is generated in code at load time, so the world needs no 3D asset files.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CURL_GLSL } from './impact.js';

export function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Smooth value noise and fractal noise for terrain height and texture variation.
function hash2(x, z) { let h = (x * 374761393 + z * 668265263) >>> 0; h = ((h ^ (h >>> 13)) * 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// Tileable noise: the lattice wraps every p cells, so a texture made from it repeats without seams.
function vnoiseP(x, z, p) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf), w = k => ((k % p) + p) % p;
  const a = hash2(w(xi), w(zi)), b = hash2(w(xi + 1), w(zi)), c = hash2(w(xi), w(zi + 1)), d = hash2(w(xi + 1), w(zi + 1));
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbmTile(x, z, p, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoiseP(x * f, z * f, p * f); f *= 2; a *= 0.5; } return s; }
export function fbm(x, z, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }

// Biomes give each land its own look: ground colours, tree kind, ambient particles, fog and sky tint.
export const BIOMES = [
  { name: 'meadow',  g1: 0x55913c, g2: 0x8dbb50, path: 0x9a7f5a, tree: 'round',   leaf: 0x3f7a35, fx: 'fireflies', fog: 0xcfe3f2, rock: 0x8a8580 },
  { name: 'bamboo',  g1: 0x3f6b3a, g2: 0x5f8a45, path: 0x8a7a5a, tree: 'bamboo',  leaf: 0x6a9a3a, fx: 'leaves',    fog: 0xd6e8cf, rock: 0x7a7a70 },
  { name: 'canyon',  g1: 0xb0703f, g2: 0xd09a5a, path: 0xc9a77a, tree: 'cactus',  leaf: 0x5a8a45, fx: 'dust',      fog: 0xf2dcc0, rock: 0xa0603a },
  { name: 'snow',    g1: 0xcfd8e6, g2: 0xf2f6fb, path: 0x9aa6b6, tree: 'pine',    leaf: 0x2f5a45, fx: 'snow',      fog: 0xdbe6f5, rock: 0x8a96a6 },
  { name: 'volcano', g1: 0x3a2a2a, g2: 0x5a3a30, path: 0x6a4a3a, tree: 'dead',    leaf: 0x2a1a14, fx: 'embers',    fog: 0x9a5a48, rock: 0x2a2224, lava: true },
  { name: 'crystal', g1: 0x3a3a6a, g2: 0x5a4a8a, path: 0x7a6a9a, tree: 'crystal', leaf: 0x8ad0ff, fx: 'motes',     fog: 0xb8b0e8, rock: 0x4a4a7a },
  { name: 'autumn',  g1: 0x8a6a3a, g2: 0xb0803a, path: 0x9a7a5a, tree: 'round',   leaf: 0xd0602a, fx: 'leaves',    fog: 0xf2d6b8, rock: 0x8a7a6a },
  { name: 'swamp',   g1: 0x3a4a30, g2: 0x4a5a3a, path: 0x5a5a40, tree: 'dead',    leaf: 0x4a5a30, fx: 'spores',    fog: 0xa8b8a0, rock: 0x5a5a50 }
];

// ---------- textures ----------
function canvasTex(size, draw, srgb, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Ground detail: an albedo grain map (multiplied over vertex colours) and a roughness map with smoother patches.
export function groundTextures() {
  const r = rng(5);
  const map = canvasTex(512, (g, N) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 26000; i++) { const v = 200 + r() * 55 | 0, s = 1 + r() * 2.5; g.fillStyle = `rgba(${v},${v},${v},0.55)`; g.fillRect(r() * N, r() * N, s, s); }
    for (let i = 0; i < 500; i++) { g.strokeStyle = `rgba(150,150,150,${0.15 + r() * 0.25})`; g.lineWidth = 1; const x = r() * N, y = r() * N; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y - 4 - r() * 8); g.stroke(); }
  }, true, 40);
  const roughnessMap = canvasTex(256, (g, N) => {
    g.fillStyle = 'rgb(0,230,0)'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 60; i++) { const x = r() * N, y = r() * N, rad = 6 + r() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(0,120,0,0.9)'); gr.addColorStop(1, 'rgba(0,120,0,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  }, false, 40);
  const normalMap = noiseNormalMap(256, 9, 2.2, 40);
  return { map, roughnessMap, normalMap };
}
// Surface imperfections: a tangent-space normal map made from noise (bumps, pits and, for stone, chiselled seams).
function noiseNormalMap(N, seed, strength, repeat, bricks) {
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = fbmTile(x / N * 8 + seed * 8, y / N * 8 + seed * 8, 8, 4) + fbmTile(x / N * 32, y / N * 32, 32, 2) * 0.35;
    if (bricks) { const row = Math.floor(y / 32), bx = (x + (row % 2 ? 0 : 24)) % 48, by = y % 32; if (by < 2 || bx < 2) v -= 0.5; }
    h[y * N + x] = v;
  }
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const H = (xx, yy) => h[((yy + N) % N) * N + ((xx + N) % N)];
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength, l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); return t;
}
// Rune ring texture used as the emissive map on shrines and gates.
export function runeTexture(color = '#7fe8ff') {
  const r = rng(17);
  return canvasTex(256, (g, N) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.strokeStyle = color; g.lineWidth = 3; g.shadowColor = color; g.shadowBlur = 8;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(N / 2, N / 2, N * (0.2 + k * 0.12), 0, Math.PI * 2); g.stroke(); }
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, rr = N * 0.38; g.save(); g.translate(N / 2 + Math.cos(a) * rr, N / 2 + Math.sin(a) * rr); g.rotate(a); g.beginPath(); const t = r() * 3 | 0; if (t === 0) { g.moveTo(-6, -6); g.lineTo(6, 6); g.moveTo(6, -6); g.lineTo(-6, 6); } else if (t === 1) { g.arc(0, 0, 5, 0, Math.PI * 1.5); } else { g.moveTo(-6, 0); g.lineTo(0, -7); g.lineTo(6, 0); } g.stroke(); g.restore(); }
  }, true);
}
// Stone texture for shrines, gates and rocks: albedo with cracks plus a roughness map.
export function stoneTextures() {
  const r = rng(23);
  const map = canvasTex(256, (g, N) => {
    g.fillStyle = '#9a948c'; g.fillRect(0, 0, N, N);
    for (let i = 0; i < 6000; i++) { const v = 120 + r() * 70 | 0; g.fillStyle = `rgba(${v},${v - 4},${v - 8},0.5)`; g.fillRect(r() * N, r() * N, 2, 2); }
    g.strokeStyle = 'rgba(40,36,34,0.6)'; g.lineWidth = 2; for (let y = 0; y < N; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(N, y); g.stroke(); for (let x = (y / 32) % 2 ? 0 : 24; x < N; x += 48) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } }
  }, true, 2);
  const roughnessMap = canvasTex(128, (g, N) => { g.fillStyle = 'rgb(0,215,0)'; g.fillRect(0, 0, N, N); for (let i = 0; i < 2000; i++) { const v = 170 + r() * 80 | 0; g.fillStyle = `rgb(0,${v},0)`; g.fillRect(r() * N, r() * N, 2, 2); } }, false, 2);
  const normalMap = noiseNormalMap(256, 23, 4, 2, true);
  return { map, roughnessMap, normalMap };
}

// ---------- sky ----------
export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color(0x26305e) }, uHorizon: { value: new THREE.Color(0xf0a070) }, uSunDir: { value: new THREE.Vector3(0.4, 0.25, -0.88).normalize() }, uSun: { value: new THREE.Color(0xffd2a0) } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 uTop, uHorizon, uSun; uniform vec3 uSunDir; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, -0.2, 1.0); vec3 c = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
        float s = max(dot(normalize(vDir), uSunDir), 0.0); c += uSun * (pow(s, 600.0) * 6.0 + pow(s, 8.0) * 0.45);
        float cl = sin(vDir.x * 9.0 + vDir.z * 3.0) * sin(vDir.z * 7.0) * 0.5 + 0.5; c = mix(c, c * 1.12 + 0.03, smoothstep(0.6, 0.95, cl) * smoothstep(0.05, 0.3, h) * (1.0 - smoothstep(0.4, 0.8, h)));
        gl_FragColor = vec4(c, 1.0); }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat); sky.frustumCulled = false; sky.renderOrder = -1;
  return sky;
}

// ---------- vegetation and props (instanced so thousands cost few draw calls) ----------
function lumpy(r, detail, seed, amp = 0.22) {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = fbm(v.x * 1.7 + seed, v.z * 1.7 + v.y * 1.3 - seed, 3); v.multiplyScalar(1 + (n - 0.5) * amp * 2); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;
}
function mergeAll(list) { return mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g), false); }
export function treeKit(kind, leafColor) {
  const leaf = new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.8, flatShading: true });
  const bark = new THREE.MeshStandardMaterial({ color: 0x5a3e2a, roughness: 0.95, flatShading: true, map: barkTexture() });
  let trunk, crown, crownMat = leaf, sss = 0.7;
  if (kind === 'pine') {
    trunk = new THREE.CylinderGeometry(0.15, 0.28, 2, 8); trunk.translate(0, 1, 0);
    crown = mergeAll([0, 1, 2, 3].map(k => { const c = new THREE.ConeGeometry(1.6 - k * 0.33, 1.9, 9, 2); c.translate(0, 1.7 + k * 0.95, 0); return c; }));
  } else if (kind === 'bamboo') {
    trunk = mergeAll([0, 1, 2].map(k => { const c = new THREE.CylinderGeometry(0.07, 0.09, 5.4 - k * 0.6, 7, 6); c.translate(Math.cos(k * 2.1) * 0.35, 2.7 - k * 0.3, Math.sin(k * 2.1) * 0.35); return c; }));
    crown = mergeAll([0, 1, 2, 3].map(k => { const c = lumpy(0.55, 1, k * 3); c.scale(1, 0.5, 1); c.translate(Math.cos(k * 1.6) * 0.5, 4.4 + k * 0.25, Math.sin(k * 1.6) * 0.5); return c; }));
  } else if (kind === 'cactus') {
    trunk = new THREE.CapsuleGeometry(0.36, 2, 4, 10); trunk.translate(0, 1.3, 0);
    crown = mergeAll([-1, 1].map(sd => { const a = new THREE.CapsuleGeometry(0.22, 0.7, 3, 8); a.translate(sd * 0.62, 1.7 + sd * 0.2, 0); const b = new THREE.CapsuleGeometry(0.2, 0.4, 3, 8); b.rotateZ(Math.PI / 2); b.translate(sd * 0.4, 1.2 + sd * 0.2, 0); return mergeAll([a, b]); }));
    crownMat = trunkMatFor(leafColor); sss = 0.2; trunk.userData.useCrownMat = true;
  } else if (kind === 'dead') {
    trunk = new THREE.CylinderGeometry(0.12, 0.3, 3.2, 7, 4); trunk.translate(0, 1.6, 0);
    crown = mergeAll([0, 1, 2, 3].map(k => { const c = new THREE.CylinderGeometry(0.03, 0.09, 1.5, 5); c.translate(0, 0.75, 0); c.rotateZ(0.9 * (k % 2 ? 1 : -1)); c.rotateY(k * 1.7); c.translate(0, 2.2 + k * 0.3, 0); return c; }));
    crownMat = bark; sss = 0;
  } else if (kind === 'crystal') {
    trunk = new THREE.OctahedronGeometry(0.5, 0); trunk.translate(0, 0.4, 0);
    crown = mergeAll([0, 1, 2, 3].map(k => { const c = new THREE.OctahedronGeometry(0.55 + (k % 2) * 0.3, 0); c.scale(0.6, 2.2, 0.6); c.rotateZ((k - 1.5) * 0.35); c.rotateY(k * 1.4); c.translate(Math.cos(k * 1.4) * 0.3, 1.3, Math.sin(k * 1.4) * 0.3); return c; }));
    crownMat = new THREE.MeshStandardMaterial({ color: 0x1a2a4a, emissive: leafColor, emissiveIntensity: 1.6, roughness: 0.12, metalness: 0.3, flatShading: true }); sss = 0;
  } else {
    trunk = new THREE.CylinderGeometry(0.18, 0.32, 2.2, 8, 3); trunk.translate(0, 1.1, 0);
    crown = mergeAll([[0, 2.9, 0, 1.35], [0.8, 2.5, 0.3, 0.95], [-0.7, 2.6, -0.4, 1.0], [0.1, 3.6, -0.2, 0.9]].map(([x, y, z, r], k) => { const c = lumpy(r, 2, k * 5.3); c.translate(x, y, z); return c; }));
  }
  if (sss) addTranslucency(crownMat, sss);
  addOccluderFade(crownMat); if (crownMat !== bark) addOccluderFade(bark);
  addWind(crownMat); if (kind === 'bamboo') addWind(bark);
  return { parts: [[trunk, kind === 'crystal' || trunk.userData.useCrownMat ? crownMat : bark], [crown, crownMat]] };
}
function trunkMatFor(c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, flatShading: true }); }
let _bark = null;
function barkTexture() {
  if (_bark) return _bark; const r = rng(61);
  _bark = canvasTex(128, (g, N) => { g.fillStyle = '#b8a89a'; g.fillRect(0, 0, N, N); for (let i = 0; i < 90; i++) { const x = r() * N, v = 110 + r() * 60 | 0; g.strokeStyle = `rgb(${v},${v - 10},${v - 20})`; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - .5) * 10, N / 3, x + (r() - .5) * 10, N * 2 / 3, x + (r() - .5) * 6, N); g.stroke(); } }, true);
  return _bark;
}

// Shared animated uniforms: wind time and strength.
export const WIND = { uTime: { value: 0 }, uWind: { value: 1 } };
// Wind animation: bends vertices by their height above the root, with a per-instance phase so trees sway out of step.
export function addWind(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r);
    sh.uniforms.uTime = WIND.uTime; sh.uniforms.uWind = WIND.uWind;
    sh.vertexShader = 'uniform float uTime, uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3]);
      #else
        vec3 ip = vec3(0.0);
      #endif
      float hh = max(position.y, 0.0);
      float gust = 0.6 + 0.4 * sin(uTime * 0.35 + ip.x * 0.02);
      transformed.x += (sin(uTime * 1.3 + ip.x * 0.21 + ip.z * 0.17) * 0.7 + sin(uTime * 3.1 + ip.x) * 0.15) * hh * hh * 0.011 * uWind * gust;
      transformed.z += cos(uTime * 1.1 + ip.z * 0.19) * hh * hh * 0.007 * uWind * gust;`);
  };
  keyed(mat, 'wind');
}
// Each shader tweak adds to the material's program key, so materials with different tweaks never share a compiled program.
function keyed(mat, k) { (mat.userData.keys = mat.userData.keys || []).push(k); mat.customProgramCacheKey = () => mat.userData.keys.join('|'); }
// See-through occluders: trees and rocks between the camera and the player dissolve with a dither pattern,
// the way third-person games keep the hero visible in a forest.
export const OCCLUDE = { uPlayerView: { value: new THREE.Vector3(0, 0, -10) } };
export function addOccluderFade(mat) {
  const prev = mat.onBeforeCompile; keyed(mat, 'occ');
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r); sh.uniforms.uPlayerView = OCCLUDE.uPlayerView;
    sh.fragmentShader = 'uniform vec3 uPlayerView;\n' + sh.fragmentShader.replace('void main() {', `void main() {
      { vec3 fp = -vViewPosition; vec3 pv = uPlayerView; float t = dot(fp, pv) / dot(pv, pv);
        float lat = length(fp - pv * clamp(t, 0.0, 1.0));
        float near = 1.0 - smoothstep(2.5, 6.0, length(fp));
        float block = (t > 0.05 && t < 0.9) ? 1.0 - smoothstep(1.8, 3.4, lat) : 0.0;
        float fade = max(near, block);
        vec2 dc = floor(gl_FragCoord.xy); float dith = fract(dot(dc, vec2(0.0671, 0.00584)) * 52.98);
        if (fade > dith) discard; }`);
  };
}
// Subsurface scattering (approximate): light that passes through thin leaves, cloth and skin when the sun is behind them.
export function addTranslucency(mat, strength = 0.6, tint = null) {
  mat.userData.sss = strength; keyed(mat, 'sss' + strength + (tint || ''));
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      #if NUM_DIR_LIGHTS > 0
        vec3 sssV = -normalize(vViewPosition);
        float sssB = pow(clamp(dot(sssV, directionalLights[0].direction), 0.0, 1.0), 5.0);
        float sssW = 0.35 + 0.65 * (1.0 - abs(dot(normal, directionalLights[0].direction)));
        outgoingLight += diffuseColor.rgb * ${tint ? `vec3(${tint.join(',')})` : 'vec3(1.25, 1.1, 0.7)'} * directionalLights[0].color * sssB * sssW * ${strength.toFixed(2)};
      #endif
      #include <opaque_fragment>`);
  };
}
// Fresnel: surfaces show more reflection and rim light at grazing angles.
export function addFresnelAlpha(mat, faceOn = 0.72, grazing = 0.06) {
  keyed(mat, 'fa' + faceOn + grazing);
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `float frs = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 4.0); diffuseColor.a = mix(${faceOn.toFixed(2)}, ${grazing.toFixed(2)}, frs);\n#include <opaque_fragment>`); };
}
export function addFresnelRim(mat, color, power = 2.5, strength = 1.6) {
  const c = new THREE.Color(color), prev = mat.onBeforeCompile; keyed(mat, 'rim' + c.getHex() + power + strength);
  mat.onBeforeCompile = (sh, r) => { prev && prev(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight += vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), ${power.toFixed(1)}) * ${strength.toFixed(2)};\n#include <opaque_fragment>`); };
}

export function scatterInstanced(kit, transforms, castShadow = true) {
  const group = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const [geo, mat] of kit.parts) {
    const im = new THREE.InstancedMesh(geo, mat, transforms.length);
    transforms.forEach((t, i) => { q.setFromAxisAngle(up, t.r); s.set(t.s, t.s * (t.sy || 1), t.s); p.set(t.x, t.y, t.z); m.compose(p, q, s); im.setMatrixAt(i, m); });
    im.castShadow = castShadow; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
  }
  return group;
}

// ---------- GPU particles ----------
// Ambient particles live in a box that follows the camera; the vertex shader moves and wraps them, so the CPU does nothing per particle.
export function ambientParticles(count = 1500) {
  const geo = new THREE.BufferGeometry(), r = rng(41), seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seed.set([r(), r(), r(), r()], i * 4);
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(1, 0.9, 0.5) }, uMode: { value: 0 }, uPix: { value: 1 }, uGlow: { value: 2.5 } },
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uMode, uPix; uniform vec3 uCenter; varying float vA;
      void main(){
        vec3 box = vec3(60.0, 14.0, 50.0);
        vec3 p = aSeed.xyz * box;
        float t = uTime * (0.3 + aSeed.w * 0.7);
        if (uMode < 0.5) { p += vec3(sin(t + aSeed.w * 30.0) * 1.5, sin(t * 1.3 + aSeed.x * 20.0) * 0.8, cos(t * 0.9 + aSeed.y * 25.0) * 1.5); }       // fireflies / motes drift
        else if (uMode < 1.5) { p.y = box.y - mod(t * 2.5 + aSeed.y * box.y, box.y); p.x += sin(t * 2.0 + aSeed.z * 10.0) * 1.2; }                       // falling (snow, leaves, spores)
        else { p.y = mod(t * 2.0 + aSeed.y * box.y, box.y); p.x += sin(t * 3.0 + aSeed.z * 10.0) * 0.6; }                                                // rising (embers, dust)
        p = uCenter - box * vec3(0.5, 0.15, 0.5) + mod(p - uCenter + box * vec3(0.5, 0.15, 0.5), box);
        vA = 0.5 + 0.5 * sin(uTime * 3.0 + aSeed.w * 50.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = min(uPix * (1.0 + aSeed.z * 2.0) * (40.0 / -mv.z), 6.0 * uPix); vA *= smoothstep(2.0, 3.5, -mv.z);   // never a big blurred disc right in front of the camera
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uGlow; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; if (a < 0.02) discard; gl_FragColor = vec4(uColor * uGlow * a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; return pts;
}
// Golden dust motes hanging in the low sun: they drift slowly round the hero and light up when the camera looks
// towards the sun (light scattering forward through the dust), so they read as motes in the sunbeams.
export function sunMotes(count = 900) {
  const geo = new THREE.BufferGeometry(), r = rng(57), seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seed.set([r(), r(), r(), r()], i * 4);
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uPix: { value: 1 }, uColor: { value: new THREE.Color(0xffd38a) } },
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uPix; uniform vec3 uCenter, uSunDir; varying float vA;
      void main(){
        vec3 box = vec3(36.0, 9.0, 36.0), p = aSeed.xyz * box; float t = uTime * (0.08 + aSeed.w * 0.12);
        p += vec3(sin(t * 2.0 + aSeed.w * 40.0) * 1.2, sin(t * 1.7 + aSeed.x * 30.0) * 0.5, cos(t * 1.5 + aSeed.y * 35.0) * 1.2);
        p = uCenter - box * vec3(0.5, 0.1, 0.5) + mod(p - uCenter + box * vec3(0.5, 0.1, 0.5), box);
        vec3 toCam = normalize(cameraPosition - p);
        float beam = pow(max(0.0, dot(-toCam, uSunDir)), 3.0);                       // forward scattering: bright looking into the sun
        vA = (0.04 + 0.96 * beam) * (0.55 + 0.45 * sin(uTime * 1.3 + aSeed.w * 60.0));   // only in the sunbeams
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = min(uPix * (0.8 + aSeed.z * 1.6) * (30.0 / -mv.z), 4.0 * uPix); vA *= smoothstep(2.0, 3.5, -mv.z); gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; if (a < 0.015) discard; gl_FragColor = vec4(uColor * 1.8 * a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.userData.noAO = true; return pts;
}
export const FX_MODE = { fireflies: [0, 0xfff0a0, 3], motes: [0, 0x9ad8ff, 3], leaves: [1, 0xd8a050, 1.2], snow: [1, 0xffffff, 1.4], spores: [1, 0xb8e070, 2], embers: [2, 0xff7a20, 4], dust: [2, 0xffd8a0, 1] };

// Burst sparks: a pool of bursts; each one is a start time and an origin, the shader does the rest.
export function burstPool(n = 6, count = 180) {
  const group = new THREE.Group(), r = rng(99), bursts = [];
  for (let k = 0; k < n; k++) {
    const geo = new THREE.BufferGeometry(), dir = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { const th = r() * Math.PI * 2, ph = r() * Math.PI * 0.5, sp = 3 + r() * 6; dir.set([Math.cos(th) * Math.cos(ph) * sp, Math.sin(ph) * sp + 2, Math.sin(th) * Math.cos(ph) * sp, r()], i * 4); }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uAge: { value: 99 }, uOrigin: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(1, 0.7, 0.3) }, uPix: { value: 1 }, uScale: { value: 1 } },
      vertexShader: CURL_GLSL + `attribute vec4 aDir; uniform float uAge, uPix, uScale; uniform vec3 uOrigin; varying float vA;
        void main(){ float t = uAge * (0.6 + aDir.w * 0.7); vec3 p = uOrigin + aDir.xyz * t * uScale - vec3(0.0, 9.0 * t * t, 0.0);
          p += curlN(p * 1.7 + aDir.w * 9.0, uAge * 3.0) * t * t * 1.6 * uScale;   // the sparks swirl as they slow (curl noise)
          vA = clamp(1.0 - t / 0.7, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = min(uPix * (0.6 + aDir.w * 0.9) * (30.0 / -mv.z), uPix * 6.0) * vA; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.1, d) * vA; if (a < 0.02) discard; gl_FragColor = vec4(uColor * vec3(1.0, 0.82, 0.62) * 2.4 * a, a); }   // small warm embers that bloom a little, not white orbs`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; group.add(pts); bursts.push(mat);
  }
  let i = 0;
  return {
    group,
    fire(pos, color = 0xffb347, scale = 1) { const m = bursts[i++ % bursts.length]; m.uniforms.uOrigin.value.copy(pos); m.uniforms.uAge.value = 0; m.uniforms.uColor.value.set(color); m.uniforms.uScale.value = scale; },
    update(dt, pix) { bursts.forEach(m => { m.uniforms.uAge.value += dt; m.uniforms.uPix.value = pix; }); }
  };
}

// ---------- sprites ----------
// A character picture stood up in the world. It casts a cut-out shadow, and its colours can be hue-rotated in the shader.
// opts.normal: a normal map made from the picture (tools/monsters/make_normals.py); the realistic look lights the
// monster with it, so the sun shades one side, and it dims the painted self-glow so the scene's light does the work
export function makeSprite(texture, height, hueDeg = 0, opts = {}) {
  const ar = texture.image ? texture.image.width / texture.image.height : 0.7;
  const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0, 0.5, 0);
  const hue = { value: hueMatrix(hueDeg) }, flash = { value: 0 }, flashCol = { value: new THREE.Color(1, 1, 1) }, tint = { value: new THREE.Color(1, 1, 1) };
  const mat = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.45, side: THREE.DoubleSide, roughness: opts.normal ? 0.68 : 0.75, metalness: 0, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: opts.normal ? 0.07 : 0.32 });
  if (opts.normal) { mat.normalMap = opts.normal; mat.normalScale.set(1.15, 1.15); }
  const sat = opts.normal ? 0.86 : 1.0;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uHue = hue; sh.uniforms.uFlash = flash; sh.uniforms.uFlashCol = flashCol; sh.uniforms.uTint = tint;
    sh.fragmentShader = 'uniform mat3 uHue; uniform float uFlash; uniform vec3 uTint, uFlashCol;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>\n diffuseColor.rgb = clamp(uHue * diffuseColor.rgb, 0.0, 1.0) * uTint;\n diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, ${sat.toFixed(2)});`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = clamp(uHue * totalEmissiveRadiance, 0.0, 1.0) * uTint + uFlashCol * uFlash;');
  };
  mat.customProgramCacheKey = () => 'sprite' + sat;
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = !!opts.normal;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: texture, alphaTest: 0.45, side: THREE.DoubleSide });
  mesh.scale.set(height * ar, height, 1);
  return { mesh, hue, flash, flashCol, tint, baseW: height * ar, baseH: height };
}
export function hueMatrix(deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), m = new THREE.Matrix3();
  m.set(0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072);
  return m;
}

// The elder spirit: a translucent robed figure with glowing eyes and a halo of light, built from primitives.
export function makeSpirit(color = 0x7fe8ff) {   // (the realistic world passes a warm, dim colour)
  const g = new THREE.Group();
  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.6, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xdfe8ff, emissive: color, emissiveIntensity: 0.35, transparent: true, opacity: 0.85, roughness: 0.4, side: THREE.DoubleSide }));
  robe.position.y = 1.4; robe.castShadow = true; g.add(robe);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 18, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.62), robe.material); hood.position.y = 2.85; g.add(hood);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), new THREE.MeshStandardMaterial({ color: 0x1a2440, emissive: 0x0a1630, roughness: 0.3 })); face.position.set(0, 2.8, 0.1); g.add(face);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 6 });
  for (const x of [-0.12, 0.12]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), eyeMat); e.position.set(x, 2.86, 0.41); e.scale.set(1.4, 0.7, 0.6); g.add(e); }
  for (const sd of [-1, 1]) { const sl = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.1, 14, 1, true), robe.material); sl.position.set(sd * 0.62, 2.05, 0.05); sl.rotation.z = sd * 0.5; g.add(sl); }
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 32), new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.8, roughness: 0.3 })); sash.position.y = 1.8; sash.rotation.x = Math.PI / 2; sash.scale.set(1, 1, 1); g.add(sash);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.8, 12), new THREE.MeshStandardMaterial({ color: 0xf4f6ff, roughness: 0.9 })); beard.position.set(0, 2.32, 0.34); beard.rotation.x = Math.PI; g.add(beard);
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.4, 8), new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.8 })); staff.position.set(0.85, 1.7, 0.2); staff.rotation.z = -0.08; staff.castShadow = true; g.add(staff);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 8 })); orb.position.set(0.9, 3.5, 0.2); g.add(orb);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 8, 48), eyeMat); halo.position.y = 3.35; halo.rotation.x = Math.PI / 2; g.add(halo);
  const light = new THREE.PointLight(color, 6, 9, 1.8); light.position.set(0.9, 3.4, 0.6); g.add(light);
  return { group: g, orb, halo, robe };
}
