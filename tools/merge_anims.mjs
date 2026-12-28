// Put retargeted animations (tools/blender/retarget_mixamo.py) into the hero's glb: every animation in the second file
// replaces the one of the same name in the first (or is added), its channels re-pointed at the hero's bones by name.
// Everything else in the hero's file (meshes, skin, materials) is left as it was.
// Usage: node tools/merge_anims.mjs hero_unpacked.glb anims.glb out.glb [name,name,...]   (then meshopt-compress the result)
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { prune } from '@gltf-transform/functions';
const [, , heroP, animP, outP, only] = process.argv; const keep = only ? new Set(only.split(',')) : null; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const hero = await io.read(heroP), anim = await io.read(animP), R = hero.getRoot(), buf = R.listBuffers()[0];
const nodes = new Map(R.listNodes().map(n => [n.getName(), n]));
const copyAcc = a => hero.createAccessor(a.getName()).setType(a.getType()).setArray(a.getArray().slice()).setBuffer(buf);
for (const A of anim.getRoot().listAnimations()) {
  if (keep && !keep.has(A.getName())) continue;
  for (const old of R.listAnimations().filter(x => x.getName() === A.getName())) { old.listSamplers().forEach(s => s.dispose()); old.listChannels().forEach(c => c.dispose()); old.dispose(); }   // accessors can be shared (key times), so unused ones are pruned at the end
  const out = hero.createAnimation(A.getName()); let n = 0;
  for (const ch of A.listChannels()) {
    const t = ch.getTargetNode(); const dst = t && nodes.get(t.getName()); if (!dst) continue;
    const s = ch.getSampler(), o = s.getOutput().getArray(), k = s.getOutput().getElementSize();
    let still = true; for (let i = k; i < o.length && still; i++) if (Math.abs(o[i] - o[i % k]) > 1e-4) still = false;
    if (still) continue;   // a bone that never moves in this clip (the cloth and hair chains: their springs move them) needs no keys
    const ns = hero.createAnimationSampler().setInput(copyAcc(s.getInput())).setOutput(copyAcc(s.getOutput())).setInterpolation(s.getInterpolation());
    out.addSampler(ns).addChannel(hero.createAnimationChannel().setTargetNode(dst).setTargetPath(ch.getTargetPath()).setSampler(ns)); n++;
  }
  console.log('anim', A.getName(), n, 'channels');
}
await hero.transform(prune({ propertyTypes: ['Accessor'], keepAttributes: true }));   // the game textures by UV, though the file's materials carry no textures
await io.write(outP, hero);
