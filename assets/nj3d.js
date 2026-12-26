// Ninja Quest 3D arena. The fighters stay as illustrated pictures in the page; this draws the world behind them
// in WebGL: PBR floor with roughness and emissive maps, a planar reflection, image-based lighting, soft shadows,
// atmospheric fog, GPU particles, bloom and ACES tone mapping. Invisible copies of the fighters follow the page
// pictures every frame, so they cast shadows and show up in the reflection.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Where the floor meets the scenery in each background picture, as a share of its height from the bottom.
const BACK_HORIZON = { sd: 0.3, dp: 0.36 };
const THEMES = {
  sd: { bg: 'assets/rooftop.webp', fog: 0xc98868, fogDensity: 0.011, floorOpacity: 0.62, sun: 0xffc48a, sunPos: [5, 5.5, 8], rim: 0xff9a5a, reflect: 0.34, env: 0.6, hemiSky: 0xffb385, hemiGround: 0x2a1d2c,
        floor: [118, 112, 108], floorRough: 0.6, emissive: 0xffa060, lava: false, ember: [1.0, 0.75, 0.45], emberCount: 700, emberRise: 0.25, exposure: 0.85, bloom: 0.5 },
  dp: { bg: 'assets/colosseum.webp', fog: 0x3a2228, fogDensity: 0.016, floorOpacity: 0.82, sun: 0xffa070, sunPos: [-5, 6, 8], rim: 0xff5a20, reflect: 0.3, env: 0.5, hemiSky: 0x8a6a9a, hemiGround: 0x3a1a0a,
        floor: [92, 88, 86], floorRough: 0.8, emissive: 0xff5a10, lava: true, ember: [1.0, 0.45, 0.12], emberCount: 1400, emberRise: 0.6, exposure: 1.05, bloom: 0.9 }
};

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Procedural texture set for the floor: albedo, roughness and (for the colosseum) an emissive lava-crack map.
function floorTextures(theme) {
  const N = 512, r = rng(theme.lava ? 7 : 3);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
  const alb = mk(), rough = mk(), emi = mk();
  const a = alb.getContext('2d'), g = rough.getContext('2d'), e = emi.getContext('2d');
  const [fr, fg, fb] = theme.floor;
  a.fillStyle = `rgb(${fr},${fg},${fb})`; a.fillRect(0, 0, N, N);
  g.fillStyle = `rgb(${Math.round(theme.floorRough * 255)},0,0)`; g.fillStyle = `rgb(0,${Math.round(theme.floorRough * 255)},0)`; g.fillRect(0, 0, N, N);
  e.fillStyle = '#000'; e.fillRect(0, 0, N, N);
  // grain and stains
  for (let i = 0; i < 9000; i++) {
    const x = r() * N, y = r() * N, s = 1 + r() * 3, v = (r() - 0.5) * 50;
    a.fillStyle = `rgba(${fr + v},${fg + v},${fb + v},0.35)`; a.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 40; i++) {
    const x = r() * N, y = r() * N, rad = 10 + r() * 60;
    const grd = a.createRadialGradient(x, y, 0, x, y, rad); grd.addColorStop(0, 'rgba(20,16,18,0.25)'); grd.addColorStop(1, 'rgba(20,16,18,0)');
    a.fillStyle = grd; a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    // puddles are smoother (lower roughness = green channel)
    if (!theme.lava && r() < 0.6) { const pg = g.createRadialGradient(x, y, 0, x, y, rad); pg.addColorStop(0, 'rgba(0,25,0,0.95)'); pg.addColorStop(1, 'rgba(0,25,0,0)'); g.fillStyle = pg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  }
  // slab joints
  a.strokeStyle = 'rgba(25,20,22,0.55)'; a.lineWidth = 3; g.strokeStyle = 'rgb(0,240,0)'; g.lineWidth = 3;
  const step = theme.lava ? 64 : 128;
  for (let p = 0; p <= N; p += step) { for (const ctx of [a, g]) { ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, N); ctx.moveTo(0, p); ctx.lineTo(N, p); ctx.stroke(); } }
  if (theme.lava) {
    // glowing cracks: random walks, drawn dark in albedo and bright in the emissive map
    for (let k = 0; k < 18; k++) {
      let x = r() * N, y = r() * N, ang = r() * Math.PI * 2; const pts = [[x, y]];
      for (let s = 0; s < 40; s++) { ang += (r() - 0.5) * 0.9; x += Math.cos(ang) * 9; y += Math.sin(ang) * 9; pts.push([x, y]); }
      const w = 1.5 + r() * 3;
      for (const [ctx, col, lw] of [[a, 'rgba(15,6,4,0.95)', w + 3], [e, 'rgba(255,120,30,1)', w], [e, 'rgba(255,220,120,1)', w * 0.4]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.beginPath(); pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.stroke();
      }
    }
    e.filter = 'blur(2px)'; e.drawImage(emi, 0, 0); e.filter = 'none';
  }
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: tex(alb, true), roughnessMap: tex(rough, false), emissiveMap: theme.lava ? tex(emi, true) : null };
}

// GPU particles: every ember's motion is computed in the vertex shader from its seed and the time.
function makeEmbers(count, color, rise) {
  const geo = new THREE.BufferGeometry(), r = rng(11);
  const seed = new Float32Array(count * 4), pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { seed.set([r(), r(), r(), r()], i * 4); }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Vector3(...color) }, uRise: { value: rise }, uFloor: { value: 0 }, uPix: { value: 1 } },
    vertexShader: `
      attribute vec4 aSeed; uniform float uTime, uRise, uFloor, uPix; varying float vA;
      void main(){
        float life = 6.0 + aSeed.w * 6.0;
        float t = mod(uTime * (0.5 + aSeed.z) * uRise + aSeed.x * life, life);
        vec3 p = vec3((aSeed.x - 0.5) * 22.0, uFloor + t * 1.1, -14.0 + aSeed.y * 18.0);
        p.x += sin(uTime * (0.6 + aSeed.z) + aSeed.y * 20.0) * 0.6;
        p.z += cos(uTime * 0.4 + aSeed.x * 30.0) * 0.4;
        vA = smoothstep(0.0, 0.8, t) * (1.0 - t / life) * (0.6 + 0.4 * sin(uTime * 6.0 + aSeed.w * 40.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uPix * (1.2 + aSeed.z * 2.4) * (12.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor * 3.0 * a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; return pts;
}

// Hit sparks: one burst slot per Points object, driven by a start time and an origin uniform.
function makeBurst(count) {
  const geo = new THREE.BufferGeometry(), r = rng(29);
  const dir = new Float32Array(count * 4), pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const th = r() * Math.PI * 2, ph = (r() - 0.3) * Math.PI * 0.9, sp = 2 + r() * 5;
    dir.set([Math.cos(th) * Math.cos(ph) * sp, Math.abs(Math.sin(ph)) * sp + 1.5, Math.sin(th) * Math.cos(ph) * sp * 0.5, r()], i * 4);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uAge: { value: 99 }, uOrigin: { value: new THREE.Vector3() }, uColor: { value: new THREE.Vector3(1, 0.7, 0.3) }, uPix: { value: 1 } },
    vertexShader: `
      attribute vec4 aDir; uniform float uAge, uPix; uniform vec3 uOrigin; varying float vA;
      void main(){
        float t = uAge * (0.7 + aDir.w * 0.6);
        vec3 p = uOrigin + aDir.xyz * t - vec3(0.0, 4.9 * t * t, 0.0);
        vA = clamp(1.0 - t / 0.9, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uPix * (2.0 + aDir.w * 3.0) * (12.0 / -mv.z) * vA;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.1, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor * 5.0 * a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; return pts;
}

// An invisible stand-in for a fighter picture: casts a cut-out shadow and appears in the floor reflection.
function makeProxy() {
  const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0, 0.5, 0);
  const hue = { value: new THREE.Matrix3() };
  const mat = new THREE.MeshStandardMaterial({ transparent: false, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, metalness: 0 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uHue = hue;
    sh.fragmentShader = 'uniform mat3 uHue;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = clamp(uHue * diffuseColor.rgb, 0.0, 1.0);');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.5, side: THREE.DoubleSide });
  mesh.castShadow = true; mesh.visible = false;
  mat.colorWrite = !!window.NJ3D_DEBUG; mat.depthWrite = !!window.NJ3D_DEBUG;   // drawn only inside the reflection, see below
  return { mesh, mat, hue, src: '', deg: 0 };
}
function hueMatrix(deg, m) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  m.set(0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072);
}

export function create(opts = {}) {
  const canvas = document.createElement('canvas'); canvas.className = 'nj-3dc'; canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 2, 0.1, 120);
  camera.position.set(0, 1.5, 9.5); camera.lookAt(0, 1.1, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const loader = new THREE.TextureLoader();
  const texCache = {};
  const loadTex = src => texCache[src] || (texCache[src] = new Promise(res => loader.load(src, t => { t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, () => res(null))));

  const sun = new THREE.DirectionalLight(0xffffff, 3.2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.5, far: 40 }); sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0xffffff, 1.6); rim.position.set(0, 3, -10); scene.add(rim);   // back light, no shadow
  const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.2); scene.add(hemi);

  const world = new THREE.Group(); scene.add(world);
  const reflector = new Reflector(new THREE.PlaneGeometry(80, 60), { textureWidth: 1024, textureHeight: 512, color: 0x8a8a8a, clipBias: 0.003 });
  reflector.rotation.x = -Math.PI / 2; world.add(reflector);
  // See-through mirror: the floor in the background picture shows through, with the reflection on top.
  reflector.material.uniforms.uAlpha = { value: 0.4 };
  reflector.material.fragmentShader = 'uniform float uAlpha;\n' + reflector.material.fragmentShader.replace('blendOverlay( base.rgb, color ), 1.0 )', 'blendOverlay( base.rgb, color ), uAlpha )');
  reflector.material.vertexShader = 'varying float vFade;\n' + reflector.material.vertexShader.replace('vUv = textureMatrix * vec4( position, 1.0 );', 'vUv = textureMatrix * vec4( position, 1.0 );\n vFade = smoothstep( -16.0, -3.0, ( modelMatrix * vec4( position, 1.0 ) ).z );');
  reflector.material.fragmentShader = 'varying float vFade;\n' + reflector.material.fragmentShader.replace('color ), uAlpha )', 'color ), uAlpha * vFade )');
  reflector.material.transparent = true; reflector.material.depthWrite = false; reflector.renderOrder = 1;
  // Wet film added on top: black albedo with additive blending, so it only adds specular glints (roughness map) and glowing cracks (emissive map).
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, metalness: 0.0, envMapIntensity: 0.5, fog: false, opacity: 0.45 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), floorMat); floor.rotation.x = -Math.PI / 2; floor.renderOrder = 2; world.add(floor);
  // Shadow catcher: draws only the shadows, on top of the wet floor and its reflection.
  const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), new THREE.ShadowMaterial({ opacity: 0.62, color: 0x140a0a }));
  shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.receiveShadow = true; shadowCatcher.renderOrder = 3; world.add(shadowCatcher);
  const backdropMat = new THREE.MeshBasicMaterial({ fog: false });
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backdropMat); world.add(backdrop);
  const props = new THREE.Group(); world.add(props);

  let embers = null; const bursts = [0, 1, 2, 3].map(() => makeBurst(260)); bursts.forEach(b => scene.add(b)); let burstIdx = 0;
  const proxies = { hero: makeProxy(), boss: makeProxy() }; scene.add(proxies.hero.mesh, proxies.boss.mesh);
  // The page already shows the fighters, so their stand-ins draw nothing in the main view (but still cast shadows)
  // and switch on only while the floor reflection is being rendered.
  const reflectBefore = reflector.onBeforeRender;
  reflector.onBeforeRender = function (...args) {
    const on = v => { for (const p of [proxies.hero, proxies.boss]) { p.mat.colorWrite = v || !!window.NJ3D_DEBUG; p.mat.depthWrite = v || !!window.NJ3D_DEBUG; } };
    on(true); try { reflectBefore.apply(this, args); } finally { on(false); }
  };

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 128), 0.7, 0.55, 0.82); composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let theme = null, arena = null, raf = 0, last = 0, t0 = performance.now(), floorY = 0, W = 0, H = 0, lavaPulse = null;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), tmp = new THREE.Vector3(), ndc = new THREE.Vector2();
  function toWorld(px, py, z) { ndc.set(px / W * 2 - 1, -(py / H) * 2 + 1); ray.setFromCamera(ndc, camera); plane.constant = -z; return ray.ray.intersectPlane(plane, tmp) ? tmp.clone() : new THREE.Vector3(); }

  async function setTheme(tk) {
    if (theme === tk) return; theme = tk; const T = THEMES[tk];
    scene.fog = new THREE.FogExp2(T.fog, T.fogDensity);
    sun.color.set(T.sun); sun.position.set(...T.sunPos); rim.color.set(T.rim); sun.target.position.set(0, 0, 0);
    hemi.color.set(T.hemiSky); hemi.groundColor.set(T.hemiGround);
    renderer.toneMappingExposure = T.exposure; bloom.strength = T.bloom;
    const ft = floorTextures(T);
    Object.assign(floorMat, { roughnessMap: ft.roughnessMap, roughness: 1, emissiveMap: ft.emissiveMap, emissive: new THREE.Color(ft.emissiveMap ? T.emissive : 0x000000), emissiveIntensity: ft.emissiveMap ? 2.2 : 0 });
    floorMat.needsUpdate = true; lavaPulse = ft.emissiveMap ? floorMat : null;
    reflector.material.uniforms.color.value.set(0x7f7f7f); reflector.material.uniforms.uAlpha.value = T.reflect; scene.environmentIntensity = T.env;
    props.clear(); buildProps(T);
    if (embers) { scene.remove(embers); embers.geometry.dispose(); embers.material.dispose(); }
    embers = makeEmbers(T.emberCount, T.ember, T.emberRise); scene.add(embers);
    const bg = await loadTex(T.bg);
    if (theme !== tk) return;
    if (bg) {
      backdropMat.map = bg; backdropMat.needsUpdate = true; layoutBackdrop();
      const eq = bg.clone(); eq.mapping = THREE.EquirectangularReflectionMapping; eq.needsUpdate = true;
      const env = pmrem.fromEquirectangular(eq).texture; if (scene.environment) scene.environment.dispose(); scene.environment = env;
    }
  }
  function buildProps(T) {
    // Rooftop: a low parapet with a warm light strip. Colosseum: glowing lava channels on both sides.
    const z = -7;
    if (!T.lava) {
    } else {
      // warm lava light from both sides
      for (const x of [-6.5, 6.5]) {
        const glow = new THREE.PointLight(0xff7a30, 2.5, 9, 1.6); glow.position.set(x, floorY + 1.0, -3); props.add(glow);
      }
    }
  }
  function layoutBackdrop() {
    const img = backdropMat.map && backdropMat.map.image; if (!img || !W) return;
    // Fill the view at the back of the floor, with the picture's lower part tucked behind the 3D floor.
    const z = -26, dist = camera.position.z - z, h = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;
    const w = h * camera.aspect, ar = img.width / img.height; let bw = w * 1.1, bh = bw / ar; if (bh < h * 1.25) { bh = h * 1.25; bw = bh * ar; }
    backdrop.scale.set(bw, bh, 1); backdrop.position.set(0, floorY + bh * (0.5 - BACK_HORIZON[theme]), z);
  }
  function resize() {
    if (!arena) return; const w = arena.clientWidth, h = arena.clientHeight; if (!w || !h || (w === W && h === H)) return;
    W = w; H = h; renderer.setSize(W, H, false); composer.setSize(W, H); bloom.resolution.set(W / 2, H / 2);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    floorY = toWorld(W / 2, H - 16, 0).y; floor.position.y = floorY; shadowCatcher.position.y = floorY + 0.004; reflector.position.y = floorY - 0.002;
    props.clear(); if (theme) buildProps(THEMES[theme]);
    sun.target.position.set(0, floorY, 0); layoutBackdrop();
    const pr = renderer.getPixelRatio(); if (embers) { embers.material.uniforms.uFloor.value = floorY; embers.material.uniforms.uPix.value = pr * H / 300; }
    bursts.forEach(b => b.material.uniforms.uPix.value = pr * H / 300);
  }
  function syncProxy(p, img) {
    if (!img || !img.isConnected) { p.mesh.visible = false; return; }
    const ar = arena.getBoundingClientRect(), r = img.getBoundingClientRect();
    if (!r.width || !r.height) { p.mesh.visible = false; return; }
    const cx = r.left + r.width / 2 - ar.left, bottom = toWorld(cx, r.bottom - ar.top, 0), top = toWorld(cx, r.top - ar.top, 0), side = toWorld(r.right - ar.left, r.bottom - ar.top, 0);
    if (bottom.y - floorY < 0.6) bottom.y = floorY;   // standing fighters touch the floor; jumping ones lift off
    p.mesh.position.copy(bottom); p.mesh.scale.set(Math.abs(side.x - bottom.x) * 2, top.y - bottom.y, 1);
    const flip = getComputedStyle(img).transform; p.mesh.scale.x *= /matrix\(-1/.test(flip) ? -1 : 1;
    const src = img.currentSrc || img.src;
    if (src !== p.src) { p.src = src; loadTex(src).then(t => { if (t && p.src === src) { p.mat.map = t; p.mesh.customDepthMaterial.map = t; p.mat.needsUpdate = true; p.mesh.customDepthMaterial.needsUpdate = true; } }); }
    const m = /hue-rotate\((-?[\d.]+)deg\)/.exec(img.style.filter || ''); const deg = m ? +m[1] : 0;
    if (deg !== p.deg) { p.deg = deg; } hueMatrix(p.deg, p.hue.value);
    p.mesh.visible = !!p.mat.map;
  }
  function frame(now) {
    raf = 0;
    if (!arena || !canvas.isConnected || document.hidden) { stop(); return; }
    raf = requestAnimationFrame(frame);
    if (now - last < 15) return;
    // Auto quality: if frames are slow, lower the resolution, then drop the reflection, so weaker laptops stay smooth.
    if (last && !window.NJ3D_NOAUTO) { const dt = now - last; slow = slow * 0.95 + (dt > 40 ? 0.05 : 0); if (slow > 0.6) { slow = 0; if (quality > 0) { quality--; applyQuality(); } else if (++slowStrikes >= 3 && opts.onSlow) opts.onSlow(); } }
    last = now;
    resize();
    const fy = toWorld(W / 2, H - 16, 0).y; if (Math.abs(fy - floorY) > 0.01) { floorY = fy; floor.position.y = floorY; shadowCatcher.position.y = floorY + 0.004; reflector.position.y = floorY - 0.002; sun.target.position.set(0, floorY, 0); props.clear(); buildProps(THEMES[theme]); if (embers) embers.material.uniforms.uFloor.value = floorY; }
    const t = (now - t0) / 1000;
    if (embers) embers.material.uniforms.uTime.value = t;
    bursts.forEach(b => { b.material.uniforms.uAge.value += 1 / 60; });
    if (lavaPulse) lavaPulse.emissiveIntensity = 2.0 + Math.sin(t * 1.7) * 0.5 + Math.sin(t * 4.3) * 0.2;
    syncProxy(proxies.hero, arena.querySelector('#njHero img'));
    syncProxy(proxies.boss, arena.querySelector('#njBoss img'));
    composer.render();
  }
  let quality = 2, slow = 0, slowStrikes = 0;
  function applyQuality() {
    const base = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(quality === 2 ? base : quality === 1 ? Math.min(base, 1) : 0.75);
    reflector.visible = quality > 0; bloom.enabled = quality > 0;
    W = H = 0; resize();
  }
  function start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && arena && canvas.isConnected) start(); });

  if (window.NJ3D_DEBUG) window.__nj3d = { THREE, scene, renderer, sun, proxies, floor, shadowCatcher, reflector, composer, camera };
  return {
    attach(el, tk) {
      if (arena !== el || !canvas.isConnected || canvas.parentNode !== el) { arena = el; W = H = 0; el.insertBefore(canvas, el.firstChild); }
      el.classList.add('nj-3d'); setTheme(tk === 'dp' ? 'dp' : 'sd'); start();
    },
    detach() { stop(); if (arena) arena.classList.remove('nj-3d'); canvas.remove(); arena = null; },
    burst(side, color) {
      if (!arena || !W) return;
      const b = bursts[burstIdx++ % bursts.length], el = arena.querySelector(side === 'left' ? '#njHero img' : '#njBoss img');
      let o = new THREE.Vector3(side === 'left' ? -2 : 2, floorY + 1, 0);
      if (el) { const ar = arena.getBoundingClientRect(), r = el.getBoundingClientRect(); o = toWorld(r.left + r.width / 2 - ar.left, r.top + r.height * 0.45 - ar.top, 0.3); }
      b.material.uniforms.uOrigin.value.copy(o); b.material.uniforms.uAge.value = 0;
      const c = new THREE.Color(color || '#ffb347'); b.material.uniforms.uColor.value.set(c.r, c.g, c.b);
    },
    get canvas() { return canvas; },
    get quality() { return quality; },
    debug() { const f = p => ({ visible: p.mesh.visible, pos: p.mesh.position.toArray().map(v => +v.toFixed(2)), scale: p.mesh.scale.toArray().map(v => +v.toFixed(2)) }); return { floorY: +floorY.toFixed(2), W, H, hero: f(proxies.hero), boss: f(proxies.boss) }; }
  };
}
