// Combat effects from flipbooks simulated and rendered in Blender (tools/blender/fx_flipbooks.py): fire bursts for hits
// and Ki blast impacts, flame tongues for the Awakening aura and slash wisps, smoke puffs for dust. Each flipbook is
// a 4x4 atlas of 16 frames; a puff plays through it while it rises, grows and cools from white-hot to its own colour.
import * as THREE from 'three';
import { curl } from './impact.js';
const BASE = new URL('./tex/', import.meta.url).href;
export function makeVFX(scene, max = 64) {
  const L = new THREE.TextureLoader(), tex = {};
  // every sprite gets a flipbook as soon as the first one loads, so all of them share one shader from the start (a
  // sprite that switched from no picture to a picture had its shader rebuilt mid-fight); ready says when all three are in
  const ready = Promise.all(['fire', 'flame', 'smoke'].map(k => L.loadAsync(BASE + 'fx_' + k + '.png').then(t => { t.colorSpace = THREE.SRGBColorSpace; tex[k] = t;
    for (const p of pool) if (p.kind === k || !p.m.map) { p.m.map = t.clone(); p.m.map.repeat.set(0.25, 0.25); p.kind = k; p.m.needsUpdate = true; } }).catch(() => {})));
  const pool = [];
  for (let i = 0; i < max; i++) {
    const m = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: true });
    const s = new THREE.Sprite(m); s.visible = false; s.userData.noAO = true; s.renderOrder = 5; scene.add(s);
    pool.push({ s, m, kind: null, life: 0, t: 0, size: 1, vel: new THREE.Vector3(), col: new THREE.Color(), rot: 0 });
  }
  let k = 0; const hot = new THREE.Color(1, 0.95, 0.82), cool = new THREE.Color();
  function spawn(kind, pos, size = 1, color = 0xff8030, life = 0.6, rise = 0) {
    if (!tex[kind]) return null;   // not loaded yet: skip rather than draw a blank square
    const p = pool[k++ % pool.length];
    if (p.kind !== kind) { p.kind = kind; const t = tex[kind]; p.m.map = t ? t.clone() : null; if (p.m.map) p.m.map.repeat.set(0.25, 0.25); p.m.blending = kind === 'smoke' ? THREE.NormalBlending : THREE.AdditiveBlending; p.m.needsUpdate = true; }
    p.s.position.copy(pos); p.size = size; p.life = life; p.t = 0; p.col.set(color); p.vel.set((Math.random() - 0.5) * 0.4, rise, (Math.random() - 0.5) * 0.4);
    // a dust puff sits on the ground and billows up from it: anchored low, so its square never cuts into the ground
    p.s.center.set(0.5, kind === 'smoke' ? 0.2 : 0.5);
    p.m.rotation = kind === 'smoke' ? (Math.random() - 0.5) * 0.8 : Math.random() * Math.PI * 2; p.s.visible = true; return p;
  }
  let T = 0;
  function update(dt) {
    T += dt;
    for (const p of pool) {
      if (!p.s.visible) continue;
      p.t += dt; const a = p.t / p.life; if (a >= 1) { p.s.visible = false; continue; }
      const f = Math.min(15, Math.floor(a * 16));
      if (p.m.map) p.m.map.offset.set((f % 4) * 0.25, 0.75 - Math.floor(f / 4) * 0.25);
      // curl noise: smoke and flame curl and eddy as they rise instead of drifting in a straight line (divergence-free, so
      // puffs never bunch up or thin out unnaturally)
      const c = curl(p.s.position.x * 1.4, p.s.position.y * 1.4, p.s.position.z * 1.4, T * 1.3), ck = (p.kind === 'smoke' ? 0.9 : 1.6) * dt;
      p.vel.x += c.x * ck; p.vel.y += c.y * ck * 0.5; p.vel.z += c.z * ck;
      p.s.position.addScaledVector(p.vel, dt); p.s.scale.setScalar(p.size * (0.85 + a * 0.4));
      if (p.kind === 'smoke') { p.m.color.copy(p.col); p.m.opacity = 0.55 * (1 - a); }
      else { cool.copy(p.col).multiplyScalar(1.4); p.m.color.copy(hot).lerp(cool, Math.min(1, a * 2.2)).multiplyScalar(2.2 * (1 - a * 0.85)); p.m.opacity = 1; }
    }
  }
  return { spawn, update, pool, ready };
}
