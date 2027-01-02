// Cloth off the arms, for the hero and every humanoid monster. A cape, cloak or robe vertex that took part of its
// skin weight from an arm bone swings with that arm, so mid-strike the arm and the cloth melt into one shapeless
// lump. Each vertex keeps its arm weight only on the arm itself: further than r1 from the arm's bones (shoulder to
// just past the fingertips) that weight fades, by r2, onto the torso bone at its height (chest, spine or hips) or,
// where the vertex already hangs on a cloth chain (coat, tunic, sash), onto that chain. Weapons and armour held 100% by
// one arm bone stay as they are. Then the weights of the changed vertices and their neighbours are smoothed over the
// mesh (three passes) so the cloth bends softly and never tears where it meets the arm.
//   node tools/cloth_off_arms.mjs check in.glb              (cloth vertices still on an arm, per primitive)
//   node tools/cloth_off_arms.mjs fix   in.glb out.glb [r1 r2] [--cut] [--keep-hands] [--rigid=a:b:r:bone]   (--cut: first part weapons from the cloth they touch)
// (needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer next to it in node_modules, and
//  monster_motion.mjs beside it)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { load, pose, skinned } from './monster_motion.mjs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const [, , cmd, inPath, outPath, r1a, r2a] = process.argv, R1 = +(r1a || 0.13), R2 = +(r2a || 0.28), CUT = process.argv.includes('--cut'), KEEPHANDS = process.argv.includes('--keep-hands'), RIGID = process.argv.filter(a => a.startsWith('--rigid=')).map(a => a.slice(8));
const M = await load(inPath), names = M.joints.map(j => j.getName()), ix = Object.fromEntries(names.map((n, i) => [n, i]));
const r0 = pose(M, null, 0), jw = i => Array.from(r0.jointWorld[i].slice(12, 15));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const segD = (p, a, b) => { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(dot(ab, ab), 1e-9))); return Math.hypot(...sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t])); };
const isArm = n => /^(upperarm|forearm|hand|index|middle|ring|pinky|thumb)/.test(n), isCloth = n => /^(coat|tunic|sash|mantle|scarf)/.test(n);
const ARM = new Set(names.filter(isArm).map(n => ix[n]));
const segs = {}; for (const sd of 'LR') { const u = jw(ix['upperarm.' + sd]), f = jw(ix['forearm.' + sd]), h = jw(ix['hand.' + sd]), tip = h.map((x, k) => x + (h[k] - f[k]) * 0.6); segs[sd] = [[u, f], [f, h], [h, tip]]; }
const side = n => /\.L$|L$/.test(n) && !/\.R$/.test(n) ? 'L' : 'R';
const chestY = jw(ix.chest)[1], spineY = jw(ix.spine)[1];
const torso = y => y > chestY - 0.05 ? ix.chest : y > spineY - 0.05 ? ix.spine : ix.hips;
let total = 0; const j4 = [], w4 = [];
for (const prim of M.prims) {
  const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'); if (!J) continue;
  const n = prim.getAttribute('POSITION').getCount(), rest = skinned(r0.skinMats, prim), name = prim.getMaterial()?.getName() || '?';
  // rigid: a weapon given as a capsule (a, b, r, bone) is held 100% by that bone before anything else, so its blade
  // never takes part in the cloth's move (the Colossus' greatsword: --rigid=-0.45,1.13,-0.08:-0.85,-0.02,0.48:0.11:hand.R)
  for (const spec of RIGID) { const [a, b, r, bone] = spec.split(':'), A = a.split(',').map(Number), B_ = b.split(',').map(Number), bi = ix[bone]; let c = 0;
    const rs = skinned(r0.skinMats, prim);
    for (let i = 0; i < n; i++) if (segD([rs[i * 3], rs[i * 3 + 1], rs[i * 3 + 2]], A, B_) <= +r) { J.setElement(i, [bi, 0, 0, 0]); W.setElement(i, [1, 0, 0, 0]); c++; }
    console.log(name, 'held rigid by', bone, c); }
  // cut: faces that join a weapon or fist held by one arm bone alone to cloth that is not, are taken off, so the two
  // come apart cleanly instead of stretching a sheet between them (the Colossus' sword tip rested on its cape hem)
  if (CUT) { const I = prim.getIndices().getArray(), keep = [], rig = new Uint8Array(n), arm = new Uint8Array(n);
    for (let i = 0; i < n; i++) { J.getElement(i, j4); W.getElement(i, w4); let t = 0, tb = -1, aw = 0; for (let k = 0; k < 4; k++) { if (w4[k] > t) { t = w4[k]; tb = j4[k]; } if (ARM.has(j4[k])) aw += w4[k]; } rig[i] = t > 0.98 && ARM.has(tb) ? 1 : 0; arm[i] = aw > 0.5 ? 1 : 0; }
    let cut = 0; for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2], r = rig[a] + rig[b] + rig[c];
      if (r > 0 && r < 3 && (arm[a] + arm[b] + arm[c]) < 3) { cut++; continue; } keep.push(a, b, c); }
    prim.setIndices(M.doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? new Uint32Array(keep) : new Uint16Array(keep)).setBuffer(M.doc.getRoot().listBuffers()[0]));
    console.log(name, 'weapon-to-cloth faces cut', cut); }
  const Jn = new Uint16Array(n * 4), Wn = new Float32Array(n * 4), moved = new Uint8Array(n); let count = 0;
  for (let i = 0; i < n; i++) {
    J.getElement(i, j4); W.getElement(i, w4); const m = new Map(); for (let k = 0; k < 4; k++) if (w4[k] > 0) m.set(j4[k], (m.get(j4[k]) || 0) + w4[k]);
    let aw = 0, top = 0, topB = -1, sw = { L: 0, R: 0 }; for (const [b, w] of m) { if (w > top) { top = w; topB = b; } if (ARM.has(b)) { aw += w; sw[side(names[b])] += w; } }
    let hw = 0; for (const [b, w] of m) if (/^hand/.test(names[b])) hw += w;
    const pp_ = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]], nearHand = Math.min(segD(pp_, ...segs.L[2]), segD(pp_, ...segs.R[2])) < 0.13;
    if (aw > 0.02 && !(top > 0.98 && ARM.has(topB)) && !(KEEPHANDS && hw >= 0.45 && nearHand)) {   // a fist (hand weight 45%+, on the hand itself) stays; a weapon is held by --rigid
      const p = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]], sd = sw.L >= sw.R ? 'L' : 'R', d = Math.min(...segs[sd].map(([a, b]) => segD(p, a, b)));
      if (d > R1) { count++;
        if (cmd === 'fix') { const f = d >= R2 ? 1 : (t => t * t * (3 - 2 * t))((d - R1) / (R2 - R1)); let give = 0, chain = -1, cw = 0;
          for (const [b, w] of m) { if (ARM.has(b)) { m.set(b, w * (1 - f)); give += w * f; } else if (isCloth(names[b]) && w > cw) { cw = w; chain = b; } }
          const to = chain >= 0 ? chain : torso(p[1]); m.set(to, (m.get(to) || 0) + give); moved[i] = 1; } }
    }
    const tp = [...m].filter(([, w]) => w > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4), s = tp.reduce((t, [, w]) => t + w, 0) || 1;
    for (let k = 0; k < 4; k++) { Jn[i * 4 + k] = tp[k] ? tp[k][0] : 0; Wn[i * 4 + k] = tp[k] ? tp[k][1] / s : 0; }
  }
  console.log(name, 'vertices', n, cmd === 'fix' ? 'cloth taken off the arms' : 'cloth on an arm', count); total += count;
  if (cmd !== 'fix' || !count) continue;
  // smooth: changed vertices and their ring, three passes, rigid (one arm bone) vertices left alone
  const I = prim.getIndices().getArray(), nb = Array.from({ length: n }, () => []);
  for (let t = 0; t < I.length; t += 3) for (let a = 0; a < 3; a++) nb[I[t + a]].push(I[t + (a + 1) % 3], I[t + (a + 2) % 3]);
  const zone = new Uint8Array(moved); for (let i = 0; i < n; i++) if (moved[i]) for (const v of nb[i]) zone[v] = 1;
  const rigid = i => Wn[i * 4] > 0.98 && ARM.has(Jn[i * 4]);
  for (let pass = 0; pass < 3; pass++) { const J2 = Jn.slice(), W2 = Wn.slice();
    for (let i = 0; i < n; i++) { if (!zone[i] || rigid(i)) continue; const acc = new Map(), add = (v, s) => { for (let k = 0; k < 4; k++) if (Wn[v * 4 + k] > 0) acc.set(Jn[v * 4 + k], (acc.get(Jn[v * 4 + k]) || 0) + Wn[v * 4 + k] * s); };
      add(i, 2); for (const v of nb[i]) if (!rigid(v)) add(v, 1 / Math.max(1, nb[i].length / 4));
      const tp = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4), s = tp.reduce((t, [, w]) => t + w, 0) || 1;
      for (let k = 0; k < 4; k++) { J2[i * 4 + k] = tp[k] ? tp[k][0] : 0; W2[i * 4 + k] = tp[k] ? tp[k][1] / s : 0; } }
    Jn.set(J2); Wn.set(W2); }
  const buf = M.doc.getRoot().listBuffers()[0];
  prim.setAttribute('JOINTS_0', M.doc.createAccessor().setType('VEC4').setArray(Jn).setBuffer(buf)).setAttribute('WEIGHTS_0', M.doc.createAccessor().setType('VEC4').setArray(Wn).setBuffer(buf));
}
console.log('total', total);
if (cmd === 'fix') { const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  M.doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE }); await io.write(outPath, M.doc); }
