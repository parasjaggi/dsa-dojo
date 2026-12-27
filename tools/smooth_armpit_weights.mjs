// Smooths the hero's skin weights round both armpits, so the tunic, coat and baldric layers there bend as one
// sheet when an arm goes up over the shoulder (the sword draw and sheathe) instead of folding through each other.
// Every vertex in a sphere under each shoulder takes a distance-weighted average of the weights of all vertices
// near it, from every garment layer, fading back to its own weights at the sphere's edge. Textures and UVs are
// untouched. Run after the meshopt step:
//   node tools/smooth_armpit_weights.mjs assets/world/models/ninja-armored.glb [out.glb]
// (it needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer: copy it next to a node_modules that has them)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [, , inPath, outPath = inPath] = process.argv;
const R0 = 0.075, R1 = 0.15, NEAR = 0.045, PASSES = 5;   // full strength inside R0, none past R1; neighbours within NEAR metres
const SKIP = /^head\.|blade|glow/;                         // the head, the sword and the glow strip keep their own weights

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inPath), root = doc.getRoot();
const skin = root.listSkins()[0], joints = skin.listJoints(), ibm = skin.getInverseBindMatrices();
const mul = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
const jointWorld = name => joints.find(j => j.getName() === name).getWorldMatrix();
const jointPos = name => { const m = jointWorld(name); return [m[12], m[13], m[14]]; };
// the bind transform from the (quantized) vertex space to the rest pose: any joint's world matrix times its inverse bind
const ci = joints.findIndex(j => j.getName() === 'chest'), M = mul(jointWorld('chest'), ibm.getElement(ci, new Array(16)));
const centres = ['R', 'L'].map(s => { const u = jointPos(`upperarm.${s}`), c = jointPos('chest'); return [u[0] + (c[0] - u[0]) * 0.25, u[1] - 0.045, u[2] + (c[2] - u[2]) * 0.25]; });

// every skinned vertex in rest-pose space, with its weights as a sparse map
const node = root.listNodes().find(n => n.getMesh() && n.getSkin());
const verts = [];
for (const prim of node.getMesh().listPrimitives()) {
  if (SKIP.test(prim.getMaterial()?.getName() || '')) continue;
  const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
  for (let i = 0; i < P.getCount(); i++) {
    const p = P.getElement(i, []), x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], z = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
    let f = 0; for (const c of centres) { const d = Math.hypot(x - c[0], y - c[1], z - c[2]); f = Math.max(f, d <= R0 ? 1 : d >= R1 ? 0 : 1 - (d - R0) / (R1 - R0)); }
    const j = J.getElement(i, []), w = W.getElement(i, []), map = new Map();
    for (let k = 0; k < 4; k++) if (w[k] > 0) map.set(j[k], (map.get(j[k]) || 0) + w[k]);
    verts.push({ x, y, z, f, map, J, W, i });
  }
}
// a coarse grid so each vertex only looks at its neighbours
const key = (x, y, z) => `${Math.floor(x / NEAR)},${Math.floor(y / NEAR)},${Math.floor(z / NEAR)}`, grid = new Map();
const zone = verts.filter(v => v.f > 0);
for (const v of verts) { if (Math.min(...centres.map(c => Math.hypot(v.x - c[0], v.y - c[1], v.z - c[2]))) > R1 + NEAR) continue; const k = key(v.x, v.y, v.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(v); }
for (let pass = 0; pass < PASSES; pass++) {
  const next = zone.map(v => {
    const acc = new Map(); let tw = 0; const gx = Math.floor(v.x / NEAR), gy = Math.floor(v.y / NEAR), gz = Math.floor(v.z / NEAR);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const u of grid.get(`${gx + a},${gy + b},${gz + c}`) || []) {
      const d = Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z); if (d > NEAR) continue;
      const g = 1 - d / NEAR; tw += g; for (const [j, w] of u.map) acc.set(j, (acc.get(j) || 0) + w * g);
    }
    const out = new Map(); for (const [j, w] of v.map) out.set(j, w * (1 - v.f));
    for (const [j, w] of acc) out.set(j, (out.get(j) || 0) + (w / tw) * v.f);
    return out;
  });
  zone.forEach((v, n) => { v.map = next[n]; });
}
// back to four normalized weights per vertex (largest kept), written in the accessor's own quantized form
for (const v of zone) {
  const top = [...v.map].sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((t, e) => t + e[1], 0);
  const steps = 255; let q = top.map(e => Math.round(e[1] / s * steps)); q[0] += steps - q.reduce((t, e) => t + e, 0);
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0]; top.forEach((e, k) => { j[k] = e[0]; w[k] = q[k] / steps; });
  v.J.setElement(v.i, j); v.W.setElement(v.i, w);
}
console.log('armpit vertices smoothed', zone.length, 'of', verts.length, 'y range', Math.min(...verts.map(v => v.y)).toFixed(2), Math.max(...verts.map(v => v.y)).toFixed(2), 'centres', centres.map(c => c.map(x => x.toFixed(3)).join(',')).join(' | '));
await io.write(outPath, doc);
