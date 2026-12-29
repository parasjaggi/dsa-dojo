// Art polish on three CC-BY monsters (see CREDITS.md), edited inside their game glbs (meshopt compression kept):
//
//   assassin   Kazeryn read as a black cut-out at golden hour: its colour map sat at about 1% reflectance (half its
//              texels darker than charcoal), and its metal parts, with a near-black colour, mirrored almost nothing.
//              The colour map is lifted in linear light with a soft curve (darks up the most, highlights kept), its
//              hue and red trim kept, and metal texels get a floor of dark-steel reflectance so edges catch the sun.
//   swarm      the wasp's wings were opaque brown slabs. Each wing's colour map gets an alpha channel from its own
//              vein pattern (veins and the leading edge nearly opaque, the membrane clear and faintly smoky), the wing
//              materials blend, both sides, and creatures.js draws them without writing depth (no sorting fights).
//   colossus   see the colossus step below: texels of the colour atlas that the model's UVs smear across.
//
//   node tools/polish_monsters.mjs assassin in.glb out.glb
//   node tools/polish_monsters.mjs swarm    in.glb out.glb
//   node tools/polish_monsters.mjs colossus in.glb out.glb
// (needs @gltf-transform/core, @gltf-transform/extensions, meshoptimizer and sharp next to it in node_modules)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [, , cmd, inPath, outPath] = process.argv;
const doc = await io.read(inPath), root = doc.getRoot();
const toLin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const LIN = Float64Array.from({ length: 256 }, (_, i) => toLin(i));
const toSrgb = l => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.min(1, l) ** (1 / 2.4) - 0.055);
const raw = async (tex, ch = 3) => { const { data, info } = await sharp(tex.getImage()).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };

if (cmd === 'assassin') {
  const m = root.listMaterials()[0], base = m.getBaseColorTexture(), mr = m.getMetallicRoughnessTexture();
  const C = await raw(base), MR = mr ? await raw(mr) : null, out = Buffer.alloc(C.data.length);
  const SOFT = 0.5, METAL_FLOOR = 0.22;   // the lift's knee, and the reflectance a fully metal texel gets at least
  let sum0 = 0, sum1 = 0;
  for (let i = 0; i < C.w * C.h; i++) {
    const r = LIN[C.data[i * 3]], g = LIN[C.data[i * 3 + 1]], b = LIN[C.data[i * 3 + 2]], L = 0.2126 * r + 0.7152 * g + 0.0722 * b + 1e-5;
    let Lt = L * (1 + SOFT) / (L + SOFT);                                 // 0 -> 0, 1 -> 1, the darks lifted about three times
    const metal = MR ? MR.data[i * 3 + 2] / 255 : 0; Lt += metal * Math.max(0, METAL_FLOOR - Lt) * 0.6;   // dark steel, not black glass
    const k = Lt / L; out[i * 3] = toSrgb(r * k); out[i * 3 + 1] = toSrgb(g * k); out[i * 3 + 2] = toSrgb(b * k); sum0 += L; sum1 += Lt;
  }
  base.setImage(await sharp(out, { raw: { width: C.w, height: C.h, channels: 3 } }).jpeg({ quality: 88, mozjpeg: true }).toBuffer());
  console.log(`assassin colour map lifted: mean reflectance ${(sum0 / C.w / C.h).toFixed(3)} -> ${(sum1 / C.w / C.h).toFixed(3)}`);
}

if (cmd === 'swarm') {
  // the wing primitives are the ones skinned to the wing bones
  const skin = root.listSkins()[0], jn = skin.listJoints().map(j => j.getName());
  const wings = root.listMeshes().flatMap(m => m.listPrimitives()).filter(p => { const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0'), j = [], w = []; J.getElement(0, j); W.getElement(0, w); return /^wing/.test(jn[j[w.indexOf(Math.max(...w))]]); });
  const done = new Set();
  for (const p of wings) {
    const m = p.getMaterial(); if (done.has(m)) continue; done.add(m);
    const base = m.getBaseColorTexture(), C = await raw(base), n = C.w * C.h, L = Buffer.alloc(n);
    for (let i = 0; i < n; i++) L[i] = 0.3 * C.data[i * 3] + 0.59 * C.data[i * 3 + 1] + 0.11 * C.data[i * 3 + 2];
    const B = await sharp(L, { raw: { width: C.w, height: C.h, channels: 1 } }).blur(6).raw().toBuffer();   // the membrane's local tone
    const out = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
      const vein = Math.min(1, Math.max(0, (B[i] - L[i]) / Math.max(B[i], 13) * 3));   // darker than the membrane round it: a vein
      const k = 0.62 - 0.3 * vein;                                                   // a smoky amber membrane, near-black bronze veins
      out[i * 4] = C.data[i * 3] * k; out[i * 4 + 1] = C.data[i * 3 + 1] * k; out[i * 4 + 2] = C.data[i * 3 + 2] * k;
      out[i * 4 + 3] = 255 * (0.3 + 0.66 * vein);
    }
    const img = await sharp(out, { raw: { width: C.w, height: C.h, channels: 4 } }).resize(512, 512).png({ palette: true, quality: 90, effort: 10 }).toBuffer();
    base.setImage(img).setMimeType('image/png').setURI(base.getURI().replace(/\.jpe?g$/i, '.png'));
    const mr = m.getMetallicRoughnessTexture(); m.setMetallicRoughnessTexture(null); if (mr && !mr.listParents().some(x => x !== root)) mr.dispose();
    m.setAlphaMode('BLEND').setDoubleSided(true).setMetallicFactor(0).setRoughnessFactor(0.35);
    console.log('wing', m.getName(), 'now a 512 px PNG with vein alpha,', img.length, 'bytes');
  }
}

if (cmd === 'colossus') {
  // Where the decimation (cc_creature.py) collapsed a stretch of the Oathbreaker's back and cape onto a sliver of the
  // atlas, a whole hand-sized triangle reads one texel: a flat, featureless slab that mirrors the sky (the blue patch
  // on the cape). Those triangles (UV area under 20% of the model's usual texel density) are found, grouped into
  // patches, and given UVs of their own: each patch is laid flat and placed, at the model's usual density and in the
  // same orientation, over the atlas region of the nearest well-mapped surface, so it reads that surface's cloth and
  // armour detail. Their corners are split from their neighbours so the rest of the mesh keeps its UVs.
  const p = root.listMeshes()[0].listPrimitives()[0], P = p.getAttribute('POSITION'), UV = p.getAttribute('TEXCOORD_0'), IA = p.getIndices(), I = IA.getArray();
  const base = p.getMaterial().getBaseColorTexture(), S = 1024, nT = I.length / 3;
  const pos = i => P.getElement(i, []), uvOf = i => UV.getElement(i, []);
  const sub = (a, b) => a.map((x, i) => x - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const T = []; for (let t = 0; t < nT; t++) { const v = [0, 1, 2].map(k => pos(I[t * 3 + k])), u = [0, 1, 2].map(k => uvOf(I[t * 3 + k])); const n = cross(sub(v[1], v[0]), sub(v[2], v[0])), A = Math.hypot(...n) / 2;
    const Au = Math.abs((u[1][0] - u[0][0]) * (u[2][1] - u[0][1]) - (u[2][0] - u[0][0]) * (u[1][1] - u[0][1])) / 2; T.push({ v, u, A, Au, n, c: [0, 1, 2].map(i => (v[0][i] + v[1][i] + v[2][i]) / 3) }); }
  const qs = T.filter(x => x.A > 1e-9).map(x => x.Au / x.A).sort((a, b) => a - b), med = qs[qs.length >> 1], dens = Math.sqrt(med);
  const bad = T.map(x => x.A > 1e-9 && x.Au / x.A < 0.2 * med);
  // texels that well-mapped triangles cover, shrunk by 2 px so a patch never samples the atlas's dark gutter
  const mask = new Uint8Array(S * S);
  const raster = (u, fn) => { const X = u.map(a => a[0] * S), Y = u.map(a => a[1] * S); const x0 = Math.max(0, Math.floor(Math.min(...X))), x1 = Math.min(S - 1, Math.ceil(Math.max(...X))), y0 = Math.max(0, Math.floor(Math.min(...Y))), y1 = Math.min(S - 1, Math.ceil(Math.max(...Y)));
    const d = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (Math.abs(d) < 1e-9) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, a = ((X[1] - px) * (Y[2] - py) - (X[2] - px) * (Y[1] - py)) / d, b = ((X[2] - px) * (Y[0] - py) - (X[0] - px) * (Y[2] - py)) / d; if (a >= -1e-6 && b >= -1e-6 && a + b <= 1 + 1e-6) fn(x, y); } };
  T.forEach((x, t) => { if (!bad[t]) raster(x.u, (a, b) => { mask[b * S + a] = 1; }); });
  for (let pass = 0; pass < 2; pass++) { const m2 = mask.slice(); for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) if (mask[y * S + x] && !(mask[y * S + x - 1] && mask[y * S + x + 1] && mask[(y - 1) * S + x] && mask[(y + 1) * S + x])) m2[y * S + x] = 0; mask.set(m2); }
  // patches: bad triangles that share a corner position
  const key = v => v.map(x => Math.round(x * 2e4)).join(','), par = T.map((_, i) => i), f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }, owner = new Map();
  T.forEach((x, t) => { if (!bad[t]) return; for (const v of x.v) { const k = key(v); if (owner.has(k)) par[f(t)] = f(owner.get(k)); else owner.set(k, t); } });
  const patches = new Map(); T.forEach((_, t) => { if (bad[t]) { const r = f(t); if (!patches.has(r)) patches.set(r, []); patches.get(r).push(t); } });
  const good = T.map((x, t) => t).filter(t => !bad[t] && T[t].Au > 0);
  const newUV = new Map(); let placed = 0, failed = 0, OFFS = [];
  for (let y = -40; y <= 40; y += 8) for (let x = -40; x <= 40; x += 8) OFFS.push([x, y]); OFFS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const tris of patches.values()) {
    const c = [0, 1, 2].map(i => tris.reduce((s, t) => s + T[t].c[i] * T[t].A, 0) / tris.reduce((s, t) => s + T[t].A, 0));
    let nrm = [0, 0, 0]; for (const t of tris) nrm = nrm.map((x, i) => x + T[t].n[i]); const nl = Math.hypot(...nrm); nrm = nrm.map(x => x / nl);
    const donors = good.map(t => [t, Math.hypot(...sub(T[t].c, c)) * (1.6 - 0.6 * Math.abs(dot(T[t].n, nrm) / (Math.hypot(...T[t].n) || 1)))]).sort((a, b) => a[1] - b[1]).slice(0, 150);
    let done = false;
    for (const [t] of donors) {
      // the donor's own 3D -> UV map, applied to the patch flattened onto the donor's plane
      const D = T[t], e1 = sub(D.v[1], D.v[0]), e2 = sub(D.v[2], D.v[0]), dn = cross(e1, e2), dl = Math.hypot(...dn), n = dn.map(x => x / dl);
      const ax = e1.map(x => x / Math.hypot(...e1)), ay = cross(n, ax);
      const q = v => { const r = sub(v, D.v[0]); return [dot(r, ax), dot(r, ay)]; }, Q = [[0, 0], q(D.v[1]), q(D.v[2])];
      const det = Q[1][0] * Q[2][1] - Q[2][0] * Q[1][1], du1 = sub(D.u[1], D.u[0]), du2 = sub(D.u[2], D.u[0]);
      // affine: uv = u0 + M * (x, y); M from the two edges
      const M = [[(du1[0] * Q[2][1] - du2[0] * Q[1][1]) / det, (du2[0] * Q[1][0] - du1[0] * Q[2][0]) / det], [(du1[1] * Q[2][1] - du2[1] * Q[1][1]) / det, (du2[1] * Q[1][0] - du1[1] * Q[2][0]) / det]];
      const dc = q(D.c), map = v => { const r = sub(v, c), w = [dot(r, ax) + dc[0], dot(r, ay) + dc[1]]; return [D.u[0][0] + M[0][0] * w[0] + M[0][1] * w[1], D.u[0][1] + M[1][0] * w[0] + M[1][1] * w[1]]; };
      // the donor's texel density should be near the model's usual one, or the patch would read blurred or crowded
      if (D.Au / D.A < 0.4 * med || D.Au / D.A > 3 * med) continue;
      const uv0 = tris.map(tt => T[tt].v.map(map));
      // centred on the donor first, then slid a little over its island (nearest first) until every texel is inside it
      for (const [ox, oy] of OFFS) {
        const uvs = uv0.map(u => u.map(a => [a[0] + ox / S, a[1] + oy / S])); let ok = true;
        for (const u of uvs) { if (u.some(a => a[0] < 0 || a[0] > 1 || a[1] < 0 || a[1] > 1)) { ok = false; break; } raster(u, (a, b) => { if (!mask[b * S + a]) ok = false; }); if (!ok) break; }
        if (ok) { tris.forEach((tt, k) => newUV.set(tt, uvs[k])); done = true; break; }
      }
      if (done) { placed++; break; }
    }
    if (!done) failed++;
  }
  // split the patch corners off and write their UVs
  const attrs = p.listSemantics().map(s => [s, p.getAttribute(s)]), n0 = P.getCount(); let next = n0; const add = [];
  for (const [t, uvs] of newUV) for (let k = 0; k < 3; k++) { add.push([I[t * 3 + k], uvs[k]]); I[t * 3 + k] = next++; }
  for (const [s, A] of attrs) { const es = A.getElementSize(), old = A.getArray(), arr = new old.constructor((n0 + add.length) * es); arr.set(old); A.setArray(arr); const e = [];
    add.forEach(([src, uv], j) => { A.getElement(src, e); A.setElement(n0 + j, s === 'TEXCOORD_0' ? uv : e); }); }
  const big = next > 65535 && I instanceof Uint16Array; IA.setArray(big ? Uint32Array.from(I) : I);
  console.log(`colossus: median texel density ${dens.toFixed(3)} uv per unit; ${bad.filter(Boolean).length} smeared triangles in ${patches.size} patches; ${placed} patches re-mapped, ${failed} left; ${add.length} corners split`);
}

await io.write(outPath, doc);
