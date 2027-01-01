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
export const DRAW = { reach: 0.13, hold: 2 * FRAME, pull: 0.14, settle: 0.16 };
export const SHEATHE = { lift: 0.17, slide: 0.14, settle: 0.16 };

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
// (or, with a hint, swung toward that world direction: hw 0..1)
export function solveArm(upper, fore, hand, target, w, hint = null, hw = 0) {
  const S = upper.getWorldPosition(_a), E = fore.getWorldPosition(_b), H = hand.getWorldPosition(_c);
  const la = S.distanceTo(E), lb = E.distanceTo(H), toT = _d.copy(target).sub(S); let d = toT.length();
  if (d < 1e-4) return; d = Math.min(d, la + lb - 1e-3);
  const dir = toT.normalize(), pole = _e.copy(E).sub(S); pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0).addScaledVector(dir, -dir.y);
  pole.normalize();
  if (hint && hw > 0) { const hp = hint.clone().addScaledVector(dir, -hint.dot(dir)); if (hp.lengthSq() > 1e-6) pole.lerp(hp.normalize(), hw).normalize(); }
  const x = (la * la - lb * lb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, la * la - x * x));
  const E2 = _f.copy(S).addScaledVector(dir, x).addScaledVector(pole, h);
  aimBone(upper, E.clone().sub(S), E2.clone().sub(S), w);
  const E3 = fore.getWorldPosition(new THREE.Vector3()), H3 = hand.getWorldPosition(new THREE.Vector3());
  aimBone(fore, H3.sub(E3), target.clone().sub(E3), w);
}

// ---------- the wind-slash along the blade edge: a thin smear of displaced air and steel glint, not an energy ribbon ----------
const N = 16, SUB = 4, M = (N - 1) * SUB + 1, LIFE = 0.15;   // samples kept (up to LIFE seconds of the blade's path), drawn as a smooth curve with SUB points per sample
function makeTrail(parent) {
  const pos = new Float32Array(M * 2 * 3), info = new Float32Array(M * 2 * 2), idx = [];
  for (let i = 0; i < M - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('info', new THREE.BufferAttribute(info, 2)); g.setIndex(idx);
  // pale and mostly see-through: a faint grey smear of the blade's path, brightest in thin streaks at the cutting edge,
  // never bright enough to bloom (the realistic look keeps glow for fire and the sun)
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uCore: { value: new THREE.Color(0.62, 0.64, 0.66) }, uEdge: { value: new THREE.Color(0.96, 0.95, 0.92) } },
    vertexShader: `attribute vec2 info; varying vec2 vI; void main(){ vI = info; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // info.x: age along the ribbon (0 newest, 1 oldest) times its strength; info.y: 0 at the guard, 1 at the edge tip
    fragmentShader: `uniform vec3 uCore, uEdge; varying vec2 vI;
      void main(){ float age = clamp(vI.x, 0.0, 1.0), s = vI.y;
        float fade = (1.0 - smoothstep(0.45, 1.0, age)) * smoothstep(0.1, 0.5, s), edge = smoothstep(0.7, 0.98, s);
        float streak = 0.85 + 0.15 * sin(s * 30.0 + age * 6.0);   // fine lines of moving air along the arc
        vec3 c = mix(uCore, uEdge, edge);
        gl_FragColor = vec4(c, fade * mix(0.07, 0.38, edge) * streak); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.userData.noAO = true; parent.add(mesh);   // in the hero's own space: running never smears it
  const base = [], tip = [], str = [], tm = []; for (let i = 0; i < N; i++) { base.push(new THREE.Vector3()); tip.push(new THREE.Vector3()); str.push(0); tm.push(-1e9); }
  let filled = 0;
  const cr = (p0, p1, p2, p3, u, out) => {   // Catmull-Rom between p1 and p2
    const u2 = u * u, u3 = u2 * u;
    return out.set(0, 0, 0).addScaledVector(p0, -0.5 * u3 + u2 - 0.5 * u).addScaledVector(p1, 1.5 * u3 - 2.5 * u2 + 1).addScaledVector(p2, -1.5 * u3 + 2 * u2 + 0.5 * u).addScaledVector(p3, 0.5 * u3 - 0.5 * u2);
  };
  const vb = new THREE.Vector3(), vt = new THREE.Vector3();
  return {
    mesh,
    push(b, t, s, now) {   // newest sample first; b and t in the hero's own space
      base.unshift(base.pop().copy(b)); tip.unshift(tip.pop().copy(t)); str.unshift(s); str.pop(); tm.unshift(now); tm.pop(); filled = Math.min(N, filled + 1);
      while (filled > 1 && now - tm[filled - 1] > LIFE) filled--;   // keep a fixed time span, so one slow frame cannot stretch it
      const K = i => Math.min(Math.max(i, 0), filled - 1);
      for (let j = 0; j < M; j++) {
        const f = j / SUB, i = Math.floor(f), u = f - i;
        cr(base[K(i - 1)], base[K(i)], base[K(i + 1)], base[K(i + 2)], u, vb); cr(tip[K(i - 1)], tip[K(i)], tip[K(i + 1)], tip[K(i + 2)], u, vt);
        const ti = tm[K(i)] * (1 - u) + tm[K(i + 1)] * u, st = str[K(i)] * (1 - u) + str[K(i + 1)] * u, age = Math.min(1, 1 - (1 - (now - ti) / LIFE) * st);   // old or weak samples fade
        vb.lerp(vt, Math.min(0.85, age * 0.9));   // the tail narrows toward the edge
        pos.set([vb.x, vb.y, vb.z], j * 6); pos.set([vt.x, vt.y, vt.z], j * 6 + 3);
        info.set([age, 0], j * 4); info.set([age, 1], j * 4 + 2);
      }
      g.attributes.position.needsUpdate = true; g.attributes.info.needsUpdate = true;
      mesh.visible = filled > 1 && str.slice(0, filled).some(v => v > 0.02);
    },
    reset() { filled = 0; str.fill(0); tm.fill(-1e9); mesh.visible = false; },
  };
}

// ---------- a few small sparks where the steel scrapes the scabbard mouth ----------
const EM = 20;
function makeEmbers(scene) {
  const pos = new Float32Array(EM * 3), life = new Float32Array(EM), vel = []; for (let i = 0; i < EM; i++) vel.push(new THREE.Vector3());
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('life', new THREE.BufferAttribute(life, 1));
  // tiny, short-lived and warm, like real sparks off steel: no halo, only just bright enough to catch the eye
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: THREE.NormalBlending,   // not additive: over a bright sky additive sparks wash out to white
    vertexShader: `attribute float life; varying float vL; void main(){ vL = life; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = max(3.0, (2.5 + 3.5 * life) * (4.0 / -mv.z)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vL; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p); if (vL <= 0.0 || d > 0.5) discard;
      float core = smoothstep(0.5, 0.0, d); float fade = min(1.0, vL * 2.0);
      vec3 c = mix(vec3(0.62, 0.17, 0.04), vec3(1.0, 0.58, 0.2), vL);   // orange-hot when new, cooling to dull red
      gl_FragColor = vec4(c, core * fade); }` });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.userData.noAO = true; scene.add(pts);
  return {
    burst(at, dir, along) {   // along: optional second point, so they spray off the whole blade length between the two
      for (let i = 0; i < EM; i++) {
        const f = along ? Math.random() : 0; pos.set([at.x + (along ? (along.x - at.x) * f : 0), at.y + (along ? (along.y - at.y) * f : 0), at.z + (along ? (along.z - at.z) * f : 0)], i * 3); life[i] = 0.6 + Math.random() * 0.4;
        vel[i].set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(2.0).addScaledVector(dir, 1.0 + Math.random() * 1.5);
      }
    },
    update(dt) {
      let any = false;
      for (let i = 0; i < EM; i++) {
        if (life[i] <= 0) continue; any = true;
        life[i] = Math.max(0, life[i] - dt * 3.2); vel[i].multiplyScalar(Math.exp(-dt * 2.5)); vel[i].y -= dt * 6.0;
        pos[i * 3] += vel[i].x * dt; pos[i * 3 + 1] += vel[i].y * dt; pos[i * 3 + 2] += vel[i].z * dt;
      }
      g.attributes.position.needsUpdate = true; g.attributes.life.needsUpdate = true; pts.visible = any;
    },
  };
}

// ---------- the controller ----------
// The blade travels along the scabbard's own line: on the draw the hand pulls it straight up out of the mouth, and only
// then turns it into the stance; on the sheathe it is turned onto that line first and slid straight home. A clipping
// plane at the scabbard mouth hides the steel that is still inside.
const MOUTH = 0.135, SLIDE = 0.26;   // scabbard mouth along the socket bone's axis; how far the blade slides along it before it turns
export function makeSwordDraw({ bones, scene, root, heldP, heldQ, place, isArmed }) {
  const up = bones.upperarmR, fore = bones.forearmR, hand = bones.handR, sword = bones.sword, sheath = bones.sheath;
  if (!up || !fore || !hand || !sword || !sheath) return null;
  const trail = makeTrail(root), embers = makeEmbers(scene);
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);   // set at the mouth while the blade is inside, far away otherwise
  let mode = null, t = 0, clicked = false, rang = false, now = 0;
  const H = new THREE.Vector3(), aim = new THREE.Vector3(), ctrl = new THREE.Vector3(), tmp = new THREE.Vector3(), S = new THREE.Vector3();
  const axisUp = new THREE.Vector3(), mouth = new THREE.Vector3(), sheathQ = new THREE.Quaternion(), handQ = new THREE.Quaternion(), wq = new THREE.Quaternion(), wp = new THREE.Vector3();
  const hm = new THREE.Matrix4(), lm = new THREE.Matrix4(), dummyS = new THREE.Vector3();
  const animHQ = new THREE.Quaternion(), hs = new THREE.Vector3(), heldWP = new THREE.Vector3(), heldWQ = new THREE.Quaternion(), sP = new THREE.Vector3(), sQ = new THREE.Quaternion();
  const elbowHint = new THREE.Vector3(), gripQ = new THREE.Quaternion(), tmpQ = new THREE.Quaternion(), heldQinv = heldQ.clone().invert();
  const lastP = new THREE.Vector3(), lastQ = new THREE.Quaternion(), curP = new THREE.Vector3(), curQ = new THREE.Quaternion(), ip = new THREE.Vector3(), iq = new THREE.Quaternion();
  let hasLast = false;
  const frame = () => { sheath.updateMatrixWorld(true); sheath.getWorldQuaternion(sheathQ); axisUp.set(0, -1, 0).applyQuaternion(sheathQ); sheath.localToWorld(mouth.set(0, MOUTH, 0)); };
  const axisPoint = (d, out) => sheath.localToWorld(out.set(0, -d, 0));        // the sword's grip centre, slid d metres out along the scabbard
  const bez = (a, c, b, u, out) => out.copy(a).multiplyScalar((1 - u) * (1 - u)).addScaledVector(c, 2 * (1 - u) * u).addScaledVector(b, u * u);
  // place the sword (a child of the hand while drawn) at a world position and rotation
  function setSwordWorld(p, q) {
    hand.updateMatrixWorld(true); hm.copy(hand.matrixWorld).invert();
    lm.compose(p, q, dummyS.set(1, 1, 1)).premultiply(hm); lm.decompose(sword.position, sword.quaternion, dummyS); sword.updateMatrixWorld(true);
  }
  function heldWorld(outP, outQ) { hand.getWorldQuaternion(handQ); outQ.copy(handQ).multiply(heldQ); hand.localToWorld(outP.copy(heldP)); }
  function clip(on) { if (on) clipPlane.setFromNormalAndCoplanarPoint(axisUp, mouth); else clipPlane.set(tmp.set(0, 1, 0), 1e6); }
  function start(m) { mode = m; t = 0; clicked = false; rang = false; }

  // called after the body's own animation, before springs: lays the arm and blade motion over it
  function update(dt) {
    embers.update(dt); now += dt;
    if (mode) {
      t += dt; root.updateMatrixWorld(true); frame();
      hand.getWorldPosition(H); hand.getWorldQuaternion(animHQ); hand.getWorldScale(hs);   // where the animation wants the hand: the stance the draw ends in
      heldWorld(heldWP, heldWQ);                         // and where the sword sits in that stance
      up.getWorldPosition(S);
      const rq = root.getWorldQuaternion(new THREE.Quaternion());
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rq), right = new THREE.Vector3(-1, 0, 0).applyQuaternion(rq);   // right: the sword side
      const p0 = axisPoint(0, new THREE.Vector3()), pOut = axisPoint(SLIDE, new THREE.Vector3());
      let w = 1, swordMode = null, k = 0, d = 0, hk = 1, hw = 1;   // hw: how far the elbow is swung out to the side, clear of the head and the blade; hk: how far the hand has turned into its grip
      if (mode === 'draw') {
        const T = DRAW, t1 = T.reach, t2 = t1 + T.hold, t3 = t2 + T.pull, t4 = t3 + T.settle, split = 0.55;
        if (t < t1) { hk = easeOutCubic(t / t1); hw = hk; sP.copy(p0); sQ.copy(sheathQ); }
        else {
          if (!clicked) { clicked = true; place(true); }       // the hand closes on the grip: the one sword is now the hand's
          if (!rang) { rang = true; drawRing(); }              // the scrape starts with the slide, the ring lands as it clears
          if (t < t2) { d = -0.008; swordMode = 'axis'; }      // tension: pressed home as it clicks free
          else {
            const u = Math.min(1, (t - t2) / T.pull);
            if (u < split) { const a = u / split; d = SLIDE * a * a; swordMode = 'axis';   // accelerating: its speed carries into the arc
              if (a > 0.6 && !embersFired) { embersFired = true; embers.burst(mouth, axisUp.clone().add(fwd).normalize(), axisPoint(d - 0.15, new THREE.Vector3())); } }
            else { const v = easeOutExpo((u - split) / (1 - split));
                   // from the top of the slide the blade sweeps out to the sword side and forward, clear of the face
                   ctrl.copy(pOut).addScaledVector(fwd, 0.4).addScaledVector(right, 0.35).add(tmp.set(0, 0.05, 0));
                   bez(pOut, ctrl, heldWP, v, sP); swordMode = 'turn'; k = 1 - v; hw = k; }
          }
        }
        if (t > t3) w = 1 - easeInOut(Math.min(1, (t - t3) / T.settle));
        if (t >= t4) { mode = null; embersFired = false; }
      } else {
        const T = SHEATHE, t1 = T.lift, t2 = t1 + T.slide, t3 = t2 + T.settle;
        // the lift swings out past the elbow and back over the shoulder (never across the face or through the arm),
        // turning the blade onto the scabbard line early
        if (t < t1) { const u = easeInOut(t / t1);
          ctrl.copy(pOut).addScaledVector(fwd, -0.1).addScaledVector(right, 0.3).add(tmp.set(0, 0.08, 0));
          bez(heldWP, ctrl, pOut, u, sP); swordMode = 'turn'; k = easeOutCubic(Math.min(1, t / (t1 * 0.6))); hw = easeInOut(u); }
        else if (t < t2) { d = SLIDE * (1 - easeInOut((t - t1) / T.slide)); swordMode = 'axis'; }
        else { if (!clicked) { clicked = true; place(false); } sP.copy(p0); sQ.copy(sheathQ); }
        if (!rang && t >= t2 - 0.13) { rang = true; sheatheClack(); }   // its clack lands as the guard locks home
        if (t > t2) w = 1 - easeInOut(Math.min(1, (t - t2) / T.settle));
        if (t >= t3) mode = null;
      }
      if (swordMode === 'axis') { axisPoint(d, sP); sQ.copy(sheathQ); }
      else if (swordMode === 'turn') sQ.copy(heldWQ).slerp(sheathQ, k);
      // the hand always holds the hilt the way it does in the stance (index finger under the guard): its rotation and
      // position follow from where the sword has to be
      gripQ.copy(sQ).multiply(heldQinv); gripQ.slerp(animHQ, 1 - hk);
      aim.copy(heldP).multiply(hs).applyQuaternion(tmpQ.copy(sQ).multiply(heldQinv)).negate().add(sP).lerp(H, 1 - hk);
      if (w > 0.001) {
        solveArm(up, fore, hand, aim, w, elbowHint.copy(right).addScaledVector(fwd, 0.35).add(tmp.set(0, -0.15, 0)), hw);
        hand.parent.getWorldQuaternion(tmpQ).invert(); hand.quaternion.copy(tmpQ.multiply(animHQ.clone().slerp(gripQ, w))); hand.updateMatrixWorld(true);
      }
      // the blade: along the scabbard line while it slides, then turning between that line and the grip
      if (isArmed() && swordMode) {   // the mouth hides the steel inside only while the grip is still on the scabbard line
        const off = tmp.copy(sP).sub(mouth); off.addScaledVector(axisUp, -off.dot(axisUp));
        setSwordWorld(sP, sQ); clip(swordMode === 'axis' || (k > 0.5 && off.length() < 0.15)); }
      else { if (isArmed()) { sword.position.copy(heldP); sword.quaternion.copy(heldQ); } clip(false); }
    }
    // the ribbon follows the blade whenever it is drawn, as bright as it is fast; poses between frames are filled in
    if (isArmed()) {
      root.updateMatrixWorld(true); sword.updateMatrixWorld(true);
      lm.copy(root.matrixWorld).invert().multiply(sword.matrixWorld); lm.decompose(curP, curQ, dummyS);   // the sword in the hero's own space
      if (!hasLast) { lastP.copy(curP); lastQ.copy(curQ); hasLast = true; }
      const SUBS = 4;
      for (let i = 1; i <= SUBS; i++) {
        const f = i / SUBS; ip.lerpVectors(lastP, curP, f); iq.slerpQuaternions(lastQ, curQ, f);
        const b = new THREE.Vector3(0, 0.7, 0).applyQuaternion(iq).add(ip), tp = new THREE.Vector3(0, 0.97, 0).applyQuaternion(iq).add(ip);
        const sp = tp.distanceTo(tmp.set(0, 0.97, 0).applyQuaternion(i === 1 ? lastQ : iq.clone().slerpQuaternions(lastQ, curQ, (i - 1) / SUBS)).add(i === 1 ? lastP : ip.clone().lerpVectors(lastP, curP, (i - 1) / SUBS))) / Math.max(dt / SUBS, 1e-4);
        trail.push(b, tp, Math.min(1, Math.max(0, (sp - 1.5) / 4)) * (mode === 'sheathe' ? 0 : 1), now - dt * (1 - f));   // only the swing counts, not the run; the sheathe is quiet
      }
      lastP.copy(curP); lastQ.copy(curQ);
    } else if (hasLast) { trail.reset(); hasLast = false; }
  }
  let embersFired = false;
  return {
    update, clipPlane,
    draw() { if (!mode && !isArmed()) start('draw'); },
    sheathe() { if (!mode && isArmed()) start('sheathe'); },
    snap(on) { mode = null; clip(false); if (isArmed()) { sword.position.copy(heldP); sword.quaternion.copy(heldQ); }
      if (on !== isArmed()) { place(on); if (on) { drawRing(0.25); frame(); embers.burst(mouth, new THREE.Vector3(0, 1, 0)); } } },   // an attack that cannot wait for the draw
    get busy() { return !!mode; },
    get mode() { return mode; },
    trail, embers,
  };
}
