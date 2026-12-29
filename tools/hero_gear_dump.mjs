// Polish PR 2: dumps the hero's primitives in rest-pose world space (metres), for tools/bake_hero_gear.py.
// Per primitive: material, world positions and normals, both UV sets, the four joint indices and weights, the indices.
// Also the rest transform D (vertex space -> world at rest) and every joint's rest position and rotation.
// Usage: node tools/hero_gear_dump.mjs hero.glb out.json
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptDecoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]), R = d.getRoot();
const mul = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return o; };
// each skinned node has its own skin (its own quantization folded into the inverse bind matrices): D is per node
const restOf = skin => { const J = skin.listJoints(), ibm = skin.getInverseBindMatrices(), ci = J.findIndex(j => j.getName() === 'chest');
  return mul(J[ci].getWorldMatrix(), ibm.getElement(ci, new Array(16))); };
const joints = R.listSkins()[0].listJoints();
const out = { joints: joints.map(j => { const m = j.getWorldMatrix(); return { name: j.getName(), pos: [m[12], m[13], m[14]], m }; }), prims: [] };
for (const n of R.listNodes()) { const m = n.getMesh(); if (!m) continue;
  const D = n.getSkin() ? restOf(n.getSkin()) : n.getWorldMatrix(), JN = n.getSkin() ? n.getSkin().listJoints().map(j => j.getName()) : [];
  const tp = p => [D[0] * p[0] + D[4] * p[1] + D[8] * p[2] + D[12], D[1] * p[0] + D[5] * p[1] + D[9] * p[2] + D[13], D[2] * p[0] + D[6] * p[1] + D[10] * p[2] + D[14]];
  const tv = p => { const v = [D[0] * p[0] + D[4] * p[1] + D[8] * p[2], D[1] * p[0] + D[5] * p[1] + D[9] * p[2], D[2] * p[0] + D[6] * p[1] + D[10] * p[2]]; const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  m.listPrimitives().forEach((p, pi) => {
    const get = (s, f) => { const a = p.getAttribute(s); if (!a) return null; const r = [], e = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); r.push(f ? f(e) : e.slice()); } return r; };
    out.prims.push({ node: n.getName(), index: pi, mat: p.getMaterial()?.getName(), D, jointNames: JN, pos: get('POSITION', tp), nrm: get('NORMAL', tv), tan: get('TANGENT', e => [...tv(e), e[3]]), uv: get('TEXCOORD_0'), uv1: get('TEXCOORD_1'), j: get('JOINTS_0'), w: get('WEIGHTS_0'), idx: Array.from(p.getIndices().getArray()) });
  }); }
writeFileSync(process.argv[3], JSON.stringify(out));
console.log(out.prims.map(o => o.mat + ':' + o.pos.length).join(' '));
