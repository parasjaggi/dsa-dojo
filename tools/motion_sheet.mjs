// Contact sheet of frames rendered by tools/blender/render_motion.py: one row per version, frames left to right.
//   node tools/motion_sheet.mjs renderDir out.png title az 'clip:i,j,k;clip2:...' label1=prefixName1 label2=prefixName2 ...
// (needs sharp next to it in node_modules)
import sharp from 'sharp';
import { existsSync } from 'node:fs';
const [, , dir, out, title, az, spec, ...vers] = process.argv;
const V = vers.map(s => s.split('=')), cells = spec.split(';').flatMap(s => { const [c, l] = s.split(':'); return l.split(',').map(i => [c, i]); });
const first = `${dir}/${V[0][1]}__${cells[0][0]}_${cells[0][1]}__${az}.png`, m = await sharp(first).metadata();
const W = m.width, H = m.height, LW = 130, TH = 44, CH = 22;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const comp = [];
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
comp.push({ input: svg(LW + W * cells.length, TH, `<text x="10" y="30" font-family="sans-serif" font-size="24" font-weight="bold" fill="#fff">${esc(title)}</text>`), left: 0, top: 0 });
cells.forEach(([c, i], k) => comp.push({ input: svg(W, CH, `<text x="6" y="16" font-family="sans-serif" font-size="15" fill="#ddd">${esc(c)} ${+i + 1}</text>`), left: LW + k * W, top: TH }));
for (let r = 0; r < V.length; r++) {
  comp.push({ input: svg(LW, H, `<text x="10" y="${H / 2}" font-family="sans-serif" font-size="20" font-weight="bold" fill="#fff">${esc(V[r][0])}</text>`), left: 0, top: TH + CH + r * H });
  cells.forEach(([c, i], k) => { const f = `${dir}/${V[r][1]}__${c}_${i}__${az}.png`; if (existsSync(f)) comp.push({ input: f, left: LW + k * W, top: TH + CH + r * H }); });
}
await sharp({ create: { width: LW + W * cells.length, height: TH + CH + H * V.length, channels: 3, background: '#1b1d22' } }).composite(comp).png().toFile(out);
console.log('sheet', out);
