// Única fuente: el portal oficial de GTFS estático de TransMilenio.
const OFFICIAL_PORTAL = "https://gtfs.transmilenio.gov.co/";
const MAX_ARCHIVE_BYTES = 150 * 1024 * 1024;
const HEADERS = { "User-Agent": "Trasto/2.0 (+https://github.com/petrogustavo/Trasto)" };

export function extractZipLinks(html) {
  const links = new Set();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+?\.zip(?:[?#][^"']*)?)["']/gi)) {
    try {
      const url = new URL(match[1].replace(/&amp;/g, "&"), OFFICIAL_PORTAL);
      // Solo se descarga del propio dominio oficial o de subdominios del Estado colombiano.
      if (url.protocol === "https:" && url.hostname.endsWith("transmilenio.gov.co")) links.add(url.toString());
    } catch { /* enlace mal formado */ }
  }
  return [...links];
}

const unavailable = (message) => Response.json({ status: "unavailable", source: OFFICIAL_PORTAL, message }, { headers: { "Cache-Control": "no-store" } });

export async function handleGtfs(request) {
  try {
    const page = await fetch(OFFICIAL_PORTAL, { headers: HEADERS, cf: { cacheTtl: 300, cacheEverything: true } });
    if (!page.ok) return unavailable(`El portal oficial respondió HTTP ${page.status}.`);
    const links = extractZipLinks(await page.text());
    if (!links.length) return unavailable("El portal oficial no publica ahora mismo un ZIP estático descargable. Si ya tienes el ZIP oficial, cárgalo desde tu equipo.");
    if (new URL(request.url).searchParams.get("download") !== "1") {
      return Response.json({ status: "available", source: OFFICIAL_PORTAL, links });
    }
    const archive = await fetch(links[0], { headers: HEADERS });
    const size = Number(archive.headers.get("content-length") || 0);
    if (!archive.ok || !archive.body) return unavailable(`La descarga del ZIP oficial falló (HTTP ${archive.status}).`);
    if (size > MAX_ARCHIVE_BYTES) return unavailable("El ZIP oficial supera el límite de 150 MB.");
    // Se transmite sin cargarlo en la memoria del Worker.
    return new Response(archive.body, {
      headers: { "Content-Type": "application/zip", "Cache-Control": "public, max-age=3600", "X-Trasto-Source": links[0] },
    });
  } catch (error) {
    return unavailable(`No se pudo consultar el portal oficial: ${error instanceof Error ? error.message : "error de red"}`);
  }
}
