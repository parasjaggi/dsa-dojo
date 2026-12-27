// Anime-style scenery and the final look of the frame:
//   - a painted sky: clear blue gradient with soft, cel-shaded clouds that drift
//   - layered mountain silhouettes that fade into the haze (atmospheric perspective, like a painted backdrop)
//   - landmarks that make each road memorable: torii gates, stone lanterns and a pagoda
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
const toonCache = {};
export function celMat(color, emissive) {
  const k = color + ':' + (emissive || 0); if (toonCache[k]) return toonCache[k];
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, emissive: emissive || 0, emissiveIntensity: emissive ? 2.5 : 0 }); addCel(m);
  return (toonCache[k] = m);
}
function box(w, h, d, x, y, z) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
function cyl(r1, r2, h, x, y, z, seg = 10) { const g = new THREE.CylinderGeometry(r1, r2, h, seg); g.translate(x, y, z); return g; }
export function makeTorii() {
  const g = new THREE.Group(), red = celMat(0xd8342c), black = celMat(0x1a1a1e);
  g.add(new THREE.Mesh(mergeGeometries([cyl(0.32, 0.38, 6.4, -2.9, 3.2, 0), cyl(0.32, 0.38, 6.4, 2.9, 3.2, 0), box(7.2, 0.5, 0.55, 0, 4.9, 0)]), red));
  const top = new THREE.BoxGeometry(9.2, 0.55, 0.9); top.translate(0, 6.45, 0); const p = top.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + (x * x) * 0.012); } top.computeVertexNormals();
  g.add(new THREE.Mesh(mergeGeometries([top, box(0.35, 1.0, 0.4, 0, 5.6, 0)]), black));
  g.add(new THREE.Mesh(mergeGeometries([box(0.9, 0.25, 0.9, -2.9, 0.12, 0), box(0.9, 0.25, 0.9, 2.9, 0.12, 0)]), black));
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
export function makeLantern() {
  const g = new THREE.Group(), stone = celMat(0xa9a59c), glow = celMat(0x332010, 0xffc060);
  g.add(new THREE.Mesh(mergeGeometries([cyl(0.38, 0.45, 0.25, 0, 0.12, 0, 6), cyl(0.12, 0.16, 1.0, 0, 0.75, 0, 6), box(0.7, 0.12, 0.7, 0, 1.3, 0), cyl(0.05, 0.62, 0.42, 0, 1.95, 0, 6), cyl(0.06, 0.06, 0.18, 0, 2.24, 0, 6)]), stone));
  g.add(new THREE.Mesh(box(0.42, 0.42, 0.42, 0, 1.56, 0), glow));
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
export function makePagoda() {
  const g = new THREE.Group(), wall = celMat(0xf0e6d2), wood = celMat(0xb8382c), roof = celMat(0x2b3a4a), gold = celMat(0xe0b050);
  const walls = [], posts = [], roofs = [];
  let y = 0.6, w = 7;
  walls.push(box(9, 0.6, 9, 0, 0.3, 0));
  for (let f = 0; f < 4; f++) {
    walls.push(box(w, 2.6, w, 0, y + 1.3, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) posts.push(box(0.35, 2.6, 0.35, sx * w / 2, y + 1.3, sz * w / 2));
    const r = new THREE.CylinderGeometry(w * 0.32, w * 0.95, 1.0, 4, 1); r.rotateY(Math.PI / 4); r.translate(0, y + 3.05, 0);
    const p = r.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < y + 3.0) p.setY(i, p.getY(i) + 0.25); r.computeVertexNormals(); roofs.push(r);
    y += 3.55; w *= 0.8;
  }
  g.add(new THREE.Mesh(mergeGeometries(walls), wall), new THREE.Mesh(mergeGeometries(posts), wood), new THREE.Mesh(mergeGeometries(roofs.map(r => r.toNonIndexed())), roof));
  g.add(new THREE.Mesh(mergeGeometries([cyl(0.08, 0.14, 3.2, 0, y + 1.0, 0, 8), new THREE.SphereGeometry(0.25, 10, 8).translate(0, y + 2.7, 0)].map(x => x.index ? x.toNonIndexed() : x)), gold));
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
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
