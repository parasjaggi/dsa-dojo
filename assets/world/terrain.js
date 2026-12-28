// Terrain heightfield with hydraulic erosion, GPU grass, god rays and aerial perspective.
import * as THREE from 'three';
import { rng, fbm } from './gfx.js';

// ---------- heightfield + hydraulic erosion ----------
// The base shape comes from noise and the level design (flat roads and clearings, hills beyond them).
// Then thousands of simulated raindrops run downhill, picking up soil on steep slopes and dropping it where they slow,
// which carves gullies and ridges the way water does on real hills. Roads and clearings are masked so they stay walkable.
export function buildHeightfield(bounds, cellFn, res = 1.5, drops = 70000) {
  const x0 = bounds.x0, z0 = bounds.z0, nx = Math.ceil((bounds.x1 - x0) / res) + 1, nz = Math.ceil((bounds.z1 - z0) / res) + 1;
  const H = new Float32Array(nx * nz), M = new Float32Array(nx * nz), D = new Float32Array(nx * nz), out = [0, 0, 0];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; cellFn(x0 + i * res, z0 + j * res, out); H[k] = out[0]; M[k] = out[1]; D[k] = out[2]; }
  const raw = H.slice();
  erode(H, nx, nz, drops, res);
  for (let k = 0; k < H.length; k++) H[k] = raw[k] + (H[k] - raw[k]) * M[k];
  // gentle smoothing of the eroded result to remove single-cell pits
  const T = H.slice();
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (M[k] > 0) H[k] = T[k] * 0.6 + (T[k - 1] + T[k + 1] + T[k - nx] + T[k + nx]) * 0.1; }
  const sample = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (x - x0) / res)), fz = Math.max(0, Math.min(nz - 1.001, (z - z0) / res)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * nx + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + nx] * (1 - u) + H[k + nx + 1] * u) * v;
  };
  // how much water cut into (negative) or piled onto (positive) the ground here; used to colour gullies and silt
  const wear = (x, z) => { const fx = Math.max(0, Math.min(nx - 1, Math.round((x - x0) / res))), fz = Math.max(0, Math.min(nz - 1, Math.round((z - z0) / res))), k = fz * nx + fx; return H[k] - raw[k]; };
  return { H, D, nx, nz, x0, z0, res, sample, wear };
}
function erode(H, nx, nz, drops, res) {
  const r = rng(1234), inertia = 0.06, capF = 5, minCap = 0.01, dep = 0.3, ero = 0.35, evap = 0.015, grav = 4, life = 40;
  const hg = (px, pz) => { const i = px | 0, j = pz | 0, u = px - i, v = pz - j, k = j * nx + i; const a = H[k], b = H[k + 1], c = H[k + nx], d = H[k + nx + 1]; return [a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v, (b - a) * (1 - v) + (d - c) * v, (c - a) * (1 - u) + (d - b) * u]; };
  for (let n = 0; n < drops; n++) {
    let px = 1 + r() * (nx - 3), pz = 1 + r() * (nz - 3), dx = 0, dz = 0, sp = 1, w = 1, sed = 0;
    for (let l = 0; l < life; l++) {
      const i = px | 0, j = pz | 0, u = px - i, v = pz - j, k = j * nx + i, [h, gx, gz] = hg(px, pz);
      dx = dx * inertia - gx * (1 - inertia); dz = dz * inertia - gz * (1 - inertia); const len = Math.hypot(dx, dz); if (len < 1e-6) break; dx /= len; dz /= len;
      px += dx; pz += dz; if (px < 1 || pz < 1 || px > nx - 2 || pz > nz - 2) break;
      const dh = hg(px, pz)[0] - h, cap = Math.max(-dh * sp * w * capF, minCap);
      if (sed > cap || dh > 0) {
        const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * dep; sed -= amt;
        H[k] += amt * (1 - u) * (1 - v); H[k + 1] += amt * u * (1 - v); H[k + nx] += amt * (1 - u) * v; H[k + nx + 1] += amt * u * v;
      } else {
        const amt = Math.min((cap - sed) * ero, -dh); sed += amt;
        // erosion brush: take soil from a 3x3 neighbourhood, weighted toward the centre
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const wgt = (a === 0 && b === 0) ? 0.36 : (a === 0 || b === 0) ? 0.1 : 0.06; H[k + b * nx + a] -= amt * wgt; }
      }
      sp = Math.sqrt(Math.max(0, sp * sp + dh * grav)); w *= 1 - evap;
    }
  }
}
// The heightfield as a GPU texture so grass blades can find the ground: R = height, G = grass density, B/A unused.
export function heightTexture(hf) {
  const { nx, nz, x0, z0, res, H, D } = hf, data = new Float32Array(nx * nz * 4);
  for (let k = 0; k < nx * nz; k++) { data[k * 4] = H[k]; data[k * 4 + 1] = D[k]; }
  const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
  return { tex: t, info: new THREE.Vector4(x0, z0, res, 0), size: new THREE.Vector2(nx, nz) };
}
// Biome colour map so grass takes on the colour of each land.
export function colorTexture(hf, colorFn) {
  const { nx, nz, x0, z0, res } = hf, step = 3, w = Math.ceil(nx / step), h = Math.ceil(nz / step), data = new Uint8Array(w * h * 4), c = new THREE.Color();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { colorFn(x0 + i * step * res, z0 + j * step * res, c); const k = (j * w + i) * 4; data[k] = c.r * 255; data[k + 1] = c.g * 255; data[k + 2] = c.b * 255; data[k + 3] = 255; }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// ---------- GPU grass ----------
// One instanced mesh of grass blades that travels with the player. Each blade wraps around inside a square field,
// reads ground height and density from the heightfield texture, takes its colour from the biome map,
// sways in the wind, and glows when the low sun shines through it.
// opts.width: blade width (the realistic look uses thin blades); opts.dry: how much the tips fade to straw
export function makeGrass(ht, colTex, count = 26000, field = 64, opts = {}) {
  const seg = 4, pos = [], uv = [], bw = opts.width || 0.07;
  for (let s = 0; s <= seg; s++) { const t = s / seg, w = bw * (1 - t * 0.85); pos.push(-w, t, 0, w, t, 0); uv.push(0, t, 1, t); }
  const idx = []; for (let s = 0; s < seg; s++) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.InstancedBufferGeometry(); geo.setIndex(idx); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const r = rng(808), off = new Float32Array(count * 4); for (let i = 0; i < count; i++) off.set([r(), r(), r(), r()], i * 4);
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); geo.instanceCount = count;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHeight: { value: ht.tex }, uInfo: { value: ht.info }, uSize: { value: ht.size }, uCol: { value: colTex }, uCenter: { value: new THREE.Vector2() }, uDry: { value: opts.dry || 0 }, uTall: { value: opts.tall || 1 }, uField: { value: field }, uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.8, 0.6) }, uAmb: { value: new THREE.Color(0.35, 0.35, 0.4) }, uPush: { value: new THREE.Vector3(0, -99, 0) } }]);
  const mat = new THREE.ShaderMaterial({
    uniforms, fog: true, side: THREE.DoubleSide,
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec4 aOff; uniform sampler2D uHeight, uCol; uniform vec4 uInfo; uniform vec2 uSize, uCenter; uniform float uField, uTime, uTall; uniform vec3 uPush;
      varying vec3 vCol; varying float vT, vR; varying vec3 vN; varying vec3 vW;
      vec4 hgt(vec2 w){ vec2 g = (w - uInfo.xy) / uInfo.z; vec2 f = fract(g); ivec2 i = ivec2(floor(g)); ivec2 m = ivec2(uSize) - 2; i = clamp(i, ivec2(0), m);
        vec4 a = texelFetch(uHeight, i, 0), b = texelFetch(uHeight, i + ivec2(1, 0), 0), c = texelFetch(uHeight, i + ivec2(0, 1), 0), d = texelFetch(uHeight, i + ivec2(1, 1), 0);
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
      void main(){
        vec2 base = uCenter - uField * 0.5 + mod(aOff.xy * uField - uCenter + uField * 0.5, uField);
        vec4 h = hgt(base); float dens = h.y;
        float keep = step(aOff.z, dens);
        float edge = 1.0 - smoothstep(uField * 0.36, uField * 0.5, length(base - uCenter));
        float tall = (0.45 + aOff.w * 0.65) * keep * edge * (0.5 + dens * 0.6) * uTall; vR = fract(aOff.w * 17.31);
        float ang = aOff.z * 31.4; vec2 rd = vec2(cos(ang), sin(ang));
        float t = position.y; vT = t;
        // wind: a travelling gust wave plus flutter; bend grows with height squared
        float wave = sin(dot(base, vec2(0.12, 0.07)) - uTime * 1.6) * 0.5 + 0.5;
        float flutter = sin(uTime * 4.0 + aOff.w * 40.0) * 0.12;
        vec2 bend = vec2(0.9, 0.35) * (wave * 0.55 + flutter) * t * t;
        // the player pushes grass aside
        vec2 away = base - uPush.xz; float pd = length(away); bend += (pd < 1.6 ? normalize(away + 1e-4) * (1.6 - pd) * 0.9 * t : vec2(0.0));
        vec3 wp = vec3(base.x + rd.y * position.x + bend.x * tall, h.x + t * tall * (1.0 - length(bend) * 0.25), base.y - rd.x * position.x + bend.y * tall);
        vec2 cuv = (base - uInfo.xy) / (uInfo.z * uSize); vCol = texture2D(uCol, cuv).rgb * (0.85 + aOff.w * 0.3);
        vN = normalize(vec3(rd.x, 0.6, rd.y)); vW = wp;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 uSunDir, uSunCol, uAmb; uniform float uDry; varying vec3 vCol; varying float vT, vR; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 c = vCol * mix(0.38, 1.12, vT);
        c = mix(c, vec3(0.62, 0.54, 0.34) * (0.8 + vR * 0.4), uDry * smoothstep(0.2, 1.0, vT) * (0.35 + vR * 0.65));
        c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.0 - 0.32 * step(0.01, uDry));   // the realistic look: sun-bleached, not lime
        float dif = max(dot(normalize(vN), uSunDir), 0.0) * 0.6 + 0.4;
        vec3 v = normalize(vW - cameraPosition); float sss = pow(max(dot(v, uSunDir), 0.0), 4.0) * vT;
        vec3 lit = c * (uAmb + uSunCol * dif * 0.55) + c * uSunCol * sss * 0.9;
        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.userData.noAO = true;
  return mesh;
}

// ---------- volumetric light (god rays) ----------
// Screen-space light scattering: bright sky around the sun is blurred along rays toward the sun's position,
// so beams appear where trees, gates and hills break the light.
export const GodRaysShader = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uStrength: { value: 0 }, uTint: { value: new THREE.Color(1, 0.75, 0.45) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uStrength; uniform vec3 uTint; varying vec2 vUv;
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.0) { gl_FragColor = base; return; }
      vec2 d = (vUv - uSun) / 40.0; vec2 p = vUv; float decay = 1.0, acc = 0.0;
      for (int i = 0; i < 40; i++) { p -= d; vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb; float l = max(dot(s, vec3(0.2126, 0.7152, 0.0722)) - 1.6, 0.0); acc += l * decay; decay *= 0.955; }
      acc /= 40.0; float fall = 1.0 - smoothstep(0.1, 0.9, length((vUv - uSun) * vec2(1.6, 1.0)));
      gl_FragColor = vec4(base.rgb + uTint * acc * uStrength * fall, base.a);
    }`
};

// ---------- aerial perspective ----------
// Replaces three's fog so distant land fades toward a cool, hazy blue while near haze stays warm, like real air.
export function installAerialFog() {
  if (THREE.ShaderChunk.__aerial) return;
  THREE.ShaderChunk.__aerial = true;
  // world position for every fogged surface, so fog can depend on height (valley mist)
  THREE.ShaderChunk.fog_pars_vertex = `
  #ifdef USE_FOG
    varying float vFogDepth;
    varying vec3 vFogWorld;
  #endif`;
  THREE.ShaderChunk.fog_vertex = `
  #ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vFogWorld = ( inverse( viewMatrix ) * mvPosition ).xyz;
  #endif`;
  THREE.ShaderChunk.fog_pars_fragment = `
  #ifdef USE_FOG
    uniform vec3 fogColor;
    varying float vFogDepth;
    varying vec3 vFogWorld;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
    float fogHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
    float fogNoise( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
      return mix( mix( mix( fogHash( i ), fogHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( fogHash( i + vec3( 0, 1, 0 ) ), fogHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                  mix( mix( fogHash( i + vec3( 0, 0, 1 ) ), fogHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( fogHash( i + vec3( 0, 1, 1 ) ), fogHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
  #endif`;
  THREE.ShaderChunk.fog_fragment = `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
      float fogFar = smoothstep( 35.0, 240.0, vFogDepth );
      vec3 fogHaze = mix( fogColor, vec3( 0.52, 0.64, 0.86 ) * ( 0.55 + dot( fogColor, vec3( 0.3 ) ) ), fogFar * 0.75 );
      // volumetric-looking ground mist: dense near the ground, thinning with height, broken up by 3D noise
      float mistH = exp( - max( vFogWorld.y + 0.5, 0.0 ) * 0.32 );
      float mistN = fogNoise( vFogWorld * 0.09 ) * 0.65 + fogNoise( vFogWorld * 0.31 ) * 0.35;
      float mist = ( 1.0 - exp( - vFogDepth * 0.012 ) ) * mistH * ( 0.3 + 0.7 * mistN ) * 0.5;
      float fogLum = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
      gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( fogLum ), fogFar * 0.25 );
      gl_FragColor.rgb = mix( gl_FragColor.rgb, mix( fogColor, vec3( 0.86, 0.9, 0.97 ), 0.45 ), clamp( mist, 0.0, 0.6 ) );
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogHaze, fogFactor );
    #else
      float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
    #endif
  #endif`;
}

// ---------- water caustics ----------
// Light focused by the moving water surface draws bright, shifting lines on the lake bed.
// Built from animated cellular noise: the thin edges between cells become the caustic lines.
export function makeCaustics(radius, time) {
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: time, uCol: { value: new THREE.Color(1.0, 0.92, 0.7) } },
    vertexShader: 'varying vec2 vP; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime; uniform vec3 uCol; varying vec2 vP; varying vec2 vUv;
      vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
      float edge(vec2 p, float t){ vec2 g = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); vec2 r = 0.5 + 0.42 * sin(t + 6.2831 * h2(g + o)); vec2 d = o + r - f; float dd = dot(d, d);
          if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd; }
        return sqrt(d2) - sqrt(d1); }
      void main(){ vec2 p = vP * 0.85; float t = uTime * 0.9;
        float c = pow(1.0 - smoothstep(0.0, 0.16, edge(p, t)), 2.5) * 0.7 + pow(1.0 - smoothstep(0.0, 0.12, edge(p * 1.7 + 3.1, t * 1.3)), 2.5) * 0.45;
        float fade = 1.0 - smoothstep(0.65, 1.0, length(vUv - 0.5) * 2.0);
        gl_FragColor = vec4(uCol * c * fade * 0.9, 1.0); }` });
  const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), mat); m.rotation.x = -Math.PI / 2; m.userData.noAO = true; m.renderOrder = 1; return m;
}
