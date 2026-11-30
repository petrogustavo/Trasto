// Escenario SINTÉTICO solo para pruebas: no es geografía de Bogotá.
import { unproject } from "../src/geo/grid.ts";
import type { ElevationSampler, RawOsmElement, RouteInput, XZ } from "../src/geo/types.ts";
import { project } from "../src/geo/grid.ts";

export const MPS = 0.28;
export const geo = (points: XZ[]) => points.map((p) => { const [lon, lat] = unproject(p, MPS); return { lon, lat }; });
/** Ladera que sube hacia el este (como hacia los Cerros): 10 % de pendiente. */
export const slope: ElevationSampler = (lon, lat) => 2600 + project([lon, lat], MPS)[0] * MPS * 0.1;

export const elements: RawOsmElement[] = [
  { type: "way", id: 1, tags: { highway: "secondary", lanes: "2", name: "Calle de prueba" }, geometry: geo([[-100, 128], [600, 128]]) },
  { type: "way", id: 2, tags: { highway: "residential" }, geometry: geo([[120, -100], [120, 400]]) },
  { type: "way", id: 3, tags: { building: "yes", "building:levels": "4" }, geometry: geo([[40, 40], [90, 40], [90, 60], [70, 60], [70, 90], [40, 90], [40, 40]]) },
  { type: "way", id: 4, tags: { leisure: "park" }, geometry: geo([[150, 160], [240, 160], [240, 240], [150, 240], [150, 160]]) },
  { type: "way", id: 5, tags: { highway: "service", tunnel: "yes" }, geometry: geo([[0, 0], [100, 0]]) },
];

export const route: RouteInput = {
  id: "R1:0", code: "T1", name: "Ruta de prueba", headsign: "Oriente", color: "#e0352f", feedDate: "prueba",
  shape: [[-50, 128], [550, 128]].map((p) => unproject(p as XZ, MPS)),
  stops: [
    { stopId: "S1", name: "Paradero uno", code: "001", coordinate: unproject([100, 145], MPS), sequence: 1 },
    { stopId: "S2", name: "Paradero dos", code: "002", coordinate: unproject([400, 145], MPS), sequence: 2 },
  ],
};
export const options = { metersPerStud: MPS, estimateSidewalks: true, laneMarkings: true, buildings: true };
