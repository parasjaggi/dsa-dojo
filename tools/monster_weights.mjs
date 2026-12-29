// Cleaner skin weights for the humanoid monsters (oni, knight, colossus, assassin, demon, wraith).
//
// cc_creature.py gave each vertex a weight by its straight-line distance to each bone, with hard cut-offs (arms only
// past 70% of the shoulder width, legs only below the waist). On these wide, armoured bodies the side of the chest and
// the shoulder plates sit nearer the upper-arm bone than the spine, so they went with the arm, and the cut-offs left
// seams where one triangle's corners follow different bones. An overhead swing then pulled the shoulders into long
// smeared sheets. This tool redoes the weights in three steps:
//   1. dump   the rest-pose mesh (seams welded) and the skeleton to JSON
//   2. tools/blender/heat_weights.py gives every vertex bone-heat weights in Blender (weights flow through the body
//      from each bone, so the chest stays on the chest and the arm starts at the shoulder joint)
//   3. apply  smooths those weights over the mesh's own edges, keeps the four largest, normalises them, and writes them
//      into the game's glb (still meshopt-compressed); vertices heat could not reach keep a smoothed copy of the old ones
// Positions, UVs, textures, the skeleton and the clips are untouched.
//
//   node tools/monster_weights.mjs dump  creature.glb rest.json
//   BLENDER_PY tools/blender/heat_weights.py -- rest.json heat.json
//   node tools/monster_weights.mjs apply creature.glb heat.json out.glb [smoothPasses=6]
//   node tools/monster_weights.mjs stretch creature.glb [clip=attack]    edges stretched past 1.4x at the clip's worst frame
// (needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer: run it next to a node_modules that has them)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// ---- small column-major mat4 helpers ----
const mul = (A, B) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const compose = (t, q, s) => { const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return Float64Array.from([(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0, (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1]); };
const slerp = (a, b, f) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const bb = d < 0 ? b.map(x => -x) : b; d = Math.abs(d); let k0 = 1 - f, k1 = f;
  if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); k0 = Math.sin((1 - f) * th) / s; k1 = Math.sin(f * th) / s; } const o = a.map((x, i) => k0 * x + k1 * bb[i]); const n = Math.hypot(...o); return o.map(x => x / n); };
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

async function load(path) {
  const doc = await io.read(path), R = doc.getRoot(), skin = R.listSkins()[0], joints = skin.listJoints();
  const ibm = joints.map((j, i) => Float64Array.from(skin.getInverseBindMatrices().getElement(i, [])));
  const node = R.listNodes().find(n => n.getMesh() && n.getSkin());
  const prims = node.getMesh().listPrimitives().map(p => ({ mat: p.getMaterial()?.getName(), P: p.getAttribute('POSITION'), J: p.getAttribute('JOINTS_0'), W: p.getAttribute('WEIGHTS_0'), I: p.getIndices() }));
  return { doc, R, joints, ibm, prims, nodes: R.listNodes() };
}
// every joint's skinning matrix with a clip posed at time t (no clip: the rest pose)
function pose(M, clip, t) {
  const loc = new Map(); for (const n of M.nodes) loc.set(n, { t: n.getTranslation(), r: n.getRotation(), s: n.getScale() });
  const A = clip && M.R.listAnimations().find(a => a.getName() === clip);
  if (A) for (const ch of A.listChannels()) {
    const s = ch.getSampler(), T = s.getInput().getArray(), O = s.getOutput(), path = ch.getTargetPath(); if (!loc.has(ch.getTargetNode())) continue;
    let i = 0; while (i < T.length - 1 && T[i + 1] <= t) i++;
    const i1 = Math.min(i + 1, T.length - 1), f = i1 === i ? 0 : Math.min(1, Math.max(0, (t - T[i]) / (T[i1] - T[i]))), a = O.getElement(i, []), b = O.getElement(i1, []);
    loc.get(ch.getTargetNode())[path[0] === 't' ? 't' : path[0] === 'r' ? 'r' : 's'] = path === 'rotation' ? slerp(a, b, f) : a.map((x, j) => x + (b[j] - x) * f);
  }
  const world = new Map(), W = n => { if (world.has(n)) return world.get(n); const l = loc.get(n), p = n.getParentNode(), m = compose(l.t, l.r, l.s), w = p ? mul(W(p), m) : m; world.set(n, w); return w; };
  return { skinMats: M.joints.map((j, i) => mul(W(j), M.ibm[i])), jointWorld: M.joints.map(j => W(j)) };
}
function skinned(mats, prim, weights) {
  const n = prim.P.getCount(), out = new Float64Array(n * 3), p = [], j = [], w = [];
  for (let i = 0; i < n; i++) { prim.P.getElement(i, p); prim.J.getElement(i, j); if (weights) { j.splice(0, 4, ...weights[i].j); w.splice(0, 4, ...weights[i].w); } else prim.W.getElement(i, w);
    let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) { if (!w[k]) continue; const q = xf(mats[j[k]], p); x += w[k] * q[0]; y += w[k] * q[1]; z += w[k] * q[2]; }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z; }
  return out;
}
// seams welded: vertices at the same rest position become one, so weights never differ across a UV seam
function weld(rest, n) { const key = new Map(), id = new Int32Array(n), pos = []; for (let i = 0; i < n; i++) { const k = [0, 1, 2].map(c => Math.round(rest[i * 3 + c] * 2e4)).join(','); if (!key.has(k)) { key.set(k, pos.length / 3); pos.push(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]); } id[i] = key.get(k); } return { id, pos, n: pos.length / 3 }; }
function edgeList(I, id) { const s = new Set(), E = []; for (let t = 0; t < I.length; t += 3) for (const [a0, b0] of [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t + 2], I[t]]]) { const a = id ? id[a0] : a0, b = id ? id[b0] : b0; if (a === b) continue; const k = a < b ? a * 1e6 + b : b * 1e6 + a; if (!s.has(k)) { s.add(k); E.push(a < b ? [a, b] : [b, a]); } } return E; }

const [, , cmd, inPath, a3, a4, a5] = process.argv;
const M = await load(inPath); if (M.prims.length !== 1) throw new Error('expects one skinned primitive');
const prim = M.prims[0], nV = prim.P.getCount(), rest0 = pose(M, null, 0), rest = skinned(rest0.skinMats, prim), Wd = weld(rest, nV);
const NJ = M.joints.length;

if (cmd === 'dump') {
  const I = prim.I.getArray(), tris = []; for (let t = 0; t < I.length; t += 3) { const a = Wd.id[I[t]], b = Wd.id[I[t + 1]], c = Wd.id[I[t + 2]]; if (a !== b && b !== c && a !== c) tris.push(a, b, c); }
  const joints = M.joints.map((j, i) => ({ name: j.getName(), head: Array.from(rest0.jointWorld[i].slice(12, 15)), parent: M.joints.indexOf(j.getParentNode()) }));
  writeFileSync(a3, JSON.stringify({ pos: Wd.pos.map(x => +x.toFixed(5)), tris, joints }));
  console.log('dumped', Wd.n, 'welded vertices,', tris.length / 3, 'triangles,', joints.length, 'joints');
}

if (cmd === 'apply') {
  const H = JSON.parse(readFileSync(a3, 'utf8')), passes = +(a5 ?? 6);
  const names = M.joints.map(j => j.getName()), col = H.bones.map(b => names.indexOf(b));
  // the old weights, per welded vertex, as the fallback where heat found nothing
  const old = Array.from({ length: Wd.n }, () => new Float64Array(NJ)), j = [], w = [];
  for (let i = 0; i < nV; i++) { prim.J.getElement(i, j); prim.W.getElement(i, w); const o = old[Wd.id[i]]; if (o.done) continue; o.done = 1; for (let k = 0; k < 4; k++) o[j[k]] += w[k]; }
  let W = H.w.map((row, v) => { const r = new Float64Array(NJ); for (const [b, x] of row) r[col[b]] += x; const s = r.reduce((a, b) => a + b, 0); return s > 1e-4 ? r.map(x => x / s) : null; });
  const miss = W.filter(r => !r).length; W = W.map((r, v) => r || Float64Array.from(old[v]));
  // smooth over the mesh's own edges (each pass mixes a vertex half with the length-weighted mean of its neighbours)
  const E = edgeList(prim.I.getArray(), Wd.id), nb = Array.from({ length: Wd.n }, () => []), P = Wd.pos;
  for (const [a, b] of E) { const l = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]), g = 1 / Math.max(l, 1e-4); nb[a].push([b, g]); nb[b].push([a, g]); }
  for (let p = 0; p < passes; p++) W = W.map((r, v) => { if (!nb[v].length) return r; const acc = new Float64Array(NJ); let tg = 0; for (const [u, g] of nb[v]) { tg += g; const q = W[u]; for (let k = 0; k < NJ; k++) acc[k] += q[k] * g; } return r.map((x, k) => 0.5 * x + 0.5 * acc[k] / tg); });
  // four largest, normalised, in the accessor's own quantized steps
  const steps = prim.W.getNormalized() ? (prim.W.getComponentType() === 5121 ? 255 : 65535) : 0;
  for (let i = 0; i < nV; i++) {
    const r = W[Wd.id[i]], top = Array.from(r, (x, k) => [k, x]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter(e => e[1] > 0.02), s = top.reduce((t, e) => t + e[1], 0);
    const jj = [0, 0, 0, 0], ww = [0, 0, 0, 0];
    if (steps) { const q = top.map(e => Math.round(e[1] / s * steps)); q[0] += steps - q.reduce((t, e) => t + e, 0); top.forEach((e, k) => { jj[k] = e[0]; ww[k] = q[k] / steps; }); }
    else top.forEach((e, k) => { jj[k] = e[0]; ww[k] = e[1] / s; });
    prim.J.setElement(i, jj); prim.W.setElement(i, ww);
  }
  await io.write(a4, M.doc);
  console.log('weights written:', Wd.n, 'welded vertices,', miss, 'kept their old weights (heat found none),', passes, 'smoothing passes');
}

if (cmd === 'stretch') {
  const clip = a3 || 'attack', A = M.R.listAnimations().find(a => a.getName() === clip); let dur = 0; for (const s of A.listSamplers()) dur = Math.max(dur, s.getInput().getArray().at(-1));
  const E = edgeList(prim.I.getArray()); let best = null;
  for (let t = 0; t <= dur + 1e-6; t += dur / 30) {
    const posed = skinned(pose(M, clip, t).skinMats, prim); let bad = 0, area = 0; const r = [];
    for (const [a, b] of E) { const l0 = Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]); if (l0 < 1e-5) continue;
      const q = Math.hypot(posed[a * 3] - posed[b * 3], posed[a * 3 + 1] - posed[b * 3 + 1], posed[a * 3 + 2] - posed[b * 3 + 2]) / l0; r.push(q); if (q > 1.4) { bad++; area += l0; } }
    r.sort((x, y) => x - y); const st = { t, bad, len: area, p99: r[Math.floor(r.length * 0.99)], max: r.at(-1), n: r.length };
    if (!best || st.len > best.len) best = st;
  }
  console.log(inPath.split('/').pop(), clip, `worst t=${best.t.toFixed(2)}s  edges past 1.4x: ${best.bad}/${best.n}  their rest length ${best.len.toFixed(2)}  p99 ${best.p99.toFixed(2)}x  max ${best.max.toFixed(1)}x`);
}
