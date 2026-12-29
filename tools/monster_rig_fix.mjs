// Second pass on the humanoid monsters' skin weights (after tools/monster_weights.mjs, PR 60), so every clip the game
// plays (idle, walk, attack, hit, death) moves them cleanly. Bone-heat weights alone let cloth and weapons follow the
// nearest bone, whatever it was: the Colossus cape and the knight's cape panel went with the sword arm, the swords bent
// where they passed a knee, and the oni's back and chest bulged out with the swinging arm. On top of the heat weights:
//   - a limb bone keeps its weight only near its own limb: a vertex further than r1 from the arm (shoulder, elbow,
//     wrist, hand) or the leg (hip, knee, ankle, toe) hands that weight, fading out by r2, to the torso bone at its
//     height (hips, spine, chest), so capes and robe hems hang from the body and still sway with it
//   - weapons and the fist that holds them are rigid: 100% one bone (no bending at a knee or an elbow)
//   - the weights are smoothed over the mesh's own edges (rigid parts fixed), the four largest kept and normalised
// and one model fix: the wraith's mesh faced +X while its skeleton and every clip face +Z (it walked sideways and its
// "arms" swung its robe front and back); `turn` rotates the mesh (positions and normals) a quarter turn onto the rig.
// The skeleton, triangles, UVs, textures and clips are untouched; the glb stays meshopt-compressed.
//
//   node tools/monster_rig_fix.mjs turn   in.glb out.glb kind|degrees [dx dz] (the mesh onto its rig: CFG move)
//   node tools/monster_rig_fix.mjs refit  in.glb out.glb kind               (colossus, assassin, wraith: arm joints onto the mesh)
//   node tools/monster_weights.mjs dump   in.glb rest.json
//   BLENDER_PY tools/blender/heat_weights.py -- rest.json heat.json
//   node tools/monster_rig_fix.mjs refine in.glb heat.json out.glb kind
// tools/monster_rig_fix.sh runs the whole chain for one creature.
// Check: tools/monster_motion.mjs (frames + tools/blender/render_motion.py + tools/motion_sheet.mjs, or metrics).
// (needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer next to it in node_modules)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
import { pose, skinned } from './monster_motion.mjs';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// Per creature, in the rest pose's own units (metres, glTF axes: x = the creature's left, y up, z its front).
//   arm / leg: [r1, r2] the reach of an arm / leg bone (arm only behind the back: cape.arm, behind chest z - cape.back);
//   tips: where each hand ends (default: past the wrist along the forearm); islands: rigid by whole texture pieces;
//   medial: [x0, x1] the upper arms' weight fades out between |x| = x1 and x0 (bulky shoulders keep the trapezius on the chest);
//   steel: and only pieces this bright in the colour map (mean of each texel's brightest channel, 0-255);
//   off: bones whose weight goes to another bone;
//   rigid: parts moved by one bone alone, as capsules {a, b, r, bone} (a sphere when b is left out) or boxes {lo, hi, bone}
//   passes: smoothing passes
const CFG = {
  // the oni has no cloth or weapon: heat weights as they are, smoothed less so the shoulder keeps its shape
  oni: { passes: 2, medial: [0.26, 0.42] },
  // (move: the mesh's turn and offset onto its rig, then fit: arm joints placed on the mesh's own arms, read off
  //  front and side views of the moved mesh; without fit, refit aims each arm along its vertices as cc_creature.py does)
  knight: { passes: 3, cape: { back: 0.06, arm: [0.1, 0.2] },
    // the greatsword stands by his right side, its grip in his raised right fist at shoulder height; the auto-rig ran
    // that arm's elbow and wrist down the blade, so sword and fist move with the upper arm, as one piece
    off: { 'forearm.R': 'upperarm.R', 'hand.R': 'upperarm.R' },
    rigid: [{ lo: [-0.66, 0.12, 0.05], hi: [-0.27, 1.4, 0.22], bone: 'upperarm.R' }, { lo: [-0.66, -0.01, 0.05], hi: [-0.32, 0.12, 0.22], bone: 'upperarm.R' },
      { lo: [-0.66, 1.38, -0.12], hi: [-0.28, 2.15, 0.32], bone: 'upperarm.R' }] },
  colossus: { passes: 3, cape: { back: 0.06, arm: [0.1, 0.2] }, move: [0, -0.13, 0], refit: true,
    fit: { 'forearm.R': [-0.34, 1.6, -0.1], 'hand.R': [-0.4, 1.22, -0.1], 'forearm.L': [0.38, 1.58, 0.1], 'hand.L': [0.35, 1.2, 0.22] },
    // its sword, from just under the fist to the tip on the ground (the fist itself keeps its heat weights)
    rigid: [{ a: [-0.45, 1.13, -0.08], b: [-0.85, -0.02, 0.48], r: 0.11, bone: 'hand.R' }] },
  assassin: { passes: 3, arm: [0.1, 0.2], islands: true, steel: 97, move: [30, -0.15, 0.17], refit: true,
    fit: { 'upperarm.R': [-0.26, 1.6, -0.03], 'forearm.R': [-0.37, 1.28, -0.02], 'hand.R': [-0.47, 0.97, 0.02], 'upperarm.L': [0.26, 1.6, -0.03], 'forearm.L': [0.39, 1.28, 0.03], 'hand.L': [0.41, 0.96, 0.06] },
    // a curved blade in each hand, hanging to the ground
    rigid: [{ lo: [-0.68, -0.01, -0.32], hi: [-0.44, 0.92, 0.46], bone: 'hand.R' },
      { lo: [0.27, 0.55, 0.06], hi: [0.47, 0.92, 0.3], bone: 'hand.L' }, { lo: [0.14, 0.2, 0.1], hi: [0.4, 0.55, 0.42], bone: 'hand.L' }, { lo: [0.1, -0.01, 0.2], hi: [0.4, 0.2, 0.52], bone: 'hand.L' }] },
  demon: { passes: 4, rigid: [{ a: [-0.41, 0.98, 0.05], b: [0.32, 0.15, 0.97], r: 0.075, bone: 'hand.R' }] },
  wraith: { passes: 3, arm: [0.08, 0.15], islands: true, tips: { L: [0.62, 0.96, 0.1], R: [-0.62, 0.96, 0.1] }, move: [-90, 0, 0], behind: 0.1, refit: true,
    // a curved blade in each hand, held out to the sides (from just past the fist to the tip)
    rigid: [{ a: [-0.6, 0.97, 0.09], b: [-0.75, 0.82, 0.2], r: 0.075, bone: 'hand.R' }, { a: [-0.75, 0.82, 0.2], b: [-1.06, 0.66, 0.4], r: 0.09, bone: 'hand.R' },
      { a: [0.6, 0.97, 0.09], b: [0.75, 0.82, 0.2], r: 0.075, bone: 'hand.L' }, { a: [0.75, 0.82, 0.2], b: [1.06, 0.66, 0.4], r: 0.09, bone: 'hand.L' }] },
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const segDist = (p, a, b) => { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(dot(ab, ab), 1e-9))); const d = sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]); return Math.hypot(...d); };
const smooth = (r1, r2, d) => d <= r1 ? 1 : d >= r2 ? 0 : (t => 1 - t * t * (3 - 2 * t))((d - r1) / (r2 - r1));
const inside = (R, p) => R.lo ? p.every((x, i) => x >= R.lo[i] && x <= R.hi[i]) : (R.b ? segDist(p, R.a, R.b) : Math.hypot(...sub(p, R.a))) <= R.r;

const [, , cmd, inPath, a3, a4, a5] = process.argv;
if (cmd === 'plan') { const c = CFG[inPath] || {}; console.log([c.move ? 'turn' : '', c.refit ? 'refit' : ''].filter(Boolean).join(' ')); process.exit(0); }
const doc = await io.read(inPath), R = doc.getRoot(), skin = R.listSkins()[0], joints = skin.listJoints();
const ibm = joints.map((j, i) => Float64Array.from(skin.getInverseBindMatrices().getElement(i, [])));
const prims = R.listNodes().find(n => n.getMesh() && n.getSkin()).getMesh().listPrimitives();
const clips = R.listAnimations().map(a => ({ name: a.getName().split('.')[0], anim: a }));
const M = { R, joints, ibm, prims, clips, nodes: R.listNodes() };
if (prims.length !== 1) throw new Error('expects one skinned primitive');
const prim = prims[0], P = prim.getAttribute('POSITION'), nV = P.getCount(), rest0 = pose(M, null, 0), rest = skinned(rest0.skinMats, prim);

if (cmd === 'turn') {
  // rest skinning is one uniform scale + offset for every joint (bind pose = rest pose); rotate in world space about
  // the vertical axis through the origin (the hips) and map back into the accessor's own (quantized) space
  const S = rest0.skinMats[0]; for (const m of rest0.skinMats) if (m.some((x, i) => Math.abs(x - S[i]) > 1e-4)) throw new Error('rest pose is not the bind pose');
  const mv = CFG[a4]?.move || [+a4, +(a5 || 0), +(process.argv[7] || 0)], s = S[0], t = [S[12], S[13], S[14]], th = mv[0] * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
  const rot = v => [v[0] * c + v[2] * sn, v[1], -v[0] * sn + v[2] * c], dx = mv[1], dz = mv[2];
  const p = [], N = prim.getAttribute('NORMAL'), nn = [];
  for (let i = 0; i < nV; i++) { P.getElement(i, p); const w = rot([s * p[0] + t[0], s * p[1] + t[1], s * p[2] + t[2]]); w[0] += dx; w[2] += dz; P.setElement(i, [(w[0] - t[0]) / s, (w[1] - t[1]) / s, (w[2] - t[2]) / s].map(x => Math.max(-1, Math.min(1, x))));
    if (N) { N.getElement(i, nn); N.setElement(i, rot(nn)); } }
  if (prim.getAttribute('TANGENT')) { const T = prim.getAttribute('TANGENT'), q = []; for (let i = 0; i < nV; i++) { T.getElement(i, q); const r = rot(q); T.setElement(i, [r[0], r[1], r[2], q[3]]); } }
  // the accessor's bounds follow the new positions
  const lo = [1, 1, 1], hi = [-1, -1, -1]; for (let i = 0; i < nV; i++) { P.getElement(i, p); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }
  await io.write(a3, doc); console.log('turned', nV, 'vertices by', mv[0], 'degrees, moved', dx, dz, '; position bounds', lo.map(x => x.toFixed(3)), hi.map(x => x.toFixed(3)));
}

if (cmd === 'refit') {
  // the auto-rig (cc_creature.py) aimed both arms by a mirrored guess; on a creature whose mesh sat off its centre line
  // the arm bones ran beside the real arms (the Colossus' sword hand floated 0.3 m outside its fist). Each arm's elbow
  // and wrist are moved onto the mesh's own arm, along the mean direction of the arm's vertices from the shoulder, as
  // cc_creature.py measures it, but on the re-centred mesh. Only joint rest positions move: every joint keeps its rest
  // rotation (the clips set rotations, so they play as before), the inverse bind matrices follow.
  const kcfg = CFG[a4] || {}, sides = kcfg.fit ? [] : 'LR'.split(''), ZB = kcfg.behind ?? 0.06, names = joints.map(j => j.getName()), ix = Object.fromEntries(names.map((n, i) => [n, i]));
  const S0 = rest0.skinMats[0]; for (const m of rest0.skinMats) if (m.some((x, i) => Math.abs(x - S0[i]) > 1e-4)) throw new Error('rest pose is not the bind pose');
  let H = 0; for (let i = 0; i < nV; i++) H = Math.max(H, rest[i * 3 + 1]);
  const Jw = n => Array.from(rest0.jointWorld[ix[n]].slice(12, 15)), want = {};
  // the shoulders' half-width as cc_creature.py measures it (70th percentile of |x| just under the shoulders, x0.85)
  const band = []; for (let i = 0; i < nV; i++) if (rest[i * 3 + 1] > 0.76 * H && rest[i * 3 + 1] < 0.82 * H) band.push(Math.abs(rest[i * 3]));
  band.sort((a, b) => a - b); const shx = Math.max(0.11 * H, band[Math.floor(band.length * 0.7)] * 0.85);
  for (const sd of sides) {
    const sg = sd === 'L' ? 1 : -1, S0w = Jw('upperarm.' + sd), S = [sg * shx, S0w[1], S0w[2]]; want['upperarm.' + sd] = S; const zc = Jw('chest')[2], acc = [0, 0, 0]; let c = 0;
    for (let i = 0; i < nV; i++) { const p = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]]; if (p[0] * sg > shx * 1.05 && p[1] > 0.42 * H && p[1] < 0.84 * H && p[2] > zc - ZB * H && Math.hypot(...sub(p, S)) < 0.36 * H) { for (let k = 0; k < 3; k++) acc[k] += p[k]; c++; } }
    if (c < 20) { console.log(sd, 'arm: too few vertices, left as it was'); continue; }
    const d = sub(acc.map(x => x / c), S), L = Math.hypot(...d), u = d.map(x => x / L), len = 0.34 * H;
    want['forearm.' + sd] = S.map((x, k) => x + u[k] * len * 0.5); want['hand.' + sd] = S.map((x, k) => x + u[k] * len);
    console.log(sd, 'arm from', c, 'vertices: shoulder', S0w.map(x => x.toFixed(2)), '->', S.map(x => x.toFixed(2)), ' elbow', Jw('forearm.' + sd).map(x => x.toFixed(2)), '->', want['forearm.' + sd].map(x => x.toFixed(2)), ' wrist', Jw('hand.' + sd).map(x => x.toFixed(2)), '->', want['hand.' + sd].map(x => x.toFixed(2)));
  }
  for (const [n, p] of Object.entries(kcfg.fit || {})) { console.log(n, Jw(n).map(x => x.toFixed(2)), '->', p); want[n] = p; }
  // set local translations parent-first so each joint lands where wanted (others keep their local offsets)
  const world = new Map(); const order = []; const visit = n => { if (order.includes(n)) return; const p = n.getParentNode(); if (p && joints.includes(p)) visit(p); order.push(n); }; joints.forEach(visit);
  const inv3 = m => { const a = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]], d = a[0] * (a[4] * a[8] - a[5] * a[7]) - a[3] * (a[1] * a[8] - a[2] * a[7]) + a[6] * (a[1] * a[5] - a[2] * a[4]);
    return [(a[4] * a[8] - a[5] * a[7]) / d, (a[2] * a[7] - a[1] * a[8]) / d, (a[1] * a[5] - a[2] * a[4]) / d, (a[5] * a[6] - a[3] * a[8]) / d, (a[0] * a[8] - a[2] * a[6]) / d, (a[2] * a[3] - a[0] * a[5]) / d, (a[3] * a[7] - a[4] * a[6]) / d, (a[1] * a[6] - a[0] * a[7]) / d, (a[0] * a[4] - a[1] * a[3]) / d]; };
  for (const n of order) { const nm = n.getName(); if (!want[nm]) continue; const pi = joints.indexOf(n.getParentNode()), PW = pose(M, null, 0).jointWorld[pi], iv = inv3(PW), d = sub(want[nm], [PW[12], PW[13], PW[14]]);
    n.setTranslation([iv[0] * d[0] + iv[3] * d[1] + iv[6] * d[2], iv[1] * d[0] + iv[4] * d[1] + iv[7] * d[2], iv[2] * d[0] + iv[5] * d[1] + iv[8] * d[2]]); }
  // inverse bind matrices: (new rest world)^-1 x the common rest skinning (the positions' dequantisation)
  const NW = pose(M, null, 0).jointWorld, IB = skin.getInverseBindMatrices(), inv4 = m => { const r = inv3(m), t = [m[12], m[13], m[14]]; return Float64Array.from([r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, -(r[0] * t[0] + r[3] * t[1] + r[6] * t[2]), -(r[1] * t[0] + r[4] * t[1] + r[7] * t[2]), -(r[2] * t[0] + r[5] * t[1] + r[8] * t[2]), 1]); };
  const mul4 = (A, B) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  joints.forEach((j, i) => IB.setElement(i, Array.from(mul4(inv4(NW[i]), S0))));
  await io.write(a3, doc); console.log('refitted', Object.keys(want).join(' '));
}

if (cmd === 'refine') {
  const cfg = CFG[a5]; if (!cfg) throw new Error('no settings for ' + a5);
  const H = JSON.parse(readFileSync(a3, 'utf8')), names = joints.map(j => j.getName()), NJ = names.length, ix = Object.fromEntries(names.map((n, i) => [n, i]));
  // welded exactly as tools/monster_weights.mjs dump welds, so heat.json's rows line up
  const key = new Map(), id = new Int32Array(nV), pos = [];
  for (let i = 0; i < nV; i++) { const k = [0, 1, 2].map(c => Math.round(rest[i * 3 + c] * 2e4)).join(','); if (!key.has(k)) { key.set(k, pos.length / 3); pos.push(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]); } id[i] = key.get(k); }
  const nW = pos.length / 3; if (H.w.length !== nW) throw new Error(`heat.json has ${H.w.length} rows, the glb welds to ${nW}: dump it from this glb`);
  const col = H.bones.map(b => ix[b]);
  const old = Array.from({ length: nW }, () => new Float64Array(NJ)), seen = new Uint8Array(nW), jj = [], ww = [];
  for (let i = 0; i < nV; i++) { if (seen[id[i]]) continue; seen[id[i]] = 1; prim.getAttribute('JOINTS_0').getElement(i, jj); prim.getAttribute('WEIGHTS_0').getElement(i, ww); for (let k = 0; k < 4; k++) old[id[i]][jj[k]] += ww[k]; }
  const J = n => Array.from(rest0.jointWorld[ix[n]].slice(12, 15));
  const yH = J('hips')[1], yS = J('spine')[1], yC = J('chest')[1], zC = J('chest')[2];
  const torso = y => { const r = new Float64Array(NJ); if (y <= yH) r[ix.hips] = 1; else if (y <= yS) { const f = (y - yH) / (yS - yH); r[ix.hips] = 1 - f; r[ix.spine] = f; } else if (y <= yC) { const f = (y - yS) / (yC - yS); r[ix.spine] = 1 - f; r[ix.chest] = f; } else r[ix.chest] = 1; return r; };
  // the limbs as polylines: arm = shoulder, elbow, wrist, hand tip; leg = hip, knee, ankle, toe on the ground
  const chains = [];
  for (const s of 'LR') {
    const sh = J('upperarm.' + s), el = J('forearm.' + s), wr = J('hand.' + s), tip = cfg.tips?.[s] || wr.map((x, k) => x + (wr[k] - el[k]) * 0.6);
    if (cfg.arm) chains.push({ bones: ['upperarm.', 'forearm.', 'hand.'].map(b => ix[b + s]), pts: [sh, el, wr, tip], r: cfg.arm });
    else if (cfg.cape) chains.push({ bones: ['upperarm.', 'forearm.', 'hand.'].map(b => ix[b + s]), pts: [sh, el, wr, tip], r: cfg.cape.arm, behind: zC - cfg.cape.back });
    const hp = J('thigh.' + s), kn = J('shin.' + s), an = J('foot.' + s), toe = [an[0], 0.02, an[2] + 0.12];
    if (cfg.leg) chains.push({ bones: ['thigh.', 'shin.', 'foot.'].map(b => ix[b + s]), pts: [hp, kn, an, toe], r: cfg.leg });
  }
  const pinned = new Int16Array(nW).fill(-1); let W = [], moved = 0, nPinned = 0;
  for (let v = 0; v < nW; v++) { const p = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]; for (const Rg of cfg.rigid || []) if (inside(Rg, p)) { pinned[v] = ix[Rg.bone]; break; } }
  if (cfg.islands) {
    // where a weapon lies against cloth, a box catches bits of both: go by the texture's own pieces (the triangles that
    // share UV corners) instead: a piece is rigid when at least half its corners are in a weapon's region, else none is
    const A = prim.getIndices().getArray(), par = Int32Array.from({ length: nV }, (_, i) => i), fd = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < A.length; t += 3) { const a = fd(A[t]), b = fd(A[t + 1]); par[b] = a; par[fd(A[t + 2])] = fd(a); }
    const vote = new Map(); for (let i = 0; i < nV; i++) { const k = fd(i), e = vote.get(k) || vote.set(k, { n: 0, b: new Map() }).get(k); e.n++; const b = pinned[id[i]]; if (b >= 0) e.b.set(b, (e.b.get(b) || 0) + 1); }
    // and where cloth hangs right beside the steel, a piece must also look like steel: bright in the colour map (the
    // assassin's coat tatters are dark red, its blades grey with red veins)
    if (cfg.steel) { const sharp = (await import('sharp')).default, { data, info } = await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }), T = prim.getAttribute('TEXCOORD_0'), q = [];
      for (let i = 0; i < nV; i++) { T.getElement(i, q); const x = Math.min(info.width - 1, Math.max(0, Math.floor(q[0] * info.width))), y = Math.min(info.height - 1, Math.max(0, Math.floor(q[1] * info.height))), o = (y * info.width + x) * 3; const e = vote.get(fd(i)); e.lum = (e.lum || 0) + Math.max(data[o], data[o + 1], data[o + 2]); } }
    const next = new Int16Array(nW).fill(-1);
    for (let i = 0; i < nV; i++) { const e = vote.get(fd(i)); if (cfg.steel && e.lum / e.n < cfg.steel) continue; for (const [b, c] of e.b) if (c >= e.n * 0.5) next[id[i]] = b; }
    pinned.set(next);
  }
  for (let v = 0; v < nW; v++) {
    const p = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    if (pinned[v] >= 0) { const r = new Float64Array(NJ); r[pinned[v]] = 1; W.push(r); nPinned++; continue; }
    let r = new Float64Array(NJ); for (const [b, x] of H.w[v]) r[col[b]] += x; let s = r.reduce((a, b) => a + b, 0); r = s > 1e-4 ? r.map(x => x / s) : Float64Array.from(old[v]);
    for (const [b, to] of Object.entries(cfg.off || {})) { r[ix[to]] += r[ix[b]]; r[ix[b]] = 0; }
    let lost = 0;
    for (const ch of chains) { if (ch.behind !== undefined && p[2] > ch.behind) continue; let d = 1e9; for (let k = 0; k < 3; k++) d = Math.min(d, segDist(p, ch.pts[k], ch.pts[k + 1])); const g = smooth(ch.r[0], ch.r[1], d); if (g < 1) for (const b of ch.bones) { lost += r[b] * (1 - g); r[b] *= g; } }
    // a bulky creature's trapezius and chest stay on the chest: the upper arm's weight fades out toward the midline
    if (cfg.medial) for (const sd of 'LR') { const b = ix['upperarm.' + sd], ax = Math.abs(p[0]); if ((sd === 'L') !== (p[0] > 0) || ax >= cfg.medial[1]) continue; const t = Math.max(0, (ax - cfg.medial[0]) / (cfg.medial[1] - cfg.medial[0])), g = t * t * (3 - 2 * t); lost += r[b] * (1 - g); r[b] *= g; }
    if (lost > 0.02) moved++;
    const t = torso(p[1]); for (let k = 0; k < NJ; k++) r[k] += lost * t[k];
    W.push(r);
  }
  // smoothing over the mesh's own edges; rigid parts are held and lend their bone to no neighbour (a boot the sword
  // tip rests on stays on the foot)
  const I = prim.getIndices().getArray(), E = new Set(), nb = Array.from({ length: nW }, () => []);
  for (let t = 0; t < I.length; t += 3) for (const [a0, b0] of [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t + 2], I[t]]]) { const a = id[a0], b = id[b0]; if (a === b) continue; const k = a < b ? a * 1e6 + b : b * 1e6 + a; if (E.has(k)) continue; E.add(k);
    const g = 1 / Math.max(Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]), 1e-4); nb[a].push([b, g]); nb[b].push([a, g]); }
  for (let ps = 0; ps < (cfg.passes ?? 4); ps++) W = W.map((r, v) => { if (pinned[v] >= 0 || !nb[v].length) return r; const acc = new Float64Array(NJ); let tg = 0; for (const [u, g] of nb[v]) { if (pinned[u] >= 0) continue; tg += g; const q = W[u]; for (let k = 0; k < NJ; k++) acc[k] += q[k] * g; } return tg ? r.map((x, k) => 0.5 * x + 0.5 * acc[k] / tg) : r; });
  // a weapon that touched the body in the sculpt (a sword tip resting on a boot, a blade against the coat) shares a few
  // triangles with it; once the weapon moves those stretch into long slivers. Such a triangle (a rigid weapon vertex
  // with one that hardly follows that bone) is collapsed onto one corner: the index count stays, the sliver is gone.
  let cut = 0;
  if (cfg.rigid) { const Ix = prim.getIndices(), A = Ix.getArray();
    for (let t = 0; t < A.length; t += 3) { const v = [id[A[t]], id[A[t + 1]], id[A[t + 2]]], pb = v.map(x => pinned[x]).find(b => b >= 0); if (pb === undefined) continue;
      if (v.some(x => pinned[x] !== pb && W[x][pb] < 0.35)) { A[t + 1] = A[t]; A[t + 2] = A[t]; cut++; } }
    Ix.setArray(A); }
  const Jt = prim.getAttribute('JOINTS_0'), Wt = prim.getAttribute('WEIGHTS_0'), steps = Wt.getNormalized() ? (Wt.getComponentType() === 5121 ? 255 : 65535) : 0;
  for (let i = 0; i < nV; i++) {
    const r = W[id[i]], top = Array.from(r, (x, k) => [k, x]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter(e => e[1] > 0.02), s = top.reduce((t, e) => t + e[1], 0), j4 = [0, 0, 0, 0], w4 = [0, 0, 0, 0];
    if (steps) { const q = top.map(e => Math.round(e[1] / s * steps)); q[0] += steps - q.reduce((t, e) => t + e, 0); top.forEach((e, k) => { j4[k] = e[0]; w4[k] = q[k] / steps; }); }
    else top.forEach((e, k) => { j4[k] = e[0]; w4[k] = e[1] / s; });
    Jt.setElement(i, j4); Wt.setElement(i, w4);
  }
  await io.write(a4, doc);
  console.log(a5, 'weights:', nW, 'welded vertices,', moved, 'handed limb weight to the torso,', nPinned, 'rigid,', cut, 'weapon-to-body triangles collapsed,', cfg.passes ?? 4, 'smoothing passes');
}
