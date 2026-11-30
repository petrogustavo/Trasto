/// <reference lib="webworker" />
import { buildPackage } from "../geo/build.ts";
import { DEM_ZOOM, bilinearSampler, decodeTerrarium, elevationProfile, requiredTiles, smoothed, tileId, tilesForBounds, type DemTiles } from "../geo/dem.ts";
import { cellKey } from "../geo/grid.ts";
import { parseGtfsZip } from "../lib/gtfs.ts";
import { cellsBounds, osmBlocks } from "../lib/plan.ts";
import type { EngineRequest, EngineResponse, BuildRequest } from "./protocol.ts";
import type { LonLat, RawOsmElement } from "../geo/types.ts";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const tiles: DemTiles = new Map();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchRetry(url: string): Promise<Response> {
  let message = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      message = body.message ?? `HTTP ${response.status}`;
      if (response.status < 429) break;
    } catch (error) { message = error instanceof Error ? error.message : "error de red"; }
    await wait(2500 * (attempt + 1));
  }
  throw new Error(message);
}

async function loadTiles(list: { x: number; y: number }[], progress: (done: number, total: number) => void) {
  const missing = list.filter((t) => !tiles.has(tileId(t.x, t.y)));
  if (missing.length > 400) throw new Error("El sector necesita demasiadas teselas de relieve. Divídelo.");
  let done = 0;
  for (let i = 0; i < missing.length; i += 6) {
    await Promise.all(missing.slice(i, i + 6).map(async ({ x, y }) => {
      const blob = await (await fetchRetry(`/api/dem/${DEM_ZOOM}/${x}/${y}.png`)).blob();
      const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      const context = new OffscreenCanvas(256, 256).getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, 256, 256);
      const values = new Float32Array(65536);
      for (let p = 0; p < 65536; p++) values[p] = decodeTerrarium(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
      tiles.set(tileId(x, y), values);
      progress(++done, missing.length);
    }));
  }
}

async function profile(shape: LonLat[]) {
  const needed = new Map<string, { x: number; y: number }>();
  for (const [lon, lat] of shape) for (const t of tilesForBounds(lon - 0.002, lat - 0.002, lon + 0.002, lat + 0.002)) needed.set(tileId(t.x, t.y), t);
  // Los tramos rectos largos también necesitan las teselas intermedias.
  for (let i = 1; i < shape.length; i++) {
    const [a, b] = [shape[i - 1], shape[i]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.005);
    for (let k = 1; k < n; k++) {
      const lon = a[0] + ((b[0] - a[0]) * k) / n, lat = a[1] + ((b[1] - a[1]) * k) / n;
      for (const t of tilesForBounds(lon - 0.002, lat - 0.002, lon + 0.002, lat + 0.002)) needed.set(tileId(t.x, t.y), t);
    }
  }
  await loadTiles([...needed.values()], () => {});
  return elevationProfile(shape, smoothed(bilinearSampler(tiles)), 160);
}

async function build(request: BuildRequest, report: (stage: string, done: number, total: number) => void) {
  const mps = request.options.metersPerStud;
  const blocks = osmBlocks(request.cells, mps);
  if (blocks.length > 60) throw new Error("El sector es demasiado extenso para una sola exportación. Divídelo.");
  const elements = new Map<string, RawOsmElement>();
  for (let i = 0; i < blocks.length; i++) {
    report("Consultando OpenStreetMap", i, blocks.length);
    const result = (await (await fetchRetry(`/api/osm?bbox=${blocks[i].join(",")}`)).json()) as { elements?: RawOsmElement[]; remark?: string };
    // Un resultado parcial dejaría celdas incompletas que luego no se volverían a generar.
    if (!result.elements || /error|timed out|out of memory/i.test(result.remark ?? "")) throw new Error(`OpenStreetMap devolvió datos incompletos: ${result.remark ?? "sin elementos"}`);
    for (const element of result.elements) elements.set(`${element.type}/${element.id}`, element);
  }
  const all = [...request.cells, ...request.context];
  const points = function* () {
    for (const element of elements.values()) if (element.tags?.highway) for (const p of element.geometry ?? []) if (p) yield p;
  };
  await loadTiles(requiredTiles(cellsBounds(all, mps, 700), points()), (done, total) => report("Descargando relieve", done, total));
  report("Construyendo terreno", 0, 1);
  const pkg = buildPackage({
    elements: [...elements.values()],
    elevation: smoothed(bilinearSampler(tiles)),
    cells: request.cells,
    contextCells: request.context,
    routes: request.routes,
    builtCells: new Set(request.builtCells),
    options: request.options,
    onProgress: (done, total) => { if (done % 4 === 0 || done === total) report("Construyendo terreno", done, total); },
  });
  const selected = request.cells.map(([x, z]) => cellKey(x, z));
  return {
    json: JSON.stringify(pkg),
    stats: pkg.stats,
    fullKeys: pkg.cells.filter((c) => c.detail === "full").map((c) => c.key),
    contextKeys: pkg.cells.filter((c) => c.detail === "context").map((c) => c.key),
    selected: selected.length,
  };
}

scope.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const message = event.data;
  const send = (response: EngineResponse) => scope.postMessage(response);
  const report = (stage: string, done = 0, total = 0) => send({ id: message.id, type: "progress", stage, done, total });
  try {
    const result = message.type === "gtfs" ? parseGtfsZip(message.buffer, (stage) => report(stage))
      : message.type === "profile" ? await profile(message.shape)
      : await build(message.request, report);
    send({ id: message.id, type: "done", result });
  } catch (error) {
    send({ id: message.id, type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
