// Motion check for the monsters: poses a creature's glb exactly as the game's skinning does (the stored, quantized
// weights, four per vertex, no renormalising) at frames across every clip the game plays, so two versions of a glb
// can be compared frame by frame.
//
//   node tools/monster_motion.mjs frames  creature.glb out/prefix [walk=6 attack=8 ...]
//        writes out/prefix.json (triangles, UVs, clip/frame list) + out/prefix.bin (Float32 posed positions, frame
//        after frame) + out/prefix.jpg (the colour map); tools/blender/render_motion.py turns them into pictures
//   node tools/monster_motion.mjs metrics creature.glb [clip ...]
//        per clip, at its worst frame: edges stretched past 1.4x or squashed below 0.6x of rest length, p99 stretch,
//        and the largest jump of a vertex away from the rigid pose of the bone that carries most of it (swelling)
//
// Clips the game plays (creatures.js): idle, walk, attack, hit, death (and talk for the elder).
// (needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer next to it in node_modules)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const mul = (A, B) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const compose = (t, q, s) => { const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return Float64Array.from([(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0, (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1]); };
const slerp = (a, b, f) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const bb = d < 0 ? b.map(x => -x) : b; d = Math.abs(d); let k0 = 1 - f, k1 = f;
  if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); k0 = Math.sin((1 - f) * th) / s; k1 = Math.sin(f * th) / s; } const o = a.map((x, i) => k0 * x + k1 * bb[i]); const n = Math.hypot(...o); return o.map(x => x / n); };
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

export async function load(path) {
  const doc = await io.read(path), R = doc.getRoot(), skin = R.listSkins()[0], joints = skin.listJoints();
  const ibm = joints.map((j, i) => Float64Array.from(skin.getInverseBindMatrices().getElement(i, [])));
  const node = R.listNodes().find(n => n.getMesh() && n.getSkin());
  const prims = node.getMesh().listPrimitives();
  const clips = R.listAnimations().map(a => { let d = 0; for (const s of a.listSamplers()) d = Math.max(d, s.getInput().getArray().at(-1)); return { name: a.getName().split('.')[0], anim: a, dur: d }; });
  return { doc, R, joints, ibm, prims, clips, nodes: R.listNodes() };
}
export function pose(M, clip, t) {
  const loc = new Map(); for (const n of M.nodes) loc.set(n, { t: n.getTranslation(), r: n.getRotation(), s: n.getScale() });
  const A = clip && M.clips.find(c => c.name === clip)?.anim;
  if (A) for (const ch of A.listChannels()) {
    const s = ch.getSampler(), T = s.getInput().getArray(), O = s.getOutput(), path = ch.getTargetPath(); if (!loc.has(ch.getTargetNode())) continue;
    let i = 0; while (i < T.length - 1 && T[i + 1] <= t) i++;
    const i1 = Math.min(i + 1, T.length - 1), f = i1 === i ? 0 : Math.min(1, Math.max(0, (t - T[i]) / (T[i1] - T[i]))), a = O.getElement(i, []), b = O.getElement(i1, []);
    loc.get(ch.getTargetNode())[path[0] === 't' ? 't' : path[0] === 'r' ? 'r' : 's'] = path === 'rotation' ? slerp(a, b, f) : a.map((x, j) => x + (b[j] - x) * f);
  }
  const world = new Map(), W = n => { if (world.has(n)) return world.get(n); const l = loc.get(n), p = n.getParentNode(), m = compose(l.t, l.r, l.s), w = p ? mul(W(p), m) : m; world.set(n, w); return w; };
  return { skinMats: M.joints.map((j, i) => mul(W(j), M.ibm[i])), jointWorld: M.joints.map(j => W(j)) };
}
// positions of one primitive under the given skinning matrices, as the game's vertex shader computes them
export function skinned(mats, prim) {
  const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), Wt = prim.getAttribute('WEIGHTS_0');
  const n = P.getCount(), out = new Float64Array(n * 3), p = [], j = [], w = [];
  for (let i = 0; i < n; i++) { P.getElement(i, p); J.getElement(i, j); Wt.getElement(i, w);
    let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) { if (!w[k]) continue; const q = xf(mats[j[k]], p); x += w[k] * q[0]; y += w[k] * q[1]; z += w[k] * q[2]; }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z; }
  return out;
}
// the frames looked at per clip (evenly spread, both ends included)
export const FRAMES = { idle: 3, walk: 6, attack: 8, hit: 4, death: 5, talk: 3 };
export const times = (dur, n) => Array.from({ length: n }, (_, i) => n === 1 ? 0 : dur * i / (n - 1));

const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const [, , cmd, inPath, ...rest] = main ? process.argv : [];
if (cmd === 'frames') {
  const M = await load(inPath), out = rest[0], over = Object.fromEntries(rest.slice(1).map(s => s.split('=')).map(([k, v]) => [k, +v]));
  // all primitives merged into one mesh (the wasp and the serpent have several)
  const tris = [], uv = [], base = []; let nV = 0;
  for (const p of M.prims) { const I = p.getIndices().getArray(), T = p.getAttribute('TEXCOORD_0'), e = []; for (const i of I) tris.push(i + nV);
    for (let i = 0; i < p.getAttribute('POSITION').getCount(); i++) { T.getElement(i, e); uv.push(+e[0].toFixed(5), +e[1].toFixed(5)); } base.push(nV); nV += p.getAttribute('POSITION').getCount(); }
  const frames = [], chunks = [];
  const add = (clip, t) => { const mats = pose(M, clip, t).skinMats, buf = new Float32Array(nV * 3); let o = 0; for (const p of M.prims) { buf.set(skinned(mats, p), o); o += p.getAttribute('POSITION').getCount() * 3; } chunks.push(Buffer.from(buf.buffer)); frames.push({ clip, t: +t.toFixed(3) }); };
  add(null, 0);
  for (const c of M.clips) for (const t of times(c.dur, over[c.name] ?? FRAMES[c.name] ?? 3)) add(c.name, t);
  const img = M.prims[0].getMaterial()?.getBaseColorTexture();
  if (img) writeFileSync(out + '.jpg', img.getImage());
  writeFileSync(out + '.bin', Buffer.concat(chunks));
  // with WEIGHTCOL=1 each vertex also gets the colour of the bones that move it (weights blended), for weight views
  let col = null;
  if (process.env.WEIGHTCOL) { col = []; const pal = M.joints.map((_, i) => { const h = (i * 0.618) % 1, f = k => Math.max(0, Math.min(1, Math.abs(((h * 6 + k) % 6) - 3) - 1)); return [f(0), f(4), f(2)]; });
    for (const p of M.prims) { const J = p.getAttribute('JOINTS_0'), Wt = p.getAttribute('WEIGHTS_0'), j = [], w = []; for (let i = 0; i < J.getCount(); i++) { J.getElement(i, j); Wt.getElement(i, w); const c = [0, 0, 0]; for (let k = 0; k < 4; k++) for (let q = 0; q < 3; q++) c[q] += w[k] * pal[j[k]][q]; col.push(...c.map(x => +x.toFixed(3))); } } }
  writeFileSync(out + '.json', JSON.stringify({ nV, tris, uv, frames, tex: !!img && !col, col }));
  console.log('frames', frames.length, 'verts', nV);
}
if (cmd === 'metrics') {
  const M = await load(inPath), prim = M.prims[0], P = prim.getAttribute('POSITION'), nV = P.getCount(), I = prim.getIndices().getArray();
  const rest0 = skinned(pose(M, null, 0).skinMats, prim);
  const E = new Set(), EL = []; for (let t = 0; t < I.length; t += 3) for (const [a, b] of [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t + 2], I[t]]]) { const k = a < b ? a * 1e6 + b : b * 1e6 + a; if (!E.has(k)) { E.add(k); EL.push([a, b]); } }
  const J = prim.getAttribute('JOINTS_0'), Wt = prim.getAttribute('WEIGHTS_0'), dom = new Int32Array(nV), j = [], w = [];
  for (let i = 0; i < nV; i++) { J.getElement(i, j); Wt.getElement(i, w); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k; dom[i] = j[b]; }
  const p = [];
  const want = rest.length ? rest : M.clips.map(c => c.name), res = {};
  for (const c of M.clips.filter(c => want.includes(c.name))) {
    let worst = null;
    for (const t of times(c.dur, 24)) {
      const mats = pose(M, c.name, t).skinMats, pos = skinned(mats, prim); let st = 0, sq = 0, sl = 0; const r = [];
      for (const [a, b] of EL) { const l0 = Math.hypot(rest0[a * 3] - rest0[b * 3], rest0[a * 3 + 1] - rest0[b * 3 + 1], rest0[a * 3 + 2] - rest0[b * 3 + 2]); if (l0 < 1e-5) continue;
        const q = Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]) / l0; r.push(q); if (q > 1.4) { st++; sl += l0; } if (q < 0.6) sq++; }
      r.sort((x, y) => x - y);
      // how far each vertex lands from where its main bone alone would carry it, beyond what it is at rest (0)
      let dev = 0; for (let i = 0; i < nV; i++) { P.getElement(i, p); const q = xf(mats[dom[i]], p); dev = Math.max(dev, Math.hypot(q[0] - pos[i * 3], q[1] - pos[i * 3 + 1], q[2] - pos[i * 3 + 2])); }
      const s = { t: +t.toFixed(2), stretched: st, squashed: sq, stretchLen: +sl.toFixed(2), p99: +r[Math.floor(r.length * 0.99)].toFixed(2), max: +r.at(-1).toFixed(1), dev: +dev.toFixed(3) };
      if (!worst || s.stretchLen + s.squashed * 0.01 > worst.stretchLen + worst.squashed * 0.01) worst = s;
    }
    res[c.name] = worst;
  }
  console.log(JSON.stringify(res));
}
