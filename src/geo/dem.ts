import { METERS_PER_DEG_LAT, METERS_PER_DEG_LON } from "./grid.ts";
import type { ElevationSampler, LonLat } from "./types.ts";

export const DEM_ZOOM = 13;
export const TILE_SIZE = 256;

/** Codificación Terrarium (Mapzen/Tilezen). */
export const decodeTerrarium = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768;

export function lonLatToPixel(lon: number, lat: number, zoom = DEM_ZOOM): [number, number] {
  const n = 2 ** zoom * TILE_SIZE;
  const rad = (lat * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n];
}

export function tilesForBounds(west: number, south: number, east: number, north: number, zoom = DEM_ZOOM) {
  const [x0, y0] = lonLatToPixel(west, north, zoom);
  const [x1, y1] = lonLatToPixel(east, south, zoom);
  const tiles: { z: number; x: number; y: number }[] = [];
  for (let y = Math.floor((y0 - 2) / TILE_SIZE); y <= Math.floor((y1 + 2) / TILE_SIZE); y++)
    for (let x = Math.floor((x0 - 2) / TILE_SIZE); x <= Math.floor((x1 + 2) / TILE_SIZE); x++) tiles.push({ z: zoom, x, y });
  return tiles;
}

export type DemTiles = Map<string, Float32Array>;
export const tileId = (x: number, y: number) => `${x}/${y}`;

/** Muestreo bilineal continuo, también a través de los bordes entre teselas. */
export function bilinearSampler(tiles: DemTiles, zoom = DEM_ZOOM): ElevationSampler {
  const pixel = (px: number, py: number) => {
    const tx = Math.floor(px / TILE_SIZE), ty = Math.floor(py / TILE_SIZE);
    const tile = tiles.get(tileId(tx, ty));
    if (!tile) throw new Error(`Falta la tesela de elevación ${zoom}/${tx}/${ty}.`);
    return tile[(py - ty * TILE_SIZE) * TILE_SIZE + (px - tx * TILE_SIZE)];
  };
  return (lon, lat) => {
    const [fx, fy] = lonLatToPixel(lon, lat, zoom);
    const x = Math.floor(fx - 0.5), y = Math.floor(fy - 0.5);
    const ax = fx - 0.5 - x, ay = fy - 0.5 - y;
    const top = pixel(x, y) * (1 - ax) + pixel(x + 1, y) * ax;
    const bottom = pixel(x, y + 1) * (1 - ax) + pixel(x + 1, y + 1) * ax;
    return top * (1 - ay) + bottom * ay;
  };
}

const SMOOTH_METERS = 14;
const KERNEL = [1, 2, 1];

/**
 * Filtro gaussiano 3x3. El DEM global (~30 m) incluye ruido de techos y vegetación;
 * el filtro es fijo para que dos importaciones del mismo lugar den la misma altura.
 */
export function smoothed(sample: ElevationSampler): ElevationSampler {
  const dLon = SMOOTH_METERS / METERS_PER_DEG_LON, dLat = SMOOTH_METERS / METERS_PER_DEG_LAT;
  return (lon, lat) => {
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += sample(lon + i * dLon, lat + j * dLat) * KERNEL[i + 1] * KERNEL[j + 1];
    return sum / 16;
  };
}

export function elevationProfile(shape: LonLat[], sample: ElevationSampler, count = 120) {
  if (shape.length < 2) return [] as { km: number; meters: number }[];
  const distances = [0];
  for (let i = 1; i < shape.length; i++) {
    distances.push(distances[i - 1] + Math.hypot((shape[i][0] - shape[i - 1][0]) * METERS_PER_DEG_LON, (shape[i][1] - shape[i - 1][1]) * METERS_PER_DEG_LAT));
  }
  const total = distances[distances.length - 1];
  const out: { km: number; meters: number }[] = [];
  let seg = 1;
  for (let k = 0; k < count; k++) {
    const d = (total * k) / (count - 1);
    while (seg < shape.length - 1 && distances[seg] < d) seg++;
    const span = distances[seg] - distances[seg - 1];
    const t = span ? Math.max(0, Math.min(1, (d - distances[seg - 1]) / span)) : 0;
    const a = shape[seg - 1], b = shape[seg];
    out.push({ km: d / 1000, meters: sample(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) });
  }
  return out;
}

/** Teselas necesarias para el área y para cada vértice de OSM (una vía puede salirse del sector). */
export function requiredTiles(bounds: [number, number, number, number], points: Iterable<{ lat: number; lon: number }>, zoom = DEM_ZOOM) {
  const found = new Map(tilesForBounds(...bounds, zoom).map((t) => [tileId(t.x, t.y), t]));
  const pad = 0.0006; // cubre el filtro de suavizado
  for (const { lat, lon } of points) {
    for (const t of tilesForBounds(lon - pad, lat - pad, lon + pad, lat + pad, zoom)) found.set(tileId(t.x, t.y), t);
  }
  return [...found.values()];
}
