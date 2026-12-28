// Realistic look for Dojo World: a Blender-rendered HDRI sky and Blender-baked PBR texture sets
// (stone, rock, sand, wood, metal), mapped in world space with triplanar projection so any mesh can use them
// without UV work. Every set is albedo + normal + ORM (R = ambient occlusion, G = roughness, B = metalness).
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { gltfLoader, LOAD } from './gltf.js';

export const SETS = ['stone', 'rock', 'sand', 'wood', 'metal', 'bark'];
const BASE = new URL('./tex/', import.meta.url).href;
export const TEX = {};               // TEX.stone = { albedo, normal, orm } textures shared by every material
let res = '';                         // '' = 2K, '_1k' = 1K
export let sky = null;                // the HDRI as an equirectangular texture
export const sunDir = new THREE.Vector3(0.45, 0.62, -0.65).normalize();

function loadImg(url) { return new Promise((ok, no) => { const im = new Image(); im.decoding = 'async'; im.onload = () => ok(im); im.onerror = no; im.src = url; }); }
// every set loads at 1K first so the world opens fast; on a capable device the 2K sets swap in a few seconds later
let wantLow = false, loading = null;
export function loadRealistic(lowSpec) { return loading || (loading = doLoad(lowSpec)); }
async function doLoad(lowSpec) {
  res = '_1k'; wantLow = lowSpec;
  const jobs = [];
  for (const s of SETS) {
    TEX[s] = {};
    for (const k of ['albedo', 'normal', 'orm']) {
      const t = new THREE.Texture(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = k === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      TEX[s][k] = t;
      jobs.push(LOAD.track(loadImg(`${BASE}${s}_${k}${res}.jpg`).then(im => { t.image = im; t.needsUpdate = true; })));
    }
  }
  jobs.push(LOAD.track(new RGBELoader().setDataType(THREE.FloatType).loadAsync(BASE + 'sky.hdr').then(h => {
    h.mapping = THREE.EquirectangularReflectionMapping; sky = h;
    // aim the game's sun exactly at the sun in the sky picture: find its brightest pixel and turn that into a direction
    const { data, width: w, height: hh } = h.image; let best = 0, bi = 0;
    for (let i = 0; i < w * hh; i++) { const l = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]; if (l > best) { best = l; bi = i; } }
    const x = bi % w, row = Math.floor(bi / w), u = (x + 0.5) / w, v = 1 - (row + 0.5) / hh;
    const lat = (v - 0.5) * Math.PI, phi = (u - 0.5) * 2 * Math.PI;
    sunDir.set(Math.cos(phi) * Math.cos(lat), Math.sin(lat), Math.sin(phi) * Math.cos(lat)).normalize();
  })));
  // leaf atlases (alpha) and the Blender scenery kit: trees, ruins, arches, stairs, watchtowers and houses
  for (const n of ['leaves_broad', 'leaves_pine']) jobs.push(new THREE.TextureLoader().loadAsync(BASE + n + '.png').then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; TEX[n] = t; }));
  jobs.push(LOAD.track(gltfLoader().loadAsync(new URL('./models/world-kit.glb', import.meta.url).href).then(g => {
    g.scene.updateMatrixWorld(true);
    g.scene.traverse(o => { if (o.isMesh) { const geo = unpack(o.geometry.clone()); geo.applyMatrix4(o.matrixWorld); geo.computeBoundingBox(); KIT[o.name] = geo; } });
  })).catch(() => {}));
  // a photo-scanned sandstone boulder (CC BY, see CREDITS.md) for the scattered rocks: centred, about 2 m across, its base a little sunk
  jobs.push(LOAD.track(gltfLoader().loadAsync(new URL('./models/props/rock.glb', import.meta.url).href).then(g => {
    g.scene.updateMatrixWorld(true); let mesh = null; g.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); if (!mesh) return;
    const geo = unpack(mesh.geometry.clone()); geo.applyMatrix4(mesh.matrixWorld); geo.computeBoundingBox();
    const b = geo.boundingBox, k = 2 / Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
    geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); geo.scale(k, k, k); geo.translate(0, -0.25, 0); geo.computeBoundingBox(); geo.computeBoundingSphere();
    Object.assign(ROCK, { geo, map: mesh.material.map, normalMap: mesh.material.normalMap });
  })).catch(() => {}));
  await Promise.all(jobs);
  if (!lowSpec) setTimeout(() => { if (!wantLow) swapRes(''); }, 5000);
}
export const KIT = {};
export const ROCK = {};   // { geo, map, normalMap } once models/props/rock.glb has loaded
// compressed models store positions as small integers; turn them back into floats before baking transforms in
function unpack(geo) {
  for (const k in geo.attributes) { const a = geo.attributes[k]; if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) continue;
    const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent ? a.getComponent(i, c) : [a.getX, a.getY, a.getZ, a.getW][c].call(a, i);
    geo.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); }
  return geo;
}               // KIT.tree_broad_bark, KIT.house ... geometries from tools/blender/world_kit.py
// swap every set between 2K and 1K in place; every material keeps working because they share the texture objects
export function setTextureRes(low) { wantLow = low; if (TEX.stone && TEX.stone.albedo.image) swapRes(low ? '_1k' : ''); }
function swapRes(want) {
  if (want === res || !TEX.stone) return; res = want;
  for (const s of SETS) for (const k of ['albedo', 'normal', 'orm']) { const t = TEX[s][k]; loadImg(`${BASE}${s}_${k}${res}.jpg`).then(im => { t.image = im; t.needsUpdate = true; }); }
}

// ---------- triplanar PBR ----------
// World-space projection from three directions, blended by the surface normal. Normal maps are combined with the
// "whiteout" method and turned back into view space, so lighting, shadows and the sky reflection all see the detail.
const TRI_PARS = `
  vec3 triW(vec3 n){ vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
  vec4 triTex(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
  vec3 triNormal(sampler2D t, vec3 p, vec3 n, vec3 w, float k){
    vec3 tx = texture2D(t, p.zy).xyz * 2.0 - 1.0, ty = texture2D(t, p.xz).xyz * 2.0 - 1.0, tz = texture2D(t, p.xy).xyz * 2.0 - 1.0;
    tx.xy *= k; ty.xy *= k; tz.xy *= k;
    vec3 nx = vec3(0.0, tx.y, tx.x) * sign(n.x), ny = vec3(ty.x, 0.0, ty.y) * sign(n.y), nz = vec3(tz.x, tz.y, 0.0) * sign(n.z);
    return normalize(n + nx * w.x + ny * w.y + nz * w.z); }`;
const VERT_INJECT = `#include <worldpos_vertex>
  { vec4 tw = vec4(transformed, 1.0); vec3 tn = objectNormal;
    #ifdef USE_INSTANCING
      tw = instanceMatrix * tw; tn = mat3(instanceMatrix) * tn;
    #endif
    tw = modelMatrix * tw; vTW = tw.xyz; vTN = normalize(mat3(modelMatrix) * tn); }`;
function keyed(mat, k) { const keys = (mat.userData.keys = mat.userData.keys || []); keys.push(k); mat.customProgramCacheKey = () => keys.join('|'); }

// a material that wears one texture set; tint multiplies the albedo, scale is texture repeats per metre
export function triplanarPBR(mat, set, scale = 0.25, normalK = 1.0, tint = null) {
  const T = TEX[set], prev = mat.onBeforeCompile;
  if (tint) mat.color.set(tint);
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r);
    Object.assign(sh.uniforms, { tA: { value: T.albedo }, tN: { value: T.normal }, tO: { value: T.orm }, uScale: { value: scale }, uNK: { value: normalK } });
    sh.vertexShader = 'varying vec3 vTW; varying vec3 vTN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', VERT_INJECT);
    sh.fragmentShader = 'uniform sampler2D tA, tN, tO; uniform float uScale, uNK; varying vec3 vTW; varying vec3 vTN;\n' + TRI_PARS + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n vec3 tp = vTW * uScale; vec3 tw3 = triW(vTN); vec4 orm = triTex(tO, tp, tw3); diffuseColor.rgb *= triTex(tA, tp, tw3).rgb;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor *= orm.g;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= orm.b;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix * vec4(triNormal(tN, tp, normalize(vTN), tw3, uNK), 0.0)).xyz);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= orm.r; reflectedLight.indirectSpecular *= mix(1.0, orm.r, 0.7);');
  };
  keyed(mat, 'tri:' + set + scale + normalK);
  return mat;
}

// ---------- the sandstone world ----------
// Weathered red-and-gold sandstone: the stone set, tinted per block between a deep red and a pale gold (from a hash of
// the block's own world cell, so neighbouring blocks differ like quarried stone), with
// moss growing in the mortar and cracks (where the set's AO is low) and on surfaces that face up.
export function sandstonePBR(mat, scale = 0.45, normalK = 1.8, light = 0, joints = true) {
  triplanarPBR(mat, 'stone', scale, normalK);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r);
    sh.uniforms.uLight = { value: light }; sh.uniforms.uJoints = { value: joints ? 1 : 0 };
    sh.vertexShader = 'varying vec3 vLP, vLN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLP = position; vLN = normal;');
    sh.fragmentShader = 'uniform float uLight, uJoints; varying vec3 vLP, vLN;\n' + sh.fragmentShader.replace('diffuseColor.rgb *= triTex(tA, tp, tw3).rgb;', `diffuseColor.rgb *= triTex(tA, tp, tw3).rgb;
      { // ashlar coursing in the piece's own space, so the joints follow each wall however the building is turned:
        // courses 0.42 m high, blocks of varied length, each course offset from the last
        vec3 an = abs(vLN); vec2 q = an.y > 0.7 ? vLP.xz : vec2(an.x > an.z ? vLP.z : vLP.x, vLP.y);
        float rowH = 0.55, row = floor(q.y / rowH), L = 0.9 + 0.7 * fract(sin(row * 91.7 + 3.0) * 4375.5), off = fract(row * 0.618) * L;   // dressed ashlar, not brick
        float col = floor((q.x + off) / L); vec2 f = vec2(fract((q.x + off) / L) * L, fract(q.y / rowH) * rowH);
        float edge = min(min(f.x, L - f.x), min(f.y, rowH - f.y));
        float joint = uJoints * (1.0 - smoothstep(0.014, 0.03, edge)), chamfer = uJoints * (1.0 - smoothstep(0.03, 0.07, edge));
        vec3 cell = uJoints > 0.5 ? vec3(col, row, floor(dot(vLN, vec3(1.0, 3.0, 5.0)))) : floor(vTW * vec3(1.6, 2.0, 1.6));
        float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float big = triTex(tA, vTW * 0.03, tw3).r;                                          // broad colour drift across a wall
        vec3 red = vec3(0.98, 0.72, 0.6), gold = vec3(1.1, 0.98, 0.8);   // desaturated: ochre-pink to pale gold
        diffuseColor.rgb *= mix(red, gold, clamp(h * 1.0 + big * 0.5 - 0.25 + uLight, 0.0, 1.0));
        float h2 = fract(h * 7.31 + 0.17);                                                          // some blocks rose, some pale
        diffuseColor.rgb *= mix(vec3(1.0), h2 < 0.33 ? vec3(1.04, 0.9, 0.88) : h2 > 0.75 ? vec3(1.08, 1.06, 1.02) : vec3(1.0), uJoints);
        float pit = triTex(tA, vTW * 2.6 + 7.0, tw3).r;                                              // weathered pitting
        diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.22, 0.42, pit));
        float crevice = smoothstep(0.62, 0.32, orm.r), up = smoothstep(0.35, 0.9, normalize(vTN).y);
        float patchy = smoothstep(0.3, 0.6, triTex(tA, vTW * 0.21 + 3.1, tw3).g);
        float moss = clamp(crevice * 0.9 + up * patchy * 0.55 + smoothstep(0.9, 0.0, vLP.y) * 0.5, 0.0, 1.0) * patchy * uJoints;   // and in a band along the foot of each wall
        diffuseColor.rgb *= 1.0 - chamfer * 0.25;                                                   // worn block edges catch less light
        moss = max(moss, joint * patchy * 0.8);                                                     // and moss creeps along the mortar
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.6, 0.48), joint * 0.5);              // the lime mortar itself
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.2, 0.07) * (0.7 + 0.6 * h), moss * 0.85); }`);
  };
  keyed(mat, 'sandstone' + light + joints);
  return mat;
}
// a carved jaali screen: sandstone with the lattice cut out of it (alpha-tested, so it casts lattice shadows too)
let jaaliTex = null;
export function jaaliMat() {
  if (!jaaliTex) { jaaliTex = new THREE.TextureLoader().load(BASE + 'jaali.png'); jaaliTex.wrapS = jaaliTex.wrapT = THREE.RepeatWrapping; jaaliTex.anisotropy = 4; }
  const m = sandstonePBR(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, alphaMap: jaaliTex, alphaTest: 0.5, side: THREE.DoubleSide }), 0.6, 1.0, 0.12, false);
  m.shadowSide = THREE.DoubleSide; return m;
}
// crimson and indigo banners that sway in the wind, more the further they hang (uv.y runs 0 at the top to 1 at the tip)
export function bannerMat(color, timeU) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
      #else
        float ph = 0.0;
      #endif
      float hang = pow(clamp(uv.y, 0.0, 1.0), 1.4), gust = 0.65 + 0.35 * sin(uTime * 0.5 + ph);
      ph += position.x * 1.7;
      transformed.z += (sin(uTime * 2.1 + ph + uv.y * 3.0) * 0.22 + sin(uTime * 3.7 + ph * 1.3 + uv.y * 5.0) * 0.07) * hang * gust;
      transformed.x += sin(uTime * 1.3 + ph) * 0.05 * hang * gust;`);
    sh.vertexShader = 'varying vec2 vBU;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vBU = uv;');
    sh.fragmentShader = 'varying vec2 vBU;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float border = 1.0 - smoothstep(0.06, 0.08, min(vBU.x, 1.0 - vBU.x));                       // a gold band down both edges
      float weave = 0.92 + 0.08 * sin(vBU.x * 260.0) * sin(vBU.y * 700.0);                        // a faint woven texture
      diffuseColor.rgb *= weave * mix(1.0, 0.7, smoothstep(0.82, 0.95, vBU.y));                  // and a darker hem at the tail
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.43, 0.12), border * 0.9);`);
  };
  keyed(m, 'banner'); return m;
}
// brass for the braziers: the metal set, tinted warm, polished at the rim and dull in the hollows
export function brassMat() { return triplanarPBR(new THREE.MeshStandardMaterial({ color: 0xd8a24a, roughness: 0.55, metalness: 1 }), 'metal', 1.2, 0.8); }
// the brazier's fire: soft additive flames, white-gold at the root fading to red and nothing at the tips, that lick and
// flicker with each brazier out of step with the others (the bloom pass turns them into a glow)
export function fireMat(timeU) {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime; varying float vH, vFl;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 1.3 + instanceMatrix[3].z * 0.7;
      #else
        float ph = 0.0;
      #endif
      float up = max(position.y - 0.95, 0.0);
      transformed.y = 0.95 + up * (1.0 + 0.25 * sin(uTime * 11.0 + ph) + 0.12 * sin(uTime * 23.0 + ph * 2.0));
      transformed.xz += vec2(sin(uTime * 7.0 + ph + position.y * 6.0), cos(uTime * 6.0 + ph + position.y * 5.0)) * 0.07 * up;
      vH = up / 0.75; vFl = 0.85 + 0.15 * sin(uTime * 17.0 + ph) * sin(uTime * 5.3 + ph * 0.5);`);
    sh.fragmentShader = 'varying float vH, vFl;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float t = clamp(vH, 0.0, 1.0);
      vec3 fire = mix(vec3(2.0, 1.2, 0.35), vec3(1.6, 0.3, 0.05), smoothstep(0.05, 0.6, t));
      fire = mix(fire, vec3(1.6, 0.5, 0.12), step(vH, 0.001));                     // the coals
      diffuseColor = vec4(fire * vFl * (1.0 - smoothstep(0.45, 1.0, t)) * 0.24, 1.0);`);
  };
  keyed(m, 'fire'); m.userData.noAO = true; return m;
}

// terrain: sand on flat ground, rock on slopes and cliffs, tinted by each land's own colours,
// with a second, larger sand layer so the repeat pattern does not show at a distance
export function terrainPBR(mat) {
  const S = TEX.sand, R = TEX.rock, prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev && prev(sh, r);
    Object.assign(sh.uniforms, { sA: { value: S.albedo }, sN: { value: S.normal }, sO: { value: S.orm }, rA: { value: R.albedo }, rN: { value: R.normal }, rO: { value: R.orm } });
    sh.vertexShader = 'varying vec3 vTW; varying vec3 vTN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', VERT_INJECT);
    sh.fragmentShader = 'uniform sampler2D sA, sN, sO, rA, rN, rO; varying vec3 vTW; varying vec3 vTN;\n' + TRI_PARS + '\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `
        vec3 gN = normalize(vTN); vec3 tw3 = triW(gN); float slope = 1.0 - gN.y;
        vec2 sp = vTW.xz * 0.16, sp2 = vTW.xz * 0.035;
        // height blending (the Terrain3D idea): the base amount of rock comes from slope and altitude, then each
        // layer's own height (its AO) decides which one shows, so rock pokes up through sand in crisp, natural shapes
        float rockA = clamp(smoothstep(0.16, 0.46, slope) + smoothstep(8.0, 15.0, vTW.y) * 0.55 + (texture2D(sA, vTW.xz * 0.013).r - 0.5) * 0.3, 0.0, 1.0);
        float hS = texture2D(sO, sp).r, hR = triTex(rO, vTW * 0.11, tw3).r;
        float ma = max(hS + 1.0 - rockA, hR + rockA) - 0.22;
        float bS = max(hS + 1.0 - rockA - ma, 0.0), bR = max(hR + rockA - ma, 0.0);
        float rockM = bR / (bS + bR + 1e-4);
        vec3 sandC = texture2D(sA, sp).rgb * mix(vec3(1.0), texture2D(sA, sp2).rgb * 1.6, 0.35) * 0.72;
        vec3 rockC = triTex(rA, vTW * 0.11, tw3).rgb * 0.85;
        vec4 sandO = texture2D(sO, sp), rockO = triTex(rO, vTW * 0.11, tw3);
        vec4 orm = mix(sandO, rockO, rockM);
        vec3 tint = mix(vec3(1.0), clamp(vColor.rgb * 2.6, 0.0, 1.4), 0.75);
        diffuseColor.rgb = mix(sandC * tint, rockC * mix(vec3(1.0), tint, 0.35), rockM);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor *= orm.g;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 ns = texture2D(sN, sp).xyz * 2.0 - 1.0; vec3 nSand = normalize(gN + vec3(ns.x, 0.0, ns.y) * 0.9);
          vec3 nRock = triNormal(rN, vTW * 0.11, gN, tw3, 1.2);
          normal = normalize((viewMatrix * vec4(normalize(mix(nSand, nRock, rockM)), 0.0)).xyz); }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= orm.r; reflectedLight.indirectSpecular *= orm.r;');
  };
  keyed(mat, 'terrainPBR');
  return mat;
}
