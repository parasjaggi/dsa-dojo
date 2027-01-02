// Grafts the anime head, hair (and mask) made by tools/blender/anime_head.py onto the game's hero file, leaving every
// other part of it (animations, skin weights, the katana, the scarf and all earlier fixes) exactly as it is.
//   - takes off the realistic head's eyes, hair, strands, hair tie, glow strip and (unless kept) the half-mask, and
//     the head skin above the neck; takes off the shoulder mantle, and the hood unless --hood
//   - with --body the new part is a whole body (tools/blender/sentinel_hero.py): every part of the old hero's body, its
//     scarf and hood go, and only the katana and its scabbard stay
//   - adds the new parts as primitives of the hero's own skinned mesh: positions brought into its vertex space through
//     the two files' bind poses, joints re-indexed by bone name
// Usage: node tools/anime_hero_merge.mjs hero.glb parts.glb out.glb [--hood]
// (needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer in a node_modules above it)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { prune } from '@gltf-transform/functions';

const [, , heroPath, partsPath, outPath, ...flags] = process.argv, HOOD = flags.includes('--hood'), BODY = flags.includes('--body');
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(heroPath), root = doc.getRoot(), parts = await io.read(partsPath);

const mul = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
function inv(m) {   // affine inverse (rotation-scale 3x3 + translation)
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  const r = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(x => x / det);
  const o = [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1];
  for (let k = 0; k < 3; k++) o[12 + k] = -(o[k] * m[12] + o[4 + k] * m[13] + o[8 + k] * m[14]);
  return o;
}
const xf = (M, p, w = 1) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12] * w, M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13] * w, M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14] * w];
// a skinned mesh's vertex space to the rest-pose world: any joint's world matrix times its inverse bind matrix
const bindOf = skin => { const J = skin.listJoints(), k = Math.max(0, J.findIndex(j => j.getName() === 'head')); return mul(J[k].getWorldMatrix(), skin.getInverseBindMatrices().getElement(k, new Array(16))); };

const heroNode = root.listNodes().find(n => n.getName() === 'Hero' && n.getMesh()), heroSkin = heroNode.getSkin(), heroMesh = heroNode.getMesh();
const Mh = bindOf(heroSkin), MhInv = inv(Mh), jointIndex = new Map(heroSkin.listJoints().map((j, i) => [j.getName(), i]));
const GONE = /^head\.(eye|iris|spark|hair|strand|glow|leather|mask)$/;
let dropped = 0;
for (const p of heroMesh.listPrimitives()) {
  const name = p.getMaterial()?.getName() || '';
  if (BODY || GONE.test(name)) { heroMesh.removePrimitive(p); dropped++; continue; }
  if (name === 'head.skin') {   // keep the neck, take off the head above it
    const P = p.getAttribute('POSITION'), I = p.getIndices(), keep = [];
    for (let t = 0; t < I.getCount(); t += 3) { const ids = [I.getScalar(t), I.getScalar(t + 1), I.getScalar(t + 2)];
      const y = ids.reduce((s, id) => s + xf(Mh, P.getElement(id, []))[1], 0) / 3; if (y <= 1.628) keep.push(...ids); }
    I.setArray(new (I.getArray().constructor)(keep)); console.log('head skin triangles kept', keep.length / 3);
  }
}
for (const n of root.listNodes()) if (n.getName() === 'hood' && n.getMesh()) for (const p of n.getMesh().listPrimitives()) {
  const name = p.getMaterial()?.getName() || ''; if (name === 'gear.mantle' || (name === 'cc.hood' && !HOOD)) { n.getMesh().removePrimitive(p); dropped++; }
}
if (BODY) for (const n of root.listNodes()) if (/^(scarf|hood)$/.test(n.getName()) && n.getMesh()) for (const p of n.getMesh().listPrimitives()) { n.getMesh().removePrimitive(p); dropped++; }
console.log('primitives taken off', dropped);

// the new parts, one primitive per material, in the hero's own vertex space and joint order
const buf = root.listBuffers()[0], mats = new Map();
for (const pn of parts.getRoot().listNodes()) {
  if (!pn.getMesh() || !pn.getSkin()) continue;
  const Mp = bindOf(pn.getSkin()), T = mul(MhInv, Mp), pj = pn.getSkin().listJoints();
  for (const pp of pn.getMesh().listPrimitives()) {
    const P = pp.getAttribute('POSITION'), N = pp.getAttribute('NORMAL'), UV = pp.getAttribute('TEXCOORD_0'), COL = pp.getAttribute('COLOR_0'), J = pp.getAttribute('JOINTS_0'), W = pp.getAttribute('WEIGHTS_0'), n = P.getCount();
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = UV ? new Float32Array(n * 2) : null, col = COL ? new Float32Array(n * 4) : null, jo = new Uint16Array(n * 4), we = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      pos.set(xf(T, P.getElement(i, [])), i * 3);
      const q = xf(T, N.getElement(i, []), 0), L = Math.hypot(...q) || 1; nor.set(q.map(x => x / L), i * 3);
      if (uv) uv.set(UV.getElement(i, []), i * 2);
      if (col) { const c = COL.getElement(i, []); col.set([c[0], c[1], c[2], c.length > 3 ? c[3] : 1], i * 4); }
      const j = J.getElement(i, []), w = W.getElement(i, []);
      for (let k = 0; k < 4; k++) { const ji = jointIndex.get(pj[j[k]].getName()); if (ji === undefined && w[k] > 0) throw new Error('bone missing in hero: ' + pj[j[k]].getName()); jo[i * 4 + k] = ji ?? 0; we[i * 4 + k] = w[k]; }
    }
    const src = pp.getMaterial(), mname = src.getName();
    if (!mats.has(mname)) {   // the part's own colour map comes along; the game lights it (assets/world/anime.js)
      const m = doc.createMaterial(mname).setBaseColorFactor(src.getBaseColorFactor()).setEmissiveFactor(src.getEmissiveFactor()).setRoughnessFactor(src.getRoughnessFactor()).setMetallicFactor(src.getMetallicFactor()).setDoubleSided(BODY);   // a cloak is one sheet of cloth: both sides show
      const copy = t => t && doc.createTexture(t.getName()).setImage(t.getImage()).setMimeType(t.getMimeType());
      const t = src.getBaseColorTexture(); if (t) m.setBaseColorTexture(copy(t));
      if (src.getNormalTexture()) { m.setNormalTexture(copy(src.getNormalTexture())); m.getNormalTextureInfo().setTexCoord(src.getNormalTextureInfo().getTexCoord()); }
      if (src.getMetallicRoughnessTexture()) { m.setMetallicRoughnessTexture(copy(src.getMetallicRoughnessTexture())); m.getMetallicRoughnessTextureInfo().setTexCoord(src.getMetallicRoughnessTextureInfo().getTexCoord()); }
      { if (src.getEmissiveTexture()) m.setEmissiveTexture(copy(src.getEmissiveTexture()));
        const es = src.getExtension('KHR_materials_emissive_strength'); if (es) m.setExtension('KHR_materials_emissive_strength', doc.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(es.getEmissiveStrength())); }
      mats.set(mname, m);
    }
    const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
    const I = pp.getIndices().getArray();
    const prim = doc.createPrimitive().setMaterial(mats.get(mname)).setIndices(acc('SCALAR', n > 65535 ? new Uint32Array(I) : new Uint16Array(I)))
      .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nor))
      .setAttribute('JOINTS_0', acc('VEC4', jo)).setAttribute('WEIGHTS_0', acc('VEC4', we));
    if (uv) prim.setAttribute('TEXCOORD_0', acc('VEC2', uv));
    for (const k of [1, 2, 3]) { const A = pp.getAttribute('TEXCOORD_' + k); if (A) prim.setAttribute('TEXCOORD_' + k, acc('VEC2', A.getArray().slice())); }   // a map may read its own UV set (the Sentinel's normal map reads the third)
    if (col) prim.setAttribute('COLOR_0', acc('VEC4', col));
    heroMesh.addPrimitive(prim); console.log('added', pn.getName(), mname, n, 'vertices', I.length / 3, 'triangles');
  }
}
await doc.transform(prune());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(outPath, doc); console.log('wrote', outPath);
