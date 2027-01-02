// sentinel_simplify.mjs in.gltf out.glb [ratio] [error] [lock] : welds the scan's pieces and simplifies it with meshoptimizer, keeping UV seams,
// so its own textures stay whole
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, join, flatten, dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const [, , inp, out, ratio = '0.08'] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const count = () => doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() / 3 : 0), 0);
console.log('triangles in', count());
await doc.transform(flatten(), join({ keepNamed: false }), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: +ratio, error: +(process.argv[5] || 0.004), lockBorder: process.argv[6] === 'lock' }), dedup(), prune());
console.log('triangles out', count());
await io.write(out, doc);
