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
  await Promise.all(jobs);
  if (!lowSpec) setTimeout(() => { if (!wantLow) swapRes(''); }, 5000);
}
export const KIT = {};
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
