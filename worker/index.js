import { handleGtfs } from "./gtfs.js";
import { handleOsm } from "./osm.js";
import { handleDem } from "./dem.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/gtfs" && request.method === "GET") return handleGtfs(request);
    if (pathname === "/api/osm" && request.method === "GET") return handleOsm(request, ctx);
    if (pathname.startsWith("/api/dem/") && request.method === "GET") return handleDem(request, ctx);
    if (pathname.startsWith("/api/")) return Response.json({ message: "Ruta de API no encontrada." }, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
