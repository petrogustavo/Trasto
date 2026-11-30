import { overpassQuery } from "../src/geo/osm.ts";

const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const MAX_SPAN_DEG = 0.021; // ~2,3 km por bloque; la web divide sectores grandes

export async function handleOsm(request, ctx) {
  const url = new URL(request.url);
  const values = (url.searchParams.get("bbox") ?? "").split(",").map(Number);
  const [west, south, east, north] = values;
  // Cobertura limitada a Bogotá y alrededores para no servir de proxy abierto.
  if (values.length !== 4 || !values.every(Number.isFinite) || east <= west || north <= south || east - west > MAX_SPAN_DEG || north - south > MAX_SPAN_DEG || west < -74.6 || east > -73.8 || south < 3.9 || north > 5.0) {
    return Response.json({ message: "Bloque inválido o fuera de Bogotá." }, { status: 400 });
  }
  const key = new Request(`${url.origin}/api/osm?bbox=${values.map((v) => v.toFixed(5)).join(",")}`);
  const cached = await caches.default.match(key);
  if (cached) return cached;
  const query = overpassQuery(west, south, east, north);
  let last = "sin respuesta";
  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Trasto/2.0 (+https://github.com/petrogustavo/Trasto)" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(65_000),
      });
      if (!response.ok) { last = `HTTP ${response.status}`; continue; }
      const result = new Response(response.body, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=86400" } });
      ctx.waitUntil(caches.default.put(key, result.clone()));
      return result;
    } catch (error) { last = error instanceof Error ? error.message : "error de red"; }
  }
  return Response.json({ message: `OpenStreetMap (Overpass) no respondió: ${last}. Intenta de nuevo en unos minutos.` }, { status: 502 });
}
