import type { LonLat, RouteInput } from "../geo/types.ts";

export type Sector = { id: string; name: string; coordinates: LonLat[]; active: boolean };
export type ProjectRoute = RouteInput & { visible: boolean };
export type Ledger = Record<string, { full: string[]; context: string[] }>;
export type Project = {
  sectors: Sector[];
  routes: ProjectRoute[];
  /** Celdas ya exportadas, por escala. El plugin es la verificación definitiva. */
  ledger: Ledger;
  settings: { metersPerStud: number; contextRing: number; buildings: boolean; laneMarkings: boolean; estimateSidewalks: boolean; onlyMissing: boolean };
};

export const emptyProject = (): Project => ({
  sectors: [], routes: [], ledger: {},
  settings: { metersPerStud: 0.28, contextRing: 1, buildings: true, laneMarkings: true, estimateSidewalks: true, onlyMissing: true },
});

function legacy<T>(key: string): T[] {
  try { return JSON.parse(localStorage.getItem(key) ?? "[]") as T[]; } catch { return []; }
}

/** Recupera polígonos y rutas guardados por la versión anterior de Trasto. */
export function migrateLegacy(): Project {
  const project = emptyProject();
  project.sectors = legacy<{ id: string; name: string; coordinates: LonLat[] }>("trasto:bogota:polygons")
    .map((p) => ({ id: p.id, name: p.name, coordinates: p.coordinates, active: false }));
  project.routes = legacy<{ id: string; gtfsRouteId: string; variantId: string; code: string; longName: string; color: string; variantLabel: string; shape: LonLat[]; stops: RouteInput["stops"]; feedDate: string; visible: boolean }>("trasto:bogota:transit")
    .map((r) => ({ id: `legacy:${r.id}`, code: r.code, name: r.longName, headsign: r.variantLabel, color: r.color, feedDate: r.feedDate, shape: r.shape, stops: r.stops, visible: r.visible }));
  return project;
}
