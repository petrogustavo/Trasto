import { CELL_STUDS, VOXEL_STUDS, cellKey, project, unproject, METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "../geo/grid.ts";
import { cellsForPolygon, ringAround } from "../geo/geometry.ts";
import type { LonLat } from "../geo/types.ts";

export const MAX_CELLS = 700;
export const SCALES = [
  { value: 0.28, label: "Escala humana", hint: "0,28 m por stud · proporción del avatar de Roblox" },
  { value: 0.5, label: "Intermedia", hint: "0,5 m por stud · sectores más grandes" },
  { value: 1, label: "Maqueta", hint: "1 m por stud · muy ligera; las calles se ven angostas" },
];

export type Plan = { cells: [number, number][]; context: [number, number][] };

export function planCells(polygons: LonLat[][], metersPerStud: number, contextRing: number): Plan {
  const unique = new Map<string, [number, number]>();
  for (const polygon of polygons) {
    for (const cell of cellsForPolygon(polygon.map((p) => project(p, metersPerStud)))) unique.set(cellKey(...cell), cell);
  }
  const cells = [...unique.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const context = contextRing > 0 ? ringAround(cells, contextRing) : [];
  return { cells, context };
}

export const cellMeters = (mps: number) => CELL_STUDS * mps;
export const voxelMeters = (mps: number) => VOXEL_STUDS * mps;

export function cellsBounds(cells: [number, number][], mps: number, marginMeters: number): [number, number, number, number] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [cx, cz] of cells) { x0 = Math.min(x0, cx); x1 = Math.max(x1, cx + 1); z0 = Math.min(z0, cz); z1 = Math.max(z1, cz + 1); }
  const [west, north] = unproject([x0 * CELL_STUDS, z0 * CELL_STUDS], mps);
  const [east, south] = unproject([x1 * CELL_STUDS, z1 * CELL_STUDS], mps);
  const dx = marginMeters / METERS_PER_DEG_LON, dy = marginMeters / METERS_PER_DEG_LAT;
  return [west - dx, south - dy, east + dx, north + dy];
}

const BLOCK_DEG = 0.02;
const OSM_MARGIN_M = 90;

/** Bloques de consulta OSM alineados a una rejilla fija (se pueden cachear). */
export function osmBlocks(cells: [number, number][], mps: number): [number, number, number, number][] {
  const blocks = new Map<string, [number, number, number, number]>();
  for (const cell of cells) {
    const [w, s, e, n] = cellsBounds([cell], mps, OSM_MARGIN_M);
    for (let j = Math.floor(s / BLOCK_DEG); j <= Math.floor(n / BLOCK_DEG); j++)
      for (let i = Math.floor(w / BLOCK_DEG); i <= Math.floor(e / BLOCK_DEG); i++)
        blocks.set(`${i},${j}`, [i * BLOCK_DEG, j * BLOCK_DEG, (i + 1) * BLOCK_DEG, (j + 1) * BLOCK_DEG].map((v) => Number(v.toFixed(5))) as [number, number, number, number]);
  }
  return [...blocks.values()];
}
