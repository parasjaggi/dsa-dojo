// Monster navigation with Recast and Detour (recast-navigation-js, MIT): a navigation mesh is built from the
// walkable ground with every building, wall, arch pillar and shrine cut out, and monsters follow Detour paths around
// them instead of walking straight at the hero and sticking to walls.
import { init, NavMeshQuery } from '@recast-navigation/core';
import { generateSoloNavMesh } from '@recast-navigation/generators';

// area: { x0, x1, z0, z1 }, walk(x, z) -> bool (ground you may stand on, ignoring buildings), solid(x, z) -> bool, height(x, z)
export async function buildNav(area, walk, solid, height, step = 1.0) {
  await init();
  const nx = Math.ceil((area.x1 - area.x0) / step), nz = Math.ceil((area.z1 - area.z0) / step);
  const vid = new Int32Array((nx + 1) * (nz + 1)).fill(-1), pos = [], idx = [];
  const v = (i, j) => { const k = j * (nx + 1) + i; if (vid[k] < 0) { const x = area.x0 + i * step, z = area.z0 + j * step; vid[k] = pos.length / 3; pos.push(x, height(x, z), z); } return vid[k]; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const cx = area.x0 + (i + 0.5) * step, cz = area.z0 + (j + 0.5) * step;
    if (!walk(cx, cz) || solid(cx, cz)) continue;
    const a = v(i, j), b = v(i + 1, j), c = v(i + 1, j + 1), d = v(i, j + 1);
    idx.push(a, d, c, a, c, b);   // counter-clockwise seen from above, so Recast treats it as floor
  }
  if (!idx.length) return null;
  const { success, navMesh } = generateSoloNavMesh(new Float32Array(pos), new Uint32Array(idx), {
    cs: 0.5, ch: 0.3, walkableSlopeAngle: 55, walkableHeight: 6, walkableClimb: 4, walkableRadius: 1, maxEdgeLen: 16, maxSimplificationError: 1.3, minRegionArea: 6, mergeRegionArea: 20, detailSampleDist: 4, detailSampleMaxError: 0.6,
  });
  if (!success) return null;
  const query = new NavMeshQuery(navMesh);
  const he = { x: 3, y: 8, z: 3 };
  return {
    navMesh, query, tris: idx.length / 3,
    // corners of the shortest path from a to b (both {x, y, z}); an empty list means no route
    path(a, b) {
      try { const r = query.computePath(a, b, { halfExtents: he }); return r.success ? r.path : []; } catch (e) { return []; }
    },
  };
}
