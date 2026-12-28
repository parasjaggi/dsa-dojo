// Keeps the hero under the 20k-triangle budget once the katana, scabbard and scarf are added: thins the coat
// and leather (the densest parts, much of them under the scarf, mantle and arms) with meshoptimizer's simplifier, which keeps
// the skin weights and UV seams. Usage: node trim_hero.mjs in.glb out.glb [ratio=0.86]
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [src, out, r = '0.86'] = process.argv.slice(2), d = await io.read(src);
// the coat, and the boots, bracers and belts (body.leather), much of which the hood's mantle and the scarf now cover
const ERR = { 'body.cloth': 0.004, 'body.leather': 0.003 };
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const name = p.getMaterial()?.getName(); if (!(name in ERR)) continue;
  const before = p.getIndices().getCount() / 3;
  simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: +r, error: ERR[name], lockBorder: true });
  console.log(name, before, '->', p.getIndices().getCount() / 3);
}
await io.write(out, d);
