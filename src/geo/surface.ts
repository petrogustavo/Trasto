import { elevationToY, unproject } from "./grid.ts";
import { densify, distanceToSegment } from "./geometry.ts";
import type { CityData, Road } from "./osm.ts";
import type { ElevationSampler, XZ } from "./types.ts";

export const MATERIALS = ["Grass", "LeafyGrass", "Asphalt", "Pavement", "Concrete", "Brick", "Water", "Ground"] as const;
export const MAT = { grass: 0, wood: 1, asphalt: 2, pavement: 3, concrete: 4, cycle: 5, water: 6, ground: 7 } as const;

const PROFILE_STEP_M = 4;
const PROFILE_WINDOW = 6;
export const BLEND_M = 7;
const CURB_M = 0.15;
const BUCKET = 64;

type Segment = { road: Road; order: number; ax: number; az: number; ay: number; bx: number; bz: number; by: number };

/**
 * Rasante de una vía: elevación real suavizada A LO LARGO de su eje.
 * La ventana es simétrica y se reduce hacia los extremos: así los extremos conservan la altura
 * del terreno y dos vías que comparten nodo coinciden.
 */
export function roadProfile(points: XZ[], ground: (x: number, z: number) => number, step: number, bridge: boolean) {
  const line = densify(points, step);
  const raw = line.map(([x, z]) => ground(x, z));
  if (bridge) {
    // Sin cota de tablero en los datos: se interpola entre estribos.
    const along = [0];
    for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const total = along[along.length - 1] || 1;
    return { line, heights: along.map((d) => raw[0] + ((raw[raw.length - 1] - raw[0]) * d) / total) };
  }
  const heights = raw.map((_, i) => {
    const w = Math.min(PROFILE_WINDOW, i, raw.length - 1 - i);
    let sum = 0, weights = 0;
    for (let k = -w; k <= w; k++) {
      const weight = w + 1 - Math.abs(k);
      sum += raw[i + k] * weight;
      weights += weight;
    }
    return sum / weights;
  });
  return { line, heights };
}

export type SurfaceModel = ReturnType<typeof createSurface>;

/** Modelo continuo del suelo: relieve real + rasantes viales + canales. Es la única fuente de alturas. */
export function createSurface(city: CityData, elevation: ElevationSampler, mps: number) {
  const natural = (x: number, z: number) => {
    const [lon, lat] = unproject([x, z], mps);
    return elevationToY(elevation(lon, lat), mps);
  };
  const blend = BLEND_M / mps;
  const buckets = new Map<string, Segment[]>();
  const profiles = new Map<string, { line: XZ[]; heights: number[] }>();

  const insert = (segment: Segment, reach: number) => {
    const x0 = Math.floor((Math.min(segment.ax, segment.bx) - reach) / BUCKET), x1 = Math.floor((Math.max(segment.ax, segment.bx) + reach) / BUCKET);
    const z0 = Math.floor((Math.min(segment.az, segment.bz) - reach) / BUCKET), z1 = Math.floor((Math.max(segment.az, segment.bz) + reach) / BUCKET);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const key = `${x},${z}`;
      const list = buckets.get(key);
      if (list) list.push(segment); else buckets.set(key, [segment]);
    }
  };

  city.roads.forEach((road, order) => {
    const profile = roadProfile(road.points, natural, PROFILE_STEP_M / mps, road.bridge);
    profiles.set(road.id, profile);
    if (road.bridge) return; // un puente no modifica el suelo que cruza
    const reach = road.carriage / 2 + Math.max(road.leftWalk, road.rightWalk) + blend;
    for (let i = 1; i < profile.line.length; i++) {
      const [ax, az] = profile.line[i - 1], [bx, bz] = profile.line[i];
      insert({ road, order, ax, az, ay: profile.heights[i - 1], bx, bz, by: profile.heights[i] }, reach);
    }
  });

  /** Altura y material del suelo en un punto. `base` es el material cuando no hay vía. */
  function sampleGround(x: number, z: number): { y: number; material: number | null } {
    const terrain = natural(x, z);
    const list = buckets.get(`${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`);
    if (!list) return { y: terrain, material: null };
    // Distancia más cercana por vía.
    const near = new Map<number, { segment: Segment; distance: number; y: number; side: number }>();
    for (const s of list) {
      const hit = distanceToSegment(x, z, s.ax, s.az, s.bx, s.bz);
      const previous = near.get(s.order);
      if (!previous || hit.distance < previous.distance) near.set(s.order, { segment: s, distance: hit.distance, y: s.ay + (s.by - s.ay) * hit.t, side: hit.side });
    }
    let coreSum = 0, coreWeight = 0, blendSum = 0, blendWeight = 0, blendMax = 0;
    let material: number | null = null, rank = 0, curb = false, onCarriage = false;
    for (const { segment, distance, y, side } of near.values()) {
      const road = segment.road;
      const half = road.carriage / 2;
      const walk = side > 0 ? road.rightWalk : road.leftWalk;
      const outer = half + walk;
      if (distance <= outer) {
        const weight = (1 - distance / (outer + 0.01) + 0.05) ** 2 * road.carriage;
        coreSum += y * weight;
        coreWeight += weight;
        let candidate: number, priority: number;
        if (distance <= half) {
          if (road.kind === "road" || road.kind === "busway") {
            candidate = road.kind === "busway" || road.concrete ? MAT.concrete : MAT.asphalt;
            priority = road.kind === "busway" ? 5 : 4;
            onCarriage = true;
          } else if (road.kind === "cycleway") { candidate = MAT.cycle; priority = 3; }
          else { candidate = MAT.pavement; priority = 2; }
        } else { candidate = MAT.pavement; priority = 1; curb = true; }
        if (priority > rank) { rank = priority; material = candidate; }
      } else if (distance < outer + blend) {
        const t = 1 - (distance - outer) / blend;
        blendSum += y * t * t;
        blendWeight += t * t;
        blendMax = Math.max(blendMax, t);
      }
    }
    if (coreWeight > 0) return { y: coreSum / coreWeight + (curb && !onCarriage ? CURB_M / mps : 0), material };
    if (blendWeight > 0) {
      const k = blendMax * blendMax * (3 - 2 * blendMax);
      return { y: terrain + (blendSum / blendWeight - terrain) * k, material: null };
    }
    return { y: terrain, material: null };
  }

  /** ¿El punto cae sobre la calzada de otra vía que cruza? (para no pintar carriles dentro de cruces) */
  function crossesAt(x: number, z: number, own: string, dirX: number, dirZ: number): boolean {
    const list = buckets.get(`${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`) ?? [];
    return list.some((s) => {
      if (s.road.id === own || (s.road.kind !== "road" && s.road.kind !== "busway")) return false;
      const dx = s.bx - s.ax, dz = s.bz - s.az, length = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx * dirX + dz * dirZ) / length) > 0.9) return false;
      return distanceToSegment(x, z, s.ax, s.az, s.bx, s.bz).distance < s.road.carriage / 2;
    });
  }

  return { natural, sampleGround, heightAt: (x: number, z: number) => sampleGround(x, z).y, crossesAt, profiles };
}
