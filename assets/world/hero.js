// The player's ninja as a real 3D character: a jointed skeleton of shaped parts with procedural animation.
// Walk and run cycles are driven by distance travelled so the feet do not slide, the body leans and bobs
// with speed, the sword swings with a light trail, and the scarf is a small cloth simulation that trails in the wind.
import * as THREE from 'three';
import { addTranslucency, addFresnelRim, fbm } from './gfx.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);

// A woven-cloth normal map gives the outfit a fabric surface instead of flat plastic.
let _cloth = null;
function clothNormal() {
  if (_cloth) return _cloth;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const wx = Math.sin(x / N * TAU * 16) * 0.5, wy = Math.sin(y / N * TAU * 16) * 0.5, n = fbm(x * 0.2, y * 0.2, 2) - 0.5;
    const dx = Math.cos(x / N * TAU * 16) * 0.35 + n * 0.3, dy = Math.cos(y / N * TAU * 16) * 0.35 - n * 0.3, l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255; void wx; void wy;
  }
  g.putImageData(img, 0, 0); _cloth = new THREE.CanvasTexture(c); _cloth.wrapS = _cloth.wrapT = THREE.RepeatWrapping; _cloth.repeat.set(3, 3); return _cloth;
}

const PALETTES = {
  sd: { gi: 0x1c2233, gi2: 0x2c3650, armor: 0x5a6378, sash: 0xb3202c, skin: 0xf0c6a4, hair: 0x14121a, band: 0xb3202c, blade: 0xdfe6ee, edge: 0x7fd8ff, edgeI: 0.6, wrap: 0x5a1218, rim: 0xffc890, flame: false },
  dp: { gi: 0x3a1c14, gi2: 0x5a2a18, armor: 0x7a4a22, sash: 0xff7a1a, skin: 0xf2c49e, hair: 0x2a1410, band: 0xff9a2a, blade: 0x3a1a10, edge: 0xff6a10, edgeI: 5, wrap: 0x2a1410, rim: 0xffa060, flame: true }
};

function mat(color, rough = 0.8, metal = 0, extra = {}) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal }, extra)); }
function capsule(r, len, mt, segs = 14) { const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 6, segs); g.translate(0, -len / 2 - r * 0.2, 0); const m = new THREE.Mesh(g, mt); m.castShadow = true; return m; }
function taper(rTop, rBot, len, mt, segs = 16) { const g = new THREE.CylinderGeometry(rTop, rBot, len, segs, 3); g.translate(0, -len / 2, 0); const m = new THREE.Mesh(g, mt); m.castShadow = true; return m; }
function joint(parent, x, y, z) { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; }

export function makeHero(kind, scene) {
  const P = PALETTES[kind] || PALETTES.sd;
  const cloth = clothNormal();
  const giM = mat(P.gi, 0.85, 0, { normalMap: cloth, normalScale: new THREE.Vector2(0.6, 0.6) });
  const gi2M = mat(P.gi2, 0.8, 0, { normalMap: cloth, normalScale: new THREE.Vector2(0.6, 0.6) });
  const armorM = mat(P.armor, 0.45, 0.6);
  const sashM = mat(P.sash, 0.7, 0, { normalMap: cloth, side: THREE.DoubleSide }); addTranslucency(sashM, 0.8);
  const skinM = mat(P.skin, 0.6); addTranslucency(skinM, 0.45, [1.3, 0.6, 0.45]);
  const hairM = mat(P.hair, 0.55, 0.1, { flatShading: true });
  const bootM = mat(0x121218, 0.6, 0.2);
  // rim light: a warm fresnel edge that separates the hero from the background, like a back light in film
  [giM, gi2M, armorM, hairM, bootM].forEach(m => addFresnelRim(m, P.rim, 2.6, 1.0));

  const root = new THREE.Group(); root.name = 'hero';
  const body = new THREE.Group(); root.add(body);              // body is moved for bob, crouch and lean
  const hips = joint(body, 0, 1.06, 0);
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.23, 22, 16), giM); pelvis.scale.set(1.12, 0.85, 0.88); pelvis.castShadow = true; hips.add(pelvis);
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.05, 10, 32), sashM); sash.rotation.x = Math.PI / 2; sash.position.y = 0.1; sash.scale.set(1.05, 0.85, 1); hips.add(sash);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.3, 0.26, 24, 2, true), gi2M); skirt.position.y = -0.05; skirt.scale.z = 0.85; skirt.material = gi2M.clone(); skirt.material.side = THREE.DoubleSide; skirt.castShadow = true; hips.add(skirt);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), sashM); knot.position.set(0.12, 0.08, -0.17); hips.add(knot);
  // spine and chest
  const spine = joint(hips, 0, 0.12, 0);
  const chest = joint(spine, 0, 0.3, 0);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.48, 24, 4), giM); torso.position.y = -0.08; torso.scale.set(1, 1, 0.78); torso.castShadow = true; chest.add(torso);
  const lapelL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.02), gi2M); lapelL.position.set(-0.07, -0.06, 0.17); lapelL.rotation.z = -0.35; chest.add(lapelL);
  const lapelR = lapelL.clone(); lapelR.position.x = 0.07; lapelR.rotation.z = 0.35; chest.add(lapelR);
  const plate = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), armorM); plate.scale.set(1.2, 0.5, 0.8); plate.position.y = 0.12; chest.add(plate);
  for (const sx of [-1, 1]) { const pad = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), armorM); pad.position.set(sx * 0.29, 0.13, 0); pad.rotation.z = -sx * 0.5; pad.castShadow = true; chest.add(pad); }
  // neck, head, mask, hair, headband
  const neck = joint(chest, 0, 0.2, 0);
  const neckM = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 12), giM); neckM.position.y = 0.04; neck.add(neckM);
  const head = joint(neck, 0, 0.12, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.185, 28, 20), skinM); skull.scale.set(0.92, 1.05, 1); skull.position.y = 0.12; skull.castShadow = true; head.add(skull);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.19, 28, 14, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.4), giM); mask.scale.set(0.95, 1.05, 1.03); mask.position.y = 0.12; head.add(mask);
  const eyeW = mat(0xffffff, 0.3), eyeI = mat(0x1a1a22, 0.2, 0, { emissive: kind === 'dp' ? 0xff6a10 : 0x40b0ff, emissiveIntensity: kind === 'dp' ? 1.2 : 0.4 });
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 8), eyeW); e.scale.set(1.3, 0.75, 0.5); e.position.set(sx * 0.06, 0.15, 0.148); head.add(e);
    const ir = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), eyeI); ir.position.set(sx * 0.058, 0.149, 0.162); head.add(ir);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.02), hairM); brow.position.set(sx * 0.06, 0.19, 0.152); brow.rotation.z = sx * -0.25; head.add(brow);
  }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.022, 8, 36), mat(P.band, 0.6)); band.rotation.x = Math.PI / 2 - 0.12; band.position.y = 0.21; head.add(band);
  const plateH = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.02), armorM); plateH.position.set(0, 0.215, 0.168); head.add(plateH);
  // spiky anime hair: a crown of swept cones
  const hair = new THREE.Group(); hair.position.y = 0.16; head.add(hair);
  for (let i = 0; i < 22; i++) {
    const a = i / 22 * TAU, up = i % 2 ? 0.55 : 0.2, len = 0.16 + (i * 37 % 11) / 70;
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.055, len, 5), hairM); const back = Math.cos(a) < -0.3 ? 1 : 0;
    c.position.set(Math.sin(a) * 0.12, 0.08 + up * 0.06, Math.cos(a) * 0.12 - 0.02);
    c.rotation.set(-Math.cos(a) * (0.9 + back * 0.6) - 0.2, 0, Math.sin(a) * 1.1); c.castShadow = true; hair.add(c);
  }
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 10, 0, TAU, 0, Math.PI * 0.55), hairM); top.position.y = 0.0; hair.add(top);
  // arms
  const arm = sx => {
    const sh = joint(chest, sx * 0.34, 0.08, 0);
    const up = capsule(0.088, 0.24, giM); sh.add(up);
    const el = joint(sh, 0, -0.34, 0);
    const fo = capsule(0.075, 0.22, gi2M); el.add(fo);
    const guard = taper(0.092, 0.08, 0.17, armorM); guard.position.y = -0.06; el.add(guard);
    const wr = joint(el, 0, -0.31, 0);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 10), skinM); hand.scale.set(0.9, 1.1, 0.75); hand.position.y = -0.04; hand.castShadow = true; wr.add(hand);
    return { sh, el, wr };
  };
  const LA = arm(-1), RA = arm(1);
  // legs
  const leg = sx => {
    const hp = joint(hips, sx * 0.13, -0.04, 0);
    const th = capsule(0.118, 0.32, giM); hp.add(th);
    const pants = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.155, 0.5, 18, 3, true), giM); pants.position.y = -0.24; pants.castShadow = true; pants.material.side = THREE.DoubleSide; hp.add(pants);
    const kp = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), armorM); kp.scale.set(1, 1.1, 0.7); kp.position.set(0, -0.47, 0.07); hp.add(kp);
    const kn = joint(hp, 0, -0.49, 0);
    const sh = capsule(0.092, 0.3, giM); kn.add(sh);
    const wrapM = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.085, 0.24, 14, 3), mat(P.wrap, 0.9, 0, { normalMap: cloth })); wrapM.position.y = -0.3; kn.add(wrapM);
    const an = joint(kn, 0, -0.47, 0);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.27, 2, 2, 3), bootM); foot.position.set(0, -0.04, 0.05); foot.castShadow = true; an.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), bootM); toe.scale.set(1, 0.7, 1); toe.position.set(0, -0.05, 0.16); an.add(toe);
    return { hp, kn, an };
  };
  const LL = leg(-1), RL = leg(1);
  // sword in the right hand
  const sword = new THREE.Group(); RA.wr.add(sword); sword.position.set(0, -0.06, 0.02); sword.rotation.x = Math.PI / 2;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.24, 10), mat(P.wrap, 0.9)); grip.position.y = -0.04; sword.add(grip);
  const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.018, 18), mat(0xd0a040, 0.3, 0.9)); tsuba.position.y = 0.09; sword.add(tsuba);
  const bladeShape = new THREE.Shape(); bladeShape.moveTo(-0.018, 0); bladeShape.lineTo(0.022, 0); bladeShape.quadraticCurveTo(0.03, 0.55, 0.0, 0.92); bladeShape.quadraticCurveTo(-0.012, 0.5, -0.018, 0);
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 16 }); bladeGeo.translate(0, 0.1, -0.003);
  const bladeM = mat(P.blade, P.flame ? 0.5 : 0.18, P.flame ? 0.2 : 1, { emissive: P.edge, emissiveIntensity: P.edgeI });
  const blade = new THREE.Mesh(bladeGeo, bladeM); blade.castShadow = true; sword.add(blade);
  const tip = new THREE.Object3D(); tip.position.y = 1.0; sword.add(tip); const base = new THREE.Object3D(); base.position.y = 0.16; sword.add(base);
  let flameLight = null; if (P.flame) { flameLight = new THREE.PointLight(0xff7a20, 4, 6, 2); flameLight.position.y = 0.6; sword.add(flameLight); }


  // ---- contact shadow: a soft dark blob that grounds the feet even where the shadow map is soft ----
  const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  blob.rotation.x = -Math.PI / 2; blob.userData.noAO = true; scene.add(blob);

  // ---- scarf: verlet cloth chain rendered as a ribbon ----
  const SN = 10, SLEN = 0.13, scarfPts = [], scarfOld = [];
  const anchor = new THREE.Object3D(); anchor.position.set(0, 0.02, -0.08); neck.add(anchor);
  for (let i = 0; i < SN; i++) { scarfPts.push(new THREE.Vector3(0, 1.8 - i * SLEN, -0.2)); scarfOld.push(scarfPts[i].clone()); }
  const scarfGeo = new THREE.BufferGeometry(); const sPos = new Float32Array(SN * 2 * 3), sIdx = []; for (let i = 0; i < SN - 1; i++) { const a = i * 2; sIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  scarfGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3)); scarfGeo.setIndex(sIdx);
  const scarf = new THREE.Mesh(scarfGeo, sashM); scarf.frustumCulled = false; scarf.castShadow = true; scene.add(scarf);

  // ---- sword trail ----
  const TN = 14, trail = [], tPos = new Float32Array(TN * 2 * 3), tA = new Float32Array(TN * 2), tIdx = [];
  for (let i = 0; i < TN - 1; i++) { const a = i * 2; tIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3)); trailGeo.setAttribute('aA', new THREE.BufferAttribute(tA, 1)); trailGeo.setIndex(tIdx);
  const trailMat = new THREE.ShaderMaterial({ transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uCol: { value: new THREE.Color(P.flame ? 0xff8a30 : 0x9fe6ff) } },
    vertexShader: 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ gl_FragColor = vec4(uCol * 1.4 * vA * vA, vA); }' });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat); trailMesh.frustumCulled = false; trailMesh.userData.noAO = true; scene.add(trailMesh);

  // ---- animation state ----
  let phase = 0, yaw = 0, t = 0, deadT = 0;
  const wTip = new THREE.Vector3(), wBase = new THREE.Vector3(), wAnchor = new THREE.Vector3(), tmp = new THREE.Vector3(), wind = new THREE.Vector3();
  const prevPos = new THREE.Vector3(); let havePrev = false;

  function setVisible(v) { root.visible = v; scarf.visible = v; blob.visible = v; trailMesh.visible = v; }

  function update(dt, s) {
    // s: { pos, faceX, faceZ, speed, dash, atk (0..1 or -1), hurt, dead, blink, ground(x,z) }
    t += dt;
    root.position.copy(s.pos);
    const targetYaw = Math.atan2(s.faceX, s.faceZ);
    let dy = targetYaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * Math.min(1, dt * 14);
    root.rotation.y = yaw;

    const sp = s.speed, mb = clamp(sp / 6, 0, 1), rb = clamp((sp - 7) / 8, 0, 1), dash = s.dash > 0 ? 1 : 0;
    // feet do not slide: the cycle advances by distance travelled (one full cycle = two steps of about 0.95 m)
    phase += sp * dt * TAU / (1.9 + rb * 0.7);
    const sL = Math.sin(phase), cL = Math.cos(phase), sR = -sL, cR = -cL;
    const legAmp = 0.55 * mb + 0.25 * rb, kneeAmp = 0.9 * mb + 0.6 * rb;
    const breath = Math.sin(t * 2.1) * (1 - mb);

    // legs: hip swing, knee lifts during the forward swing, ankle keeps the foot level on contact
    const legPose = (L, s1, c1) => {
      L.hp.rotation.x = -s1 * legAmp - dash * 0.9;
      L.kn.rotation.x = Math.max(0, c1) * kneeAmp + 0.06 + dash * 1.3 + (1 - mb) * 0.05;
      L.an.rotation.x = s1 * legAmp * 0.55 - Math.max(0, c1) * 0.25 * mb - dash * 0.4;
    };
    legPose(LL, sL, cL); legPose(RL, sR, cR);
    LL.hp.rotation.z = -0.04; RL.hp.rotation.z = 0.04;
    // body: bob twice per cycle, lean into speed, sway the hips, counter-rotate the chest
    body.position.y = -Math.abs(Math.cos(phase)) * 0.05 * mb + 0.02 * mb - dash * 0.32 + breath * 0.006;
    hips.rotation.y = sL * 0.18 * mb; chest.rotation.y = -sL * 0.24 * mb;
    hips.rotation.z = Math.sin(phase) * 0.04 * mb;
    spine.rotation.x = 0.06 * mb + 0.26 * rb + dash * 0.7 + (s.hurt > 0 ? -0.35 : 0);
    chest.scale.setScalar(1 + breath * 0.012);
    head.rotation.x = -spine.rotation.x * 0.55 + Math.sin(t * 0.7) * 0.03 * (1 - mb);
    head.rotation.y = Math.sin(t * 0.45) * 0.12 * (1 - mb);

    // arms: swing opposite the legs; the sword arm stays guarded
    LA.sh.rotation.set(sL * 0.6 * mb + (1 - mb) * 0.05 + dash * 1.2, 0, 0.12 + rb * 0.15);
    LA.el.rotation.set(-0.25 - rb * 0.9 - (1 - mb) * 0.1, 0, 0);
    let rx = -sL * 0.3 * mb - 0.35 + dash * 1.1, rz = -0.18, ry = 0, rel = -0.75 - rb * 0.5;
    let twist = 0;
    if (s.atk >= 0) {
      // slash: wind up behind the head, cut across and down, then recover
      const a = s.atk;
      if (a < 0.28) { const k = ease(a / 0.28); rx = lerp(rx, -2.5, k); rz = lerp(rz, -0.6, k); rel = lerp(rel, -1.2, k); twist = lerp(0, -0.55, k); }
      else if (a < 0.6) { const k = ease((a - 0.28) / 0.32); rx = lerp(-2.5, -0.45, k); rz = lerp(-0.6, 0.9, k); ry = lerp(0, 0.7, k); rel = lerp(-1.2, -0.1, k); twist = lerp(-0.55, 0.6, k); }
      else { const k = ease((a - 0.6) / 0.4); rx = lerp(-0.45, rx, k); rz = lerp(0.9, rz, k); ry = lerp(0.7, 0, k); rel = lerp(-0.1, rel, k); twist = lerp(0.6, 0, k); }
      LA.sh.rotation.x = lerp(LA.sh.rotation.x, -0.6, Math.sin(a * Math.PI)); LA.sh.rotation.z = 0.6 * Math.sin(a * Math.PI);
    }
    RA.sh.rotation.set(rx, ry, rz); RA.el.rotation.set(rel, 0, 0); RA.wr.rotation.set(0, 0, 0);
    chest.rotation.y += twist; hips.rotation.y += twist * 0.35;

    // death: fall and lie still
    if (s.dead) { deadT = Math.min(1, deadT + dt * 1.6); } else deadT = Math.max(0, deadT - dt * 3);
    body.rotation.x = -ease(deadT) * 1.45; body.position.y -= ease(deadT) * 0.75;

    // stick the feet to the terrain: the lower foot sets the body height
    if (s.ground) {
      root.updateMatrixWorld(true);
      LL.an.getWorldPosition(tmp); const gl = s.ground(tmp.x, tmp.z) - (tmp.y - 0.08);
      RL.an.getWorldPosition(tmp); const gr = s.ground(tmp.x, tmp.z) - (tmp.y - 0.08);
      body.position.y += clamp(Math.max(gl, gr), -0.25, 0.35) * (1 - deadT);
    }
    root.visible = !s.blink; scarf.visible = !s.blink;
    root.updateMatrixWorld(true);

    // contact shadow follows the feet and fades when airborne or crouched
    blob.position.set(s.pos.x, (s.ground ? s.ground(s.pos.x, s.pos.z) : s.pos.y) + 0.03, s.pos.z);
    blob.scale.setScalar(1 + mb * 0.25 + dash * 0.4); blob.material.opacity = 0.9 - dash * 0.3;

    // scarf cloth: verlet integration with gravity, wind and the hero's motion, two constraint passes
    anchor.getWorldPosition(wAnchor);
    const vel = havePrev ? tmp.copy(s.pos).sub(prevPos).divideScalar(Math.max(dt, 1e-4)) : tmp.set(0, 0, 0); prevPos.copy(s.pos); havePrev = true;
    wind.set(Math.sin(t * 1.3) * 0.8 + 1.2, Math.sin(t * 2.7) * 0.3, Math.cos(t * 0.9) * 0.6 - 0.4).addScaledVector(vel, -0.35);
    scarfPts[0].copy(wAnchor);
    for (let i = 1; i < SN; i++) {
      const p = scarfPts[i], o = scarfOld[i], vx = (p.x - o.x) * 0.96, vy = (p.y - o.y) * 0.96, vz = (p.z - o.z) * 0.96; o.copy(p);
      p.x += vx + wind.x * dt * dt * 6; p.y += vy - 9 * dt * dt * 0.7 + wind.y * dt * dt * 6; p.z += vz + wind.z * dt * dt * 6;
      const gy = s.ground ? s.ground(p.x, p.z) + 0.05 : -1e9; if (p.y < gy) p.y = gy;
    }
    for (let k = 0; k < 3; k++) for (let i = 1; i < SN; i++) { const a = scarfPts[i - 1], b = scarfPts[i], d = a.distanceTo(b) || 1e-5, f = (d - SLEN) / d; b.x -= (b.x - a.x) * f; b.y -= (b.y - a.y) * f; b.z -= (b.z - a.z) * f; }
    const side = tmp.set(Math.cos(yaw), 0, -Math.sin(yaw));
    for (let i = 0; i < SN; i++) { const w = 0.09 * (1 - i / SN * 0.4), p = scarfPts[i]; sPos.set([p.x - side.x * w, p.y, p.z - side.z * w, p.x + side.x * w, p.y, p.z + side.z * w], i * 6); }
    scarfGeo.attributes.position.needsUpdate = true; scarfGeo.computeVertexNormals(); scarfGeo.computeBoundingSphere();

    // sword trail: remember recent blade positions while slashing, fade them out after
    tip.getWorldPosition(wTip); base.getWorldPosition(wBase);
    trail.unshift([wTip.clone(), wBase.clone(), s.atk >= 0.2 && s.atk <= 0.7 ? t : -9]); if (trail.length > TN) trail.pop();
    for (let i = 0; i < TN; i++) { const e = trail[Math.min(i, trail.length - 1)]; tPos.set([e[0].x, e[0].y, e[0].z, e[1].x, e[1].y, e[1].z], i * 6); const a = Math.max(0, 1 - (t - e[2]) / 0.16) * (1 - i / TN); tA[i * 2] = a; tA[i * 2 + 1] = a * 0.2; }
    trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.aA.needsUpdate = true;
    if (flameLight) flameLight.intensity = 3 + Math.sin(t * 23) * 0.8 + Math.sin(t * 37) * 0.5;
  }
  return { root, update, setVisible, tipWorld: () => wTip, flame: P.flame, _parts: { scarf, trailMesh, blob } };
}
