// Jolt Physics (JoltPhysics.js, MIT) for Dojo World: a ragdoll that takes over the hero's skeleton when the hero
// falls, and crates and barrels by the houses that the hero can shove, slash and blast across the ground.
// Jolt loads only when the world needs it, and only the ground near those bodies is given to the physics world.
import * as THREE from 'three';
let joltP = null;
const loadJolt = () => joltP || (joltP = import('../vendor/jolt/jolt-physics.wasm.js').then(m => m.default()));

export async function createPhysics(height) {
  const Jolt = await loadJolt();
  const STATIC = 0, MOVING = 1, RAGDOLL = 2, PLAYER = 3;
  const settings = new Jolt.JoltSettings(); settings.mMaxWorkerThreads = 1;
  const pairs = new Jolt.ObjectLayerPairFilterTable(4);
  pairs.EnableCollision(STATIC, MOVING); pairs.EnableCollision(STATIC, RAGDOLL); pairs.EnableCollision(MOVING, MOVING); pairs.EnableCollision(MOVING, RAGDOLL); pairs.EnableCollision(MOVING, PLAYER);
  const bpStatic = new Jolt.BroadPhaseLayer(0), bpMoving = new Jolt.BroadPhaseLayer(1), bpi = new Jolt.BroadPhaseLayerInterfaceTable(4, 2);
  bpi.MapObjectToBroadPhaseLayer(STATIC, bpStatic); for (const l of [MOVING, RAGDOLL, PLAYER]) bpi.MapObjectToBroadPhaseLayer(l, bpMoving);
  settings.mObjectLayerPairFilter = pairs; settings.mBroadPhaseLayerInterface = bpi;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(bpi, 2, pairs, 4);
  const jolt = new Jolt.JoltInterface(settings); Jolt.destroy(settings);
  const system = jolt.GetPhysicsSystem(), bi = system.GetBodyInterface();
  const V = (x, y, z) => new Jolt.Vec3(x, y, z), RV = (x, y, z) => new Jolt.RVec3(x, y, z), Q = q => new Jolt.Quat(q.x, q.y, q.z, q.w);
  function body(shape, pos, quat, motion, layer, opts = {}) {
    const cs = new Jolt.BodyCreationSettings(shape, RV(pos.x, pos.y, pos.z), Q(quat || new THREE.Quaternion()), motion, layer);
    if (opts.friction != null) cs.mFriction = opts.friction; if (opts.restitution != null) cs.mRestitution = opts.restitution;
    if (opts.linDamp != null) cs.mLinearDamping = opts.linDamp; if (opts.angDamp != null) cs.mAngularDamping = opts.angDamp;
    const b = bi.CreateBody(cs); Jolt.destroy(cs); bi.AddBody(b.GetID(), motion === Jolt.EMotionType_Static ? Jolt.EActivation_DontActivate : Jolt.EActivation_Activate); return b;
  }
  // the ground as a static triangle patch, made once per 16 m cell when something physical arrives there
  const grounds = new Set();
  let lastCell = '';
  function groundAt(x, z) {
    const C = 16, gx = Math.floor(x / C), gz = Math.floor(z / C); if (gx * 100003 + gz === lastCell) return; lastCell = gx * 100003 + gz;   // same 16 m cell as last time: nothing new to build
    for (let a = gx - 1; a <= gx + 1; a++) for (let c = gz - 1; c <= gz + 1; c++) {
      const key = a + ',' + c; if (grounds.has(key)) continue; grounds.add(key);
      const tl = new Jolt.TriangleList(), S = 2, n = C / S, x0 = a * C, z0 = c * C, P = (i, j) => V(x0 + i * S, height(x0 + i * S, z0 + j * S), z0 + j * S);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { tl.push_back(new Jolt.Triangle(P(i, j), P(i, j + 1), P(i + 1, j + 1))); tl.push_back(new Jolt.Triangle(P(i, j), P(i + 1, j + 1), P(i + 1, j))); }
      const ss = new Jolt.MeshShapeSettings(tl), sh = ss.Create().Get(); body(sh, { x: 0, y: 0, z: 0 }, null, Jolt.EMotionType_Static, STATIC, { friction: 0.8 }); Jolt.destroy(tl);
    }
  }
  function staticBox(cx, cy, cz, hx, hy, hz, yaw) {
    body(new Jolt.BoxShape(V(hx, hy, hz), 0.05), { x: cx, y: cy, z: cz }, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), Jolt.EMotionType_Static, STATIC);
  }
  // the hero as a kinematic capsule that pushes loose props out of the way
  const playerBody = body(new Jolt.CapsuleShape(0.55, 0.38), { x: 0, y: -50, z: 0 }, null, Jolt.EMotionType_Kinematic, PLAYER);
  const props = [];
  function addProp(mesh, kind, x, z, yaw) {
    groundAt(x, z);
    const hgt = kind === 'barrel' ? 0.5 : 0.42, y = height(x, z) + hgt + 0.02;
    const shape = kind === 'barrel' ? new Jolt.CylinderShape(0.5, 0.36, 0.05) : new Jolt.BoxShape(V(0.42, 0.42, 0.42), 0.04);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const b = body(shape, { x, y, z }, q, Jolt.EMotionType_Dynamic, MOVING, { friction: 0.7, restitution: 0.15, linDamp: 0.15, angDamp: 0.2 });
    mesh.position.set(x, y, z); mesh.quaternion.copy(q); props.push({ mesh, b }); return b;
  }
  // knock props away from a point: a slash (short reach, facing) or a Ki blast (round)
  const tv = new THREE.Vector3();
  function impulse(x, y, z, radius, strength, dirX = 0, dirZ = 0) {
    for (const p of props) {
      const P = p.b.GetPosition(); tv.set(P.GetX() - x, P.GetY() - y, P.GetZ() - z); const d = tv.length(); if (d > radius) continue;
      if (dirX || dirZ) { if (tv.x * dirX + tv.z * dirZ < 0) continue; tv.x += dirX * 1.5; tv.z += dirZ * 1.5; }
      tv.normalize(); const k = strength * (1 - d / radius * 0.6) * (kindMass(p));
      bi.AddImpulse(p.b.GetID(), V(tv.x * k, (tv.y + 0.6) * k, tv.z * k)); bi.ActivateBody(p.b.GetID());
    }
  }
  const kindMass = () => 1;
  // the hero leaning into a crate or barrel: shove it along at walking pace (velocity change, so any mass slides)
  function shove(p, dx, dz, speed) {
    const m = 1 / Math.max(1e-4, p.b.GetMotionProperties().GetInverseMass()), k = m * Math.min(3.2, speed) * 0.08;
    bi.AddImpulse(p.b.GetID(), V(dx * k, 0.05 * k, dz * k)); bi.ActivateBody(p.b.GetID());
  }

  // ---------- ragdoll ----------
  const RD = [   // body name, start bone, end bone (or null: a length along the bone), radius, bones it drives
    ['pelvis', 'hips', 'spine', 0.15, ['hips']], ['torso', 'spine', 'neck', 0.16, ['spine', 'chest']], ['head', 'neck', 'head', 0.12, ['neck', 'head'], 0.28],
    ['uarmL', 'upperarmL', 'forearmL', 0.055, ['upperarmL']], ['farmL', 'forearmL', 'handL', 0.05, ['forearmL', 'handL'], 0.3],
    ['uarmR', 'upperarmR', 'forearmR', 0.055, ['upperarmR']], ['farmR', 'forearmR', 'handR', 0.05, ['forearmR', 'handR'], 0.3],
    ['thighL', 'thighL', 'shinL', 0.08, ['thighL']], ['shinL', 'shinL', 'footL', 0.065, ['shinL', 'footL'], 0.12],
    ['thighR', 'thighR', 'shinR', 0.08, ['thighR']], ['shinR', 'shinR', 'footR', 0.065, ['shinR', 'footR'], 0.12],
  ];
  const JOINTS = [['torso', 'pelvis', 'spine', 0.5, 0.35], ['head', 'torso', 'neck', 0.7, 0.6], ['uarmL', 'torso', 'upperarmL', 1.3, 0.8], ['uarmR', 'torso', 'upperarmR', 1.3, 0.8],
    ['farmL', 'uarmL', 'forearmL', 1.2, 0.3], ['farmR', 'uarmR', 'forearmR', 1.2, 0.3], ['thighL', 'pelvis', 'thighL', 0.9, 0.4], ['thighR', 'pelvis', 'thighR', 0.9, 0.4],
    ['shinL', 'thighL', 'shinL', 1.1, 0.2], ['shinR', 'thighR', 'shinR', 1.1, 0.2]];
  let rag = null;
  const wa = new THREE.Vector3(), wb = new THREE.Vector3(), dir = new THREE.Vector3(), Yax = new THREE.Vector3(0, 1, 0), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion();
  function ragdollStart(bones, push) {
    if (rag) ragdollStop();
    if (!RD.every(r => bones[r[1]])) return false;
    bones.hips.updateWorldMatrix(true, true);
    const parts = {}, drive = [];
    for (const [name, a, b, r, drives, len] of RD) {
      bones[a].getWorldPosition(wa); if (b && bones[b] && !len) bones[b].getWorldPosition(wb); else { bones[a].getWorldQuaternion(qa); wb.copy(Yax).applyQuaternion(qa).multiplyScalar(len || 0.2).add(wa); }
      dir.subVectors(wb, wa); const L = Math.max(0.05, dir.length()); dir.normalize();
      const q0 = new THREE.Quaternion().setFromUnitVectors(Yax, dir), mid = wa.clone().add(wb).multiplyScalar(0.5);
      const half = Math.max(0.01, L / 2 - r * 0.6);
      groundAt(mid.x, mid.z);
      const bd = body(new Jolt.CapsuleShape(half, r), mid, q0, Jolt.EMotionType_Dynamic, RAGDOLL, { friction: 0.9, linDamp: 0.05, angDamp: 0.6 });
      bi.SetLinearVelocity(bd.GetID(), V(push.x, push.y, push.z));
      parts[name] = { b: bd, q0, p0: mid.clone() };
      for (const bn of drives) { const bo = bones[bn]; bo.getWorldQuaternion(qa); drive.push({ bone: bo, part: parts[name], bq0: qa.clone(), bp0: bo.getWorldPosition(new THREE.Vector3()) }); }
    }
    const cons = [];
    for (const [child, parent, at, cone, twist] of JOINTS) {
      const s = new Jolt.SwingTwistConstraintSettings(); s.mSpace = Jolt.EConstraintSpace_WorldSpace;
      bones[at].getWorldPosition(wa); const c = parts[child];
      dir.copy(Yax).applyQuaternion(c.q0); const plane = new THREE.Vector3(1, 0, 0).applyQuaternion(c.q0);
      s.mPosition1 = RV(wa.x, wa.y, wa.z); s.mPosition2 = RV(wa.x, wa.y, wa.z);
      s.mTwistAxis1 = V(dir.x, dir.y, dir.z); s.mTwistAxis2 = V(dir.x, dir.y, dir.z); s.mPlaneAxis1 = V(plane.x, plane.y, plane.z); s.mPlaneAxis2 = V(plane.x, plane.y, plane.z);
      s.mNormalHalfConeAngle = cone; s.mPlaneHalfConeAngle = cone * 0.7; s.mTwistMinAngle = -twist; s.mTwistMaxAngle = twist;
      const con = s.Create(parts[parent].b, c.b); system.AddConstraint(con); cons.push(con);
    }
    rag = { parts, drive, cons }; return true;
  }
  const bq = new THREE.Quaternion(), bp = new THREE.Vector3();
  function ragdollApply() {   // copy the bodies' motion onto the bones, parents first
    if (!rag) return;
    for (const d of rag.drive) {
      const R = d.part.b.GetRotation(), P = d.part.b.GetPosition();
      bq.set(R.GetX(), R.GetY(), R.GetZ(), R.GetW());
      qb.copy(bq).multiply(qa.copy(d.part.q0).invert());               // how far the body has turned since the fall began
      const worldQ = qa.copy(qb).multiply(d.bq0);
      const par = d.bone.parent; par.updateWorldMatrix(true, false); par.getWorldQuaternion(qp);
      d.bone.quaternion.copy(qp.invert().multiply(worldQ));
      if (d.bone.name === 'hips') {
        bp.copy(d.bp0).sub(d.part.p0).applyQuaternion(qb).add(wa.set(P.GetX(), P.GetY(), P.GetZ()));
        d.bone.position.copy(par.worldToLocal(bp));
      }
      d.bone.updateMatrixWorld(true);
    }
  }
  function ragdollStop() {
    if (!rag) return;
    for (const c of rag.cons) system.RemoveConstraint(c);
    for (const p of Object.values(rag.parts)) { bi.RemoveBody(p.b.GetID()); bi.DestroyBody(p.b.GetID()); }
    rag = null;
  }
  const stepPos = new Jolt.RVec3(0, 0, 0), stepRot = new Jolt.Quat(0, 0, 0, 1);
  function step(dt, playerPos) {
    // the kinematic capsule's target is written into one reused position and rotation: a new Jolt vector each step
    // was never freed (WebAssembly memory) and gave the browser garbage to clean up 60 times a second
    if (playerPos) { groundAt(playerPos.x, playerPos.z); stepPos.Set(playerPos.x, playerPos.y + 0.95, playerPos.z); bi.MoveKinematic(playerBody.GetID(), stepPos, stepRot, Math.max(dt, 1 / 120)); }
    jolt.Step(Math.min(dt, 1 / 30), dt > 1 / 55 ? 2 : 1);
    // only a crate or barrel that is still moving needs its mesh moved; a resting one would make two throwaway wrappers a step
    for (const p of props) { if (!p.b.IsActive()) continue; const P = p.b.GetPosition(), R = p.b.GetRotation(); p.mesh.position.set(P.GetX(), P.GetY(), P.GetZ()); p.mesh.quaternion.set(R.GetX(), R.GetY(), R.GetZ(), R.GetW()); }
  }
  return { Jolt, step, staticBox, addProp, impulse, shove, ragdollStart, ragdollApply, ragdollStop, get ragdoll() { return !!rag; }, props };
}
