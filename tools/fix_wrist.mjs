// Closes the gap between the hero's sleeve cuff (bracer) and glove: the glove's base is drawn back inside the cuff and
// both edges share the forearm and hand bones, so a bent wrist or a swinging arm never shows daylight through the joint.
// Usage: node fix_wrist.mjs in.glb out.glb   (needs THREE=path/to/three.module.js)
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder } from 'meshoptimizer';
const T = await import(process.env.THREE);
await MeshoptDecoder.ready; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]); const skin = d.getRoot().listSkins()[0]; const J = skin.listJoints(); const ibm = skin.getInverseBindMatrices().getArray();
const jw = {}, ji = {}; J.forEach((j, i) => { const m = new T.Matrix4().fromArray(ibm.slice(i * 16, i * 16 + 16)).invert(); jw[j.getName()] = new T.Vector3().setFromMatrixPosition(m); ji[j.getName()] = i; });
let moved = 0, shared = 0;
for (const sd of ['L', 'R']) {
  const E = jw['forearm.' + sd], Wr = jw['hand.' + sd], ax = Wr.clone().sub(E); const L = ax.length(); ax.normalize(); const fa = ji['forearm.' + sd], ha = ji['hand.' + sd];
  for (const n of d.getRoot().listNodes()) { const me = n.getMesh(); if (!me || !n.getSkin()) continue;
    for (const p of me.listPrimitives()) { const mat = p.getMaterial()?.getName() || ''; const glove = /glove/.test(mat), cuff = /leather|armor|cloth/.test(mat); if (!glove && !cuff) continue;
      const P = p.getAttribute('POSITION'), JN = p.getAttribute('JOINTS_0'), WT = p.getAttribute('WEIGHTS_0'); const v = [0, 0, 0], jj = [0, 0, 0, 0], ww = [0, 0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); JN.getElement(i, jj); WT.getElement(i, ww);
        const rel = new T.Vector3(...v).sub(E), t = rel.dot(ax), radial = rel.clone().sub(ax.clone().multiplyScalar(t)), r = radial.length();
        if (r > 0.075 || Math.abs(t - L) > 0.05) continue;
        if (!jj.some((j, q) => ww[q] > 0.2 && (j === fa || j === ha))) continue;
        let wh;
        if (glove && t < L + 0.035) {   // the glove's base: drawn back 3 cm into the cuff and a little wider, so it tucks under it
          const k = 1 - Math.max(0, t - L) / 0.035; const nv = new T.Vector3(...v).add(ax.clone().multiplyScalar(-0.03 * k)).add(radial.clone().multiplyScalar(0.12 * k));
          P.setElement(i, nv.toArray()); moved++; wh = 0.55 + 0.45 * (1 - k);
        } else if (cuff && t > L - 0.04 && t <= L + 0.01) wh = 0.35 * (1 - (L - t) / 0.04);   // the cuff's edge follows the hand a little
        else continue;
        const W = new Map(); jj.forEach((j, q) => { if (ww[q] > 0 && j !== fa && j !== ha) W.set(j, ww[q]); }); let rest = [...W.values()].reduce((a, b) => a + b, 0); const arm = 1 - rest;
        W.set(ha, arm * wh); W.set(fa, arm * (1 - wh)); const e = [...W.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); const s = e.reduce((a, b) => a + b[1], 0);
        JN.setElement(i, [0, 1, 2, 3].map(q => e[q] ? e[q][0] : 0)); WT.setElement(i, [0, 1, 2, 3].map(q => e[q] ? e[q][1] / s : 0)); shared++; } } } }
console.log('wrist: glove base moved', moved, 'weights shared', shared);
for (const e of d.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();   // the caller compresses again
await io.write(process.argv[3], d);
