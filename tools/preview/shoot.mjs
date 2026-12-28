// Screenshots of tools/preview/monsters.html (the game's own creature materials in its golden-hour light), for
// before/after previews of monster art changes. Serves a site folder on a free local port, opens each query in
// headless Chromium (software WebGL is fine for stills) and saves one PNG per job.
//   node tools/preview/shoot.mjs siteRoot port outDir 'name|query|width|height' ...
//   e.g. node tools/preview/shoot.mjs . 47901 /tmp/shots 'assassin|k=assassin&h=2.0&cz=3.6&cy=1.05&ch=1.3&az=2.1&ry=2.1|560|640'
// query: k kinds, h heights, a clip (idle, walk, attack, hit, death), t seconds into it, yaw / ry turns, az camera
// azimuth round the creature, cz distance, ch camera height, cy look-at height (see monsters.html)
// (needs puppeteer-core and @sparticuz/chromium in a node_modules above it; QA_REQUIRE_FROM=/path/package.json to resolve them elsewhere)
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const req = createRequire(process.env.QA_REQUIRE_FROM || import.meta.url);
const puppeteer = (await import(req.resolve('puppeteer-core'))).default; const sc = (await import(req.resolve('@sparticuz/chromium'))).default;
const [root, port, out, ...jobs] = process.argv.slice(2);
const busy = await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false); if (busy) { console.error('port', port, 'already in use: pick another'); process.exit(3); }
const srv = spawn('python3', ['-m', 'http.server', port, '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' }); let dead = false; srv.on('exit', () => { dead = true; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/tools/preview/monsters.html`)).ok) break; } catch {} await sleep(200); }
if (dead) { console.error('server died'); process.exit(3); }
const args = [...sc.args.filter(a => !a.startsWith('--use-gl') && !a.startsWith('--use-angle')), '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const b = await puppeteer.launch({ headless: true, args, executablePath: await sc.executablePath(), protocolTimeout: 600000 });
try {
  for (const j of jobs) {
    const [name, q, w = 720, h = 720] = j.split('|');
    const p = await b.newPage(); await p.setViewport({ width: +w, height: +h });
    p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => { if (m.type() === 'error') console.log('CERR', m.text().slice(0, 200)); });
    await p.goto(`http://127.0.0.1:${port}/tools/preview/monsters.html?${q}`, { timeout: 300000 });
    await p.waitForFunction('window.__done', { timeout: 300000, polling: 500 });
    await p.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); await p.close();
  }
} finally { await b.close(); srv.kill(); }
