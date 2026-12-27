// Killer Paras's over-the-shoulder draw and sheathe, the blade's energy ribbon and the embers as it clears the scabbard.
//
// The draw is timed like an anime keyframe, never at a flat speed: a quick reach over the right shoulder, a 2-frame
// tension hold as the hilt clicks free, then an explosive pull arc that snaps into the fighting stance. The right arm is
// driven by two-bone IK on top of whatever the body is doing (idle, run or sprint), so the draw layers over movement.
// The sword itself is one mesh on one bone: it moves from the scabbard socket to the hand at the click, and back at the
// clack when the guard locks home.
import * as THREE from 'three';
import { drawRing, sheatheClack } from './foley.js';

const easeOutCubic = t => 1 - Math.pow(1 - t, 3), easeOutExpo = t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)), easeInOut = t => t * t * (3 - 2 * t);
const FRAME = 1 / 30;
// draw: reach, hold (2 frames), pull, settle; sheathe: lift, slide home, settle (seconds)
export const DRAW = { reach: 0.13, hold: 2 * FRAME, pull: 0.1, settle: 0.16 };
export const SHEATHE = { lift: 0.17, slide: 0.08, settle: 0.16 };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion();

// rotate a bone so that the world direction `from` (from its origin) turns to `to`, blended by w
function aimBone(bone, from, to, w) {
  if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
  _q.setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  bone.getWorldQuaternion(_wq); bone.parent.getWorldQuaternion(_pq);
  _q2.copy(_pq).invert().multiply(_q).multiply(_wq);   // the new local rotation
  bone.quaternion.slerp(_q2, w); bone.updateMatrixWorld(true);
}
// two-bone IK: put the hand at `target`, keeping the elbow in the plane the animation already bends it in
function solveArm(upper, fore, hand, target, w) {
  const S = upper.getWorldPosition(_a), E = fore.getWorldPosition(_b), H = hand.getWorldPosition(_c);
  const la = S.distanceTo(E), lb = E.distanceTo(H), toT = _d.copy(target).sub(S); let d = toT.length();
  if (d < 1e-4) return; d = Math.min(d, la + lb - 1e-3);
  const dir = toT.normalize(), pole = _e.copy(E).sub(S); pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0).addScaledVector(dir, -dir.y);
  pole.normalize();
  const x = (la * la - lb * lb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, la * la - x * x));
  const E2 = _f.copy(S).addScaledVector(dir, x).addScaledVector(pole, h);
  aimBone(upper, E.clone().sub(S), E2.clone().sub(S), w);
  const E3 = fore.getWorldPosition(new THREE.Vector3()), H3 = hand.getWorldPosition(new THREE.Vector3());
  aimBone(fore, H3.sub(E3), target.clone().sub(E3), w);
}

// ---------- the energy ribbon along the blade edge ----------
const N = 14, SUB = 4, M = (N - 1) * SUB + 1;   // samples kept (about a fifth of a second), drawn as a smooth curve with SUB points per sample
function makeTrail(scene) {
  const pos = new Float32Array(M * 2 * 3), info = new Float32Array(M * 2 * 2), idx = [];
  for (let i = 0; i < M - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('info', new THREE.BufferAttribute(info, 2)); g.setIndex(idx);
  // normal (not additive) blending, so the ribbon stays a saturated cobalt even against a bright sky; values above 1 feed the bloom
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uCore: { value: new THREE.Color(0.015, 0.1, 1.0) }, uEdge: { value: new THREE.Color(0.75, 0.97, 1.0) } },
    vertexShader: `attribute vec2 info; varying vec2 vI; void main(){ vI = info; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // info.x: age along the ribbon (0 newest, 1 oldest) times its strength; info.y: 0 at the guard, 1 at the edge tip
    fragmentShader: `uniform vec3 uCore, uEdge; varying vec2 vI;
      void main(){ float age = clamp(vI.x, 0.0, 1.0), s = vI.y;
        float fade = pow(1.0 - age, 1.6) * smoothstep(0.0, 0.25, s);
        vec3 c = mix(uCore * 1.7, uEdge * 2.3, smoothstep(0.7, 0.98, s));   // cobalt core, white-cyan cutting edge: just bright enough to bloom
        gl_FragColor = vec4(c, fade * 0.8); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.userData.noAO = true; scene.add(mesh);
  const base = [], tip = [], str = []; for (let i = 0; i < N; i++) { base.push(new THREE.Vector3()); tip.push(new THREE.Vector3()); str.push(0); }
  let filled = 0;
  const cr = (p0, p1, p2, p3, u, out) => {   // Catmull-Rom between p1 and p2
    const u2 = u * u, u3 = u2 * u;
    return out.set(0, 0, 0).addScaledVector(p0, -0.5 * u3 + u2 - 0.5 * u).addScaledVector(p1, 1.5 * u3 - 2.5 * u2 + 1).addScaledVector(p2, -1.5 * u3 + 2 * u2 + 0.5 * u).addScaledVector(p3, 0.5 * u3 - 0.5 * u2);
  };
  const vb = new THREE.Vector3(), vt = new THREE.Vector3();
  return {
    mesh,
    push(b, t, s) {   // newest sample first
      base.unshift(base.pop().copy(b)); tip.unshift(tip.pop().copy(t)); str.unshift(s); str.pop(); filled = Math.min(N, filled + 1);
      const K = i => Math.min(Math.max(i, 0), filled - 1);
      for (let j = 0; j < M; j++) {
        const f = j / SUB, i = Math.floor(f), u = f - i;
        cr(base[K(i - 1)], base[K(i)], base[K(i + 1)], base[K(i + 2)], u, vb); cr(tip[K(i - 1)], tip[K(i)], tip[K(i + 1)], tip[K(i + 2)], u, vt);
        pos.set([vb.x, vb.y, vb.z], j * 6); pos.set([vt.x, vt.y, vt.z], j * 6 + 3);
        const st = str[K(i)] * (1 - u) + str[K(i + 1)] * u, age = 1 - (1 - j / (M - 1)) * st;   // weak samples count as old
        info.set([age, 0], j * 4); info.set([age, 1], j * 4 + 2);
      }
      g.attributes.position.needsUpdate = true; g.attributes.info.needsUpdate = true;
      mesh.visible = str.some(v => v > 0.02);
    },
    reset() { filled = 0; str.fill(0); mesh.visible = false; },
  };
}

// ---------- blue embers as the blade clears the scabbard ----------
const EM = 48;
function makeEmbers(scene) {
  const pos = new Float32Array(EM * 3), life = new Float32Array(EM), vel = []; for (let i = 0; i < EM; i++) vel.push(new THREE.Vector3());
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('life', new THREE.BufferAttribute(life, 1));
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: `attribute float life; varying float vL; void main(){ vL = life; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = (1.2 + 2.8 * life) * (6.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vL; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p); if (vL <= 0.0 || d > 0.5) discard;
      float a = smoothstep(0.5, 0.0, d) * vL; gl_FragColor = vec4(mix(vec3(0.05, 0.3, 2.4), vec3(0.9, 1.9, 3.0), vL * vL) * a, a); }` });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.userData.noAO = true; scene.add(pts);
  return {
    burst(at, dir) {
      for (let i = 0; i < EM; i++) {
        pos.set([at.x, at.y, at.z], i * 3); life[i] = 0.6 + Math.random() * 0.4;
        vel[i].set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(2.2).addScaledVector(dir, 2.5 + Math.random() * 2.5);
      }
    },
    update(dt) {
      let any = false;
      for (let i = 0; i < EM; i++) {
        if (life[i] <= 0) continue; any = true;
        life[i] = Math.max(0, life[i] - dt * 1.9); vel[i].multiplyScalar(Math.exp(-dt * 3.5)); vel[i].y -= dt * 1.2;
        pos[i * 3] += vel[i].x * dt; pos[i * 3 + 1] += vel[i].y * dt; pos[i * 3 + 2] += vel[i].z * dt;
      }
      g.attributes.position.needsUpdate = true; g.attributes.life.needsUpdate = true; pts.visible = any;
    },
  };
}

// ---------- the controller ----------
// bones: the hero's bones by name; place(on) moves the one sword between the hand and the scabbard socket
export function makeSwordDraw({ bones, scene, place, isArmed }) {
  const up = bones.upperarmR, fore = bones.forearmR, hand = bones.handR, sword = bones.sword, sheath = bones.sheath;
  if (!up || !fore || !hand || !sword || !sheath) return null;
  const trail = makeTrail(scene), embers = makeEmbers(scene);
  let mode = null, t = 0, clicked = false;
  const from = new THREE.Vector3(), hilt = new THREE.Vector3(), aim = new THREE.Vector3(), ctrl = new THREE.Vector3(), tmp = new THREE.Vector3(), H = new THREE.Vector3();
  const lastTip = new THREE.Vector3(), lastBase = new THREE.Vector3(); let hasLast = false;
  const hiltPos = out => { sheath.updateMatrixWorld(true); return sheath.localToWorld(out.set(0, -0.05, 0)); };   // the grip, just above the scabbard mouth
  const bez = (a, c, b, s, out) => out.copy(a).multiplyScalar((1 - s) * (1 - s)).addScaledVector(c, 2 * (1 - s) * s).addScaledVector(b, s * s);

  function start(m) { mode = m; t = 0; clicked = false; }
  // called after the body's own animation, before springs: lays the arm motion over it
  function update(dt, root) {
    embers.update(dt);
    if (mode) {
      t += dt; root.updateMatrixWorld(true);
      hand.getWorldPosition(H);                      // where the animation wants the hand: the stance the draw ends in
      hiltPos(hilt); const S = up.getWorldPosition(tmp.clone());
      const grab = hilt.clone().addScaledVector(S.clone().sub(hilt).normalize(), 0.05);   // the hand closes just short of the grip centre
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      ctrl.copy(grab).addScaledVector(fwd, 0.35).add(tmp.set(0, 0.32, 0));   // the pull sweeps up and over the shoulder, then forward
      let w = 1;
      if (mode === 'draw') {
        const T = DRAW, t1 = T.reach, t2 = t1 + T.hold, t3 = t2 + T.pull, t4 = t3 + T.settle;
        if (t < t1) aim.lerpVectors(H, grab, easeOutCubic(t / t1));
        else if (t < t2) aim.copy(grab).addScaledVector(fwd, -0.012);   // tension: the hilt pressed back as it clicks free
        else { if (!clicked) { clicked = true; place(true); drawRing(); embers.burst(hilt, fwd.clone().add(tmp.set(0, 0.6, 0)).normalize()); trail.reset(); hasLast = false; }
               bez(grab, ctrl, H, easeOutExpo(Math.min(1, (t - t2) / T.pull)), aim); }
        if (t > t3) w = 1 - easeInOut(Math.min(1, (t - t3) / T.settle));
        if (t >= t4) mode = null;
      } else {
        const T = SHEATHE, t1 = T.lift, t2 = t1 + T.slide, t3 = t2 + T.settle;
        if (t < t1) bez(H, ctrl, grab, easeInOut(t / t1), aim);
        else if (t < t2) aim.copy(grab).addScaledVector(fwd, 0.01);    // the blade slides home
        else { if (!clicked) { clicked = true; place(false); sheatheClack(); embers.burst(hilt, tmp.set(0, 1, 0).clone()); } aim.copy(grab); }
        if (t > t2) w = 1 - easeInOut(Math.min(1, (t - t2) / T.settle));
        if (t >= t3) mode = null;
      }
      if (w > 0.001) solveArm(up, fore, hand, aim, w);
    }
    // the ribbon follows the blade whenever it is drawn, as bright as it is fast
    if (isArmed()) {
      sword.updateMatrixWorld(true);
      const b = sword.localToWorld(new THREE.Vector3(0, 0.5, 0)), tp = sword.localToWorld(new THREE.Vector3(0, 0.97, 0));
      const sp = hasLast ? tp.distanceTo(lastTip) / Math.max(dt, 1e-3) : 0; lastTip.copy(tp); lastBase.copy(b); hasLast = true;
      trail.push(b, tp, Math.min(1, Math.max(0, (sp - 2.5) / 6)) * (mode === 'sheathe' ? 0.35 : 1));   // the sheathe is a quiet move
    } else if (hasLast) { trail.reset(); hasLast = false; }
  }
  return {
    update,
    draw() { if (!mode && !isArmed()) start('draw'); },
    sheathe() { if (!mode && isArmed()) start('sheathe'); },
    snap(on) { mode = null; if (on !== isArmed()) { place(on); if (on) { drawRing(0.25); embers.burst(hiltPos(hilt), new THREE.Vector3(0, 1, 0)); } } },   // an attack that cannot wait for the draw
    get busy() { return !!mode; },
    get mode() { return mode; },
    trail, embers,
  };
}
