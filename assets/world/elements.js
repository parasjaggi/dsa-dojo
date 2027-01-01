// Elemental effects for Dojo World's combat (PR "Elements"):
//   branching bolts  jagged lightning, made fresh each flicker by midpoint displacement with forks, from an Awakened
//                    strike down into the ground and across to nearby foes
//   frost spread     rime that races out over the ground from a blow in the snow lands: crystalline, spreading from
//                    the centre along a ragged front, then thawing away
//   charge-up        energy drawn inward toward the hand or blade before a heavy strike or a Ki blast (anticipation)
// All pooled and made at load time, like impact.js: nothing is created or compiled during a fight.
import * as THREE from 'three';

// ---------- branching bolts ----------
const MAXSEG = 220;
function boltPath(out, a, b, rnd, detail, spread) {
  // midpoint displacement: split every segment, nudge the middle sideways, `detail` times
  let pts = [a.clone(), b.clone()];
  let off = a.distanceTo(b) * spread;
  for (let d = 0; d < detail; d++) {
    const nx = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const m = pts[i].clone().lerp(pts[i + 1], 0.5);
      m.x += (rnd() - 0.5) * off; m.y += (rnd() - 0.5) * off; m.z += (rnd() - 0.5) * off;
      nx.push(m, pts[i + 1]);
    }
    pts = nx; off *= 0.55;
  }
  out.push(pts);
  return pts;
}
export function makeElements({ scene, surfaceAt, impact }) {
  // each bolt is a set of screen-facing ribbons a few pixels wide (one quad per segment, widened in the vertex
  // shader): white-hot down the middle, the bolt's colour at the soft edges
  const bolts = [];
  for (let i = 0; i < 4; i++) {
    const geo = new THREE.BufferGeometry(), V = MAXSEG * 4;
    const A = new Float32Array(V * 3), Bv = new Float32Array(V * 3), S = new Float32Array(V * 2), F = new Float32Array(V), idx = new Uint16Array(MAXSEG * 6);
    for (let k = 0; k < MAXSEG; k++) { S.set([0, -1, 0, 1, 1, -1, 1, 1], k * 8); idx.set([k * 4, k * 4 + 2, k * 4 + 1, k * 4 + 1, k * 4 + 2, k * 4 + 3], k * 6); }
    geo.setAttribute('position', new THREE.BufferAttribute(A, 3)); geo.setAttribute('aB', new THREE.BufferAttribute(Bv, 3));
    geo.setAttribute('aS', new THREE.BufferAttribute(S, 2)); geo.setAttribute('aF', new THREE.BufferAttribute(F, 1)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
      uniforms: { uCol: { value: new THREE.Color() }, uOn: { value: 0 }, uRes: { value: new THREE.Vector2(1440, 900) }, uW: { value: 6 } },
      vertexShader: `attribute vec3 aB; attribute vec2 aS; attribute float aF; uniform vec2 uRes; uniform float uW; varying float vF, vSide;
        void main(){ vec4 ca = projectionMatrix * modelViewMatrix * vec4(position, 1.0), cb = projectionMatrix * modelViewMatrix * vec4(aB, 1.0);
          vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * uRes; d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
          vec4 c = aS.x < 0.5 ? ca : cb; c.xy += vec2(-d.y, d.x) * aS.y * uW * (0.4 + 0.6 * aF) / uRes * c.w;
          vF = aF; vSide = aS.y; gl_Position = c; }`,
      fragmentShader: `uniform vec3 uCol; uniform float uOn; varying float vF, vSide;
        void main(){ float x = abs(vSide), core = pow(1.0 - x, 5.0), soft = 1.0 - x * x; float k = uOn * vF * soft;
          gl_FragColor = vec4(mix(uCol * 2.5, vec3(1.0) * 6.0, core) * k, k); }` });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.userData.noAO = true; mesh.renderOrder = 7; scene.add(mesh);
    bolts.push({ mesh, geo, mat, t: 0, life: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), flick: 0, spread: 0.3 });
  }
  let bi = 0, seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  function build(B) {
    const paths = [];
    const main = boltPath(paths, B.a, B.b, rnd, 6, B.spread);
    // forks: from a few points along the main channel, a shorter bolt breaks off at an angle and thins out
    const forks = 3 + (rnd() * 3 | 0);
    for (let f = 0; f < forks; f++) {
      const i = 4 + (rnd() * (main.length - 12) | 0), p = main[i], dir = main[i + 1].clone().sub(p).normalize();
      const len = B.a.distanceTo(B.b) * (0.18 + rnd() * 0.3);
      dir.x += (rnd() - 0.5) * 1.6; dir.y += (rnd() - 0.6) * 0.8; dir.z += (rnd() - 0.5) * 1.6; dir.normalize();
      const sub = boltPath(paths, p, p.clone().addScaledVector(dir, len), rnd, 4, 0.35);
      if (rnd() < 0.5) { const j = 3 + (rnd() * (sub.length - 6) | 0), d2 = sub[j + 1].clone().sub(sub[j]).normalize(); d2.x += (rnd() - 0.5); d2.z += (rnd() - 0.5);
        boltPath(paths, sub[j], sub[j].clone().addScaledVector(d2.normalize(), len * 0.45), rnd, 3, 0.35); }
    }
    const A = B.geo.attributes.position.array, Bv = B.geo.attributes.aB.array, F = B.geo.attributes.aF.array; let n = 0;
    paths.forEach((pts, k) => { const w = k === 0 ? 1 : k < 1 + forks ? 0.6 : 0.4;
      for (let i = 0; i < pts.length - 1 && n < MAXSEG; i++, n++) { const a = pts[i], b = pts[i + 1], f = w * (k ? 1 - (i / (pts.length - 1)) * 0.8 : 1);
        for (let v = 0; v < 4; v++) { A.set([a.x, a.y, a.z], (n * 4 + v) * 3); Bv.set([b.x, b.y, b.z], (n * 4 + v) * 3); F[n * 4 + v] = f; } } });
    B.geo.setDrawRange(0, n * 6); B.geo.attributes.position.needsUpdate = B.geo.attributes.aB.needsUpdate = B.geo.attributes.aF.needsUpdate = true;
  }
  // a bolt from a to b that flickers (re-forms) a few times over its life
  function bolt(a, b, { life = 0.32, color = 0x9fdcff, spread = 0.3 } = {}) {
    const B = bolts[bi++ % bolts.length]; B.a.copy(a); B.b.copy(b); B.life = life; B.t = 0; B.flick = 0; B.spread = spread;
    B.mat.uniforms.uCol.value.set(color); seed = (Math.random() * 1e9 | 0) + 1; build(B); B.mesh.visible = true;
    if (impact) impact.flashLight(b, 18, color);
  }

  // ---------- frost spread ----------
  const frost = [];
  for (let i = 0; i < 5; i++) {
    const geo = new THREE.PlaneGeometry(1, 1, 8, 8); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      uniforms: { uSpread: { value: 0 }, uFade: { value: 1 }, uSeed: { value: 0 } },
      vertexShader: `varying vec2 vP; void main(){ vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uSpread, uFade, uSeed; varying vec2 vP;
        vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p + uSeed) * 43758.5453); }
        // cells: distance to the nearest and second-nearest point, whose difference draws crystal edges
        vec2 cells(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), o = h2(i + g); float d = length(g + o - f);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
          return vec2(d1, d2); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float a = h2(i).x, b = h2(i + vec2(1, 0)).x, c = h2(i + vec2(0, 1)).x, d = h2(i + vec2(1, 1)).x; return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
        void main(){ float r = length(vP), th = atan(vP.y, vP.x);
          float front = uSpread * (0.78 + 0.22 * vn(vec2(th * 3.0, 1.0)) + 0.12 * vn(vec2(th * 11.0, 4.0)));   // a ragged, fingered front
          if (r > front || r > 1.0) discard;
          vec2 c = cells(vP * 7.0), c2 = cells(vP * 19.0 + 3.0);
          float edge = 1.0 - smoothstep(0.0, 0.08, c.y - c.x), fine = 1.0 - smoothstep(0.0, 0.06, c2.y - c2.x);
          float rim = smoothstep(front - 0.12, front, r);                                           // fresh rime crowds the advancing edge
          float body = 0.35 + 0.65 * vn(vP * 5.0);
          float fern = pow(abs(sin(th * 41.0 + vn(vP * 3.0) * 6.0 + r * 9.0)), 24.0) * (0.4 + 0.6 * vn(vP * 14.0));   // feathery fingers of rime
          float a = (0.34 * body + 0.22 * edge + 0.32 * fine + 0.35 * fern + 0.35 * rim) * (1.0 - smoothstep(0.85, 1.0, r)) * uFade;
          vec3 col = mix(vec3(0.66, 0.8, 0.93), vec3(0.96, 0.99, 1.0), fine * 0.6 + fern * 0.6 + rim * 0.5);
          float glint = step(0.985, h2(floor(vP * 60.0)).x) * 1.5;                                  // ice crystals catching the sun
          gl_FragColor = vec4(col * (1.0 + glint), clamp(a, 0.0, 0.92)); }` });
    const m = new THREE.Mesh(geo, mat); m.visible = false; m.frustumCulled = false; m.userData.noAO = true; m.renderOrder = 1; scene.add(m);
    frost.push({ m, geo, mat, t: 0, life: 0, grow: 0.6 });
  }
  let fi = 0;
  function frostSpread(pos, size = 4, { life = 6, grow = 0.6 } = {}) {
    const f = frost[fi++ % frost.length], p = f.geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = (i % 9) / 8 - 0.5, v = Math.floor(i / 9) / 8 - 0.5, lx = u * size, lz = v * size;
      p.setXYZ(i, lx, surfaceAt(pos.x + lx, pos.z + lz, pos.y) - pos.y + 0.05, lz); }
    p.needsUpdate = true; f.geo.computeBoundingSphere();
    f.m.position.copy(pos); f.m.rotation.y = Math.random() * 6.28; f.t = 0; f.life = life; f.grow = grow; f.m.visible = true; f.mat.uniforms.uSeed.value = Math.random() * 50;
  }

  // ---------- charge-up: motes drawn inward to a point (anticipation before the strike) ----------
  const N = 96, gathers = [];
  for (let i = 0; i < 3; i++) {
    const geo = new THREE.BufferGeometry(), dir = new Float32Array(N * 4);
    for (let j = 0; j < N; j++) { const u = Math.random() * 2 - 1, th = Math.random() * 6.2832, s = Math.sqrt(1 - u * u); dir.set([s * Math.cos(th), u * 0.7 + 0.15, s * Math.sin(th), Math.random()], j * 4); }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 4));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uK: { value: 0 }, uO: { value: new THREE.Vector3() }, uR: { value: 1.4 }, uCol: { value: new THREE.Color() }, uPix: { value: 1 } },
      vertexShader: `attribute vec4 aDir; uniform float uK, uR, uPix; uniform vec3 uO; varying float vA;
        void main(){ float k = clamp(uK * (1.0 + aDir.w * 0.6) - aDir.w * 0.3, 0.0, 1.0), e = k * k * (3.0 - 2.0 * k);   // each mote starts a little later
          vec3 sw = vec3(-aDir.z, 0.0, aDir.x) * sin(e * 3.1416) * 0.35;                                             // and spirals in
          vec3 p = uO + (aDir.xyz + sw) * uR * (1.0 - e);
          vA = sin(k * 3.1416) * step(0.001, k);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = min(uPix * (1.3 + aDir.w * 1.5) * (30.0 / -mv.z), uPix * 5.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; if (a < 0.02) discard; gl_FragColor = vec4(mix(uCol, vec3(1.0), 0.3) * 3.2 * a, a); }` });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.visible = false; pts.userData.noAO = true; pts.renderOrder = 6; scene.add(pts);
    gathers.push({ pts, mat, t: 0, dur: 0, follow: null, off: new THREE.Vector3() });
  }
  let gi = 0;
  // follow: an Object3D (a bone) or a function returning a Vector3, so the motes converge on a moving hand
  function charge(follow, { dur = 0.3, color = 0x9fe8ff, radius = 1.4 } = {}) {
    const G = gathers[gi++ % gathers.length]; G.t = 0; G.dur = dur; G.follow = follow; G.mat.uniforms.uCol.value.set(color); G.mat.uniforms.uR.value = radius; G.pts.visible = true;
  }

  const res = new THREE.Vector2(1440, 900);
  function update(dt, pix = 1, w = 0, h = 0) {
    if (w) res.set(w, h);
    for (const B of bolts) {
      if (B.life <= 0) continue;
      B.t += dt; const k = B.t / B.life; if (k >= 1) { B.life = 0; B.mesh.visible = false; continue; }
      if ((B.flick += dt) > 0.07) { B.flick = 0; build(B); }                  // the channel re-forms: real lightning flickers
      B.mat.uniforms.uOn.value = (1 - k) * (0.7 + 0.3 * Math.sin(B.t * 90)); B.mat.uniforms.uRes.value.copy(res);
    }
    for (const f of frost) {
      if (f.life <= 0) continue;
      f.t += dt; const k = f.t / f.life; if (k >= 1) { f.life = 0; f.m.visible = false; continue; }
      const g = Math.min(1, f.t / f.grow); f.mat.uniforms.uSpread.value = 1 - Math.pow(1 - g, 2.5);
      f.mat.uniforms.uFade.value = k > 0.6 ? (1 - k) / 0.4 : 1;               // thaws away at the end
    }
    for (const G of gathers) {
      if (!G.pts.visible) continue;
      G.t += dt; const k = G.t / G.dur; if (k >= 1.05) { G.pts.visible = false; continue; }
      const o = typeof G.follow === 'function' ? G.follow() : G.follow && G.follow.getWorldPosition ? G.follow.getWorldPosition(G.mat.uniforms.uO.value) : null;
      if (o && o !== G.mat.uniforms.uO.value) G.mat.uniforms.uO.value.copy(o);
      G.mat.uniforms.uK.value = Math.min(1, k); G.mat.uniforms.uPix.value = pix;
    }
  }
  return { bolt, frostSpread, charge, update, _bolts: bolts, _frost: frost, _gathers: gathers };
}
