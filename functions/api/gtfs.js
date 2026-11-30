const OFFICIAL_PORTAL = "https://gtfs.transmilenio.gov.co/";
const CACHE_SECONDS = 60;

export async function onRequestGet({ request, waitUntil }) {
  const cache = caches.default;
  const cacheKey = new Request(new URL("/api/gtfs", request.url).toString(), { method: "GET" });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  try {
    const upstream = await fetch(OFFICIAL_PORTAL, {
      headers: { "User-Agent": "Trasto/1.0 (official GTFS availability check)", "Accept": "text/html" },
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
    });
    if (!upstream.ok) {
      return Response.json({
        status: "unavailable",
        source: OFFICIAL_PORTAL,
        message: `El portal oficial respondió HTTP ${upstream.status}. Puedes intentar más tarde o cargar un ZIP estático manualmente.`,
      }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    const html = await upstream.text();
    const maintenance = /no se encuentra disponible|estamos en mantenimiento|en mantenimiento/i.test(html);
    const countMatch = html.match(/(\d+)\s*Archivos/i);
    const sizeMatch = html.match(/([\d,.]+\s*(?:B|KB|MB|GB))\s*Tamaño Total/i);
    const files = countMatch ? Number(countMatch[1]) : null;
    const available = !maintenance && files !== 0 && /Descargar/i.test(html);
    const payload = {
      status: available ? "available" : "unavailable",
      source: OFFICIAL_PORTAL,
      files,
      totalSize: sizeMatch?.[1] ?? null,
      message: maintenance
        ? "TransMilenio informa que su portal GTFS está en mantenimiento y que el servicio en tiempo real no está disponible. Trasto no sustituirá esos datos con fuentes de terceros."
        : files === 0
          ? "El portal oficial no publica archivos descargables en este momento. Puedes cargar un ZIP GTFS estático como alternativa."
          : "El portal oficial está respondiendo, pero Trasto aún debe identificar el enlace y formato del paquete estático antes de importarlo.",
    };
    const response = Response.json(payload, {
      headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}`, "X-Trasto-Source": OFFICIAL_PORTAL },
    });
    waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch {
    return Response.json({
      status: "unavailable",
      source: OFFICIAL_PORTAL,
      message: "No fue posible consultar el portal oficial de TransMilenio. Intenta de nuevo más tarde o carga un ZIP GTFS estático.",
    }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
