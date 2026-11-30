const SOURCE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";

export async function handleDem(request, ctx) {
  const match = /^\/api\/dem\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(new URL(request.url).pathname);
  const [z, x, y] = match ? match.slice(1).map(Number) : [];
  if (!match || z > 15 || x >= 2 ** z || y >= 2 ** z) return Response.json({ message: "Tesela inválida." }, { status: 400 });
  const cached = await caches.default.match(request);
  if (cached) return cached;
  const upstream = await fetch(`${SOURCE}/${z}/${x}/${y}.png`);
  if (!upstream.ok) return Response.json({ message: `Elevación no disponible (HTTP ${upstream.status}).` }, { status: 502 });
  const response = new Response(upstream.body, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=2592000" } });
  ctx.waitUntil(caches.default.put(request, response.clone()));
  return response;
}
