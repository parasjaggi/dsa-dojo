// The world kit's tree trunks were modelled far denser than a scattered prop needs (5,000 to 7,000 triangles a trunk,
// times a few hundred trees). This simplifies each tree's bark to a fraction of that, keeping its silhouette, UV seams
// and normals within a small error. Usage: node lod_trees.mjs world-kit.glb out.glb [ratio]
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { simplifyPrimitive, weld } from '@gltf-transform/functions';
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [inp, out, r] = process.argv.slice(2), ratio = +(r || 0.16); const d = await io.read(inp);
await d.transform(weld());
for (const n of d.getRoot().listNodes()) { const m = n.getMesh(); if (!m || !/^tree_.*_bark$/.test(n.getName())) continue;
  for (const p of m.listPrimitives()) { const a = p.getIndices().getCount() / 3; simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false }); console.log(n.getName(), a, '->', p.getIndices().getCount() / 3); } }
for (const e of d.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
await io.write(out, d);
