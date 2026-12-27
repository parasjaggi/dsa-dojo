// Realism PR B: put a modelled katana and scabbard (Sketchfab "Katana" by danielgobr481, CC-BY-4.0) in place of the
// hero's procedural sword and the scabbard on his back, in his own glb.
//
// The new pieces are fitted to the old ones by shape: each part's long axis, its length, which end is the hilt (the
// end nearest the hand bone; on the model, the end nearest the widest cross-section, the guard), and which way the blade
// curves. The blade becomes a mesh skinned wholly to the 'sword' bone, the scabbard one skinned to the 'chest' bone,
// with the model's own colour and metal-roughness maps (material names start with 'cc.' so the game keeps them).
// The old sword's triangles are removed; the old scabbard's too.
// Usage: node tools/swap_katana.mjs hero_unpacked.glb katana_dir/scene.gltf out.glb
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { prune } from '@gltf-transform/functions';
const [, , heroP, katP, outP] = process.argv; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const hero = await io.read(heroP), kat = await io.read(katP), R = hero.getRoot(), buf = R.listBuffers()[0];

// ---------- small linear algebra ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => mul(a, 1 / Math.hypot(...a)), mean = P => mul(P.reduce(add, [0, 0, 0]), 1 / P.length);
function pca(P) {   // principal axes, longest first (Jacobi on the covariance)
  const c = mean(P), A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of P) { const d = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += d[i] * d[j]; }
  let V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 60; it++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(A[p][q]) < 1e-12) continue;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = cs * a - sn * b; A[k][q] = sn * a + cs * b; }
    for (let k = 0; k < 3; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = cs * a - sn * b; A[q][k] = sn * a + cs * b; }
    for (let k = 0; k < 3; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = cs * a - sn * b; V[k][q] = sn * a + cs * b; }
  }
  const ax = [0, 1, 2].map(i => ({ v: [V[0][i], V[1][i], V[2][i]], e: A[i][i] })).sort((a, b) => b.e - a.e);
  return { c, a: ax.map(x => norm(x.v)) };
}
function frame(P, hiltHint, curveP) {   // origin at the hilt end, x along the length toward the tip, y toward the curve, z = x * y
  const { c, a } = pca(P); let ax = a[0];
  const t = P.map(p => dot(sub(p, c), ax)), lo = Math.min(...t), hi = Math.max(...t);
  if (hiltHint(c, ax, lo, hi) > 0) { ax = mul(ax, -1); }
  const t2 = P.map(p => dot(sub(p, c), ax)), mn = Math.min(...t2), mx = Math.max(...t2), O = add(c, mul(ax, mn));
  // which way the blade bows: the middle of the blade sits off the straight line from hilt to tip
  const mid = (curveP || P).filter(p => { const u = (dot(sub(p, O), ax)) / (mx - mn); return u > 0.4 && u < 0.7; });
  let off = sub(mean(mid.length ? mid : P), O); off = sub(off, mul(ax, dot(off, ax)));
  let ay = Math.hypot(...off) > 1e-4 ? norm(off) : a[1]; ay = norm(sub(ay, mul(ax, dot(ay, ax))));
  return { O, x: ax, y: ay, z: cross(ax, ay), L: mx - mn };
}
const widthAlong = (P, f, u0, u1) => {   // the widest cross-section between fractions u0..u1 of the length
  let w = 0; for (const p of P) { const d = sub(p, f.O), u = dot(d, f.x) / f.L; if (u >= u0 && u <= u1) w = Math.max(w, Math.hypot(dot(d, f.y), dot(d, f.z))); } return w;
};
// map a point from one fitted frame to another (rotation, uniform scale by length, translation)
const mapP = (p, A, B) => { const d = sub(p, A.O), s = B.L / A.L; return add(B.O, add(add(mul(B.x, dot(d, A.x) * s), mul(B.y, dot(d, A.y) * s)), mul(B.z, dot(d, A.z) * s))); };
const mapN = (n, A, B) => norm(add(add(mul(B.x, dot(n, A.x)), mul(B.y, dot(n, A.y))), mul(B.z, dot(n, A.z))));

// ---------- the hero: skin, joints at rest, the old sword and scabbard ----------
const skin = R.listSkins()[0], joints = skin.listJoints(), JN = joints.map(j => j.getName()), ibm = skin.getInverseBindMatrices().getArray();
const jointPos = n => { const i = JN.indexOf(n), m = ibm.slice(i * 16, i * 16 + 16);   // the joint's rest position: the inverse of its inverse bind matrix, applied to the origin
  const r = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]], t = [m[12], m[13], m[14]];
  return [0, 1, 2].map(k => -(r[0][k] * t[0] + r[1][k] * t[1] + r[2][k] * t[2])); };
const SW = JN.indexOf('sword'), CH = JN.indexOf('chest'), hand = jointPos('hand.R'), sheathP = jointPos('sheath');
const prims = []; for (const n of R.listNodes()) if (n.getMesh() && n.getSkin()) for (const p of n.getMesh().listPrimitives()) prims.push({ n, p });
const domJoint = (p, i) => { const j = p.getAttribute('JOINTS_0').getElement(i, []), w = p.getAttribute('WEIGHTS_0').getElement(i, []); return j[w.indexOf(Math.max(...w))]; };
const swordPts = [], bladePts = [], swordTris = new Map();
for (const { p } of prims) {
  const P = p.getAttribute('POSITION'), isBlade = p.getMaterial()?.getName() === 'armor.blade'; const on = new Set();
  for (let i = 0; i < P.getCount(); i++) if (domJoint(p, i) === SW) { on.add(i); const v = P.getElement(i, []); swordPts.push(v); if (isBlade) bladePts.push(v); }
  swordTris.set(p, on);
}
// the old scabbard: the leather and lacquer tube across the back, chest-weighted and behind the body (-z), kept to the
// vertices close to its own long axis
const sayaPts = [], sayaTris = new Map(), cand = [];
for (const { p } of prims) {
  const mat = p.getMaterial()?.getName() || '', P = p.getAttribute('POSITION');
  if (mat === 'armor.leather' || mat === 'armor.armor') for (let i = 0; i < P.getCount(); i++) { const v = P.getElement(i, []); if (domJoint(p, i) === CH && v[2] < -0.54) cand.push({ p, i, v }); }
}
if (cand.length) {
  const f = pca(cand.map(c => c.v));
  for (const c of cand) { const d = sub(c.v, f.c), al = dot(d, f.a[0]); if (Math.hypot(...sub(d, mul(f.a[0], al))) < 0.085) { sayaPts.push(c.v); (sayaTris.get(c.p) || sayaTris.set(c.p, new Set()).get(c.p)).add(c.i); } }
}
console.log('old sword verts', swordPts.length, 'blade', bladePts.length, 'old scabbard verts', sayaPts.length);
const swordF = frame(swordPts, (c, ax, lo, hi) => { const h = dot(sub(hand, c), ax); return Math.abs(h - hi) < Math.abs(h - lo) ? 1 : -1; }, bladePts);
const sayaF = sayaPts.length > 50 ? frame(sayaPts, (c, ax) => dot(ax, [0, -1, 0]) > 0 ? 1 : -1) : null;   // its origin, the mouth, is the upper end
console.log('old sword length', swordF.L.toFixed(3), sayaF ? 'old scabbard length ' + sayaF.L.toFixed(3) : 'no scabbard found');

// ---------- the katana model: world-space points of each part ----------
function worldPrims(name) {
  const out = []; for (const n of kat.getRoot().listNodes()) { if (!n.getMesh() || !n.getName().startsWith(name)) continue;
    const M = n.getWorldMatrix(); for (const p of n.getMesh().listPrimitives()) out.push({ p, M }); } return out;
}
const tf = (M, v, w = 1) => [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12] * w, M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13] * w, M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14] * w];
const pts = list => list.flatMap(({ p, M }) => { const P = p.getAttribute('POSITION'), o = []; for (let i = 0; i < P.getCount(); i++) o.push(tf(M, P.getElement(i, []))); return o; });
const bladeK = worldPrims('Katana_'), sayaK = worldPrims('Scabbard_'), sheathedKN = worldPrims('Scabbard.001_KN'), sheathedSC = worldPrims('Scabbard.001_SC');
const KP = pts(bladeK), SP = pts(sayaK);
// the hilt is the end nearer the guard, the widest cross-section
let kF = frame(KP, () => 1); { const a = widthAlong(KP, kF, 0, 0.35), b = widthAlong(KP, kF, 0.65, 1); if (b > a) kF = frame(KP, () => -1); }
const kBlade = KP.filter(p => dot(sub(p, kF.O), kF.x) / kF.L > 0.3); kF = frame(KP, (c, ax, lo, hi) => { const g = dot(sub(kF.O, c), ax); return Math.abs(g - hi) < Math.abs(g - lo) ? 1 : -1; }, kBlade);
// the scabbard's mouth is the end where the sheathed copy's hilt sticks out
const knF = (() => { const P = pts(sheathedKN); let f = frame(P, () => 1); const a = widthAlong(P, f, 0, 0.35), b = widthAlong(P, f, 0.65, 1); return b > a ? frame(P, () => -1) : f; })();
const scP = pts(sheathedSC), scC = mean(scP);
let sF = frame(SP, () => 1);
{ const sc = pca(scP), ax = sc.a[0], ts = scP.map(p => dot(sub(p, sc.c), ax)), lo = Math.min(...ts), hi = Math.max(...ts), g = dot(sub(knF.O, sc.c), ax);
  const mouthHi = Math.abs(g - hi) < Math.abs(g - lo);   // in the sheathed copy; the loose scabbard is the same mesh moved, so compare by its own width profile instead
  const a = widthAlong(SP, sF, 0, 0.1), b = widthAlong(SP, sF, 0.9, 1); if (b > a) sF = frame(SP, () => -1); void mouthHi; void scC; }

// ---------- build the new skinned pieces ----------
function texFrom(matK) { return { base: matK.getBaseColorTexture(), mr: matK.getMetallicRoughnessTexture() }; }
function copyTex(t) { if (!t) return null; return hero.createTexture(t.getName()).setImage(t.getImage().slice()).setMimeType(t.getMimeType()).setURI(t.getURI()); }
function piece(list, from, to, joint, name, split) {   // split(u along the piece, 0 hilt .. 1 tip) names the part a triangle belongs to
  const nodeHero = prims[0].n, mesh = hero.createMesh(name);
  for (const { p, M } of list) {
    const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), UV = p.getAttribute('TEXCOORD_0'), I = p.getIndices(), n = P.getCount();
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), jo = new Uint16Array(n * 4), we = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { pos.set(mapP(tf(M, P.getElement(i, [])), from, to), i * 3); if (N) nor.set(mapN(norm(tf(M, N.getElement(i, []), 0)), from, to), i * 3); jo[i * 4] = joint; we[i * 4] = 1; }
    const prim = hero.createPrimitive()
      .setAttribute('POSITION', hero.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf))
      .setAttribute('JOINTS_0', hero.createAccessor().setType('VEC4').setArray(jo).setBuffer(buf))
      .setAttribute('WEIGHTS_0', hero.createAccessor().setType('VEC4').setArray(we).setBuffer(buf));
    if (N) prim.setAttribute('NORMAL', hero.createAccessor().setType('VEC3').setArray(nor).setBuffer(buf));
    if (UV) prim.setAttribute('TEXCOORD_0', hero.createAccessor().setType('VEC2').setArray(UV.getArray().slice()).setBuffer(buf));
    const idx = I ? Array.from(I.getArray()) : [...Array(n).keys()], groups = {};
    for (let t = 0; t < idx.length; t += 3) {   // triangles grouped by part (the bare blade apart from the hilt, so it can hide in the scabbard)
      const c = [0, 1, 2].map(k => idx[t + k]).map(i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]).reduce(add, [0, 0, 0]), u = dot(sub(mul(c, 1 / 3), to.O), to.x) / to.L;
      const g = split ? split(u) : name; (groups[g] = groups[g] || []).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    const mk = p.getMaterial(), tx = texFrom(mk), b = copyTex(tx.base), r = copyTex(tx.mr);
    for (const [g, tri] of Object.entries(groups)) {
      const m = hero.createMaterial('cc.' + g).setBaseColorFactor(mk.getBaseColorFactor()).setMetallicFactor(mk.getMetallicFactor()).setRoughnessFactor(mk.getRoughnessFactor());
      if (b) m.setBaseColorTexture(b); if (r) m.setMetallicRoughnessTexture(r);
      if (g === 'saya') m.setBaseColorFactor([0.055, 0.042, 0.036, 1]).setMetallicFactor(0).setRoughnessFactor(0.62).setMetallicRoughnessTexture(null);   // dark lacquer over the model's weathered map
      const pr = g === Object.keys(groups)[0] ? prim : prim.clone();
      pr.setIndices(hero.createAccessor().setType('SCALAR').setArray(new Uint32Array(tri)).setBuffer(buf)); mesh.addPrimitive(pr.setMaterial(m));
    }
  }
  const node = hero.createNode(name).setMesh(mesh).setSkin(skin); (nodeHero.getParentNode() || R.listScenes()[0]).addChild(node);
}
// the guard: the widest cross-section near the hilt; everything past it is the bare blade
let guardU = 0.25, gw = 0; for (let k = 0; k < 40; k++) { const u = k / 100, w = widthAlong(KP, kF, u, u + 0.01); if (w > gw) { gw = w; guardU = u; } }
console.log('guard at', guardU.toFixed(2), 'of the length');
piece(bladeK, kF, swordF, SW, 'katana', u => u > guardU + 0.012 ? 'blade' : 'hilt');
if (sayaF) piece(sayaK, sF, sayaF, CH, 'saya');

// ---------- drop the old pieces' triangles ----------
for (const { p } of prims) {
  const drop = new Set([...(swordTris.get(p) || []), ...(sayaF ? sayaTris.get(p) || [] : [])]); if (!drop.size) continue;
  const I = p.getIndices().getArray(), keep = [];
  for (let t = 0; t < I.length; t += 3) if ((drop.has(I[t]) ? 1 : 0) + (drop.has(I[t + 1]) ? 1 : 0) + (drop.has(I[t + 2]) ? 1 : 0) < 1) keep.push(I[t], I[t + 1], I[t + 2]);   // any triangle touching the old pieces goes, so no ragged strip of the old strap is left
  if (!keep.length) { p.dispose(); continue; }
  p.setIndices(hero.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(buf));
}
await hero.transform(prune({ keepAttributes: true }));
await io.write(outP, hero); console.log('wrote', outP);
