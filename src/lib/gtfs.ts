import { unzipSync } from "fflate";

export type GtfsRoute = {
  routeId: string;
  shortName: string;
  longName: string;
  description: string;
  color: string;
  routeType: string;
};

export type GtfsStop = {
  stopId: string;
  name: string;
  code: string;
  coordinate: [number, number];
  sequence: number;
};

export type GtfsVariant = {
  id: string;
  label: string;
  shape: [number, number][];
  stops: GtfsStop[];
  tripId: string;
};

export type ImportedGtfsRoute = {
  route: GtfsRoute;
  variants: GtfsVariant[];
  feedDate: string;
};

type CsvRow = Record<string, string>;

function parseCsv(input: string): CsvRow[] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  if (!rows.length) return [];

  const headers = rows[0].map((header) => header.trim());
  return rows.slice(1).map((values) => {
    const record: CsvRow = {};
    headers.forEach((header, index) => {
      record[header] = (values[index] ?? "").trim();
    });
    return record;
  });
}

function findFile(files: Record<string, Uint8Array>, name: string): string | undefined {
  const key = Object.keys(files).find((path) => path.split("/").pop()?.toLowerCase() === name);
  if (!key) return undefined;
  return new TextDecoder("utf-8").decode(files[key]);
}

function numberOrNull(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseGtfsZip(buffer: ArrayBuffer): ImportedGtfsRoute[] {
  const files = unzipSync(new Uint8Array(buffer));
  const routesText = findFile(files, "routes.txt");
  const tripsText = findFile(files, "trips.txt");
  const stopsText = findFile(files, "stops.txt");
  const stopTimesText = findFile(files, "stop_times.txt");
  const shapesText = findFile(files, "shapes.txt");

  if (!routesText || !tripsText || !stopsText || !stopTimesText) {
    throw new Error("El ZIP debe contener routes.txt, trips.txt, stops.txt y stop_times.txt.");
  }

  const feedInfoText = findFile(files, "feed_info.txt");
  const feedInfo = feedInfoText ? parseCsv(feedInfoText)[0] : undefined;
  const feedDate = feedInfo?.feed_version || feedInfo?.feed_start_date || "Fecha no indicada en feed_info.txt";

  const routes = parseCsv(routesText);
  const trips = parseCsv(tripsText);
  const stops = parseCsv(stopsText);
  const stopTimes = parseCsv(stopTimesText);
  const shapes = shapesText ? parseCsv(shapesText) : [];

  const stopById = new Map<string, CsvRow>();
  stops.forEach((stop) => stopById.set(stop.stop_id, stop));

  const shapesById = new Map<string, [number, number, number][]>();
  shapes.forEach((point) => {
    const lat = numberOrNull(point.shape_pt_lat);
    const lon = numberOrNull(point.shape_pt_lon);
    if (lat === null || lon === null || !point.shape_id) return;
    const list = shapesById.get(point.shape_id) ?? [];
    list.push([Number(point.shape_pt_sequence) || 0, lon, lat]);
    shapesById.set(point.shape_id, list);
  });

  const stopTimesByTrip = new Map<string, CsvRow[]>();
  stopTimes.forEach((time) => {
    const list = stopTimesByTrip.get(time.trip_id) ?? [];
    list.push(time);
    stopTimesByTrip.set(time.trip_id, list);
  });

  const tripsByRoute = new Map<string, CsvRow[]>();
  trips.forEach((trip) => {
    const list = tripsByRoute.get(trip.route_id) ?? [];
    list.push(trip);
    tripsByRoute.set(trip.route_id, list);
  });

  return routes.map((row) => {
    const route: GtfsRoute = {
      routeId: row.route_id,
      shortName: row.route_short_name || row.route_id,
      longName: row.route_long_name || "",
      description: row.route_desc || "",
      color: /^[0-9a-fA-F]{6}$/.test(row.route_color || "") ? `#${row.route_color}` : "#55a9d5",
      routeType: row.route_type || "unknown",
    };

    const variantsByKey = new Map<string, CsvRow[]>();
    (tripsByRoute.get(route.routeId) ?? []).forEach((trip) => {
      const key = [trip.direction_id || "?", trip.trip_headsign || "", trip.shape_id || "sin-trazado"].join("|");
      const list = variantsByKey.get(key) ?? [];
      list.push(trip);
      variantsByKey.set(key, list);
    });

    const variants: GtfsVariant[] = Array.from(variantsByKey.entries()).map(([key, variantTrips], index) => {
      const trip = variantTrips[0];
      const shapePoints = trip.shape_id ? (shapesById.get(trip.shape_id) ?? []) : [];
      const shape = [...shapePoints]
        .sort((a, b) => a[0] - b[0])
        .map((point) => [point[1], point[2]] as [number, number]);

      const representativeTrip = [...variantTrips].sort((a, b) => {
        return (stopTimesByTrip.get(b.trip_id)?.length ?? 0) - (stopTimesByTrip.get(a.trip_id)?.length ?? 0);
      })[0];
      const variantStops: GtfsStop[] = (stopTimesByTrip.get(representativeTrip.trip_id) ?? [])
        .map((time) => {
          const stop = stopById.get(time.stop_id);
          if (!stop) return null;
          const lat = numberOrNull(stop.stop_lat);
          const lon = numberOrNull(stop.stop_lon);
          if (lat === null || lon === null) return null;
          return {
            stopId: stop.stop_id,
            name: stop.stop_name || stop.stop_id,
            code: stop.stop_code || "",
            coordinate: [lon, lat],
            sequence: Number(time.stop_sequence) || 0,
          };
        })
        .filter((stop): stop is GtfsStop => stop !== null)
        .sort((a, b) => a.sequence - b.sequence);

      const direction = trip.direction_id === "0" ? "Ida" : trip.direction_id === "1" ? "Regreso" : "Variante";
      const headsign = trip.trip_headsign ? ` · ${trip.trip_headsign}` : "";
      return {
        id: `${route.routeId}:${index}:${key}`,
        label: `${direction}${headsign}`,
        shape,
        stops: variantStops,
        tripId: representativeTrip.trip_id,
      };
    });

    return { route, variants, feedDate };
  }).filter((entry) => entry.variants.length > 0);
}
