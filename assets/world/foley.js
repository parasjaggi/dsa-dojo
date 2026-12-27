// Sword foley, made in the browser with Web Audio (no sound files): a steel-ring scrape when the katana is drawn and a
// wooden-and-steel clack when its guard locks back into the scabbard. Follows the site's Sound switch.
let ctx = null;
const soundOn = () => { try { return localStorage.getItem('dsa_dojo_progress_v2_sound') !== 'off'; } catch (e) { return true; } };
function audio() {
  if (!soundOn()) return null;
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; } catch (e) { return null; }
}
let noiseBuf = null;
function noise(c) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
function env(c, g, t0, peak, attack, decay) {
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}
// the draw: steel sliding along the mouth of the scabbard (a rising band of noise), then the blade ringing free
export function drawRing(volume = 0.35) {
  const c = audio(); if (!c) return; const t0 = c.currentTime, out = c.createGain(); out.gain.value = volume; out.connect(c.destination);
  const src = c.createBufferSource(); src.buffer = noise(c);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6; bp.frequency.setValueAtTime(2600, t0); bp.frequency.exponentialRampToValueAtTime(7200, t0 + 0.16);
  const g = c.createGain(); env(c, g, t0, 0.5, 0.01, 0.17); src.connect(bp).connect(g).connect(out); src.start(t0); src.stop(t0 + 0.2);
  // inharmonic partials of a long thin blade, each with its own decay
  for (const [f, a, d] of [[1318, 0.16, 0.9], [2093, 0.12, 0.7], [3271, 0.09, 0.55], [4699, 0.06, 0.4], [6272, 0.035, 0.3]]) {
    const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f * 1.004, t0 + 0.12); o.frequency.exponentialRampToValueAtTime(f, t0 + 0.5);
    env(c, og, t0 + 0.12, a, 0.004, d); o.connect(og).connect(out); o.start(t0 + 0.12); o.stop(t0 + 0.14 + d);
  }
}
// the sheathe: a short scrape, then the guard knocking home against the scabbard mouth
export function sheatheClack(volume = 0.4) {
  const c = audio(); if (!c) return; const t0 = c.currentTime, out = c.createGain(); out.gain.value = volume; out.connect(c.destination);
  const src = c.createBufferSource(); src.buffer = noise(c);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5; bp.frequency.setValueAtTime(5200, t0); bp.frequency.exponentialRampToValueAtTime(2400, t0 + 0.12);
  const g = c.createGain(); env(c, g, t0, 0.25, 0.01, 0.12); src.connect(bp).connect(g).connect(out); src.start(t0); src.stop(t0 + 0.14);
  const tc = t0 + 0.13;   // the clack itself
  const click = c.createBufferSource(); click.buffer = noise(c); const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
  const cg = c.createGain(); env(c, cg, tc, 0.9, 0.002, 0.05); click.connect(hp).connect(cg).connect(out); click.start(tc); click.stop(tc + 0.08);
  const thump = c.createOscillator(), tg = c.createGain(); thump.type = 'triangle'; thump.frequency.setValueAtTime(240, tc); thump.frequency.exponentialRampToValueAtTime(120, tc + 0.08);
  env(c, tg, tc, 0.6, 0.002, 0.09); thump.connect(tg).connect(out); thump.start(tc); thump.stop(tc + 0.12);
  const ring = c.createOscillator(), rg = c.createGain(); ring.frequency.value = 2489; env(c, rg, tc, 0.05, 0.003, 0.25); ring.connect(rg).connect(out); ring.start(tc); ring.stop(tc + 0.3);
}
