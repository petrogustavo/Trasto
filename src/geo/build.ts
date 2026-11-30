import { ANCHOR, CELL_STUDS, COLUMNS_PER_CELL, DATUM_METERS, GRID_REVISION, HEIGHT_UNIT, VOXEL_STUDS, cellKey, cellOf, project } from "./grid.ts";
import { densify, dominantAngle, distanceToSegment, roofSlabs, rowIntervals } from "./geometry.ts";
import { base64Encode, fnv1a, rleEncode } from "./encode.ts";
import { parseOsm, type Area } from "./osm.ts";
import { MAT, MATERIALS, createSurface, type SurfaceModel } from "./surface.ts";
import type { BuildOptions, CellDetail, ElevationSampler, PackedCell, PackedRoute, PackedStop, RawOsmElement, RouteInput, TrastoPackage, XZ } from "./types.ts";

export type BuildInput = {
  elements: RawOsmElement[];
  elevation: ElevationSampler;
  /** Celdas con ciudad completa. */
  cells: [number, number][];
  /** Celdas de solo relieve (paisaje). */
  contextCells: [number, number][];
  routes: RouteInput[];
  /** Celdas ya construidas: no se vuelven a emitir, pero sí reciben hilo y paraderos de rutas nuevas. */
  builtCells?: Set<string>;
  options: BuildOptions;
  onProgress?: (done: number, total: number) => void;
  now?: string;
};

const round = (v: number) => Math.round(v * 100) / 100;
const FLAT_WATER_MAX_M = 600;

type PreparedArea = Area & { minX: number; maxX: number; minZ: number; maxZ: number; waterLevel: number | null };

function prepareAreas(areas: Area[], surface: SurfaceModel, mps: number): PreparedArea[] {
  return areas.map((area) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const ring of area.rings) for (const [x, z] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    let waterLevel: number | null = null;
    // Un lago es plano; un cauce largo sigue la pendiente del terreno.
    if (area.kind === "water" && Math.max(maxX - minX, maxZ - minZ) * mps <= FLAT_WATER_MAX_M) {
      try {
        const levels = area.rings[0].map(([x, z]) => surface.natural(x, z)).sort((a, b) => a - b);
        waterLevel = levels[Math.floor(levels.length * 0.15)];
      } catch { waterLevel = null; } // la orilla sale del área con elevación descargada
    }
    return { ...area, minX, maxX, minZ, maxZ, waterLevel };
  });
}

function buildCell(cx: number, cz: number, detail: CellDetail, surface: SurfaceModel, areas: PreparedArea[], waterLines: { points: XZ[]; width: number }[], mps: number) {
  const n = COLUMNS_PER_CELL;
  const heights = new Float64Array(n * n);
  const materials = new Uint8Array(n * n).fill(MAT.grass);
  const roadMask = new Uint8Array(n * n);
  const x0 = cx * CELL_STUDS, z0 = cz * CELL_STUDS;
  const center = (i: number) => i * VOXEL_STUDS + VOXEL_STUDS / 2;

  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const x = x0 + center(i), z = z0 + center(k);
    if (detail === "context") { heights[k * n + i] = surface.natural(x, z); continue; }
    const ground = surface.sampleGround(x, z);
    heights[k * n + i] = ground.y;
    if (ground.material !== null) { materials[k * n + i] = ground.material; roadMask[k * n + i] = 1; }
  }

  if (detail === "full") {
    const paint = (area: PreparedArea) => {
      if (area.maxX < x0 || area.minX > x0 + CELL_STUDS || area.maxZ < z0 || area.minZ > z0 + CELL_STUDS) return;
      for (let k = 0; k < n; k++) {
        for (const [a, b] of rowIntervals(area.rings, z0 + center(k))) {
          const from = Math.max(0, Math.ceil((a - x0 - 2) / VOXEL_STUDS)), to = Math.min(n - 1, Math.floor((b - x0 - 2) / VOXEL_STUDS));
          for (let i = from; i <= to; i++) {
            const index = k * n + i;
            if (roadMask[index]) continue;
            materials[index] = area.kind === "water" ? MAT.water : area.kind === "wood" ? MAT.wood : MAT.grass;
            if (area.kind === "water") heights[index] = area.waterLevel !== null ? Math.min(heights[index], area.waterLevel) : heights[index] - 0.5 / mps;
          }
        }
      }
    };
    for (const kind of ["green", "wood", "water"] as const) areas.filter((a) => a.kind === kind).forEach(paint);

    for (const line of waterLines) {
      const half = Math.max(line.width / 2, VOXEL_STUDS / 2);
      for (let s = 1; s < line.points.length; s++) {
        const [ax, az] = line.points[s - 1], [bx, bz] = line.points[s];
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - x0) / VOXEL_STUDS)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + half - x0) / VOXEL_STUDS));
        const k0 = Math.max(0, Math.floor((Math.min(az, bz) - half - z0) / VOXEL_STUDS)), k1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + half - z0) / VOXEL_STUDS));
        for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
          const index = k * n + i;
          if (roadMask[index] || materials[index] === MAT.water) continue;
          if (distanceToSegment(x0 + center(i), z0 + center(k), ax, az, bx, bz).distance <= half) {
            materials[index] = MAT.water;
            heights[index] -= 0.6 / mps;
          }
        }
      }
    }
  }

  let minY = Infinity, maxY = -Infinity;
  for (const h of heights) { minY = Math.min(minY, h); maxY = Math.max(maxY, h); }
  minY = Math.floor(minY);
  if ((maxY - minY) / HEIGHT_UNIT > 65535) throw new Error("Desnivel de celda fuera de rango.");
  const packed = new Uint8Array(n * n * 2);
  heights.forEach((h, index) => {
    const value = Math.round((h - minY) / HEIGHT_UNIT);
    packed[index * 2] = value & 255;
    packed[index * 2 + 1] = value >> 8;
  });
  return { minY, maxY: round(maxY), heights: base64Encode(packed), surface: base64Encode(rleEncode(materials)) };
}

export function buildPackage(input: BuildInput): TrastoPackage {
  const { options } = input;
  const mps = options.metersPerStud;
  const city = parseOsm(input.elements, mps, options.estimateSidewalks);
  const surface = createSurface(city, input.elevation, mps);
  const areas = prepareAreas(city.areas, surface, mps);
  const cells = new Map<string, PackedCell>();
  const full = new Set(input.cells.map(([x, z]) => cellKey(x, z)));

  const built = input.builtCells ?? new Set<string>();
  const jobs: { cx: number; cz: number; detail: CellDetail }[] = [
    ...input.cells.filter(([cx, cz]) => !built.has(cellKey(cx, cz))).map(([cx, cz]) => ({ cx, cz, detail: "full" as const })),
    ...input.contextCells.filter(([cx, cz]) => !full.has(cellKey(cx, cz))).map(([cx, cz]) => ({ cx, cz, detail: "context" as const })),
  ];
  jobs.forEach(({ cx, cz, detail }, index) => {
    const key = cellKey(cx, cz);
    cells.set(key, { key, cx, cz, detail, hash: "", ...buildCell(cx, cz, detail, surface, areas, city.waterLines, mps), buildings: [], markings: [], bridges: [] });
    input.onProgress?.(index + 1, jobs.length);
  });
  const cellAt = (x: number, z: number) => {
    const key = cellKey(...cellOf(x, z));
    return full.has(key) ? cells.get(key) : undefined;
  };
  const selectedCell = (x: number, z: number) => {
    const key = cellKey(...cellOf(x, z));
    return full.has(key) ? key : undefined;
  };

  // Edificios: muros verticales desde la cota más baja del terreno bajo la huella.
  if (options.buildings) {
    for (const building of city.buildings) {
      const outer = building.rings[0];
      const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1]);
      const cell = cellAt((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2);
      if (!cell) continue;
      const ground = densify([...outer, outer[0]], VOXEL_STUDS).map(([x, z]) => surface.heightAt(x, z)).sort((a, b) => a - b);
      const reference = ground[Math.floor(ground.length / 2)];
      const top = Math.max(reference + building.heightMeters / mps, ground[ground.length - 1] + 2.4 / mps);
      const angle = dominantAngle(outer);
      cell.buildings.push({
        id: building.id, name: building.name,
        rings: building.rings.map((ring) => ring.flatMap(([x, z]) => [round(x), round(z)])),
        base: round(ground[0] - 0.5), top: round(top), roofAngle: Math.round(angle * 1e5) / 1e5,
        roof: roofSlabs(building.rings, angle, Math.max(2, 1.5 / mps)).map((s) => s.map(round) as [number, number, number, number]),
        heightMeters: round(building.heightMeters), heightEstimated: building.heightEstimated,
      });
    }
  }

  // Marcas viales (solo donde OSM declara carriles) y tableros de puentes.
  for (const road of city.roads) {
    const profile = surface.profiles.get(road.id)!;
    if (road.bridge) {
      for (let i = 1; i < profile.line.length; i++) {
        const [ax, az] = profile.line[i - 1], [bx, bz] = profile.line[i];
        cellAt((ax + bx) / 2, (az + bz) / 2)?.bridges.push([ax, profile.heights[i - 1], az, bx, profile.heights[i], bz, road.carriage + road.leftWalk + road.rightWalk].map(round));
      }
    }
    if (!options.laneMarkings || !road.lanes || road.lanes < 2 || (road.kind !== "road" && road.kind !== "busway")) continue;
    const lanes = Math.round(road.lanes);
    const line = densify(road.points, 1 / mps);
    let along = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1e-6) continue;
      const dx = (bx - ax) / length, dz = (bz - az) / length;
      const dashOn = (along * mps) % 8 < 3;
      along += length;
      for (let k = 1; k < lanes; k++) {
        const centerLine = !road.oneway && k === Math.floor(lanes / 2);
        if (!centerLine && !dashOn) continue;
        const offset = -road.carriage / 2 + (road.carriage * k) / lanes;
        const p: XZ = [ax - dz * offset, az + dx * offset], q: XZ = [bx - dz * offset, bz + dx * offset];
        const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
        const cell = cellAt(mx, mz);
        if (!cell || surface.crossesAt(mx, mz, road.id, dx, dz)) continue;
        const yAt = (point: XZ, t: number) => road.bridge ? bridgeHeight(profile, [ax + (bx - ax) * t, az + (bz - az) * t]) : surface.heightAt(point[0], point[1]);
        cell.markings.push([p[0], yAt(p, 0), p[1], q[0], yAt(q, 1), q[1], centerLine ? 1 : 0].map(round));
      }
    }
  }

  // Hilo de cada ruta, partido por celda: una celda ya construida no se repite.
  const stops = new Map<string, PackedStop>();
  const routes: PackedRoute[] = input.routes.map((route) => {
    const line = densify(route.shape.map((p) => project(p, mps)), Math.max(3, 4 / mps));
    const chunks: PackedRoute["chunks"] = [];
    const perCell = new Map<string, number>();
    let current: { cell: string; points: number[] } | null = null;
    const lift = 1.2 / mps;
    const flush = () => {
      if (current && current.points.length >= 6) {
        const index = perCell.get(current.cell) ?? 0;
        perCell.set(current.cell, index + 1);
        chunks.push({ key: `${current.cell}:${index}`, ...current });
      }
      current = null;
    };
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i];
      const cell = selectedCell((ax + bx) / 2, (az + bz) / 2);
      if (!cell) { flush(); continue; }
      if (!current || current.cell !== cell) {
        flush();
        current = { cell, points: [ax, surface.heightAt(ax, az) + lift, az].map(round) };
      }
      current.points.push(...[bx, surface.heightAt(bx, bz) + lift, bz].map(round));
    }
    flush();

    for (const stop of route.stops) {
      const [x, z] = project(stop.coordinate, mps);
      const cell = selectedCell(x, z);
      if (!cell) continue;
      const existing = stops.get(stop.stopId);
      if (existing) { if (!existing.routes.includes(route.code)) existing.routes.push(route.code); continue; }
      let best = Infinity, forward: [number, number] = [1, 0];
      for (let i = 1; i < line.length; i++) {
        const d = distanceToSegment(x, z, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]).distance;
        if (d < best) {
          const dx = line[i][0] - line[i - 1][0], dz = line[i][1] - line[i - 1][1], l = Math.hypot(dx, dz) || 1;
          best = d; forward = [round(dx / l), round(dz / l)];
        }
      }
      stops.set(stop.stopId, { id: stop.stopId, name: stop.name, code: stop.code, cell, position: [round(x), round(surface.heightAt(x, z)), round(z)], forward, routes: [route.code] });
    }
    return { id: route.id, code: route.code, name: route.name, headsign: route.headsign, color: route.color, feedDate: route.feedDate, chunks };
  }).filter((route) => route.chunks.length > 0);

  const list = [...cells.values()];
  for (const cell of list) cell.hash = fnv1a(JSON.stringify([cell.detail, cell.heights, cell.surface, cell.buildings, cell.markings, cell.bridges]));

  return {
    format: "trasto-roblox",
    version: 2,
    exportedAt: input.now ?? new Date().toISOString(),
    grid: { anchor: ANCHOR, datumMeters: DATUM_METERS, metersPerStud: mps, cellStuds: CELL_STUDS, voxelStuds: VOXEL_STUDS, heightUnit: HEIGHT_UNIT, revision: GRID_REVISION },
    materials: [...MATERIALS],
    attribution: ["© OpenStreetMap contributors (ODbL)", "Elevación: Terrain Tiles (Mapzen/Tilezen) en AWS Open Data", ...(routes.length ? ["GTFS estático: TRANSMILENIO S.A."] : [])],
    cells: list,
    routes,
    stops: [...stops.values()],
    stats: {
      cells: list.filter((c) => c.detail === "full").length,
      contextCells: list.filter((c) => c.detail === "context").length,
      buildings: list.reduce((s, c) => s + c.buildings.length, 0),
      markings: list.reduce((s, c) => s + c.markings.length, 0),
      bridgeSegments: list.reduce((s, c) => s + c.bridges.length, 0),
      skippedTunnels: city.skippedTunnels,
      routes: routes.length,
      stops: stops.size,
    },
  };
}

function bridgeHeight(profile: { line: XZ[]; heights: number[] }, [x, z]: XZ): number {
  let best = Infinity, y = profile.heights[0];
  for (let i = 1; i < profile.line.length; i++) {
    const hit = distanceToSegment(x, z, profile.line[i - 1][0], profile.line[i - 1][1], profile.line[i][0], profile.line[i][1]);
    if (hit.distance < best) { best = hit.distance; y = profile.heights[i - 1] + (profile.heights[i] - profile.heights[i - 1]) * hit.t; }
  }
  return y;
}

