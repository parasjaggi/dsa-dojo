// Impact effects for Dojo World's combat (PR "Impact effects"):
//   shockwave   a ring of dust or energy racing out over the ground from a heavy blow, a Ki blast or a monster slam
//   refraction  the same ring bends the picture behind it on screen (a screen-space lens ring with a slight colour split)
//   impact light one point light that flashes at the point of contact and dies in a tenth of a second
//   camera shake trauma-based: smooth noise on position and roll instead of a random jitter, plus a kick away from the blow
//   burn marks  scorched, ember-flecked ground left by Ki blasts, heavy strikes and guardian slams, fading out over time
//   blade sparks hot streaks thrown along the path of the blade when it connects (not a round puff)
//   impact flash a one-frame lift of the whole picture on the heaviest hits
// Everything is pooled and made at load time: no lights, materials or shaders are added or removed mid-fight, so a hit
// never causes a shader compile. The screen pass switches itself off when no ring is on screen.
import * as THREE from 'three';

const MAX_RINGS = 4;

// the screen-space lens: each ring is a centre (uv), a radius (in screen heights) and a strength
export const ShockShader = {
  uniforms: { tDiffuse: { value: null }, uRing: { value: Array.from({ length: MAX_RINGS }, () => new THREE.Vector4()) }, uRy: { value: new Array(MAX_RINGS).fill(1) }, uAspect: { value: 1 }, uFlash: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec4 uRing[${MAX_RINGS}]; uniform float uRy[${MAX_RINGS}], uAspect, uFlash; varying vec2 vUv;
    void main(){
      vec2 off = vec2(0.0); float edge = 0.0;
      for (int i = 0; i < ${MAX_RINGS}; i++) {
        vec4 r = uRing[i]; if (r.w <= 0.0) continue;
        vec2 d = vUv - r.xy; d.x *= uAspect; d.y *= uRy[i]; float l = max(length(d), 1e-4);   // the ring lies on the ground, so on screen it is an ellipse
        float w = 0.012 + r.z * 0.22, b = (l - r.z) / w;
        float g = exp(-b * b) * r.w;                   // a thin lens band at the ring's front
        off += (d / l) * b * g * 0.016;                // bends outward ahead of the front and inward behind it, like a lens
        edge += g;
      }
      off.x /= uAspect;
      // the bent picture, with red and blue pulled a little apart inside the band (a glassy refraction, not a smear)
      vec2 ca = off * 0.35;
      vec3 c = vec3(texture2D(tDiffuse, vUv + off + ca).r, texture2D(tDiffuse, vUv + off).g, texture2D(tDiffuse, vUv + off - ca).b);
      c += vec3(1.0, 0.92, 0.78) * min(edge, 1.0) * 0.06;            // the compressed air catches a little light
      c *= 1.0 + 0.12 * uFlash;                                        // impact flash: a slight lift, never a white-out
      gl_FragColor = vec4(c, texture2D(tDiffuse, vUv).a);
    }`
};

// divergence-free 3D noise (curl of a field of sines), cheap enough to run per particle per frame
const _c = new THREE.Vector3();
export function curl(x, y, z, t, out = _c) {
  // potential psi = (sin(1.3y + t) + sin(0.7z - 1.1t), sin(1.1z + 0.8t) + sin(0.9x + 1.3t), sin(1.2x - 0.6t) + sin(0.8y + t))
  const dPz_dy = 0.8 * Math.cos(0.8 * y + t), dPy_dz = 1.1 * Math.cos(1.1 * z + 0.8 * t);
  const dPx_dz = 0.7 * Math.cos(0.7 * z - 1.1 * t), dPz_dx = 1.2 * Math.cos(1.2 * x - 0.6 * t);
  const dPy_dx = 0.9 * Math.cos(0.9 * x + 1.3 * t), dPx_dy = 1.3 * Math.cos(1.3 * y + t);
  return out.set(dPz_dy - dPy_dz, dPx_dz - dPz_dx, dPy_dx - dPx_dy);
}
export const CURL_GLSL = `
  vec3 curlN(vec3 p, float t){
    return vec3(0.8 * cos(0.8 * p.y + t) - 1.1 * cos(1.1 * p.z + 0.8 * t),
                0.7 * cos(0.7 * p.z - 1.1 * t) - 1.2 * cos(1.2 * p.x - 0.6 * t),
                0.9 * cos(0.9 * p.x + 1.3 * t) - 1.3 * cos(1.3 * p.y + t)); }`;

function scorchTextures(variant = 0) {
  const S = 128, mk = (n = S) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  const a = mk(), e = mk(256), ga = a.getContext('2d'), ge = e.getContext('2d');
  ga.fillStyle = '#000'; ga.fillRect(0, 0, S, S); ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 256); ge.scale(2, 2);   // embers at twice the resolution, so flecks stay round
  // char: a dark, ragged blot with streaks flung outward; alpha map, so grey on black
  let seed = 7 + variant * 7919; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const gr = ga.createRadialGradient(64, 64, 0, 64, 64, 60);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  ga.fillStyle = gr; ga.beginPath();
  for (let i = 0; i <= 48; i++) { const th = i / 48 * Math.PI * 2, rr = 40 + r() * 22; ga.lineTo(64 + Math.cos(th) * rr, 64 + Math.sin(th) * rr); }
  ga.fill();
  ga.strokeStyle = 'rgba(255,255,255,0.45)'; ga.lineCap = 'round';
  for (let i = 0; i < 26; i++) { const th = r() * Math.PI * 2, r0 = 24 + r() * 14, r1 = r0 + 14 + r() * 26; ga.lineWidth = 1 + r() * 3; ga.beginPath(); ga.moveTo(64 + Math.cos(th) * r0, 64 + Math.sin(th) * r0); ga.lineTo(64 + Math.cos(th) * r1, 64 + Math.sin(th) * r1); ga.stroke(); }
  // speckle so it is never a clean disc
  for (let i = 0; i < 500; i++) { const x = r() * S, y = r() * S, d = Math.hypot(x - 64, y - 64); if (d > 60) continue; ga.fillStyle = `rgba(0,0,0,${0.25 * r()})`; ga.fillRect(x, y, 2, 2); }
  // embers: hot flecks and cracks near the middle (this map is drawn additively and cools first)
  for (let i = 0; i < 90; i++) { const th = r() * Math.PI * 2, d = Math.pow(r(), 1.3) * 42; const x = 64 + Math.cos(th) * d, y = 64 + Math.sin(th) * d, z = 0.6 + r() * 0.8; const gg = ge.createRadialGradient(x, y, 0, x, y, z + 0.6); gg.addColorStop(0, `rgba(255,${120 + r() * 90 | 0},50,${0.5 + r() * 0.4})`); gg.addColorStop(1, 'rgba(255,80,20,0)'); ge.fillStyle = gg; ge.beginPath(); ge.arc(x, y, z + 0.6, 0, 7); ge.fill(); }
  ge.strokeStyle = 'rgba(255,110,40,0.5)'; ge.lineWidth = 0.55;   // hairline cracks still glowing from the heat
  for (let i = 0; i < 12; i++) { let x = 64 + (r() - 0.5) * 20, y = 64 + (r() - 0.5) * 20, th = r() * Math.PI * 2; ge.beginPath(); ge.moveTo(x, y); for (let j = 0; j < 7; j++) { th += (r() - 0.5) * 1.3; x += Math.cos(th) * 4.5; y += Math.sin(th) * 4.5; ge.lineTo(x, y); } ge.stroke(); }
  // the char's colour: black at the heart, grey-white ash toward the rim, so a mark reads even on grass and shadow
  const cc = mk(), gc = cc.getContext('2d'), rg = gc.createRadialGradient(64, 64, 0, 64, 64, 62);
  rg.addColorStop(0, '#050403'); rg.addColorStop(0.55, '#0a0806'); rg.addColorStop(0.74, '#3a352e'); rg.addColorStop(0.9, '#8a8276'); rg.addColorStop(1, '#8a8276');
  gc.fillStyle = rg; gc.fillRect(0, 0, S, S);
  for (let i = 0; i < 400; i++) { const x = r() * S, y = r() * S; gc.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(170,160,145,0.25)'; gc.fillRect(x, y, 2, 2); }
  const ta = new THREE.CanvasTexture(a), te = new THREE.CanvasTexture(e), tc = new THREE.CanvasTexture(cc); te.colorSpace = tc.colorSpace = THREE.SRGBColorSpace;
  return { alpha: ta, ember: te, char: tc };
}

export function makeImpact({ scene, camera, surfaceAt, real = true }) {
  // ---------- shockwave rings: a low wall of dust (or light) racing outward, tall enough to read above the grass ----------
  const ringGeo = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true); ringGeo.translate(0, 0.5, 0);
  const rings = [];
  for (let i = 0; i < MAX_RINGS; i++) {
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide,
      uniforms: { uLife: { value: 0 }, uCol: { value: new THREE.Color() }, uEnergy: { value: 0 }, uSeed: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uLife, uEnergy, uSeed; uniform vec3 uCol; varying vec2 vUv;
        float h(float n){ return fract(sin(n * 91.7 + uSeed) * 43758.5453); }
        // noise that repeats a whole number of times round the ring (period P), so there is no seam where u wraps
        float n1(float x, float P){ float i = floor(x), f = fract(x); return mix(h(mod(i, P)), h(mod(i + 1.0, P)), f * f * (3.0 - 2.0 * f)); }
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
        float n2(vec2 p, float P){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float x0 = mod(i.x, P), x1 = mod(i.x + 1.0, P);
          return mix(mix(h2(vec2(x0, i.y)), h2(vec2(x1, i.y)), f.x), mix(h2(vec2(x0, i.y + 1.0)), h2(vec2(x1, i.y + 1.0)), f.x), f.y); }
        void main(){ float a = vUv.x * 40.0, y = vUv.y;
          float top = 0.3 + 0.7 * n1(a, 40.0) * n1(a * 0.375 + 5.0, 15.0);                   // a ragged crest: dust thrown unevenly round the ring
          float wall = (1.0 - smoothstep(top * 0.35, top, y)) * smoothstep(0.0, 0.16, y);
          float puff = n2(vec2(vUv.x * 90.0, y * 3.5 - uLife * 2.0), 90.0) * 0.6 + n2(vec2(vUv.x * 220.0, y * 7.0), 220.0) * 0.4;   // billows, not a painted band
          if (uEnergy > 0.5) { float band = exp(-pow((y - 0.22 - 0.09 * (n1(a * 0.5, 20.0) - 0.5)) / 0.07, 2.0)) + wall * 0.25;   // a bright seam of light near the ground, rising and dipping
            float k = band * (0.55 + 0.45 * n1(a * 0.325 + 3.0, 13.0)) * (0.7 + 0.3 * puff) * uLife; gl_FragColor = vec4(uCol * 3.0 * k, k); return; }
          float k = wall * smoothstep(0.2, 0.75, puff) * uLife;
          gl_FragColor = vec4(uCol * (0.68 + 0.5 * y) * 0.55, min(1.0, k * 1.1)); }` });   // dust sits in the scene's light: no brighter than the ground it came from
    const m = new THREE.Mesh(ringGeo, mat); m.visible = false; m.renderOrder = 4; m.userData.noAO = true; m.frustumCulled = false; scene.add(m);
    rings.push({ m, mat, t: 0, life: 0, size: 1, lens: 0, tall: 0.8, pos: new THREE.Vector3() });
  }
  let ri = 0;

  // ---------- one impact light, always in the scene so the light count never changes ----------
  const light = new THREE.PointLight(0xffc080, 0, 7, 2); light.position.set(0, -50, 0); scene.add(light);
  let lightK = 0, lightPeak = 0;

  // ---------- burn marks ----------
  const SCORCH = [0, 1, 2].map(scorchTextures);   // three different burns, so no two marks side by side look alike
  const decals = [];
  for (let i = 0; i < 10; i++) {
    const geo = new THREE.PlaneGeometry(1, 1, 6, 6); geo.rotateX(-Math.PI / 2);
    const S = SCORCH[i % SCORCH.length], char = new THREE.MeshLambertMaterial({ map: S.char, alphaMap: S.alpha, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const glow = new THREE.MeshBasicMaterial({ map: S.ember, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
    const a = new THREE.Mesh(geo, char), b = new THREE.Mesh(geo, glow);
    for (const o of [a, b]) { o.visible = false; o.frustumCulled = false; o.userData.noAO = true; o.renderOrder = 1; scene.add(o); }
    a.receiveShadow = true;   // the char sits in the scene light and shade, so its ash rim never glows in shadow
    decals.push({ a, b, geo, t: 0, life: 0 });
  }
  let di = 0;
  function burn(pos, size = 1.6, life = 14) {
    const d = decals[di++ % decals.length], p = d.geo.attributes.position, rot = Math.random() * Math.PI * 2, c = Math.cos(rot), s = Math.sin(rot);
    // lay the mark over the ground under it (terrain or a stone step), vertex by vertex, a hair above
    for (let i = 0; i < p.count; i++) {
      const u = (i % 7) / 6 - 0.5, v = Math.floor(i / 7) / 6 - 0.5, lx = (u * c - v * s) * size, lz = (u * s + v * c) * size;
      p.setXYZ(i, lx, surfaceAt(pos.x + lx, pos.z + lz, pos.y) - pos.y + 0.06, lz);
    }
    p.needsUpdate = true; d.geo.computeBoundingSphere();
    for (const o of [d.a, d.b]) { o.position.copy(pos); o.visible = true; }
    d.t = 0; d.life = life;
  }

  // ---------- blade sparks: streaks along a direction, drawn as short lines ----------
  const SP = 48, sparkSets = [];
  for (let k = 0; k < 6; k++) {
    const geo = new THREE.BufferGeometry(), seed = new Float32Array(SP * 2 * 4), end = new Float32Array(SP * 2);
    for (let i = 0; i < SP; i++) { const a = Math.random(), b = Math.random(), c = Math.random(), sp = 0.55 + Math.random() * 0.9;
      for (let j = 0; j < 2; j++) { seed.set([a, b, c, sp], (i * 2 + j) * 4); end[i * 2 + j] = j; } }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SP * 2 * 3), 3)); geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uAge: { value: 9 }, uO: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uCol: { value: new THREE.Color() }, uSpd: { value: 11 } },
      vertexShader: `attribute vec4 aSeed; attribute float aEnd; uniform float uAge, uSpd; uniform vec3 uO, uDir, uUp, uCol; varying float vA;
        void main(){ vec3 side = normalize(cross(uDir, uUp)), up = normalize(cross(side, uDir));
          float th = aSeed.x * 6.2832, sp = (aSeed.y * aSeed.y) * 0.55;                 // a cone round the blade's path
          vec3 dir = normalize(uDir + (side * cos(th) + up * sin(th)) * sp);
          float t = max(uAge - aEnd * 0.035, 0.0), v = uSpd * aSeed.w;                      // the tail is the same spark a moment earlier
          vec3 p = uO + dir * v * t * (1.0 - 0.9 * t) + vec3(0.0, -7.0 * t * t, 0.0);
          vA = clamp(1.0 - uAge / (0.22 + aSeed.z * 0.2), 0.0, 1.0) * (1.0 - aEnd * 0.7);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; varying float vA; void main(){ if (vA <= 0.0) discard; gl_FragColor = vec4(mix(uCol, vec3(1.0), 0.55) * 6.0 * vA, vA); }` });
    const ls = new THREE.LineSegments(geo, mat); ls.frustumCulled = false; ls.visible = false; ls.userData.noAO = true; ls.renderOrder = 6; scene.add(ls);
    sparkSets.push({ ls, mat });
  }
  let si = 0;
  function sparks(pos, dir, color = 0xffd090, speed = 11) {
    const s = sparkSets[si++ % sparkSets.length];
    s.mat.uniforms.uO.value.copy(pos); s.mat.uniforms.uDir.value.copy(dir).normalize(); s.mat.uniforms.uCol.value.set(color); s.mat.uniforms.uSpd.value = speed; s.mat.uniforms.uAge.value = 0;
    s.mat.uniforms.uUp.value.set(Math.abs(s.mat.uniforms.uDir.value.y) > 0.9 ? 1 : 0, Math.abs(s.mat.uniforms.uDir.value.y) > 0.9 ? 0 : 1, 0);
    s.ls.visible = true;
  }

  // ---------- the screen pass's state ----------
  let pass = null, flash = 0;
  const v = new THREE.Vector3(), w = new THREE.Vector3(), right = new THREE.Vector3(), fwd = new THREE.Vector3();

  // a blow: kind 'dust' (steel on the ground), 'energy' (a Ki blast) or 'slam' (a monster's weight)
  function shock(pos, { size = 4, life = 0.45, color = 0xdcc6a0, energy = false, lens = 1, light: li = 0, lightColor = 0xffc080 } = {}) {
    const r = rings[ri++ % rings.length];
    r.pos.copy(pos); r.pos.y = surfaceAt(pos.x, pos.z, pos.y) - 0.15; r.m.position.copy(r.pos); r.tall = energy ? 1.2 : 0.55 + size * 0.09; r.mat.uniforms.uSeed.value = Math.random() * 100;
    r.size = size; r.life = life; r.t = 0; r.lens = lens; r.m.visible = true;
    r.mat.uniforms.uCol.value.set(color); r.mat.uniforms.uEnergy.value = energy ? 1 : 0;
    r.m.material.blending = energy ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (li > 0) flashLight(v.copy(r.pos).setY(r.pos.y + 1.35), li, lightColor);   // above the ground, so it never burns a hotspot into it
  }
  function flashLight(pos, peak = 40, color = 0xffc080) {
    if (peak < lightPeak * lightK) return;   // a brighter flash already burning keeps the light
    light.position.copy(pos); light.color.set(color); lightPeak = peak; lightK = 1;
  }

  // ---------- camera shake: trauma in, smooth motion out ----------
  // trauma is the game's `shake` value (0..1); the felt shake is trauma^1.5, so small hits stay small
  const kick = new THREE.Vector3(), kickV = new THREE.Vector3();
  function kickFrom(dx, dz, amt) { kickV.x += dx * amt; kickV.z += dz * amt; kickV.y -= amt * 0.4; }
  function shakeCamera(cam, trauma, dt) {
    // kick: a spring that throws the camera along the blow and settles back (critically damped-ish)
    kickV.addScaledVector(kick, -160 * dt); kickV.multiplyScalar(Math.exp(-dt * 16)); kick.addScaledVector(kickV, dt);
    cam.position.add(kick);
    if (trauma <= 0.001) return;
    const t = performance.now() / 1000, a = Math.pow(Math.min(trauma, 1), 1.5);   // real time: it keeps trembling through a hit-stop
    const n = (f, s) => Math.sin(t * f + s) * 0.6 + Math.sin(t * f * 2.31 + s * 1.7) * 0.3 + Math.sin(t * f * 4.77 + s * 3.1) * 0.1;
    right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    cam.position.addScaledVector(right, n(29, 1.3) * a * 0.55); cam.position.y += n(31, 4.1) * a * 0.42;
    cam.rotateZ(n(23, 7.7) * a * 0.045);
  }

  function update(dt) {
    let any = false, n = 0;
    for (const r of rings) {
      if (r.life <= 0) continue;
      r.t += dt; const k = r.t / r.life; if (k >= 1) { r.life = 0; r.m.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3), rad = 0.3 + e * r.size;       // fast out, slowing
      r.m.scale.set(rad, r.tall * (1.15 - k * 0.6), rad); r.mat.uniforms.uLife.value = (1 - k) * (1 - k * 0.3);
      // the lens ring: project the centre and a point a radius away to the screen
      if (pass && r.lens > 0 && n < MAX_RINGS) {
        v.copy(r.pos).setY(r.pos.y + 0.75).project(camera);
        if (v.z < 1 && Math.abs(v.x) < 1.6 && Math.abs(v.y) < 1.6) {
          right.set(1, 0, 0).applyQuaternion(camera.quaternion); w.copy(r.pos).setY(r.pos.y + 0.75).addScaledVector(right, rad).project(camera);
          const rs = Math.abs(w.x - v.x) * 0.5 * camera.aspect;   // radius in screen heights, across
          fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize(); w.copy(r.pos).setY(r.pos.y + 0.75).addScaledVector(fwd, rad).project(camera);
          const ry = Math.max(0.05, Math.abs(w.y - v.y) * 0.5);      // and up the screen: the ground ring's flattened height
          pass.uniforms.uRy.value[n] = rs / ry;
          pass.uniforms.uRing.value[n++].set((v.x + 1) / 2, (v.y + 1) / 2, rs, r.lens * (1 - k) * (1 - k));
          any = true;
        }
      }
    }
    if (pass) {
      for (let i = n; i < MAX_RINGS; i++) pass.uniforms.uRing.value[i].w = 0;
      flash = Math.max(0, flash - dt * 14); pass.uniforms.uFlash.value = flash; pass.uniforms.uAspect.value = camera.aspect;
      pass.enabled = any || flash > 0.001;
    }
    if (lightK > 0) { lightK *= Math.exp(-dt * 20); if (lightK < 0.01) lightK = 0; light.intensity = lightPeak * lightK; }
    for (const d of decals) {
      if (d.life <= 0) continue;
      d.t += dt; const k = d.t / d.life; if (k >= 1) { d.life = 0; d.a.visible = d.b.visible = false; continue; }
      d.a.material.opacity = Math.min(1, d.t * 10) * (k > 0.7 ? (1 - k) / 0.3 : 1) * 0.95;
      d.b.material.opacity = Math.max(0, 1 - d.t / 2.5) * 1.1;   // the embers cool in a couple of seconds
      if (d.b.material.opacity <= 0) d.b.visible = false;
    }
    for (const s of sparkSets) if (s.ls.visible) { s.mat.uniforms.uAge.value += dt; if (s.mat.uniforms.uAge.value > 0.5) s.ls.visible = false; }
  }
  return {
    shock, burn, sparks, flashLight, kickFrom, shakeCamera, update,
    flash(v = 1) { flash = Math.max(flash, v); },
    quiet() { lightK = 0; light.intensity = 0; flash = 0; },   // QA captures: put out the impact light and flash
    attach(p) { pass = p; p.enabled = false; },
    _rings: rings, _decals: decals, _light: light
  };
}
