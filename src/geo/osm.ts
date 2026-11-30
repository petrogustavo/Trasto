import { project } from "./grid.ts";
import { cleanRing } from "./geometry.ts";
import type { LonLat, RawOsmElement, XZ } from "./types.ts";

export type RoadKind = "road" | "busway" | "sidewalk" | "cycleway";

export type Road = {
  id: string;
  name: string;
  kind: RoadKind;
  highway: string;
  points: XZ[];
  /** Medidas en studs. */
  carriage: number;
  leftWalk: number;
  rightWalk: number;
  lanes: number | null;
  oneway: boolean;
  bridge: boolean;
  concrete: boolean;
  widthEstimated: boolean;
  walkEstimated: boolean;
};

export type AreaKind = "green" | "wood" | "water";
export type Area = { id: string; kind: AreaKind; rings: XZ[][] };
export type WaterLine = { id: string; points: XZ[]; width: number };
export type Building = { id: string; name: string; rings: XZ[][]; heightMeters: number; heightEstimated: boolean };

export type CityData = { roads: Road[]; areas: Area[]; waterLines: WaterLine[]; buildings: Building[]; skippedTunnels: number };

const WALKING = new Set(["footway", "pedestrian", "path", "steps", "bridleway", "corridor"]);
const DEFAULT_WIDTH: Record<string, number> = {
  motorway: 14, trunk: 12.8, primary: 10, secondary: 7.5, tertiary: 6.5, unclassified: 5.5, residential: 5.5,
  living_street: 4.5, service: 3.5, track: 3, footway: 1.8, pedestrian: 4, path: 1.5, steps: 2, cycleway: 2,
  busway: 7, motorway_link: 5, trunk_link: 5, primary_link: 4.5, secondary_link: 4, tertiary_link: 4,
};
const DEFAULT_WALK: Record<string, number> = { primary: 3, secondary: 2.5, tertiary: 2.2, residential: 1.8, unclassified: 1.5, living_street: 1.5, trunk: 2.5 };
const WATERWAY_WIDTH: Record<string, number> = { river: 12, canal: 8, stream: 2.5, drain: 2, ditch: 1.2 };

function num(value: string | undefined, max: number): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 && parsed <= max ? parsed : null;
}

type Geo = ({ lat: number; lon: number } | null)[] | undefined;
const toLonLat = (geometry: Geo): LonLat[] => (geometry ?? []).filter((p): p is { lat: number; lon: number } => !!p).map((p) => [p.lon, p.lat]);
const isClosed = (line: LonLat[]) => line.length >= 4 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];

/** Une los tramos de una relación multipolígono en anillos cerrados. Los tramos incompletos se descartan. */
export function assembleRings(segments: LonLat[][]): LonLat[][] {
  const same = (a: LonLat, b: LonLat) => a[0] === b[0] && a[1] === b[1];
  const pending = segments.filter((s) => s.length >= 2).map((s) => [...s]);
  const rings: LonLat[][] = [];
  while (pending.length) {
    const ring = pending.shift()!;
    let grew = true;
    while (!isClosed(ring) && grew) {
      grew = false;
      const end = ring[ring.length - 1];
      for (let i = 0; i < pending.length; i++) {
        const candidate = pending[i];
        if (same(candidate[0], end)) ring.push(...candidate.slice(1));
        else if (same(candidate[candidate.length - 1], end)) ring.push(...candidate.slice(0, -1).reverse());
        else continue;
        pending.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (isClosed(ring)) rings.push(ring);
  }
  return rings;
}

function areaKind(tags: Record<string, string>): AreaKind | null {
  if (tags.natural === "water" || tags.water || tags.landuse === "reservoir" || tags.waterway === "riverbank") return "water";
  if (tags.natural === "wood" || tags.landuse === "forest") return "wood";
  if (["park", "garden", "pitch", "golf_course"].includes(tags.leisure) || ["grass", "meadow", "recreation_ground", "village_green", "cemetery"].includes(tags.landuse) || ["grassland", "scrub", "wetland"].includes(tags.natural)) return "green";
  return null;
}

function toRoad(id: string, tags: Record<string, string>, points: XZ[], mps: number, estimateSidewalks: boolean): Road {
  const highway = tags.highway;
  const kind: RoadKind = highway === "busway" || tags.bus === "designated" && highway === "service" ? "busway"
    : highway === "cycleway" ? "cycleway" : WALKING.has(highway) ? "sidewalk" : "road";
  const lanes = num(tags.lanes, 12);
  const width = num(tags.width, 80);
  const carriageMeters = width ?? (lanes && (kind === "road" || kind === "busway") ? lanes * (kind === "busway" ? 3.5 : 3.2) : DEFAULT_WIDTH[highway] ?? 5);

  let left = 0, right = 0, walkEstimated = false;
  if (kind === "road") {
    const tag = tags.sidewalk ?? tags["sidewalk:both"];
    const walk = num(tags["sidewalk:width"] ?? tags["sidewalk:both:width"], 15) ?? DEFAULT_WALK[highway] ?? 0;
    if (tag === "both" || tag === "yes") left = right = walk || 1.8;
    else if (tag === "left") left = walk || 1.8;
    else if (tag === "right") right = walk || 1.8;
    else if (tag === undefined && estimateSidewalks && walk && tags["sidewalk:left"] !== "separate" && tags["sidewalk:right"] !== "separate") {
      left = right = walk;
      walkEstimated = true;
    }
  }
  return {
    id, name: tags.name ?? "", kind, highway, points,
    carriage: carriageMeters / mps, leftWalk: left / mps, rightWalk: right / mps, lanes,
    oneway: tags.oneway === "yes" || tags.oneway === "-1" || highway === "motorway",
    bridge: !!tags.bridge && tags.bridge !== "no",
    concrete: tags.surface === "concrete" || tags.surface === "concrete:plates",
    widthEstimated: width === null, walkEstimated,
  };
}

export function parseOsm(elements: RawOsmElement[], mps: number, estimateSidewalks = true): CityData {
  const data: CityData = { roads: [], areas: [], waterLines: [], buildings: [], skippedTunnels: 0 };
  const seen = new Set<string>();
  const projectRing = (line: LonLat[]) => cleanRing(line.map((p) => project(p, mps)));

  // Orden estable: la salida no depende del orden en que respondió Overpass.
  const ordered = [...elements].sort((a, b) => (a.type === b.type ? a.id - b.id : a.type < b.type ? -1 : 1));
  for (const element of ordered) {
    const tags = element.tags ?? {};
    const id = `osm:${element.type}:${element.id}`;
    if (seen.has(id)) continue;
    seen.add(id);

    let rings: XZ[][] = [];
    let line: LonLat[] = [];
    if (element.type === "way") {
      line = toLonLat(element.geometry);
      if (isClosed(line)) rings = [projectRing(line)];
    } else if (element.type === "relation") {
      const members = (element.members ?? []).filter((m) => m.type === "way");
      const outer = assembleRings(members.filter((m) => m.role !== "inner").map((m) => toLonLat(m.geometry)));
      const inner = assembleRings(members.filter((m) => m.role === "inner").map((m) => toLonLat(m.geometry)));
      if (outer.length) rings = [...outer, ...inner].map(projectRing);
    }
    rings = rings.filter((ring) => ring.length >= 3);

    if (tags.building && tags.building !== "no") {
      if (!rings.length || tags.location === "underground") continue;
      const measured = num(tags.height ?? tags["building:height"], 400);
      const levels = num(tags["building:levels"], 100);
      data.buildings.push({ id, name: tags.name ?? "", rings, heightMeters: measured ?? (levels ? levels * 3.1 : 8), heightEstimated: measured === null });
      continue;
    }
    if (tags.highway && element.type === "way") {
      if (["proposed", "construction", "platform", "raceway"].includes(tags.highway) || tags.area === "yes") continue;
      if (tags.tunnel && tags.tunnel !== "no") { data.skippedTunnels++; continue; }
      const points = line.map((p) => project(p, mps));
      if (points.length >= 2) data.roads.push(toRoad(id, tags, points, mps, estimateSidewalks));
      continue;
    }
    const area = areaKind(tags);
    if (area && rings.length) { data.areas.push({ id, kind: area, rings }); continue; }
    if (tags.waterway && WATERWAY_WIDTH[tags.waterway] && element.type === "way" && !(tags.tunnel && tags.tunnel !== "no")) {
      data.waterLines.push({ id, points: line.map((p) => project(p, mps)), width: (num(tags.width, 200) ?? WATERWAY_WIDTH[tags.waterway]) / mps });
    }
  }
  return data;
}

export function overpassQuery(west: number, south: number, east: number, north: number): string {
  const box = `(${south},${west},${north},${east})`;
  const areas = [
    `["leisure"~"^(park|garden|pitch|golf_course)$"]`,
    `["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|cemetery|reservoir)$"]`,
    `["natural"~"^(wood|grassland|scrub|wetland|water)$"]`,
    `["waterway"="riverbank"]`,
  ];
  const parts = [
    `way["highway"]${box};`, `way["building"]${box};`, `relation["building"]["type"="multipolygon"]${box};`,
    `way["waterway"~"^(river|canal|stream|drain|ditch)$"]${box};`,
    ...areas.flatMap((a) => [`way${a}${box};`, `relation${a}["type"="multipolygon"]${box};`]),
  ];
  return `[out:json][timeout:60][maxsize:134217728];(${parts.join("")});out body geom;`;
}
