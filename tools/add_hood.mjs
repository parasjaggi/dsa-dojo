// Polish PR: an assassin's hood and a draped shoulder mantle for the hero, made here from his own shape.
//
// The hood is a cloth shell fitted around his head a couple of centimetres off the hair, open at the face in a
// teardrop that narrows to a peak over the forehead, so its brim overhangs the brow and shades the hairline while the
// front hair locks still show. Its lower edge tucks into the scarf wrap. The mantle is a short layered cape over the
// shoulders and back, longer behind than in front, with sculpted vertical folds that deepen towards the hem.
// Hidden by the hood and no longer needed: the ponytail, and the back of the scalp and hair under the hood.
// Both pieces are skinned (hood: head, easing into the neck; mantle: chest, with the shoulder edges partly following
// the upper arms) and use 'cc.' materials, which the game keeps as they are.
// Usage: node tools/add_hood.mjs hero.glb cloth_basecolor.png cloth_normal.png out.glb
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, KHRMaterialsSheen } from '@gltf-transform/extensions';
import { readFileSync } from 'node:fs';
const T = await import(process.env.THREE || 'three');
const [, , heroP, texP, nrmP, outP] = process.argv; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(heroP), R = doc.getRoot(), buf = R.listBuffers()[0], skin = R.listSkins()[0];
const joints = skin.listJoints(), JN = joints.map(j => j.getName()), ibm = skin.getInverseBindMatrices().getArray();
const J = n => joints[JN.indexOf(n)], JI = n => JN.indexOf(n);
const M4 = a => new T.Matrix4().fromArray(a), V = (x, y, z) => new T.Vector3(x, y, z);
const ci = JI('chest'), D = M4(J('chest').getWorldMatrix()).multiply(M4(Array.from(ibm.slice(ci * 16, ci * 16 + 16)))), Dinv = D.clone().invert();
const W = n => new T.Vector3().setFromMatrixPosition(M4(J(n).getWorldMatrix()));
const neckP = W('neck'), headP = W('head');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- the body, in world space at rest, with each vertex's main bone and its primitive's material ----
const heroNode = R.listNodes().find(n => n.getName() === 'Hero'), prims = heroNode.getMesh().listPrimitives();
const verts = [];   // { p, bone, mat }
for (const p of prims) {
  const P = p.getAttribute('POSITION'), Jt = p.getAttribute('JOINTS_0'), Wt = p.getAttribute('WEIGHTS_0'), mat = p.getMaterial().getName(), e = [], j = [], w = [];
  for (let i = 0; i < P.getCount(); i++) { P.getElement(i, e); Jt.getElement(i, j); Wt.getElement(i, w); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k;
    verts.push({ p: V(e[0], e[1], e[2]).applyMatrix4(D), bone: JN[j[b]], mat }); }
}
// the head: skin, scalp hair and the front locks, not the ponytail
const headV = verts.filter(v => (v.mat === 'head.skin' || v.mat === 'head.hair' || v.mat === 'head.strand' || v.mat === 'head.armor' || v.mat === 'head.mask') && v.bone === 'head').map(v => v.p);
const hb = new T.Box3().setFromPoints(headV), C = hb.getCenter(V()); C.y -= 0.01; C.z -= 0.012;
const eyeY = verts.filter(v => v.mat === 'head.iris').reduce((s, v) => s + v.p.y, 0) / verts.filter(v => v.mat === 'head.iris').length;

// the hands become gloves and the half-mask woven cloth (tools/repaint_hero.py repaints their textures to match)
for (const p of prims) { const m = p.getMaterial(), n = m.getName(); if (n === 'body.skin') m.setName('body.glove'); else if (n === 'head.armor') m.setName('head.mask'); }

// ---- 1. drop what the hood hides: the ponytail, and scalp and hair behind and above the ears ----
let dropped = 0;
for (const p of prims) {
  const mat = p.getMaterial().getName(); if (!/^head\.(hair|glow|skin)$/.test(mat)) continue;
  const P = p.getAttribute('POSITION'), Jt = p.getAttribute('JOINTS_0'), Wt = p.getAttribute('WEIGHTS_0'), I = p.getIndices(), ia = I.getArray(), keep = [];
  const hidden = i => { const e = [], j = [], w = []; P.getElement(i, e); Jt.getElement(i, j); Wt.getElement(i, w); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k;
    if (/^hair\dC$|^hair\d\.C$/.test(JN[j[b]])) return true;   // the ponytail
    const q = V(e[0], e[1], e[2]).applyMatrix4(D); return q.z < C.z - 0.035 && q.y > eyeY - 0.02 && mat !== 'head.glow'; };   // under the back of the hood
  const hid = new Map(); const H = i => (hid.has(i) ? hid.get(i) : (hid.set(i, hidden(i)), hid.get(i)));
  for (let t = 0; t < ia.length; t += 3) { if (H(ia[t]) && H(ia[t + 1]) && H(ia[t + 2])) { dropped++; continue; } keep.push(ia[t], ia[t + 1], ia[t + 2]); }
  I.setArray(new (ia.constructor)(keep));
}

const pos = [], uv = [], jnt = [], wts = [], idx = [];
const vert = (p, u, v, js, ws) => { const b = p.clone().applyMatrix4(Dinv); pos.push(b.x, b.y, b.z); uv.push(u, v); jnt.push(...js); wts.push(...ws); return pos.length / 3 - 1; };
const HI = JI('head'), NI = JI('neck'), CI = JI('chest'), UL = JI('upperarm.L'), UR = JI('upperarm.R');

// ---- 2. the hood ----
// how far the head reaches in each direction from C (within a 14 degree cone), for the shell to sit just outside it
const dirs = headV.map(p => p.clone().sub(C)), dl = dirs.map(d => d.length()), dn = dirs.map((d, i) => d.clone().divideScalar(dl[i] || 1));
const reachDir = d => { let r = 0.06; const c = Math.cos(14 * Math.PI / 180); for (let i = 0; i < dn.length; i++) if (dn[i].dot(d) > c && dl[i] > r) r = dl[i]; return r; };
// the scarf wrap's radius at the bottom edge, which the hood tucks into
const scarfR = th => { let r = 0.07; for (const v of verts) { const q = v.p; if (Math.abs(q.y - (neckP.y + 0.0)) > 0.025) continue; const dx = q.x - neckP.x, dz = q.z - neckP.z, a = Math.atan2(dx, dz);
  if (Math.abs(Math.atan2(Math.sin(a - th), Math.cos(a - th))) < 0.2) r = Math.max(r, Math.min(0.17, Math.hypot(dx, dz))); } return r; };
const ROWS = 15, SEG = 30, LAT0 = -0.62, LAT1 = 1.5;
const open = lat => lat < 0.12 ? 1.08 : 1.08 * (1 - smooth(0.12, 1.32, lat));   // half-width of the face opening (radians from the front)
const hoodStart = pos.length / 3, grid = [];
for (let r = 0; r <= ROWS; r++) {
  const v = r / ROWS, lat = LAT0 + (LAT1 - LAT0) * v, o = open(lat), row = [];
  for (let s = 0; s <= SEG; s++) {
    const u = s / SEG, phi = o + (Math.PI * 2 - 2 * o) * u;   // from one edge of the opening, round the back, to the other
    const d = V(Math.sin(phi) * Math.cos(lat), Math.sin(lat), Math.cos(phi) * Math.cos(lat));
    let rr = reachDir(d) + 0.034 + 0.024 * smooth(0.2, 1.2, lat) * (1 - 0.5 * Math.abs(Math.cos(phi)));   // full and loose over the crown and sides
    rr += 0.007 * Math.sin(phi * 9 + lat * 2) * (1 - smooth(0.6, 1.3, lat));   // soft cloth folds
    let p = C.clone().addScaledVector(d, rr);
    if (lat < 0) {   // below the ears the hood falls straight to the scarf and tucks inside its wrap
      const k = smooth(0, LAT0, lat), sr = scarfR(phi) - 0.004;
      const flat = V(neckP.x + Math.sin(phi) * sr, neckP.y + 0.03, neckP.z + Math.cos(phi) * sr);
      p.lerp(flat, k * k);
    }
    // the brim: the edge of the opening rolls forward and down over the brow into a peak, so it shades the hairline
    const edge = 1 - smooth(0, 0.14, Math.min(u, 1 - u));
    if (edge > 0) { const top = smooth(0.25, 1.3, lat); p.z += (0.02 + 0.035 * top) * edge; p.y -= 0.014 * top * edge; }
    // the assassin's peak: where the two edges meet over the forehead, the cloth comes to a point jutting forward
    const peak = smooth(1.15, 1.45, lat) * (1 - smooth(0, 0.3, Math.min(u, 1 - u)));   // only once the opening has closed, so no notch
    p.z += 0.05 * peak; p.y += 0.01 * peak;
    const wHead = smooth(-0.45, 0.1, lat);
    row.push(vert(p, u * 3, v * 1.6, [HI, NI, 0, 0], [wHead, 1 - wHead, 0, 0]));
  }
  grid.push(row);
}
for (let r = 0; r < ROWS; r++) for (let s = 0; s < SEG; s++) { const a = grid[r][s], b = grid[r + 1][s], c = grid[r][s + 1], d = grid[r + 1][s + 1]; idx.push(a, c, b, c, d, b); }
// close the peak: the two edges meet at the top
const hoodTris = idx.length / 3;

// ---- 3. the mantle: a short cape over the shoulders and back, open at the chest ----
// the scabbard on the back counts as body here, so the mantle hangs over it rather than being cut by it
const sayaNode = R.listNodes().find(n => n.getName() === 'saya'); if (sayaNode) for (const p of sayaNode.getMesh().listPrimitives()) {
  const P = p.getAttribute('POSITION'), e = []; for (let i = 0; i < P.getCount(); i++) { P.getElement(i, e); verts.push({ p: V(e[0], e[1], e[2]).applyMatrix4(D), bone: 'chest', mat: 'cc.saya' }); } }
const torso = verts.filter(v => /^(chest|spine|neck|upperarm\.[LR])$/.test(v.bone) && Math.abs(v.p.x) < 0.26 && v.mat !== 'armor.armor').map(v => v.p);
const NA = 48, yTop = neckP.y - 0.055, LEN_B = 0.28, LEN_F = 0.11, MR = 14, MS = 40;
const reachAt = (y, phi) => { let r = 0.1; for (const q of torso) { if (Math.abs(q.y - y) > 0.035) continue; const dx = q.x, dz = q.z - neckP.z, a = Math.atan2(dx, dz);
  if (Math.abs(Math.atan2(Math.sin(a - phi), Math.cos(a - phi))) < 0.16) r = Math.max(r, Math.hypot(dx, dz)); } return r; };
// it drapes from the left of the back, across the back and over the right shoulder to the right of the chest, the way
// an assassin's mantle hangs from one shoulder, and leaves the steel pauldron on the left shoulder clear
const PH0 = 2.55, PH1 = 2 * Math.PI - 0.5, mGrid = [], prevR = [];
for (let r = 0; r <= MR; r++) {
  const v = r / MR, row = [];
  for (let s = 0; s <= MS; s++) {
    const u = s / MS, phi = PH0 + (PH1 - PH0) * u, back = 0.5 - 0.5 * Math.cos(phi);   // 0 at the front, 1 at the back
    // a ragged, uneven hem, rounded off at both ends so neither edge hangs as a square flap
    const taper = 1 - 0.55 * smooth(0.82, 1, u) - 0.35 * (1 - smooth(0, 0.12, u));
    const len = (LEN_F + (LEN_B - LEN_F) * back) * (1 + 0.1 * Math.sin(phi * 5 + 1.3)) * taper, y = yTop - len * v;
    // from the neck outward and down over the shoulder; below the shoulder it falls back in toward the body (a little each
    // row), so the back reads as hanging cloth over the scabbard, not a board standing off it
    const reach = reachAt(y, phi) + 0.024; let rr = v === 0 ? Math.max(0.13, reach) : Math.max(reach, prevR[s] - 0.012); prevR[s] = rr;
    rr += (0.012 + 0.05 * v) * Math.sin(phi * 11 + 0.6 + 1.5 * v) * (0.55 + 0.45 * back) + 0.016 * v * Math.sin(phi * 4.3 + 2) + 0.008 * Math.sin(phi * 23 + 4 * v);   // sculpted folds, deeper and twisting toward the hem
    const p = V(neckP.x + Math.sin(phi) * rr, y, neckP.z + Math.cos(phi) * rr);
    // the shoulder edges ride partly with the upper arms, so a raised arm lifts the cloth instead of cutting through it
    const side = Math.sin(phi), wa = 0.45 * smooth(0.55, 0.95, Math.abs(side)) * smooth(0.0, 0.5, v);
    row.push(vert(p, u * 4, 1.6 + v * 1.2, [CI, side > 0 ? UL : UR, 0, 0], [1 - wa, wa, 0, 0]));
  }
  mGrid.push(row);
}
for (let r = 0; r < MR; r++) for (let s = 0; s < MS; s++) { const a = mGrid[r][s], b = mGrid[r + 1][s], c = mGrid[r][s + 1], d = mGrid[r + 1][s + 1]; idx.push(a, b, c, c, b, d); }

// ---- normals, in bind space ----
const N = new Float32Array(pos.length);
for (let i = 0; i < idx.length; i += 3) {
  const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map(k => V(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]));
  const n = b.clone().sub(a).cross(c.clone().sub(a)); for (const k of [idx[i], idx[i + 1], idx[i + 2]]) { N[k * 3] += n.x; N[k * 3 + 1] += n.y; N[k * 3 + 2] += n.z; }
}
for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }

const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
const tex = doc.createTexture('hood').setImage(readFileSync(texP)).setMimeType(/\.png$/.test(texP) ? 'image/png' : 'image/jpeg'), ntex = doc.createTexture('hood_n').setImage(readFileSync(nrmP)).setMimeType(/\.png$/.test(nrmP) ? 'image/png' : 'image/jpeg');
const mat = doc.createMaterial('cc.hood').setBaseColorTexture(tex).setNormalTexture(ntex).setRoughnessFactor(0.9).setMetallicFactor(0).setDoubleSided(true);
mat.setExtension('KHR_materials_sheen', doc.createExtension(KHRMaterialsSheen).createSheen().setSheenColorFactor([0.3, 0.31, 0.36]).setSheenRoughnessFactor(0.45));
const prim = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(idx)))
  .setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', N)).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)))
  .setAttribute('JOINTS_0', acc('VEC4', new Uint16Array(jnt))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(wts)));
const scene = R.listScenes()[0];
(heroNode.getParentNode() || scene).addChild(doc.createNode('hood').setMesh(doc.createMesh('hood').addPrimitive(prim)).setSkin(skin));
await io.write(outP, doc);
console.log('hood:', hoodTris, 'tris; mantle:', idx.length / 3 - hoodTris, 'tris; dropped', dropped, 'hidden tris; head centre', C.toArray().map(x => x.toFixed(3)).join(','), 'eyes at', eyeY.toFixed(3));
