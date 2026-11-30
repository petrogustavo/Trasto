import type { LonLat, XZ } from "./types.ts";

/**
 * Rejilla GLOBAL de Trasto. Estas constantes definen dónde cae cada celda en el mundo.
 * Cambiarlas rompe la compatibilidad entre importaciones: si se cambian, subir GRID_REVISION.
 */
export const ANCHOR: LonLat = [-74.0817, 4.6097];
export const DATUM_METERS = 2500;
export const VOXEL_STUDS = 4;
export const CELL_STUDS = 256;
export const COLUMNS_PER_CELL = CELL_STUDS / VOXEL_STUDS;
export const HEIGHT_UNIT = 0.1;
export const GRID_REVISION = 1;

// Metros por grado sobre el elipsoide WGS84 en la latitud del ancla.
const phi = (ANCHOR[1] * Math.PI) / 180;
export const METERS_PER_DEG_LAT = 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
export const METERS_PER_DEG_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);

export function project([lon, lat]: LonLat, mps: number): XZ {
  return [((lon - ANCHOR[0]) * METERS_PER_DEG_LON) / mps, (-(lat - ANCHOR[1]) * METERS_PER_DEG_LAT) / mps];
}

export function unproject([x, z]: XZ, mps: number): LonLat {
  return [ANCHOR[0] + (x * mps) / METERS_PER_DEG_LON, ANCHOR[1] - (z * mps) / METERS_PER_DEG_LAT];
}

export const elevationToY = (meters: number, mps: number) => (meters - DATUM_METERS) / mps;

export const cellKey = (cx: number, cz: number) => `${cx}_${cz}`;
export const cellOf = (x: number, z: number): [number, number] => [Math.floor(x / CELL_STUDS), Math.floor(z / CELL_STUDS)];

export function parseCellKey(key: string): [number, number] {
  const [a, b] = key.split("_").map(Number);
  return [a, b];
}

export function cellRing(cx: number, cz: number, mps: number): LonLat[] {
  const x0 = cx * CELL_STUDS, z0 = cz * CELL_STUDS, x1 = x0 + CELL_STUDS, z1 = z0 + CELL_STUDS;
  const corners: XZ[] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
  return corners.map((point) => unproject(point, mps));
}
