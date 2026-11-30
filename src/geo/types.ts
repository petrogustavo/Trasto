/** [longitud, latitud] WGS84 */
export type LonLat = [number, number];
/** [x, z] en studs sobre la rejilla global (x = este, z = sur). */
export type XZ = [number, number];

export type RawOsmElement = {
  type: "way" | "relation" | "node";
  id: number;
  tags?: Record<string, string>;
  geometry?: ({ lat: number; lon: number } | null)[];
  members?: { type: string; role?: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
};

/** Devuelve la elevación real (metros sobre el nivel del mar) en un punto. */
export type ElevationSampler = (lon: number, lat: number) => number;

export type RouteInput = {
  id: string;
  code: string;
  name: string;
  headsign: string;
  color: string;
  feedDate: string;
  shape: LonLat[];
  stops: { stopId: string; name: string; code: string; coordinate: LonLat; sequence: number }[];
};

export type BuildOptions = {
  metersPerStud: number;
  estimateSidewalks: boolean;
  laneMarkings: boolean;
  buildings: boolean;
};

export type CellDetail = "full" | "context";

export type PackedBuilding = {
  id: string;
  name: string;
  /** Anillos [x0,z0,x1,z1,...] en studs globales, sin repetir el primer punto. */
  rings: number[][];
  base: number;
  top: number;
  /** Orientación de la cubierta en radianes (eje U en el plano XZ). */
  roofAngle: number;
  /** Losas de cubierta [centroX, centroZ, largoU, largoV]. */
  roof: [number, number, number, number][];
  heightMeters: number;
  heightEstimated: boolean;
};

export type PackedCell = {
  key: string;
  cx: number;
  cz: number;
  detail: CellDetail;
  hash: string;
  minY: number;
  maxY: number;
  /** Uint16 little-endian en base64; Y = minY + valor * heightUnit. Orden: z externo, x interno. */
  heights: string;
  /** Pares [repeticiones, material] en bytes, base64. */
  surface: string;
  buildings: PackedBuilding[];
  /** [x1,y1,z1,x2,y2,z2,color] color: 0 blanco, 1 amarillo. */
  markings: number[][];
  /** Tableros de puentes: [x1,y1,z1,x2,y2,z2,ancho]. */
  bridges: number[][];
};

export type PackedRoute = {
  id: string;
  code: string;
  name: string;
  headsign: string;
  color: string;
  feedDate: string;
  /** Tramos del hilo por celda; puntos [x,y,z,...]. Un tramo nunca cruza de celda. */
  chunks: { key: string; cell: string; points: number[] }[];
};

export type PackedStop = {
  id: string;
  name: string;
  code: string;
  cell: string;
  position: [number, number, number];
  /** Dirección de avance de la ruta en el plano XZ (vector unitario). */
  forward: [number, number];
  routes: string[];
};

export type TrastoPackage = {
  format: "trasto-roblox";
  version: 2;
  exportedAt: string;
  grid: {
    anchor: LonLat;
    datumMeters: number;
    metersPerStud: number;
    cellStuds: number;
    voxelStuds: number;
    heightUnit: number;
    revision: number;
  };
  materials: string[];
  attribution: string[];
  cells: PackedCell[];
  routes: PackedRoute[];
  stops: PackedStop[];
  stats: Record<string, number>;
};
