// Keeps the hero under the 20k-triangle budget once the katana, scabbard and scarf are added: thins the coat
// (body.cloth, the densest part, much of it under the scarf and arms) with meshoptimizer's simplifier, which keeps
// the skin weights and UV seams. Usage: node trim_hero.mjs in.glb out.glb [ratio=0.86]
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [src, out, r = '0.86'] = process.argv.slice(2), d = await io.read(src);
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  if (p.getMaterial()?.getName() !== 'body.cloth') continue;
  const before = p.getIndices().getCount() / 3;
  simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: +r, error: 0.002, lockBorder: true });
  console.log('body.cloth', before, '->', p.getIndices().getCount() / 3);
}
await io.write(out, d);
