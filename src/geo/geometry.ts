import { CELL_STUDS, cellKey } from "./grid.ts";
import type { XZ } from "./types.ts";

export function pointInRings(x: number, z: number, rings: XZ[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Intersecciones ordenadas de una fila horizontal con los anillos (regla par-impar: respeta huecos). */
export function rowIntervals(rings: XZ[][], z: number): [number, number][] {
  const hits: number[] = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if (zi > z !== zj > z) hits.push(((xj - xi) * (z - zi)) / (zj - zi) + xi);
    }
  }
  hits.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]]);
  return out;
}

function segmentsCross(a: XZ, b: XZ, c: XZ, d: XZ): boolean {
  const o = (p: XZ, q: XZ, r: XZ) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Todas las celdas que el polígono toca. Se generan completas para que nunca queden celdas a medias. */
export function cellsForPolygon(ring: XZ[]): [number, number][] {
  if (ring.length < 3) return [];
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const out: [number, number][] = [];
  const minX = Math.floor(Math.min(...xs) / CELL_STUDS), maxX = Math.floor(Math.max(...xs) / CELL_STUDS);
  const minZ = Math.floor(Math.min(...zs) / CELL_STUDS), maxZ = Math.floor(Math.max(...zs) / CELL_STUDS);
  if ((maxX - minX + 1) * (maxZ - minZ + 1) > 40000) throw new Error("El polígono es demasiado grande. Divídelo en sectores.");
  for (let cz = minZ; cz <= maxZ; cz++) {
    for (let cx = minX; cx <= maxX; cx++) {
      const x0 = cx * CELL_STUDS, z0 = cz * CELL_STUDS, x1 = x0 + CELL_STUDS, z1 = z0 + CELL_STUDS;
      const corners: XZ[] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      let hit = corners.some(([x, z]) => pointInRings(x, z, [ring])) || ring.some(([x, z]) => x >= x0 && x < x1 && z >= z0 && z < z1);
      for (let i = 0; !hit && i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        hit = corners.some((c, k) => segmentsCross(a, b, c, corners[(k + 1) % 4]));
      }
      if (hit) out.push([cx, cz]);
    }
  }
  return out;
}

/** Anillo de celdas de contexto (solo relieve) alrededor de una selección. */
export function ringAround(cells: [number, number][], width: number): [number, number][] {
  const taken = new Set(cells.map(([x, z]) => cellKey(x, z)));
  const out: [number, number][] = [];
  for (const [cx, cz] of cells) {
    for (let dz = -width; dz <= width; dz++) for (let dx = -width; dx <= width; dx++) {
      const key = cellKey(cx + dx, cz + dz);
      if (!taken.has(key)) { taken.add(key); out.push([cx + dx, cz + dz]); }
    }
  }
  return out;
}

export function polylineLength(points: XZ[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

/** Remuestrea conservando todos los vértices originales (no recorta curvas ni esquinas). */
export function densify(points: XZ[], maxStep: number): XZ[] {
  if (!points.length) return [];
  const out: XZ[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) continue;
    const n = Math.ceil(length / maxStep);
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

export function distanceToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const qx = ax + dx * t, qz = az + dz * t;
  // side > 0: a la derecha según el sentido de la vía (vista desde arriba, con z = sur).
  return { distance: Math.hypot(px - qx, pz - qz), t, side: dx * (pz - az) - dz * (px - ax) };
}

export function cleanRing(points: XZ[], minStep = 0.2): XZ[] {
  const out: XZ[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > minStep) out.push(p);
  }
  if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= minStep) out.pop();
  return out;
}

/** Orientación dominante de una huella (módulo 90°), ponderada por longitud de fachada. */
export function dominantAngle(ring: XZ[]): number {
  let sx = 0, sy = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) * 4;
    sx += Math.cos(angle) * length;
    sy += Math.sin(angle) * length;
  }
  return Math.atan2(sy, sx) / 4;
}

/**
 * Descompone una huella en losas rectangulares alineadas con sus fachadas (sin cuñas).
 * Exacta para huellas ortogonales; en bordes diagonales escalona con paso <= maxSlab.
 */
export function roofSlabs(rings: XZ[][], angle: number, maxSlab: number): [number, number, number, number][] {
  const c = Math.cos(angle), s = Math.sin(angle);
  const local = rings.map((ring) => ring.map(([x, z]) => [x * c + z * s, -x * s + z * c] as XZ));
  const levels = local.flat().map((p) => p[1]).sort((a, b) => a - b);
  const cuts: number[] = [];
  for (const v of levels) if (!cuts.length || v - cuts[cuts.length - 1] > 0.4) cuts.push(v);

  type Slab = { u0: number; u1: number; v0: number; v1: number };
  const slabs: Slab[] = [];
  let open: Slab[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const lo = cuts[i], hi = cuts[i + 1], eps = Math.min(0.05, (hi - lo) / 4);
    const a = rowIntervals(local, lo + eps), b = rowIntervals(local, hi - eps);
    const straight = a.length === b.length && a.every((iv, k) => Math.abs(iv[0] - b[k][0]) < 0.6 && Math.abs(iv[1] - b[k][1]) < 0.6);
    const parts = straight ? 1 : Math.max(1, Math.ceil((hi - lo) / maxSlab));
    for (let k = 0; k < parts; k++) {
      const v0 = lo + ((hi - lo) * k) / parts, v1 = lo + ((hi - lo) * (k + 1)) / parts;
      const next: Slab[] = [];
      for (const [u0, u1] of rowIntervals(local, (v0 + v1) / 2)) {
        if (u1 - u0 < 0.3) continue;
        const prev = open.find((slab) => Math.abs(slab.u0 - u0) < 0.3 && Math.abs(slab.u1 - u1) < 0.3 && Math.abs(slab.v1 - v0) < 0.01);
        if (prev) { prev.v1 = v1; next.push(prev); }
        else { const slab = { u0, u1, v0, v1 }; slabs.push(slab); next.push(slab); }
      }
      open = next;
    }
  }
  return slabs.map(({ u0, u1, v0, v1 }) => {
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    return [u * c - v * s, u * s + v * c, u1 - u0, v1 - v0];
  });
}
