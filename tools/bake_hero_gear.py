# Polish PR 2: Killer Paras's mask, mantle, gloves and boots.
#
#   mantle  a new drape for the shoulder mantle under the hood: each column of the cloth hangs from the neck line and
#           falls under gravity, hugging the shoulders, the shoulder blades and the scabbard where they push it out and
#           dropping straight down past them, then soft pipe folds that start shallow at the neck and deepen and widen
#           toward a wavy hem (the ridges hang a little lower than the valleys). The back hem rides two spring bones.
#   gear    a new 'gear' texture set (2K and 1K) for the gloves, the boots and the mantle, packed at an even texel
#           density (the old atlas gave the hands and boots only a few dozen pixels each): worn leather with pebble
#           grain, flex creases at the knuckles and ankles, stitched seams, scuffed toes and fingertips, darker oiled
#           wear on the palms and ankles and matte roughness that varies with the wear; the mantle gets its twill, fold
#           shading and a stitched hem.
#   mask    the half-mask's region of the head maps (2K and 1K): a fine woven cloth with soft folds where it wraps the
#           nose bridge and sags under the nose and over the cheeks, a stitched centre seam and a turned, stitched top
#           hem, and roughness that is a little smoother where the cloth is stretched.
# Everything is made from the mesh itself (tools/hero_gear_dump.mjs) with procedural 3D fields, so it lines up across
# UV seams. Usage:
#   node tools/hero_gear_dump.mjs assets/world/models/ninja-armored.glb dump.json
#   python3 tools/bake_hero_gear.py dump.json <dir with the head maps from before this PR> assets/world/models/hero plan.json
#   node tools/hero_gear_apply.mjs assets/world/models/ninja-armored.glb plan.json assets/world/models/ninja-armored.glb
# (needs numpy and Pillow; the mask is painted over the head maps read from the second argument, so give it the maps
# from before this PR, e.g. git show 0597940:assets/world/models/hero/head_albedo.jpg, and the glb from before it too)
import json, sys, os, math
import numpy as np
from PIL import Image, ImageFilter

SEED = 11
rng = np.random.default_rng(SEED)

# ---------------------------------------------------------------- small helpers
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def nrm(v, axis=-1):
    return v / np.maximum(np.linalg.norm(v, axis=axis, keepdims=True), 1e-12)

_perm = rng.permutation(4096)
def _hash3(ix, iy, iz):
    return (_perm[(_perm[(_perm[ix & 4095] + iy) & 4095] + iz) & 4095] / 4095.0)

def vnoise(p):
    """3D value noise in [-1, 1] for points p (..., 3)."""
    p = np.asarray(p, np.float64)
    i = np.floor(p).astype(np.int64); f = p - i; u = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (u[..., 0] if dx else 1 - u[..., 0]) * (u[..., 1] if dy else 1 - u[..., 1]) * (u[..., 2] if dz else 1 - u[..., 2])
                out = out + w * _hash3(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz)
    return out * 2 - 1

def fbm(p, oct=4, lac=2.03, gain=0.5):
    a, s, tot = 1.0, 1.0, 0.0
    out = 0
    for k in range(oct):
        out = out + a * vnoise(p * s + k * 17.13)
        tot += a; a *= gain; s *= lac
    return out / tot

def cells(p):
    """Pebble-grain leather: distance to the nearest of jittered points on a 3D lattice (0 at a point, ~1 between)."""
    p = np.asarray(p, np.float64); i = np.floor(p).astype(np.int64); best = np.full(p.shape[:-1], 9.0); second = np.full(p.shape[:-1], 9.0)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = i + np.array([dx, dy, dz])
                j = np.stack([_hash3(c[..., 0], c[..., 1], c[..., 2]), _hash3(c[..., 0] + 31, c[..., 1] + 7, c[..., 2] + 3), _hash3(c[..., 0] + 5, c[..., 1] + 59, c[..., 2] + 11)], -1)
                d = np.linalg.norm(c + j - p, axis=-1)
                second = np.where(d < best, best, np.minimum(second, d)); best = np.minimum(best, d)
    return best, second

def seg_dist(P, A, B):
    """Distance from points P (N,3) to segment AB, and the parameter t along it."""
    ab = B - A; t = np.clip(((P - A) @ ab) / max(ab @ ab, 1e-12), 0, 1)
    return np.linalg.norm(P - (A + t[:, None] * ab), axis=1), t

def polyline_dist(P, L):
    """Distance from P (N,3) to the polyline L (M,3), and the arc length at the nearest point."""
    best = np.full(len(P), 1e9); arc = np.zeros(len(P)); s0 = 0.0
    for k in range(len(L) - 1):
        d, t = seg_dist(P, L[k], L[k + 1]); seg = np.linalg.norm(L[k + 1] - L[k])
        m = d < best; best[m] = d[m]; arc[m] = s0 + t[m] * seg; s0 += seg
    return best, arc

def stitch_height(d, arc, inset=0.004, pitch=0.0042, length=0.0026, groove=0.00025, thread=0.00032):
    """A line of stitches 'inset' metres in from an edge: a pressed groove with raised thread dashes along it."""
    x = d - inset
    gro = -groove * np.exp(-(x / 0.0009) ** 2)
    ph = np.mod(arc, pitch) / pitch; on = smooth(0.0, 0.12, ph) * (1 - smooth(length / pitch - 0.12, length / pitch, ph))
    thr = thread * on * np.exp(-(x / 0.00055) ** 2)
    return gro + thr, on * np.exp(-(x / 0.0007) ** 2)

# ---------------------------------------------------------------- mesh helpers
def load(dump):
    W = json.load(open(dump)); J = {j['name']: np.array(j['pos']) for j in W['joints']}; Jm = {j['name']: np.array(j['m']).reshape(4, 4).T for j in W['joints']}
    for p in W['prims']:
        for k in ('pos', 'nrm', 'uv', 'uv1', 'j', 'w', 'tan'):
            if p.get(k) is not None: p[k] = np.array(p[k], np.float64)
        p['idx'] = np.array(p['idx'], np.int64).reshape(-1, 3)
        if p.get('j') is not None:
            names = p['jointNames']; p['main'] = np.array([names[int(p['j'][i][np.argmax(p['w'][i])])] for i in range(len(p['pos']))])
    return W, J, Jm

def islands(tris, nv):
    par = np.arange(nv)
    def f(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b, c in tris:
        ra, rb, rc = f(a), f(b), f(c); par[rb] = ra; par[f(rc)] = ra
    roots = np.array([f(t[0]) for t in tris]); out = {}
    for i, r in enumerate(roots): out.setdefault(r, []).append(i)
    return list(out.values())

def raster(uvs, tris, W, H):
    """Rasterize triangles (UV 0..1) -> per-texel triangle id (-1 empty) and barycentrics."""
    tid = np.full((H, W), -1, np.int32); bary = np.zeros((H, W, 3), np.float32)
    px = uvs * np.array([W, H])
    for t, (a, b, c) in enumerate(tris):
        A, B, C = px[a], px[b], px[c]
        x0, x1 = int(max(0, np.floor(min(A[0], B[0], C[0]) - 1))), int(min(W - 1, np.ceil(max(A[0], B[0], C[0]) + 1)))
        y0, y1 = int(max(0, np.floor(min(A[1], B[1], C[1]) - 1))), int(min(H - 1, np.ceil(max(A[1], B[1], C[1]) + 1)))
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
        if abs(d) < 1e-12: continue
        l0 = ((B[1] - C[1]) * (X - C[0]) + (C[0] - B[0]) * (Y - C[1])) / d
        l1 = ((C[1] - A[1]) * (X - C[0]) + (A[0] - C[0]) * (Y - C[1])) / d
        l2 = 1 - l0 - l1; m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
        if not m.any(): continue
        ys, xs = np.nonzero(m); ys += y0; xs += x0
        tid[ys, xs] = t; bary[ys, xs] = np.stack([l0[m], l1[m], l2[m]], -1)
    return tid, bary

def interp(attr, tris, tid, bary):
    m = tid >= 0; t = tris[tid[m]]
    v = attr[t[:, 0]] * bary[m][:, 0:1] + attr[t[:, 1]] * bary[m][:, 1:2] + attr[t[:, 2]] * bary[m][:, 2:3]
    return m, v

def tri_frames(P, UV, tris):
    """Per triangle dP/du and dP/dv (metres per UV unit)."""
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    e1, e2 = P[b] - P[a], P[c] - P[a]; d1, d2 = UV[b] - UV[a], UV[c] - UV[a]
    det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; det = np.where(np.abs(det) < 1e-14, 1e-14, det)
    Pu = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / det[:, None]; Pv = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / det[:, None]
    return Pu, Pv

def vertex_tangents(P, N, UV, tris):
    """glTF tangents (xyz, w) for a new UV layout: T along +u, and w so that cross(N, T) * w runs along -v."""
    Pu, Pv = tri_frames(P, UV, tris); T = np.zeros_like(P); Bv = np.zeros_like(P)
    for k in range(3): np.add.at(T, tris[:, k], Pu); np.add.at(Bv, tris[:, k], Pv)
    T = nrm(T - N * np.sum(T * N, 1, keepdims=True)); w = np.where(np.sum(np.cross(N, T) * -Bv, 1) >= 0, 1.0, -1.0)
    return np.concatenate([T, w[:, None]], 1)

def height_to_normal(Hm, cover, mpp_u, mpp_v, strength=1.0):
    """Tangent-space normal (green toward -v, as the game's tangents) from a height field in metres."""
    Hp = np.where(cover, Hm, 0)
    def d(axis):
        f = np.roll(Hp, -1, axis); b = np.roll(Hp, 1, axis); cf = np.roll(cover, -1, axis); cb = np.roll(cover, 1, axis)
        g = np.where(cf & cb, (f - b) / 2, np.where(cf, f - Hp, np.where(cb, Hp - b, 0)))
        return g
    su = d(1) / np.maximum(mpp_u, 1e-7) * strength; sv = d(0) / np.maximum(mpp_v, 1e-7) * strength
    n = nrm(np.stack([-su, sv, np.ones_like(su)], -1))
    return n

def dilate(img, cover, n=8):
    img = img.copy(); cov = cover.copy()
    for _ in range(n):
        acc = np.zeros_like(img, dtype=np.float64); cnt = np.zeros(cov.shape)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            c = np.roll(np.roll(cov, dy, 0), dx, 1); v = np.roll(np.roll(img, dy, 0), dx, 1)
            acc += np.where(c[..., None] if img.ndim == 3 else c, v, 0); cnt += c
        new = (~cov) & (cnt > 0)
        img[new] = (acc[new] / (cnt[new][:, None] if img.ndim == 3 else cnt[new]))
        cov = cov | new
    return img, cov

def blur(a, r):
    if r <= 0: return a
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2); k /= k.sum()
    a = np.apply_along_axis(lambda x: np.convolve(x, k, 'same'), 0, a)
    return np.apply_along_axis(lambda x: np.convolve(x, k, 'same'), 1, a)

def to8(x):
    return np.clip(np.round(x * 255), 0, 255).astype(np.uint8)

def srgb(c):
    return np.asarray(c, np.float64) / 255.0

def fastblur(a, r):
    """About a Gaussian of radius r: three box blurs, edges clamped."""
    a = np.asarray(a, np.float64); r = max(1, int(round(r)))
    for axis in (0, 1):
        for _ in range(3):
            pad = [(0, 0)] * a.ndim; pad[axis] = (r + 1, r); b = np.pad(a, pad, mode='edge'); c = np.cumsum(b, axis)
            hi = np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis); lo = np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis)
            a = (hi - lo) / (2 * r + 1)
    return a

# ---------------------------------------------------------------- the mantle's drape
MR, MS = 10, 56                       # rows and columns of the cloth grid (1120 triangles, as before): more columns for the folds
PH0, PH1 = 2.55, 2 * math.pi - 0.5    # from the back of the left shoulder, round the back, over the right shoulder to the chest

def sample_tris(P, tris, step=0.004):
    """Points spread over each triangle, about one per step x step metres, for the collision cloud."""
    A, B, C = P[tris[:, 0]], P[tris[:, 1]], P[tris[:, 2]]; area = 0.5 * np.linalg.norm(np.cross(B - A, C - A), axis=1)
    out = [A, B, C, (A + B) / 2, (B + C) / 2, (A + C) / 2]
    n = np.minimum(60, np.ceil(area / step ** 2)).astype(int)
    for k in range(1, n.max() + 1):
        m = n >= k
        if not m.any(): break
        r1, r2 = rng.random(m.sum()), rng.random(m.sum()); s1 = np.sqrt(r1)
        out.append(A[m] * (1 - s1)[:, None] + B[m] * (s1 * (1 - r2))[:, None] + C[m] * (s1 * r2)[:, None])
    return np.concatenate(out)

def collider_cloud(W, J, Jm):
    """The body the mantle lies on: the coat and its collar, the leather, the scarf's wrap and ends and the scabbard
    (not the head, the hands, or the arms below the shoulder)."""
    pts = []
    for p in W['prims']:
        mat = p['mat']
        if p['node'] == 'Hero':
            if mat.startswith('head.') or mat == 'body.glove': continue
            main = p['main']; keep = ~np.isin(main, ['forearm.L', 'forearm.R', 'hand.L', 'hand.R'])
            arm = np.isin(main, ['upperarm.L', 'upperarm.R']); keep &= ~(arm & (p['pos'][:, 1] < 1.36))
            t = p['idx'][keep[p['idx']].all(1)]; pts.append(sample_tris(p['pos'], t))
        elif mat in ('cc.saya', 'cc.scarf'):
            pts.append(sample_tris(p['pos'], p['idx']))
    c = np.concatenate(pts)
    return c[(c[:, 1] > 1.05) & (c[:, 1] < 1.72)]

def drape_mantle(W, J, Jm):
    neck = J['neck']; cloud = collider_cloud(W, J, Jm)
    cphi = np.arctan2(cloud[:, 0] - neck[0], cloud[:, 2] - neck[2]); crho = np.hypot(cloud[:, 0] - neck[0], cloud[:, 2] - neck[2])
    Y0, OFF = 1.60, 0.010
    us = np.linspace(0, 1, MS + 1); phis = PH0 + (PH1 - PH0) * us
    # the cloth's length per column: longest across the back and over the shoulder, shorter on the chest; ends rounded
    Lc = np.interp(phis, [2.55, 2.9, 3.3, 3.9, 4.4, 4.75, 5.25, 5.78], [0.21, 0.30, 0.35, 0.36, 0.33, 0.29, 0.23, 0.18])
    Lc = Lc * (1 + 0.03 * fbm(np.stack([us * 7, us * 0 + 2.2, us * 0], -1), 2))           # a slightly uneven hem
    cols = []
    for s, phi in enumerate(phis):
        d = np.abs(np.angle(np.exp(1j * (cphi - phi)))); sel = d < 0.045
        Q = np.stack([crho[sel], cloud[sel, 1]], -1); Q = Q[(Q[:, 1] > Y0 - 0.5) & (Q[:, 1] < Y0 + 0.03)]
        # the pin: just outside the innermost surface at the neck line
        nearY = Q[(np.abs(Q[:, 1] - Y0) < 0.008) & (Q[:, 0] < 0.24)]; r0 = (nearY[:, 0].max() if len(nearY) else 0.14) + OFF
        ds = Lc[s] / MR
        # start the chain up and outward from the pin, clear of the shoulder, and let it fall
        ang = math.radians(35); X = np.stack([r0 + np.arange(MR + 1) * ds * math.cos(ang), Y0 + np.arange(MR + 1) * ds * math.sin(ang)], -1); Xo = X.copy()
        for it in range(500):
            V = (X - Xo) * 0.94; Xo = X.copy(); X = X + V; X[:, 1] -= 0.00025; X[1:, 0] -= 0.00006   # gravity, and a light cling toward the body
            X[0] = (r0, Y0)
            for _ in range(3):   # inextensible links
                for k in range(MR):
                    a, b = X[k], X[k + 1]; dd = b - a; l = np.hypot(*dd) or 1e-9; c = (l - ds) / l
                    if k == 0: X[k + 1] = b - dd * c
                    else: X[k] = a + dd * c * 0.5; X[k + 1] = b - dd * c * 0.5
            # collisions: no closer than OFF to the body's surface points (pushed out away from the nearest)
            D = X[:, None, :] - Q[None, :, :]; dist = np.hypot(D[..., 0], D[..., 1]); k = np.argmin(dist, 1); dm = dist[np.arange(len(X)), k]
            hit = dm < OFF; hit[0] = False
            if hit.any():
                dirv = D[np.arange(len(X)), k] / np.maximum(dm, 1e-9)[:, None]; X[hit] = Q[k[hit]] + dirv[hit] * OFF
        D = X[:, None, :] - Q[None, :, :]; touch = np.hypot(D[..., 0], D[..., 1]).min(1) < OFF * 1.6
        cols.append((X, Q, touch))
    R = np.array([c[0][:, 0] for c in cols]); Y = np.array([c[0][:, 1] for c in cols])     # (MS+1, MR+1)
    # smooth across the columns a little (each column fell on its own)
    for _ in range(3):
        R[1:-1] = 0.25 * R[:-2] + 0.5 * R[1:-1] + 0.25 * R[2:]; Y[1:-1] = 0.25 * Y[:-2] + 0.5 * Y[1:-1] + 0.25 * Y[2:]
    v = np.linspace(0, 1, MR + 1)[None, :]
    touch = np.array([c[2] for c in cols], np.float64)
    for _ in range(2):   # spread the contact a little along and across the cloth
        touch[:, 1:-1] = np.maximum(touch[:, 1:-1], 0.5 * (touch[:, :-2] + touch[:, 2:])); touch[1:-1] = np.maximum(touch[1:-1], 0.5 * (touch[:-2] + touch[2:]))
    taut = touch * (1 - smooth(0.25, 0.6, v))                       # it lies taut on the shoulder and the upper back
    to3 = lambda Rr, Yy: np.stack([neck[0] + np.sin(phis)[:, None] * Rr, Yy, neck[2] + np.cos(phis)[:, None] * Rr], -1)
    Pb = to3(R, Y)                                                   # the base drape (no folds yet)
    # its true surface normal, pointing away from the body (on the shoulder's top that is up, not out: folds pushed
    # along the radial direction there would bunch the cloth sideways into gathers)
    Nb = nrm(np.cross(np.gradient(Pb, axis=0), np.gradient(Pb, axis=1)))
    away = Pb - np.stack([np.full_like(R, neck[0]), Pb[..., 1] - 0.12, np.full_like(R, neck[2])], -1)
    Nb = np.where(np.sum(Nb * away, -1, keepdims=True) < 0, -Nb, Nb)
    Tc = nrm(np.gradient(Pb, axis=1))                                # down the cloth
    # pipe folds, set by the arc round the hem: the columns converge toward the neck, so the folds fan out from there
    arcH = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Pb[:, -1], axis=0), axis=1))])
    lam = 0.088; phase = 2 * np.pi * arcH / lam + 1.9 * fbm(np.stack([us * 2.3, np.zeros_like(us) + 0.7, np.zeros_like(us)], -1), 2)
    phase = phase[:, None] + 0.5 * v * fbm(np.stack([us[:, None] * 4 + 0 * v, v * 2 + 0 * us[:, None], 0 * v + 0 * us[:, None] + 3.3], -1), 2)   # the folds wander a little as they fall
    h = np.abs(np.cos(phase / 2)) ** 0.75                            # 1 on a rounded ridge, 0 in a creased valley
    var = 0.8 + 0.35 * fbm(np.stack([us * 5.0, us * 0 + 1.9, us * 0], -1), 2)[:, None]   # some folds deeper than others
    amp = (0.002 + 0.03 * smooth(0.12, 1.0, v) ** 1.2) * (1 - 0.5 * taut) * var
    # outward only: the valleys stay on the drape (which already clears the body) and the ridges stand off it
    P3 = Pb + Nb * (h * amp)[..., None]
    # the hem: ridges hang a little lower than the valleys, so its edge waves
    P3 = P3 + Tc * ((h - 0.5) * 0.028 * smooth(0.55, 1.0, v) ** 2)[..., None]
    # round off both ends of the cloth so neither edge hangs as a square flap
    ends = np.minimum(1, np.minimum(us / 0.08, (1 - us) / 0.06))[:, None]
    P3[..., 1] += ((1 - smooth(0, 1, ends)) * v * 0.04)
    # 3D clearance: anything of the body (the scabbard and its hilt, the collar, the pauldron) that would poke
    # through the cloth between its vertices pushes the nearby cloth out along its normal
    hilt = [p for p in W['prims'] if p['mat'] == 'cc.hilt']
    C3 = np.concatenate([cloud] + [sample_tris(p['pos'], p['idx']) for p in hilt]) if hilt else cloud
    Nn = Nb.copy()
    for it in range(4):
        F = P3.reshape(-1, 3); NF = Nn.reshape(-1, 3); push = np.zeros(len(F))
        for k0 in range(0, len(F), 64):
            d = C3[None, :, :] - F[k0:k0 + 64, None, :]; hh = np.einsum('ijk,ik->ij', d, NF[k0:k0 + 64])
            lat = np.linalg.norm(d - hh[..., None] * NF[k0:k0 + 64, None, :], axis=2)
            m = (lat < 0.016) & (hh > -0.006) & (hh < 0.035)
            need = np.where(m, (hh + 0.008) * (1 - lat / 0.016), 0).max(1); push[k0:k0 + 64] = np.clip(need, 0, None)
        push = push.reshape(P3.shape[:2]); push[:, 0] = 0
        pb = push.copy()   # spread it a little so the cloth tents over a point instead of spiking
        pb[1:-1] = np.maximum(pb[1:-1], 0.6 * np.maximum(push[:-2], push[2:])); pb[:, 1:-1] = np.maximum(pb[:, 1:-1], 0.6 * np.maximum(push[:, :-2], push[:, 2:]))
        if pb.max() < 1e-4: break
        P3 = P3 + Nn * pb[..., None]
    print('mantle drape: fold depth up to %.3f m, clearance pushes up to %.3f m' % ((h * amp).max(), pb.max()))
    fold = (2 * h - 1) * smooth(0.0, 0.6, amp / 0.03)                # for the textures: ridge +, valley -
    return dict(P=P3, fold=fold, phis=phis, v=np.broadcast_to(v, R.shape).copy(), us=np.broadcast_to(us[:, None], R.shape).copy())

def mantle_mesh(M, J):
    """Triangles, normals, skin weights and spring bones for the draped mantle grid."""
    P = M['P']; S1, R1 = P.shape[0], P.shape[1]; neck = J['neck']
    idx = []
    for s in range(S1 - 1):
        for r in range(R1 - 1):
            a, b, c, d = s * R1 + r, s * R1 + r + 1, (s + 1) * R1 + r, (s + 1) * R1 + r + 1
            idx += [a, b, c, c, b, d]
    Pf = P.reshape(-1, 3)
    # normals from the grid, pointing away from the body
    du = np.gradient(P, axis=0); dv = np.gradient(P, axis=1); N = nrm(np.cross(du, dv)).reshape(-1, 3)
    out = Pf - np.array([neck[0], Pf[:, 1].mean(), neck[2]]); out[:, 1] *= 0.3
    N = np.where(np.sum(N * out, 1, keepdims=True) < 0, -N, N)
    phi = np.repeat(M['phis'], R1); v = M['v'].reshape(-1)
    lateral = -(Pf[:, 0] - neck[0])                                        # how far out over the right shoulder
    w_arm = 0.75 * smooth(0.17, 0.28, lateral) * smooth(1.55, 1.48, Pf[:, 1])   # the part hanging past the shoulder rides the upper arm
    # two spring bones carry the back hem: one at the centre of the back, one over the scabbard
    bones = []
    for name, ph0, wid in (('mantle1.B', 3.2, 0.42), ('mantle1.S', 3.95, 0.36)):
        s = int(round((ph0 - PH0) / (PH1 - PH0) * (S1 - 1))); hinge = P[s, int(round(0.36 * (R1 - 1)))]; hem = P[s, -1]
        bones.append(dict(name=name, child=name.replace('1.', '2.'), hinge=hinge.tolist(), hem=hem.tolist(), phi=ph0, wid=wid))
    g = np.stack([np.exp(-((phi - b['phi']) / b['wid']) ** 2) for b in bones], 1)
    w_spr = 0.8 * smooth(0.36, 1.0, v) * np.minimum(1, g.sum(1)) * (1 - smooth(0.02, 0.15, w_arm))
    gs = g / np.maximum(g.sum(1, keepdims=True), 1e-9)
    names = ['chest', 'upperarm.R', bones[0]['name'], bones[1]['name']]
    W = np.stack([1 - w_arm - w_spr, w_arm, w_spr * gs[:, 0], w_spr * gs[:, 1]], 1)
    W = np.clip(W, 0, 1); W /= W.sum(1, keepdims=True)
    return dict(idx=np.array(idx), N=N, joints=names, W=W, bones=bones)

# ---------------------------------------------------------------- the gear atlas: islands at an even texel density
def island_shapes(P, UV, tris):
    """Each UV island of a primitive in metres (rotated for a tight box): list of (triangle ids, vertex ids, 2D coords).
    Corners with the same position and UV count as one (the exporter split some for normals)."""
    out = []; key = {}; canon = np.zeros(len(P), np.int64)
    for i in range(len(P)):
        k = (tuple(np.round(P[i] / 2e-5).astype(np.int64)), tuple(np.round(UV[i] / 2e-5).astype(np.int64))); canon[i] = key.setdefault(k, i)
    for tl in islands(canon[tris], len(P)):
        T = tris[tl]; vs = np.unique(T)
        a3 = 0.5 * np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1).sum()
        d1, d2 = UV[T[:, 1]] - UV[T[:, 0]], UV[T[:, 2]] - UV[T[:, 0]]; a2 = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum()
        s = math.sqrt(a3 / max(a2, 1e-12)); X = UV[vs] * s
        best = None
        for ang in np.radians(np.arange(0, 180, 7.5)):
            c, sn = math.cos(ang), math.sin(ang); Y = X @ np.array([[c, -sn], [sn, c]]); ext = Y.max(0) - Y.min(0)
            if best is None or ext[0] * ext[1] < best[0]: best = (ext[0] * ext[1], Y)
        Y = best[1]; Y = Y - Y.min(0)
        if Y[:, 1].max() > Y[:, 0].max(): Y = Y[:, ::-1].copy()   # lying down (wide) packs better in shelves
        out.append((np.array(tl), vs, Y))
    return out

def pack(shapes, res=2048, margin_px=10):
    """Shelf-pack 2D shapes (metres) into the unit square; returns per shape an offset and the global scale (UV/m)."""
    sizes = np.array([s[2].max(0) for s in shapes]); order = np.argsort(-sizes[:, 1])
    lo, hi = 0.1, 20.0
    for _ in range(40):
        k = (lo + hi) / 2; m = margin_px / res; x = y = rowh = 0; ok = True; offs = {}
        for i in order:
            w, h = sizes[i] * k
            if x + w + m > 1: x = 0; y += rowh + m; rowh = 0
            if w + 2 * m > 1: ok = False; break
            offs[i] = (x + m, y + m); x += w + m; rowh = max(rowh, h)
        if y + rowh + 2 * m > 1: ok = False
        if ok: lo = k; best = offs
        else: hi = k
    return best, lo

def gear_layout(W, J, M):
    """Collect the gloves, boots and the mantle and lay them out in the new atlas."""
    pr = {(p['node'], p['index']): p for p in W['prims']}; byname = {p['mat']: p for p in W['prims']}
    glove = byname['body.glove']; leather = byname['body.leather']
    bootsel = np.isin(leather['main'], ['foot.L', 'foot.R', 'shin.L', 'shin.R'])
    btris_all = np.nonzero(bootsel[leather['idx']].sum(1) >= 2)[0]
    parts = []
    parts.append(dict(kind='glove', prim=glove, tris=np.arange(len(glove['idx']))))
    parts.append(dict(kind='boot', prim=leather, tris=btris_all))
    # the mantle as one island, in metres: along each row and down each column
    P = M['P']; du = np.linalg.norm(np.diff(P, axis=0), axis=2); dv = np.linalg.norm(np.diff(P, axis=1), axis=2)
    um = np.concatenate([np.zeros((1, P.shape[1])), np.cumsum(du, 0)]); vm = np.concatenate([np.zeros((P.shape[0], 1)), np.cumsum(dv, 1)], 1)
    um = um - um.mean(1, keepdims=True) * 0 ; mant2d = np.stack([um.reshape(-1), vm.reshape(-1)], 1)
    shapes, owners = [], []
    for pi, part in enumerate(parts):
        p = part['prim']; T = p['idx'][part['tris']]
        for tl, vs, Y in island_shapes(p['pos'], p['uv'], T): shapes.append((tl, vs, Y)); owners.append(pi)
    mant2d = (mant2d - mant2d.min(0)) * 0.62   # the mantle is seen from further off than the hands and feet: a lower density
    shapes.append((None, np.arange(len(mant2d)), mant2d)); owners.append('mantle')
    offs, k = pack(shapes)
    for pi, part in enumerate(parts): part['newuv'] = {}
    mantle_uv = None
    for i, (tl, vs, Y) in enumerate(shapes):
        uv = Y * k + np.array(offs[i])
        if owners[i] == 'mantle': mantle_uv = uv
        else:
            d = parts[owners[i]]['newuv']
            for v, u in zip(vs, uv): d[int(v)] = u
    print('gear atlas: %d islands, %.0f px per metre at 2K' % (len(shapes), k * 2048))
    return parts, mantle_uv, k

def weld_boundary(P, tris, tol=2e-5):
    """Open edges of a mesh (after welding corners by position), chained into polylines."""
    key = {}; canon = np.zeros(len(P), np.int64)
    for i in range(len(P)): canon[i] = key.setdefault(tuple(np.round(P[i] / tol).astype(np.int64)), i)
    T = canon[tris]; cnt = {}
    for a, b, c in T:
        for e in ((a, b), (b, c), (c, a)):
            k = (min(e), max(e)); cnt[k] = cnt.get(k, 0) + 1
    edges = [k for k, n in cnt.items() if n == 1]; adj = {}
    for a, b in edges: adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    seen = set(); lines = []
    for a, b in edges:
        if (a, b) in seen: continue
        line = [a, b]; seen.add((a, b)); seen.add((b, a))
        while True:
            nxt = [x for x in adj[line[-1]] if (line[-1], x) not in seen]
            if not nxt: break
            seen.add((line[-1], nxt[0])); seen.add((nxt[0], line[-1])); line.append(nxt[0])
        lines.append(P[line])
    return lines

def lines_dist(Q, lines):
    best = np.full(len(Q), 1e9); arc = np.zeros(len(Q))
    for L in lines:
        d, a = polyline_dist(Q, L); m = d < best; best[m] = d[m]; arc[m] = a[m]
    return best, arc

# ---------------------------------------------------------------- per-surface fields (height in metres, colour in sRGB 0..1)
def leather_grain(Q, cell):
    f1, f2 = cells(Q / cell); edge = smooth(0.0, 0.28, f2 - f1)
    return 0.00009 * edge + 0.00010 * fbm(Q / 0.007, 3), edge

def glove_fields(Q, Nq, bone, J):
    n = len(Q); Hh = np.zeros(n); crease = np.zeros(n); wear = np.zeros(n); stitch = np.zeros(n); oil = np.zeros(n)
    g, edge = leather_grain(Q, 0.0011); Hh += g * 1.5
    for side in ('L', 'R'):
        S = Q[:, 0] > 0 if side == 'L' else Q[:, 0] <= 0
        if not S.any(): continue
        h, i1, m1, p1 = J['hand.' + side], J['index1.' + side], J['middle1.' + side], J['pinky1.' + side]
        dors = nrm(np.cross(p1 - i1, m1 - h)); dors = dors if dors[0] * (1 if side == 'L' else -1) > 0 else -dors
        ahand = nrm(m1 - h); bs = bone[S]; QS = Q[S]; NS = Nq[S]
        hs = np.zeros(S.sum()); cr = np.zeros(S.sum()); we = np.zeros(S.sum()); st = np.zeros(S.sum())
        for f in ('index', 'middle', 'ring', 'pinky', 'thumb'):
            A, B = J[f + '1.' + side], J[f + '2.' + side]; a = nrm(B - A); seg = np.linalg.norm(B - A)
            joints = [(A, 0.8), (B, 1.0)] + ([] if f == 'thumb' else [(B + (B - A) * 0.62, 0.7)])
            tip = (B + a * seg * (1.25 if f == 'thumb' else 1.15))
            on = np.isin(bs, [f + '1.' + side, f + '2.' + side]); onh = on | (bs == 'hand.' + side)
            fd = dors if f != 'thumb' else nrm(np.cross(a, ahand)) * np.sign(np.dot(np.cross(a, ahand), dors) + 1e-9)
            for k, (Jp, wgt) in enumerate(joints):
                rel = QS - Jp; x = rel @ a; rp = np.linalg.norm(rel - x[:, None] * a, axis=1); dd = rel @ fd
                near = (onh if k == 0 else on) & (rp < 0.017) & (np.abs(x) < 0.012)
                if not near.any(): continue
                xw = x + 0.0006 * vnoise(QS / 0.0028)
                lines = sum(np.exp(-((xw - kk * 0.0016) / 0.0004) ** 2) * (1 - 0.18 * abs(kk)) for kk in range(-2, 3))
                env = np.exp(-(x / 0.0048) ** 2) * near
                dorsal = smooth(-0.001, 0.004, dd); palmar = smooth(0.0, 0.004, -dd)
                cr += env * (lines * dorsal * 0.8 + np.exp(-(x / 0.0008) ** 2) * palmar * 1.2) * wgt
                hs -= env * (0.00036 * lines * dorsal + 0.0005 * np.exp(-(x / 0.0008) ** 2) * palmar) * wgt
                if k < 2: we += np.exp(-np.sum((QS - (Jp + fd * 0.0085)) ** 2, 1) / 0.0065 ** 2) * near * 0.8   # the knuckles' polished, scuffed tops
            we += np.exp(-np.sum((QS - tip) ** 2, 1) / 0.009 ** 2) * on                                   # worn fingertips
            # a stitched side seam along each finger, on the line between its back and its palm
            x = (QS - A) @ a; base = A + np.clip(x, -0.004, None)[:, None] * a; dl = np.abs((QS - base) @ fd)
            sh, sm = stitch_height(dl, x, inset=0.0, pitch=0.0034, length=0.0021); fing = on & (x > -0.004)
            hs += sh * fing; st += sm * fing
        # three stitched points on the back of the hand, from between the knuckles toward the wrist
        for f1, f2 in (('index', 'middle'), ('middle', 'ring'), ('ring', 'pinky')):
            M0 = (J[f1 + '1.' + side] + J[f2 + '1.' + side]) / 2 + dors * 0.007 - ahand * 0.006; M1 = M0 - ahand * 0.034
            d, t = seg_dist(QS, M0, M1); ok = (bs == 'hand.' + side) & ((QS - h) @ dors > -0.002)
            sh, sm = stitch_height(d, t * 0.034, inset=0.0, pitch=0.0032, length=0.002); hs += sh * ok; st += sm * ok
            hs += 0.00012 * np.exp(-(d / 0.0018) ** 2) * ok
        # the palm and the inside of the fingers: darker and smoother, oiled by the sword's grip
        oil_s = smooth(0.1, 0.6, -(NS @ dors)) * (1 - smooth(0.06, 0.09, np.linalg.norm(QS - h, axis=1)))
        Hh[S] += hs; crease[S] += cr; wear[S] += we; stitch[S] += st; oil[S] += oil_s
    crease = np.clip(crease, 0, 1); wear = np.clip(wear, 0, 1); stitch = np.clip(stitch, 0, 1)
    base = srgb((54, 41, 31)) * (1 + 0.14 * fbm(Q / 0.018, 3))[:, None]
    col = base * (1 - 0.12 * (1 - edge))[:, None]
    col = col * (1 - 0.5 * crease)[:, None]
    col = col * (1 - 0.22 * oil)[:, None]
    col = col + (srgb((104, 88, 74)) - col) * (0.5 * wear * (0.6 + 0.4 * fbm(Q / 0.004, 2)))[:, None]
    col = col + (srgb((112, 96, 74)) - col) * (0.85 * stitch)[:, None]
    rough = 0.6 + 0.06 * fbm(Q / 0.01, 2) + 0.14 * wear - 0.17 * oil + 0.06 * crease + 0.08 * stitch
    ao = 1 - 0.45 * crease
    return Hh, col, rough, ao

def boot_fields(Q, Nq, J, info):
    n = len(Q); Hh = np.zeros(n); crease = np.zeros(n); wear = np.zeros(n); stitch = np.zeros(n); dust = np.zeros(n)
    g, edge = leather_grain(Q, 0.0016); Hh += g * 1.1
    for side in ('L', 'R'):
        S = Q[:, 0] > 0 if side == 'L' else Q[:, 0] <= 0
        QS = Q[S]; A = J['foot.' + side]; Sh = J['shin.' + side]; top, toe = info[side]['top'], info[side]['toe']
        y, z = QS[:, 1], QS[:, 2]; hs = np.zeros(S.sum()); cr = np.zeros(S.sum()); we = np.zeros(S.sum()); st = np.zeros(S.sum())
        # flex creases across the instep, where the ankle bends
        nflex = nrm(np.array([0, 0.75, 0.66])); c = (QS - (A + np.array([0, 0.03, 0.045]))) @ nflex + 0.0012 * vnoise(QS / 0.006)
        lines = sum(np.exp(-((c - k * 0.0052) / 0.0011) ** 2) * (1 - 0.15 * abs(k)) for k in range(-3, 4))
        env = np.exp(-((QS[:, 0] - A[0]) / 0.03) ** 2) * smooth(A[2] + 0.005, A[2] + 0.04, z) * np.exp(-(c / 0.016) ** 2)
        hs -= 0.0006 * lines * env; cr += lines * env
        # soft, broken slouch creases round the shaft above the strap (stretched ridged noise, mostly across the leg)
        rid = 1 - np.abs(vnoise(QS * np.array([70, 230, 70]) + 4.0)); rid2 = 1 - np.abs(vnoise(QS * np.array([45, 150, 45]) + 9.0))
        sl = smooth(0.152, 0.17, y) * (1 - smooth(0.27, 0.31, y))
        wr = (rid ** 6 + 0.6 * rid2 ** 5) * sl * (0.4 + 0.6 * smooth(-0.2, 0.5, vnoise(QS / 0.025)))
        hs -= 0.00028 * wr; cr += 0.3 * wr
        # the toe cap: scuffed lighter and rougher, scratched
        tp = np.array([A[0], 0.035, toe - 0.012]); dt = np.linalg.norm(QS - tp, axis=1); tw = np.exp(-(dt / 0.032) ** 2)
        R = np.array([[0.8, 0.0, 0.6], [0.0, 1.0, 0.0], [-0.6, 0.0, 0.8]]); sc = np.abs(vnoise((QS @ R.T) * np.array([90, 2200, 90]))) < 0.05
        we += tw * (0.7 + 0.3 * sc); hs -= 0.00006 * sc * tw
        # the heel's back edge
        hp = np.array([A[0], 0.03, info[side]['heel'] + 0.008]); we += 0.7 * np.exp(-(np.linalg.norm(QS - hp, axis=1) / 0.022) ** 2)
        # the sole's edge and its stitched welt
        sole = 1 - smooth(0.016, 0.02, y); ang = np.arctan2(QS[:, 0] - A[0], z - (A[2] + 0.06)) * 0.07
        sh, sm = stitch_height(np.abs(y - 0.026), ang, inset=0.0, pitch=0.004, length=0.0026); hs += sh; st += sm
        hs += 0.0003 * (1 - smooth(0.0, 0.004, np.abs(y - 0.021)))   # the welt's ridge
        # the seam up the back of the shaft: a raised ridge with a stitch row either side
        dx = QS[:, 0] - Sh[0]; back = smooth(Sh[2] - 0.005, Sh[2] - 0.03, z) * smooth(0.15, 0.16, y)
        for o in (-0.0028, 0.0028):
            sh, sm = stitch_height(np.abs(dx - o), y, inset=0.0, pitch=0.0042, length=0.0027); hs += sh * back; st += sm * back
        hs += 0.0003 * np.exp(-(dx / 0.0016) ** 2) * back
        # the ankle strap (the band modelled round the ankle): raised, its edges rounded and stitched
        s0, s1 = 0.116, 0.149; strap = smooth(s0 - 0.001, s0 + 0.002, y) * (1 - smooth(s1 - 0.002, s1 + 0.001, y))
        hs += 0.00035 * strap; ang = np.arctan2(dx, z - Sh[2]) * 0.06
        for e in (s0 + 0.004, s1 - 0.004):
            sh, sm = stitch_height(np.abs(y - e), ang, inset=0.0, pitch=0.0042, length=0.0026); hs += sh * strap; st += sm * strap
        # the shaft's bound top edge (mostly under the trousers)
        sh, sm = stitch_height(top - y, ang, inset=0.006, pitch=0.0045); hs += sh; st += sm
        cuff = strap
        Hh[S] += hs; crease[S] += cr; wear[S] += we; stitch[S] += st; dust[S] = smooth(0.13, 0.0, y) * (0.5 + 0.5 * fbm(QS / 0.025, 2)) + 0.6 * sole
        info[side]['cuffmask'] = cuff; info[side]['sole'] = sole; info[side]['S'] = S
    crease = np.clip(crease, 0, 1); wear = np.clip(wear, 0, 1); stitch = np.clip(stitch, 0, 1); dust = np.clip(dust, 0, 1)
    cuff = np.zeros(n); sole = np.zeros(n)
    for side in ('L', 'R'): cuff[info[side]['S']] = info[side]['cuffmask']; sole[info[side]['S']] = info[side]['sole']
    base = srgb((98, 70, 49)) * (1 + 0.16 * fbm(Q / 0.03, 3))[:, None]
    base = base * (1 - 0.3 * cuff)[:, None]                                                    # the strap: darker, oiled
    col = base * (1 - 0.07 * (1 - edge))[:, None] * (1 - 0.32 * crease)[:, None]
    col = col + (srgb((40, 31, 25)) - col) * (0.85 * sole)[:, None]
    col = col + (srgb((150, 128, 104)) - col) * (0.55 * wear * (0.6 + 0.4 * fbm(Q / 0.005, 2)))[:, None]
    col = col + (srgb((168, 142, 108)) - col) * (0.3 * dust)[:, None]                          # sandstone dust
    col = col + (srgb((146, 126, 96)) - col) * (0.85 * stitch)[:, None]
    rough = 0.66 + 0.06 * fbm(Q / 0.012, 2) + 0.16 * wear + 0.12 * dust - 0.12 * crease * (1 - wear) - 0.1 * cuff + 0.08 * stitch
    ao = 1 - 0.4 * crease - 0.25 * sole
    return Hh, col, rough, ao

def mantle_fields(Q, cu, cv, fold, v, hem, e0, e1):
    """cu, cv: metres along the cloth; hem / e0 / e1: metres to the hem and to the two side edges. The twill itself is
    the shader's fine weave detail; the bake carries the folds' shading, soft bunching at the neck and the stitched hem."""
    n = len(Q); Hh = 0.00003 * fbm(Q / 0.03, 2); stitch = np.zeros(n)
    # soft, broad bunching where the cloth gathers at the neck line (no fine creases: they read as cracks)
    bunch = fbm(np.stack([cu / 0.03, cv / 0.012, cu * 0], -1), 2) * (1 - smooth(0.05, 0.3, v)); Hh += 0.00025 * bunch
    # the turned, stitched hem and the bound side edges
    for d, w in ((hem, 0.013), (np.minimum(e0, e1), 0.008)):
        Hh += 0.0003 * np.exp(-((d - w * 0.5) / (w * 0.45)) ** 2) - 0.00018 * np.exp(-((d - w) / 0.0016) ** 2)
        sh, sm = stitch_height(d, cu if d is hem else cv, inset=w * 0.65, pitch=0.0052, length=0.0032); Hh += sh; stitch += sm
    valley = np.clip(-fold, 0, 1); ridge = np.clip(fold, 0, 1)
    base = srgb((50, 53, 63)) * (1 + 0.07 * fbm(Q / 0.06, 3))[:, None]
    col = base * (1 - 0.38 * valley ** 1.3)[:, None]                                          # the folds' hollows
    col = col + (srgb((96, 96, 104)) - col) * (0.2 * ridge ** 2)[:, None]                      # sun-faded ridge tops
    col = col * (1 - 0.1 * bunch.clip(-1, 0) * -1)[:, None]
    lowd = smooth(0.05, 0.0, hem) * (0.5 + 0.5 * fbm(Q / 0.02, 2))
    col = col + (srgb((122, 108, 92)) - col) * (0.22 * lowd)[:, None]                          # dust along the hem
    edge = np.exp(-((np.minimum(hem, np.minimum(e0, e1)) - 0.013) / 0.0018) ** 2)
    col = col * (1 - 0.18 * edge)[:, None]                                                      # the shadow line where the hem turns
    col = col + (srgb((92, 92, 98)) - col) * (0.75 * np.clip(stitch, 0, 1))[:, None]
    rough = 0.9 - 0.08 * ridge + 0.04 * fbm(Q / 0.02, 2) - 0.04 * lowd * 0
    ao = 1 - 0.5 * valley ** 1.3
    return Hh, col, rough, ao

WEAVE_K, WEAVE_PITCH = 1.0, 0.0022
def mask_fields(Q, lines):
    n = len(Q); x, y, z = Q[:, 0], Q[:, 1], Q[:, 2]; Hh = 0.00006 * fbm(Q / 0.004, 3) + 0.00004 * fbm(Q / 0.0012, 2)
    fold = np.zeros(n)
    # soft diagonal folds from the nose down and out over the cheeks to the jaw
    for sg in (-1, 1):
        for k, (A, B, amp) in enumerate((((0.010, 1.690), (0.070, 1.622), 1.0), ((0.016, 1.672), (0.066, 1.612), 0.75), ((0.030, 1.700), (0.080, 1.650), 0.55))):
            A2, B2 = np.array([A[0] * sg, A[1]]), np.array([B[0] * sg, B[1]]); ab = B2 - A2; L = np.linalg.norm(ab); t = np.clip(((np.stack([x, y], 1) - A2) @ ab) / L ** 2, 0, 1)
            d = np.linalg.norm(np.stack([x, y], 1) - (A2 + t[:, None] * ab), axis=1) * np.sign((ab[0] * (y - A2[1]) - ab[1] * (x - A2[0])) * sg + 1e-12)
            env = np.sin(np.pi * t) ** 0.8; prof = np.exp(-(d / 0.0065) ** 2) - 0.6 * np.exp(-((d + 0.009) / 0.006) ** 2)
            fold += amp * env * prof
    # sagging arcs under the nose, from cheek to cheek
    for yc, amp in ((1.666, 0.8), (1.645, 0.6), (1.626, 0.4)):
        ya = yc - 0.013 * (1 - (x / 0.05) ** 2); d = y - ya; env = np.clip(1 - (x / 0.052) ** 2, 0, 1) ** 1.5
        fold += amp * env * (np.exp(-(d / 0.005) ** 2) - 0.5 * np.exp(-((d + 0.0075) / 0.005) ** 2))
    fold *= smooth(0.06, 0.09, z)          # the folds are on the front and the cheeks, where it hangs (not round by the ears)
    fold = np.clip(fold * 1.5, -1.2, 1.2)  # soft but clearly there
    Hh += 0.0022 * fold
    # tension: taut and a touch glossy over the nose bridge and the cheekbones
    taut = np.exp(-(x / 0.016) ** 2 - ((y - 1.696) / 0.012) ** 2) + sum(np.exp(-((x - sg * 0.043) / 0.016) ** 2 - ((y - 1.698) / 0.01) ** 2) for sg in (-1, 1))
    taut = np.clip(taut, 0, 1)
    # a stitched centre seam down the front, from the bridge of the nose to the chin
    front = smooth(0.12, 0.15, z); ds = np.abs(x)
    Hh += 0.00032 * smooth(0.0032, 0.0008, ds) * front; stitch = np.zeros(n); seam = smooth(0.0032, 0.0008, ds) * front
    for o in (0.0026,):
        sh, sm = stitch_height(np.abs(ds - o), y, inset=0.0, pitch=0.0034, length=0.0021); Hh += sh * front; stitch += sm * front
    # the turned, stitched hem round every edge
    db, arc = lines_dist(Q, lines)
    roll = np.exp(-((db - 0.0035) / 0.0028) ** 2)                                               # the rolled hem: a soft, round bulge
    Hh += 0.00022 * roll
    sh, sm = stitch_height(db, arc, inset=0.0075, pitch=0.0036, length=0.0022); Hh += sh; stitch += sm
    stitch = np.clip(stitch, 0, 1); valley = np.clip(-fold, 0, 1); ridge = np.clip(fold, 0, 1)
    au = 0.09 * np.arctan2(x, z - 0.05); pt = WEAVE_PITCH; slub = 0.5 + 0.5 * fbm(np.stack([au / 0.02, y / 0.0015, x * 0], -1), 2)
    wa, we = np.sin(2 * np.pi * au / pt), np.sin(2 * np.pi * y / pt)
    weave = 0.5 + 0.5 * np.where(wa * we > 0, np.abs(wa), np.abs(we)) * np.sign(wa * we)          # over-under: warp up, then weft up
    Hh += 0.00005 * (weave - 0.5) * WEAVE_K
    col = srgb((46, 44, 48)) * (1 + 0.08 * fbm(Q / 0.01, 3))[:, None] * (1 + WEAVE_K * (0.16 * (weave - 0.5) + 0.06 * (slub - 0.5)))[:, None]
    # the face lights in soft cel bands, which flatten small normal changes in full light: the folds' shading goes into the colour too
    under = np.exp(-(x / 0.03) ** 2 - ((y - 1.655) / 0.03) ** 2) * front                      # the hollow where it falls away below the nose
    col = col * (1 - 0.55 * valley)[:, None] * (1 + 0.45 * ridge + 0.16 * taut)[:, None] * (1 - 0.22 * under)[:, None]
    col = col * (1 + 0.06 * roll - 0.12 * np.exp(-((db - 0.0072) / 0.0016) ** 2) - 0.35 * (1 - smooth(0.0, 0.0028, db)))[:, None]   # the roll, its soft shadow, and a dark cut edge (no bright rim)
    col = col * (1 + 0.15 * seam - 0.3 * np.exp(-((ds - 0.0034) / 0.0007) ** 2) * front)[:, None]   # the seam's raised ridge and its shadowed edges
    col = col + (srgb((84, 82, 88)) - col) * (0.75 * stitch)[:, None]
    rough = 0.84 - 0.13 * taut - 0.04 * ridge + 0.05 * valley + 0.05 * fbm(Q / 0.008, 2) + 0.05 * WEAVE_K * (weave - 0.5)
    return Hh, col, rough

# ---------------------------------------------------------------- bakes
def finish_maps(Hh, col, rough, ao, cover, mppu, mppv, strength=1.0, pad=12):
    nmap = height_to_normal(Hh, cover, mppu, mppv, strength)
    nmap, _ = dilate(nmap, cover, pad); colm, _ = dilate(col, cover, pad)
    orm = np.stack([ao, rough, np.zeros_like(rough)], -1); orm, _ = dilate(orm, cover, pad)
    return colm, nmap, orm

def save_set(out_dir, name, col, nmap, orm, sizes=(('', 2048), ('_1k', 1024))):
    for sfx, sz in sizes:
        c = Image.fromarray(to8(np.clip(col, 0, 1))); n = nmap; o = Image.fromarray(to8(np.clip(orm, 0, 1)))
        if c.size[0] != sz:
            c = c.resize((sz, sz), Image.LANCZOS); o = o.resize((sz, sz), Image.LANCZOS)
            n = np.asarray(Image.fromarray(to8(n * 0.5 + 0.5)).resize((sz, sz), Image.LANCZOS), np.float64) / 255 * 2 - 1; n = nrm(n)
        c.save(os.path.join(out_dir, f'{name}_albedo{sfx}.jpg'), quality=92)
        Image.fromarray(to8(n * 0.5 + 0.5)).save(os.path.join(out_dir, f'{name}_normal{sfx}.jpg'), quality=95)
        o.save(os.path.join(out_dir, f'{name}_orm{sfx}.jpg'), quality=92)

def bake_gear(W, J, M, mm, parts, muv, out_dir, res=2048):
    byname = {p['mat']: p for p in W['prims']}
    Ps, Ns, UVs, Ts, part_of_tri, bone, extra = [], [], [], [], [], [], []
    off = 0; plan = []
    for pi, part in enumerate(parts):
        p = part['prim']; nv = len(p['pos']); UV = np.zeros((nv, 2))
        for i, u in part['newuv'].items(): UV[i] = u
        T = p['idx'][part['tris']]
        tan = vertex_tangents(p['pos'], p['nrm'], UV, T); used = np.unique(T)
        e = dict(node=p['node'], index=p['index'], material='gear.' + part['kind'], uv=[[int(i), float(UV[i, 0]), float(UV[i, 1])] for i in used],
                 tan=[[int(i)] + [float(x) for x in tan[i]] for i in used])
        if part['kind'] == 'boot': e['tris'] = [int(t) for t in part['tris']]
        plan.append(e)
        Ps.append(p['pos']); Ns.append(p['nrm']); UVs.append(UV); Ts.append(T + off); part_of_tri += [pi] * len(T); bone += list(p['main']); off += nv
    # the mantle
    P = M['P']; S1, R1 = P.shape[:2]
    du = np.linalg.norm(np.diff(P, axis=0), axis=2); dv = np.linalg.norm(np.diff(P, axis=1), axis=2)
    um = np.concatenate([np.zeros((1, R1)), np.cumsum(du, 0)]); vm = np.concatenate([np.zeros((S1, 1)), np.cumsum(dv, 1)], 1)
    mex = np.stack([um, vm, M['fold'], M['v'], vm[:, -1:] - vm, um, um[-1:, :] - um], -1).reshape(-1, 7)
    Ps.append(P.reshape(-1, 3)); Ns.append(mm['N']); UVs.append(muv); Ts.append(mm['idx'].reshape(-1, 3) + off); part_of_tri += [2] * (len(mm['idx']) // 3); bone += ['chest'] * len(muv)
    mstart = off; off += len(muv)
    Pa, Na, UVa, Ta = np.concatenate(Ps), np.concatenate(Ns), np.concatenate(UVs), np.concatenate(Ts); part_of_tri = np.array(part_of_tri); bone = np.array(bone)
    EX = np.zeros((len(Pa), 7)); EX[mstart:] = mex
    tid, bary = raster(UVa, Ta, res, res); cover = tid >= 0
    _, Q = interp(Pa, Ta, tid, bary); _, Nq = interp(Na, Ta, tid, bary); Nq = nrm(Nq); _, Xq = interp(EX, Ta, tid, bary)
    tris_c = Ta[tid[cover]]; nearest = tris_c[np.arange(len(tris_c)), np.argmax(bary[cover], 1)]; bq = bone[nearest]
    pt = part_of_tri[tid[cover]]
    Pu, Pv = tri_frames(Pa, UVa, Ta); mppu = np.zeros((res, res)); mppv = np.zeros((res, res))
    mppu[cover] = np.linalg.norm(Pu[tid[cover]], axis=1) / res; mppv[cover] = np.linalg.norm(Pv[tid[cover]], axis=1) / res
    nC = cover.sum(); Hh = np.zeros(nC); col = np.zeros((nC, 3)); rough = np.zeros(nC); ao = np.ones(nC)
    boot = byname['body.leather']; bm = np.isin(boot['main'], ['foot.L', 'foot.R', 'shin.L', 'shin.R']); BP = boot['pos'][bm]
    info = {}
    for side, sg in (('L', 1), ('R', -1)):
        S = BP[:, 0] * sg > 0; Bs = BP[S]; low = Bs[Bs[:, 1] < 0.05]
        info[side] = dict(top=Bs[:, 1].max(), toe=Bs[:, 2].max(), heel=low[:, 2].min())
    m = pt == 0; Hh[m], col[m], rough[m], ao[m] = glove_fields(Q[m], Nq[m], bq[m], J)
    m = pt == 1; Hh[m], col[m], rough[m], ao[m] = boot_fields(Q[m], Nq[m], J, info)
    m = pt == 2; X = Xq[m]; Hh[m], col[m], rough[m], ao[m] = mantle_fields(Q[m], X[:, 0], X[:, 1], X[:, 2], X[:, 3], X[:, 4], X[:, 5], X[:, 6])
    def img(a, ch=None):
        o = np.zeros((res, res) if ch is None else (res, res, ch)); o[cover] = a; return o
    colm, nmap, orm = finish_maps(img(Hh), img(col, 3), img(np.clip(rough, 0.3, 1)), img(np.clip(ao, 0, 1)), cover, mppu, mppv)
    save_set(out_dir, 'gear', colm, nmap, orm)
    return plan

def bake_mask(W, src_dir, out_dir):
    byname = {p['mat']: p for p in W['prims']}; mk = byname['head.mask']; lines = weld_boundary(mk['pos'], mk['idx'])
    others = [p for p in W['prims'] if p['node'] == 'Hero' and p['mat'].startswith('head.') and p['mat'] != 'head.mask']
    for sfx in ('', '_1k'):
        A = Image.open(os.path.join(src_dir, f'head_albedo{sfx}.jpg')).convert('RGB'); res = A.size[0]
        tid, bary = raster(mk['uv'], mk['idx'], res, res); cover = tid >= 0
        _, Q = interp(mk['pos'], mk['idx'], tid, bary)
        Pu, Pv = tri_frames(mk['pos'], mk['uv'], mk['idx']); mppu = np.zeros((res, res)); mppv = np.zeros((res, res))
        mppu[cover] = np.linalg.norm(Pu[tid[cover]], axis=1) / res; mppv[cover] = np.linalg.norm(Pv[tid[cover]], axis=1) / res
        global WEAVE_K, WEAVE_PITCH
        WEAVE_PITCH = 0.0022; WEAVE_K = 1.0 if res >= 2048 else 0.35     # at 1K the threads would alias: only a hint
        Hh, col, rough = mask_fields(Q, lines)
        def img(a, ch=None):
            o = np.zeros((res, res) if ch is None else (res, res, ch)); o[cover] = a; return o
        colm, nmap, orm = finish_maps(img(Hh), img(col, 3), img(rough), img(np.ones(len(Q))), cover, mppu, mppv, pad=4)
        # never paint into the skin's or the eyes' islands
        busy = np.zeros((res, res), bool)
        for p in others:
            t, _ = raster(p['uv'], p['idx'], res, res); busy |= t >= 0
        grow = np.asarray(Image.fromarray((cover * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7)), np.float64) / 255 > 0.5
        sel = cover | (grow & ~busy); w = sel[..., None].astype(np.float64)
        for name, new in (('albedo', colm), ('normal', nmap * 0.5 + 0.5), ('orm', None)):
            src = np.asarray(Image.open(os.path.join(src_dir, f'head_{name}{sfx}.jpg')).convert('RGB'), np.float64) / 255
            if name == 'orm': new = src.copy(); new[..., 1] = orm[..., 1]; new[..., 0] = 1.0; new[..., 2] = 0.0
            out = src * (1 - w) + new * w
            Image.fromarray(to8(out)).save(os.path.join(out_dir, f'head_{name}{sfx}.jpg'), quality=92 if name != 'normal' else 95)
        print('mask baked at', res, 'texels', int(cover.sum()), 'px per metre ~%.0f' % (1 / np.median(mppu[cover])))

def main():
    dump, src_dir, out_dir, plan_p = sys.argv[1:5]
    W, J, Jm = load(dump)
    M = drape_mantle(W, J, Jm); mm = mantle_mesh(M, J)
    parts, muv, k = gear_layout(W, J, M)
    gear = bake_gear(W, J, M, mm, parts, muv, out_dir)
    bake_mask(W, src_dir, out_dir)
    P = M['P'].reshape(-1, 3); tan = vertex_tangents(P, mm['N'], muv, mm['idx'].reshape(-1, 3))
    plan = dict(gear=gear, mantle=dict(pos=P.tolist(), nrm=mm['N'].tolist(), uv=muv.tolist(), tan=tan.tolist(), idx=mm['idx'].tolist(), joints=mm['joints'], weights=mm['W'].tolist(), bones=mm['bones'], material='gear.mantle'))
    json.dump(plan, open(plan_p, 'w'))
    print('plan written:', plan_p)

if __name__ == '__main__':
    main()
