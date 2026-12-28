// dump every hero primitive: material, bind-space positions (world at rest), UVs, the bone with most weight, indices
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptDecoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]), R = d.getRoot(), skin = R.listSkins()[0], JN = skin.listJoints().map(j => j.getName());
const out = [];
for (const n of R.listNodes()) { const m = n.getMesh(); if (!m) continue;
  for (const p of m.listPrimitives()) { const P = p.getAttribute('POSITION'), U = p.getAttribute('TEXCOORD_0'), J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'), I = p.getIndices();
    const pos = [], uv = [], bone = [], e = [], f = [];
    for (let i = 0; i < P.getCount(); i++) { P.getElement(i, e); pos.push(e.slice(0, 3)); if (U) { U.getElement(i, f); uv.push([...f]); } if (J) { J.getElement(i, e); const w = []; W.getElement(i, w); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k; bone.push(JN[e[b]]); } }
    out.push({ node: n.getName(), mat: p.getMaterial()?.getName(), pos, uv, bone, idx: I ? Array.from(I.getArray()) : [] }); } }
writeFileSync(process.argv[3], JSON.stringify(out)); console.log(out.map(o => o.node + ':' + o.mat + ':' + o.pos.length).join(' '));
