// Polish PR 2: writes tools/bake_hero_gear.py's plan into the hero's glb.
//   - the gloves and the boots move to the new 'gear' texture set: their own UVs (packed at an even texel density) and
//     tangents; the boots (the leg part of body.leather) become a primitive of their own, 'gear.boot'
//   - the mantle is rebuilt from the new drape as its own primitive of the hood mesh, 'gear.mantle', and the old
//     mantle's triangles leave the hood primitive
//   - two spring bones for the mantle's back hem (mantle1.B / mantle2.B at the centre of the back, mantle1.S / mantle2.S
//     over the scabbard), children of the chest, added to the hood's skin
// Every other attribute keeps its own quantized form; the file is written meshopt-compressed again.
// Usage: node tools/hero_gear_apply.mjs in.glb plan.json out.glb
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [, , inP, planP, outP] = process.argv;
const doc = await io.read(inP), R = doc.getRoot(), buf = R.listBuffers()[0], plan = JSON.parse(readFileSync(planP, 'utf8'));

// ---- 4x4 helpers (column-major, as glTF) ----
const mul = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
function inv(m) {   // general 4x4 inverse
  const a = m, o = new Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
  return o;
}
const tp = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
const tv = (M, p) => { const v = [M[0] * p[0] + M[4] * p[1] + M[8] * p[2], M[1] * p[0] + M[5] * p[1] + M[9] * p[2], M[2] * p[0] + M[6] * p[1] + M[10] * p[2]]; const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const restOf = skin => { const J = skin.listJoints(), ibm = skin.getInverseBindMatrices(), ci = J.findIndex(j => j.getName() === 'chest'); return mul(J[ci].getWorldMatrix(), ibm.getElement(ci, new Array(16))); };
const acc = (type, arr, norm = false) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf).setNormalized(norm);
const q16 = (a, signed) => signed ? Int16Array.from(a, x => Math.round(Math.max(-1, Math.min(1, x)) * 32767)) : Uint16Array.from(a, x => Math.round(Math.max(0, Math.min(1, x)) * 65535));
const gearMat = new Map();
const material = name => { if (!gearMat.has(name)) { const old = R.listMaterials().find(m => m.getName() === name); gearMat.set(name, old || doc.createMaterial(name).setDoubleSided(true).setRoughnessFactor(0.5).setMetallicFactor(0)); } return gearMat.get(name); };
const node = n => R.listNodes().find(x => x.getName() === n);

// ---- gloves and boots: new UVs and tangents, boots split out of the leather ----
for (const g of plan.gear || []) {
  const prim = node(g.node).getMesh().listPrimitives()[g.index];
  let target = prim;
  if (g.tris) {   // a subset of the primitive's triangles becomes a primitive of its own
    const I = prim.getIndices().getArray(), take = new Set(g.tris), keep = [], sub = [];
    for (let t = 0; t < I.length / 3; t++) (take.has(t) ? sub : keep).push(I[t * 3], I[t * 3 + 1], I[t * 3 + 2]);
    target = prim.clone(); target.setIndices(acc('SCALAR', new Uint32Array(sub)));
    prim.setIndices(acc('SCALAR', new Uint32Array(keep)));
    node(g.node).getMesh().addPrimitive(target);
    for (const s of target.listSemantics()) target.setAttribute(s, target.getAttribute(s).clone());   // its own copies, compacted below
  }
  const n = target.getAttribute('POSITION').getCount(), uv = new Float32Array(n * 2), tan = new Float32Array(n * 4);
  for (const [i, u, v] of g.uv) { uv[i * 2] = u; uv[i * 2 + 1] = v; }
  for (const [i, x, y, z, w] of g.tan) { tan.set([x, y, z, w], i * 4); }
  // tangents come in world space: back to the primitive's vertex space (its skin's rest transform has no rotation
  // or shear beyond a uniform scale, so only the direction matters)
  const Dinv = inv(restOf(node(g.node).getSkin()));
  for (let i = 0; i < n; i++) { const t = tv(Dinv, [tan[i * 4], tan[i * 4 + 1], tan[i * 4 + 2]]); tan.set(t, i * 4); }
  target.setAttribute('TEXCOORD_0', acc('VEC2', q16(uv), true)).setAttribute('TANGENT', acc('VEC4', q16(tan, true), true)).setMaterial(material(g.material));
  if (g.tris) { compactPrimitive(target); compactPrimitive(prim); }
  console.log('gear:', g.material, target.getIndices().getCount() / 3, 'tris,', target.getAttribute('POSITION').getCount(), 'verts');
}

// ---- the mantle ----
if (plan.mantle) {
  const M = plan.mantle, hoodN = node('hood'), skin = hoodN.getSkin(), hoodP = hoodN.getMesh().listPrimitives()[0];
  const D = restOf(skin), Dinv = inv(D), chest = node('chest');
  // the old mantle: hood triangles whose corners all hang from the chest
  { const I = hoodP.getIndices().getArray(), Jt = hoodP.getAttribute('JOINTS_0'), Wt = hoodP.getAttribute('WEIGHTS_0'), JN = skin.listJoints().map(j => j.getName()), keep = [], j = [], w = [];
    const onChest = i => { Jt.getElement(i, j); Wt.getElement(i, w); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k; return JN[j[b]] === 'chest'; };
    let gone = 0; for (let t = 0; t < I.length; t += 3) { if (onChest(I[t]) && onChest(I[t + 1]) && onChest(I[t + 2])) { gone++; continue; } keep.push(I[t], I[t + 1], I[t + 2]); }
    hoodP.setIndices(acc('SCALAR', new Uint32Array(keep))); compactPrimitive(hoodP); console.log('hood: old mantle triangles removed', gone, '; hood keeps', keep.length / 3); }
  // spring bones: hinge on the cloth, +Y pointing down the cloth to the hem
  const CW = chest.getWorldMatrix(), CWi = inv(CW);
  for (const b of M.bones) {
    const h = b.hinge, e = b.hem, d = [e[0] - h[0], e[1] - h[1], e[2] - h[2]], len = Math.hypot(...d), dir = d.map(x => x / len);
    // a world rotation taking +Y to dir, then into the chest's frame
    const y = [0, 1, 0], ax = [y[1] * dir[2] - y[2] * dir[1], y[2] * dir[0] - y[0] * dir[2], y[0] * dir[1] - y[1] * dir[0]], s = Math.hypot(...ax), c = dir[1];
    const k = s > 1e-8 ? ax.map(x => x / s) : [1, 0, 0], ang = Math.atan2(s, c), hs = Math.sin(ang / 2), qw = [k[0] * hs, k[1] * hs, k[2] * hs, Math.cos(ang / 2)];
    const Rw = (q => { const [x, y2, z, w] = q; return [1 - 2 * (y2 * y2 + z * z), 2 * (x * y2 + z * w), 2 * (x * z - y2 * w), 0, 2 * (x * y2 - z * w), 1 - 2 * (x * x + z * z), 2 * (y2 * z + x * w), 0, 2 * (x * z + y2 * w), 2 * (y2 * z - x * w), 1 - 2 * (x * x + y2 * y2), 0, 0, 0, 0, 1]; })(qw);
    const BW = Rw.slice(); BW[12] = h[0]; BW[13] = h[1]; BW[14] = h[2];
    const L = mul(CWi, BW);   // local to the chest
    const sx = Math.hypot(L[0], L[1], L[2]); const m3 = [L[0] / sx, L[1] / sx, L[2] / sx, L[4] / sx, L[5] / sx, L[6] / sx, L[8] / sx, L[9] / sx, L[10] / sx];
    const tr = m3[0] + m3[4] + m3[8]; let q;
    if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(m3[5] - m3[7]) / S, (m3[6] - m3[2]) / S, (m3[1] - m3[3]) / S, 0.25 * S]; }
    else if (m3[0] > m3[4] && m3[0] > m3[8]) { const S = Math.sqrt(1 + m3[0] - m3[4] - m3[8]) * 2; q = [0.25 * S, (m3[3] + m3[1]) / S, (m3[6] + m3[2]) / S, (m3[5] - m3[7]) / S]; }
    else if (m3[4] > m3[8]) { const S = Math.sqrt(1 + m3[4] - m3[0] - m3[8]) * 2; q = [(m3[3] + m3[1]) / S, 0.25 * S, (m3[7] + m3[5]) / S, (m3[6] - m3[2]) / S]; }
    else { const S = Math.sqrt(1 + m3[8] - m3[0] - m3[4]) * 2; q = [(m3[6] + m3[2]) / S, (m3[7] + m3[5]) / S, 0.25 * S, (m3[1] - m3[3]) / S]; }
    const b1 = doc.createNode(b.name).setTranslation([L[12], L[13], L[14]]).setRotation(q); chest.addChild(b1);
    const b2 = doc.createNode(b.child).setTranslation([0, len, 0]); b1.addChild(b2);
    for (const j of [b1, b2]) {
      skin.addJoint(j); const ibm = skin.getInverseBindMatrices(), old = ibm.getArray(), nw = new Float32Array(old.length + 16); nw.set(old);
      nw.set(mul(inv(j.getWorldMatrix()), D), old.length); ibm.setArray(nw);
    }
    console.log('spring bone', b.name, 'length', len.toFixed(3), 'at', h.map(x => x.toFixed(3)).join(','));
  }
  const JN = skin.listJoints().map(j => j.getName()), n = M.pos.length;
  const pos = new Float32Array(n * 3), nr = new Float32Array(n * 3), uv = new Float32Array(n * 2), jt = new Uint8Array(n * 4), wt = new Float32Array(n * 4);
  const ji = M.joints.map(x => { const i = JN.indexOf(x); if (i < 0) throw new Error('no joint ' + x); return i; });
  for (let i = 0; i < n; i++) {
    pos.set(tp(Dinv, M.pos[i]), i * 3); nr.set(tv(Dinv, M.nrm[i]), i * 3); uv.set(M.uv[i], i * 2);
    jt.set(ji, i * 4); wt.set(M.weights[i], i * 4);
  }
  const prim = doc.createPrimitive().setMaterial(material(M.material)).setIndices(acc('SCALAR', new Uint16Array(M.idx)))
    .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nr)).setAttribute('TEXCOORD_0', acc('VEC2', uv))
    .setAttribute('JOINTS_0', acc('VEC4', jt)).setAttribute('WEIGHTS_0', acc('VEC4', wt));
  if (M.tan) { const t = new Float32Array(n * 4); for (let i = 0; i < n; i++) t.set([...tv(Dinv, M.tan[i].slice(0, 3)), M.tan[i][3]], i * 4); prim.setAttribute('TANGENT', acc('VEC4', t)); }
  hoodN.getMesh().addPrimitive(prim);
  console.log('mantle:', M.idx.length / 3, 'tris,', n, 'verts');
}
let tris = 0; for (const m of R.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
console.log('hero triangles', tris);
await io.write(outP, doc);
