const OFFICIAL_PORTAL = "https://gtfs.transmilenio.gov.co/";
const CACHE_SECONDS = 300;
const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;

function extractStaticZipLinks(html) {
  const links = [];
  const anchorPattern = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchorPattern)) {
    const href = match[1].replace(/&amp;/g, "&").trim();
    const label = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!/\.zip(?:$|[?#])/i.test(href)) continue;
    try {
      const url = new URL(href, OFFICIAL_PORTAL);
      if (url.protocol !== "https:") continue;
      links.push({ url: url.toString(), label });
    } catch {
      // Ignore malformed links.
    }
  }
  return [...new Map(links.map((item) => [item.url, item])).values()];
}

async function getOfficialFeed() {
  const response = await fetch(OFFICIAL_PORTAL, {
    headers: {
      "User-Agent": "Trasto/1.0 (official static GTFS importer)",
      "Accept": "text/html",
    },
    cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
  });
  if (!response.ok) throw new Error(`El portal oficial respondió HTTP ${response.status}.`);
  const html = await response.text();
  const maintenance = /no se encuentra disponible|estamos en mantenimiento|en mantenimiento/i.test(html);
  const countMatch = html.match(/(\d+)\s*Archivos/i);
  const sizeMatch = html.match(/([\d,.]+\s*(?:B|KB|MB|GB))\s*Tamaño Total/i);
  const files = countMatch ? Number(countMatch[1]) : null;
  const links = extractStaticZipLinks(html);
  return {
    maintenance,
    files,
    totalSize: sizeMatch?.[1] ?? null,
    links,
  };
}

export async function onRequestGet({ request, waitUntil }) {
  const url = new URL(request.url);
  const cache = caches.default;
  const cacheKey = new Request(new URL("/api/gtfs", request.url).toString(), { method: "GET" });
  const cached = await cache.match(cacheKey);
  if (cached && url.searchParams.get("download") !== "1") return cached;

  try {
    const feed = await getOfficialFeed();
    if (feed.maintenance || feed.links.length === 0) {
      const message = feed.maintenance
        ? "El portal oficial está en mantenimiento. Trasto volverá a consultar automáticamente cuando TransMilenio publique el GTFS estático."
        : "El portal responde, pero todavía no publica un enlace ZIP del GTFS estático que Trasto pueda descargar.";
      return Response.json({
        status: "unavailable",
        source: OFFICIAL_PORTAL,
        files: feed.files,
        totalSize: feed.totalSize,
        message,
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (url.searchParams.get("download") === "1") {
      let lastError = null;
      for (const item of feed.links) {
        try {
          const archive = await fetch(item.url, {
            headers: { "User-Agent": "Trasto/1.0 (official static GTFS importer)" },
            redirect: "follow",
          });
          if (!archive.ok) throw new Error(`Descarga HTTP ${archive.status}`);
          const bytes = await archive.arrayBuffer();
          if (bytes.byteLength < 4 || bytes.byteLength > MAX_ARCHIVE_BYTES) {
            throw new Error("El ZIP está vacío o supera el límite de 100 MB.");
          }
          const signature = new Uint8Array(bytes.slice(0, 4));
          if (signature[0] !== 0x50 || signature[1] !== 0x4b) {
            throw new Error("El enlace oficial no devolvió un archivo ZIP válido.");
          }
          return new Response(bytes, {
            headers: {
              "Content-Type": "application/zip",
              "Content-Disposition": 'attachment; filename="transmilenio-gtfs-estatico.zip"',
              "Cache-Control": "public, max-age=300",
              "X-Trasto-Source": OFFICIAL_PORTAL,
            },
          });
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError || new Error("No se pudo descargar el ZIP oficial.");
    }

    const payload = {
      status: "available",
      source: OFFICIAL_PORTAL,
      files: feed.files,
      totalSize: feed.totalSize,
      staticZip: true,
      message: "Se encontró un ZIP estático oficial. Trasto puede descargarlo directamente.",
    };
    const response = Response.json(payload, {
      headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}`, "X-Trasto-Source": OFFICIAL_PORTAL },
    });
    waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch (error) {
    return Response.json({
      status: "unavailable",
      source: OFFICIAL_PORTAL,
      message: error instanceof Error
        ? `No se pudo obtener el GTFS estático oficial: ${error.message}`
        : "No se pudo consultar el portal oficial de TransMilenio.",
    }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
