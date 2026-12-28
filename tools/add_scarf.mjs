// Realism PR B: a wrapped linen scarf for the hero, made here from the body's own shape and added to his glb.
//
// A thick folded wrap sits around the neck just outside the coat collar and the mask, and one long tail hangs from
// the front-left of the wrap down the chest. The tail rides four new bones, scarf1L..scarf4L, under the chest bone;
// the game's spring system already swings any chain named scarf<n>L, so the tail sways with the body and settles
// under gravity. The wrap is skinned to the neck and chest. Its material starts with 'cc.' so the game keeps it.
// Usage: node tools/add_scarf.mjs hero.glb scarf_basecolor.png out.glb
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS, KHRMaterialsSheen } from '@gltf-transform/extensions';
import { readFileSync } from 'node:fs';
const T = await import(process.env.THREE || 'three');
const [, , heroP, texP, outP] = process.argv; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(heroP), R = doc.getRoot(), buf = R.listBuffers()[0], skin = R.listSkins()[0];
const joints = skin.listJoints(), JN = joints.map(j => j.getName()), ibmA = skin.getInverseBindMatrices(), ibm = ibmA.getArray();
const J = n => joints[JN.indexOf(n)], JI = n => JN.indexOf(n);
const M4 = a => new T.Matrix4().fromArray(a), V = (x, y, z) => new T.Vector3(x, y, z);

// bind space -> world at rest: D = jointWorld * IBM (the same for every joint; it carries any leftover quantisation)
const ci = JI('chest'), D = M4(J('chest').getWorldMatrix()).multiply(M4(Array.from(ibm.slice(ci * 16, ci * 16 + 16)))), Dinv = D.clone().invert();
const W = n => new T.Vector3().setFromMatrixPosition(M4(J(n).getWorldMatrix()));
const neckP = W('neck'), chestP = W('chest'), headP = W('head');

// every body vertex in world space, for fitting
const body = [];
for (const n of R.listNodes()) if (n.getMesh() && n.getSkin() && n.getName() === 'Hero') for (const p of n.getMesh().listPrimitives()) {
  const P = p.getAttribute('POSITION'), e = [];
  for (let i = 0; i < P.getCount(); i++) { P.getElement(i, e); body.push(V(e[0], e[1], e[2]).applyMatrix4(D)); }
}
// the wrap's band, and how far out the body reaches at each angle around the neck within it
const yLo = neckP.y - 0.075, yHi = neckP.y + 0.015, NA = 36, reach = new Array(NA).fill(0.06);
for (const p of body) {
  if (p.y < yLo - 0.01 || p.y > yHi + 0.01) continue;
  const dx = p.x - neckP.x, dz = p.z - neckP.z, r = Math.hypot(dx, dz); if (r > 0.2) continue;
  const a = Math.floor(((Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * NA) % NA; reach[a] = Math.max(reach[a], r);
}
const sm = reach.map((_, i) => Math.max(reach[i], (reach[(i + NA - 1) % NA] + reach[(i + 1) % NA]) / 2));
const rAt = th => { const f = ((th / (Math.PI * 2)) % 1 + 1) % 1 * NA, i = Math.floor(f) % NA, k = f - Math.floor(f); return sm[i] * (1 - k) + sm[(i + 1) % NA] * k; };
// how far forward the chest reaches at a given x and height, for the tail to lie on
const frontAt = (x, y) => { let z = -1; for (const p of body) if (Math.abs(p.x - x) < 0.045 && Math.abs(p.y - y) < 0.03 && p.z > z) z = p.z; return z; };

const pos = [], nrm = [], uv = [], jnt = [], wts = [], idx = [];
const newJ = ['scarf1L', 'scarf2L', 'scarf3L', 'scarf4L'], base = joints.length, NI = JI('neck'), CI = JI('chest');
const vert = (p, u, v, js, ws) => { const b = p.clone().applyMatrix4(Dinv); pos.push(b.x, b.y, b.z); uv.push(u, v); jnt.push(...js); wts.push(...ws); return pos.length / 3 - 1; };

// ---- the wrap: a thick folded band, a little loose at the front where it gathers ----
const SEG = 36, RING = 8, wrapStart = 0;
for (let r = 0; r < RING; r++) {
  const v = r / (RING - 1), y = yLo + (yHi - yLo) * v;
  for (let s = 0; s <= SEG; s++) {
    const th = s / SEG * Math.PI * 2, fold = 0.016 * Math.sin(Math.PI * v) + 0.007 * Math.sin(3 * Math.PI * v + th * 2) + 0.004 * Math.sin(th * 7 + v * 5);
    const front = Math.max(0, Math.cos(th)) ** 2 * 0.012, rr = Math.min(rAt(th), 0.118 + 0.03 * (1 - v)) + 0.016 + fold + front;   // hug the neck; don't spread onto the shoulders
    const p = V(neckP.x + Math.sin(th) * rr, y - front * 0.8, neckP.z + Math.cos(th) * rr);
    const wn = Math.min(1, Math.max(0, v * 0.9 + 0.1));
    vert(p, s / SEG * 4, v * 0.5, [NI, CI, 0, 0], [wn, 1 - wn, 0, 0]);
  }
}
for (let r = 0; r < RING - 1; r++) for (let s = 0; s < SEG; s++) { const a = wrapStart + r * (SEG + 1) + s, b = a + SEG + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
// close the wrap's top and bottom edges with a rolled lip, so it reads as thick cloth and not a tube
for (const [r0, dir] of [[0, -1], [RING - 1, 1]]) {
  const row = wrapStart + r0 * (SEG + 1), lip = pos.length / 3;
  for (let s = 0; s <= SEG; s++) {
    const i = row + s, p = V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(D), th = s / SEG * Math.PI * 2;
    const rl = Math.min(rAt(th), 0.118 + 0.03 * (r0 ? 0 : 1)) + 0.004, q = V(neckP.x + Math.sin(th) * rl, p.y + dir * 0.004, neckP.z + Math.cos(th) * rl);
    vert(q, s / SEG * 4, r0 ? 0.5 : 0, [jnt[i * 4], jnt[i * 4 + 1], 0, 0], [wts[i * 4], wts[i * 4 + 1], 0, 0]);
  }
  for (let s = 0; s < SEG; s++) { const a = row + s, b = lip + s; if (dir > 0) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, a + 1, b + 1, b); }
}

// ---- the tail: from the front-left of the wrap down the chest, tapering, with a frayed end ----
const th0 = 0.55, r0t = Math.min(rAt(th0), 0.148) + 0.02, top = V(neckP.x + Math.sin(th0) * r0t, yLo + 0.01, neckP.z + Math.cos(th0) * r0t);
const LEN = 0.56, ROWS = 10, COLS = 4, cx = top.x + 0.02, spine = [];
for (let r = 0; r <= ROWS; r++) {
  const u = r / ROWS, y = top.y - LEN * u, x = cx + 0.025 * u;
  const z = u < 0.05 ? top.z : Math.max(frontAt(x, y) + 0.034, spine.length ? spine[spine.length - 1].z - 0.08 : top.z);
  spine.push(V(x, y, z));
}
// the bones along the tail: each one's +Y points down the cloth to the next
const BP = [0, 0.27, 0.54, 0.8].map(f => spine[Math.round(f * ROWS)].clone()), tailEnd = spine[ROWS].clone();
const chestW = M4(J('chest').getWorldMatrix()), Y = V(0, 1, 0);
let parentW = chestW.clone();
const boneNodes = BP.map((p, i) => {
  const next = BP[i + 1] || tailEnd, dir = next.clone().sub(p).normalize(), qW = new T.Quaternion().setFromUnitVectors(Y, dir);
  const worldM = new T.Matrix4().compose(p, qW, V(1, 1, 1)), local = parentW.clone().invert().multiply(worldM);
  const lp = V(), lq = new T.Quaternion(), ls = V(); local.decompose(lp, lq, ls);
  const n = doc.createNode(newJ[i]).setTranslation([lp.x, lp.y, lp.z]).setRotation([lq.x, lq.y, lq.z, lq.w]).setScale([ls.x, ls.y, ls.z]);
  if (!i) J('chest').addChild(n); parentW = worldM; return { n, worldM };
});
for (let i = 1; i < boneNodes.length; i++) boneNodes[i - 1].n.addChild(boneNodes[i].n);
// skin weights along the tail: between the two nearest bones; the top blends into the chest so the knot stays put
const bw = u => { const f = u * ROWS, b = [0, 0.27, 0.54, 0.8].map(x => x * ROWS); let k = 0; while (k < 3 && f >= b[k + 1]) k++;
  if (k === 3) return [[base + 3, 0, 0, 0], [1, 0, 0, 0]];
  const t = (f - b[k]) / (b[k + 1] - b[k]); return k === 0 && t < 0.4 ? [[CI, base, base + 1, 0], [0.4 - t, 0.6, t, 0]] : [[base + k, base + k + 1, 0, 0], [1 - t, t, 0, 0]]; };
const tailStart = pos.length / 3;
for (let side = 0; side < 2; side++) for (let r = 0; r <= ROWS; r++) {
  const u = r / ROWS, w = 0.105 - 0.03 * u, p = spine[r], fray = r === ROWS;
  for (let c = 0; c <= COLS; c++) {
    const k = c / COLS - 0.5, twist = 0.25 * u;
    const q = V(p.x + k * w * Math.cos(twist), p.y - (fray ? 0.012 * Math.sin(c * 2.7) + 0.012 : 0) - k * 0.015, p.z + k * w * Math.sin(twist) + (side ? -0.006 : 0.006) + 0.01 * Math.sin(Math.PI * (k + 0.5)) * (side ? 0 : 1));
    const [js, ws] = bw(u); const s = ws.reduce((a, b) => a + b, 0); vert(q, 0.5 + k, 0.5 + u * 2.2, js, ws.map(x => x / s));
  }
}
const RW = COLS + 1, half = (ROWS + 1) * RW;
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const a = tailStart + r * RW + c, b = a + RW; idx.push(a, a + 1, b, a + 1, b + 1, b);
  const a2 = a + half, b2 = b + half; idx.push(a2, b2, a2 + 1, a2 + 1, b2, b2 + 1);
}
for (let r = 0; r < ROWS; r++) for (const c of [0, COLS]) {   // close the two long edges
  const a = tailStart + r * RW + c, b = a + RW, a2 = a + half, b2 = b + half; if (c) idx.push(a, b, a2, b, b2, a2); else idx.push(a, a2, b, b, a2, b2);
}

// normals, in bind space
const N = new Float32Array(pos.length);
for (let i = 0; i < idx.length; i += 3) {
  const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map(k => V(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]));
  const n = b.clone().sub(a).cross(c.clone().sub(a)); for (const k of [idx[i], idx[i + 1], idx[i + 2]]) { N[k * 3] += n.x; N[k * 3 + 1] += n.y; N[k * 3 + 2] += n.z; }
}
for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }

// joints into the skin, with inverse bind matrices that keep the bind space as it is (IBM = jointWorld^-1 * D)
const newIbm = new Float32Array(ibm.length + 64); newIbm.set(ibm);
boneNodes.forEach(({ n, worldM }, i) => { skin.addJoint(n); newIbm.set(worldM.clone().invert().multiply(D).toArray(), ibm.length + i * 16); });
ibmA.setArray(newIbm);

const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
const img = readFileSync(texP), tex = doc.createTexture('scarf').setImage(img).setMimeType('image/png');
const mat = doc.createMaterial('cc.scarf').setBaseColorTexture(tex).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.88).setMetallicFactor(0).setDoubleSided(true);
// a soft cloth sheen at grazing angles, so the oxblood dye still reads in shadow instead of crushing to black
mat.setExtension('KHR_materials_sheen', doc.createExtension(KHRMaterialsSheen).createSheen().setSheenColorFactor([0.32, 0.12, 0.11]).setSheenRoughnessFactor(0.6));
const prim = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(idx)))
  .setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', N)).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)))
  .setAttribute('JOINTS_0', acc('VEC4', new Uint16Array(jnt))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(wts)));
const scene = R.listScenes()[0], heroNode = R.listNodes().find(n => n.getName() === 'Hero');
const sn = doc.createNode('scarf').setMesh(doc.createMesh('scarf').addPrimitive(prim)).setSkin(skin);
(heroNode.getParentNode() || scene).addChild(sn);
await io.write(outP, doc);
console.log('scarf: wrap', RING * (SEG + 1), 'tail', 2 * half, 'verts,', idx.length / 3, 'tris; neck reach', Math.min(...sm).toFixed(3), '-', Math.max(...sm).toFixed(3), '; tail', BP.map(p => p.toArray().map(x => x.toFixed(2)).join(',')).join(' | '));
