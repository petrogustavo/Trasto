const FEED_URL = "https://storage.googleapis.com/gtfs-estaticos/GTFS_20260929.zip";
const CACHE_SECONDS = 60 * 60 * 6;

export async function onRequestGet({ request, waitUntil }) {
  const cache = caches.default;
  const cacheUrl = new URL("/api/gtfs", request.url);
  const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });
  const cached = await cache.match(cacheKey);
  if (cached) {
    const headers = new Headers(cached.headers);
    headers.set("X-Trasto-Cache", "HIT");
    return new Response(cached.body, { status: cached.status, headers });
  }

  const upstream = await fetch(FEED_URL, {
    headers: { "User-Agent": "Trasto-City-Builder/1.0" },
    cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
  });
  if (!upstream.ok) {
    return new Response("No fue posible obtener el paquete GTFS de TransMilenio.", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const headers = new Headers({
    "Content-Type": "application/zip",
    "Content-Disposition": 'inline; filename="transmilenio-gtfs-2026-09-29.zip"',
    "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
    "X-Trasto-Feed-Date": "2026-09-29",
    "X-Trasto-Source": "TransMilenio GTFS via Transitland feed registry",
  });
  const response = new Response(upstream.body, { status: 200, headers });
  waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}
