import { unzipSync } from "fflate";

export type GtfsRoute = { routeId: string; shortName: string; longName: string; description: string; color: string; routeType: string };
export type GtfsStop = { stopId: string; name: string; code: string; coordinate: [number, number]; sequence: number };
export type GtfsVariant = { id: string; label: string; headsign: string; shape: [number, number][]; stops: GtfsStop[]; tripId: string; tripCount: number };
export type ImportedGtfsRoute = { route: GtfsRoute; variants: GtfsVariant[]; feedDate: string };
export type GtfsFeed = { routes: ImportedGtfsRoute[]; feedDate: string; validFrom: string; validTo: string; warnings: string[] };

type CsvRow = Record<string, string>;

export function splitCsvLine(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  const out: string[] = [];
  let cell = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted;
    } else if (char === "," && !quoted) { out.push(cell); cell = ""; } else cell += char;
  }
  out.push(cell);
  return out;
}

/**
 * Recorre un CSV por bloques de bytes. stop_times.txt de una ciudad puede pesar cientos de MB:
 * convertirlo en una sola cadena de texto agotaría la memoria del navegador.
 */
export function forEachRow(bytes: Uint8Array, visit: (row: (name: string) => string) => void, chunkSize = 1 << 20) {
  const decoder = new TextDecoder("utf-8");
  let header: Map<string, number> | null = null;
  let pending = "", record = "", quotes = 0;
  let values: string[] = [];
  const read = (name: string) => {
    const index = header!.get(name);
    return index === undefined ? "" : (values[index] ?? "").trim();
  };
  const handle = (line: string) => {
    for (let i = line.indexOf('"'); i >= 0; i = line.indexOf('"', i + 1)) quotes++;
    record += record ? `\n${line}` : line;
    if (quotes % 2) return; // salto de línea dentro de comillas
    const text = record.endsWith("\r") ? record.slice(0, -1) : record;
    record = ""; quotes = 0;
    if (!text) return;
    values = splitCsvLine(text);
    if (!header) header = new Map(values.map((v, i) => [v.replace(/^﻿/, "").trim(), i]));
    else visit(read);
  };
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    pending += decoder.decode(bytes.subarray(offset, offset + chunkSize), { stream: offset + chunkSize < bytes.length });
    let start = 0;
    for (let end = pending.indexOf("\n", start); end >= 0; end = pending.indexOf("\n", start)) {
      handle(pending.slice(start, end));
      start = end + 1;
    }
    pending = pending.slice(start);
  }
  if (pending) handle(pending);
}

function rows(bytes: Uint8Array, fields: string[]): CsvRow[] {
  const out: CsvRow[] = [];
  forEachRow(bytes, (get) => out.push(Object.fromEntries(fields.map((f) => [f, get(f)]))));
  return out;
}

export function parseGtfsFiles(files: Record<string, Uint8Array>, onStage: (stage: string) => void = () => {}): GtfsFeed {
  const find = (name: string) => files[Object.keys(files).find((p) => p.split("/").pop()?.toLowerCase() === name) ?? ""];
  const required = ["routes.txt", "trips.txt", "stops.txt", "stop_times.txt"];
  const missing = required.filter((name) => !find(name));
  if (missing.length) throw new Error(`El ZIP no es un GTFS válido: falta ${missing.join(", ")}.`);
  const warnings: string[] = [];

  onStage("Leyendo rutas y viajes");
  const routes = rows(find("routes.txt"), ["route_id", "route_short_name", "route_long_name", "route_desc", "route_color", "route_type"]);
  type Variant = { routeId: string; direction: string; headsign: string; shapeId: string; trips: string[]; best: string; bestCount: number };
  const variants = new Map<string, Variant>();
  const variantOfTrip = new Map<string, Variant>();
  forEachRow(find("trips.txt"), (get) => {
    const routeId = get("route_id"), direction = get("direction_id"), headsign = get("trip_headsign"), shapeId = get("shape_id");
    const key = [routeId, direction, headsign, shapeId].join("\u0001");
    let variant = variants.get(key);
    if (!variant) { variant = { routeId, direction, headsign, shapeId, trips: [], best: "", bestCount: -1 }; variants.set(key, variant); }
    variant.trips.push(get("trip_id"));
    variantOfTrip.set(get("trip_id"), variant);
  });

  onStage("Analizando secuencias de paraderos");
  const stopCounts = new Map<string, number>();
  forEachRow(find("stop_times.txt"), (get) => { const id = get("trip_id"); stopCounts.set(id, (stopCounts.get(id) ?? 0) + 1); });
  for (const [tripId, variant] of variantOfTrip) {
    const count = stopCounts.get(tripId) ?? 0;
    if (count > variant.bestCount) { variant.bestCount = count; variant.best = tripId; }
  }
  const wanted = new Map<string, { stopId: string; sequence: number }[]>();
  for (const variant of variants.values()) wanted.set(variant.best, []);
  forEachRow(find("stop_times.txt"), (get) => wanted.get(get("trip_id"))?.push({ stopId: get("stop_id"), sequence: Number(get("stop_sequence")) || 0 }));

  onStage("Leyendo paraderos y trazados");
  const stops = new Map(rows(find("stops.txt"), ["stop_id", "stop_name", "stop_code", "stop_lat", "stop_lon"]).map((s) => [s.stop_id, s]));
  const usedShapes = new Set([...variants.values()].map((v) => v.shapeId));
  const shapes = new Map<string, [number, number, number][]>();
  const shapesFile = find("shapes.txt");
  if (shapesFile) forEachRow(shapesFile, (get) => {
    const id = get("shape_id"), lat = get("shape_pt_lat"), lon = get("shape_pt_lon");
    if (!usedShapes.has(id) || !lat || !lon || !Number.isFinite(+lat) || !Number.isFinite(+lon)) return;
    let list = shapes.get(id);
    if (!list) { list = []; shapes.set(id, list); }
    list.push([Number(get("shape_pt_sequence")) || 0, +lon, +lat]);
  });
  else warnings.push("El feed no incluye shapes.txt: no hay trazados y Trasto no los inventa.");

  const info = find("feed_info.txt") ? rows(find("feed_info.txt"), ["feed_version", "feed_start_date", "feed_end_date"])[0] : undefined;
  let validFrom = info?.feed_start_date ?? "", validTo = info?.feed_end_date ?? "";
  const calendar = find("calendar.txt");
  if (calendar && (!validFrom || !validTo)) {
    for (const row of rows(calendar, ["start_date", "end_date"])) {
      if (row.start_date && (!validFrom || row.start_date < validFrom)) validFrom = row.start_date;
      if (row.end_date && row.end_date > validTo) validTo = row.end_date;
    }
  }
  const feedDate = info?.feed_version || validFrom || "sin versión";

  const byRoute = new Map<string, Variant[]>();
  for (const v of variants.values()) { const list = byRoute.get(v.routeId); if (list) list.push(v); else byRoute.set(v.routeId, [v]); }

  const parsed = routes.map((row): ImportedGtfsRoute => {
    const route: GtfsRoute = {
      routeId: row.route_id,
      shortName: row.route_short_name || row.route_id,
      longName: row.route_long_name,
      description: row.route_desc,
      color: /^[0-9a-f]{6}$/i.test(row.route_color) ? `#${row.route_color}` : "#d7263d",
      routeType: row.route_type,
    };
    const list = (byRoute.get(route.routeId) ?? []).sort((a, b) => b.trips.length - a.trips.length);
    return {
      route,
      feedDate,
      variants: list.map((v): GtfsVariant => {
        const shape = (shapes.get(v.shapeId) ?? []).sort((a, b) => a[0] - b[0]).map((p) => [p[1], p[2]] as [number, number]);
        const sequence = (wanted.get(v.best) ?? []).sort((a, b) => a.sequence - b.sequence).flatMap((item): GtfsStop[] => {
          const stop = stops.get(item.stopId);
          if (!stop || !stop.stop_lat || !stop.stop_lon) return [];
          return [{ stopId: item.stopId, name: stop.stop_name || item.stopId, code: stop.stop_code, coordinate: [+stop.stop_lon, +stop.stop_lat], sequence: item.sequence }];
        });
        const direction = v.direction === "0" ? "Ida" : v.direction === "1" ? "Regreso" : "Variante";
        return {
          // Estable entre cargas: no depende del orden del archivo.
          id: [route.routeId, v.direction, v.headsign, v.shapeId].join("|"),
          label: v.headsign ? `${direction} · ${v.headsign}` : direction,
          headsign: v.headsign, shape, stops: sequence, tripId: v.best, tripCount: v.trips.length,
        };
      }),
    };
  }).filter((entry) => entry.variants.length > 0);
  parsed.sort((a, b) => a.route.shortName.localeCompare(b.route.shortName, "es", { numeric: true }));
  return { routes: parsed, feedDate, validFrom, validTo, warnings };
}

const WANTED = /(^|\/)(routes|trips|stops|stop_times|shapes|feed_info|calendar)\.txt$/i;

export function parseGtfsZip(buffer: ArrayBuffer, onStage?: (stage: string) => void): GtfsFeed {
  onStage?.("Descomprimiendo GTFS");
  return parseGtfsFiles(unzipSync(new Uint8Array(buffer), { filter: (file) => WANTED.test(file.name) }), onStage);
}

export const normalize = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function searchRoutes(routes: ImportedGtfsRoute[], query: string, limit = 60) {
  const term = normalize(query.trim());
  if (!term) return routes.slice(0, limit);
  return routes
    .map((entry) => {
      const code = normalize(entry.route.shortName);
      const text = normalize(`${entry.route.longName} ${entry.route.description} ${entry.variants.map((v) => v.headsign).join(" ")}`);
      return { entry, score: code === term ? 0 : code.startsWith(term) ? 1 : code.includes(term) ? 2 : text.includes(term) ? 3 : 9 };
    })
    .filter((r) => r.score < 9)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((r) => r.entry);
}
