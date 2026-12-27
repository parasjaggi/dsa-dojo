// Drops every animation clip a creature doesn't use (the game plays idle, walk, attack, hit, death and talk),
// such as the extra "Armature|mixamo.com|Layer0" takes that come along with retargeted Mixamo clips.
// Usage: node tools/prune_anims.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [src, out] = process.argv.slice(2), d = await io.read(src), KEEP = new Set(['idle', 'walk', 'attack', 'hit', 'death', 'talk']);
for (const a of d.getRoot().listAnimations()) if (!KEEP.has(a.getName().split('.')[0])) { console.log('drop', a.getName()); a.dispose(); }
await d.transform(prune()); await io.write(out, d);
