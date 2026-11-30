const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const MAX_VERTICES = 120;
const MAX_AREA_KM2 = 4;
const MAX_RESPONSE_CHARS = 12_000_000;

function polygonAreaKm2(ring) {
  const lat0 = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
  const x = ring.map(([lon, lat]) => lon * 111.32 * Math.cos(lat0 * Math.PI / 180));
  const y = ring.map(([, lat]) => lat * 110.54);
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    area += x[i] * y[j] - x[j] * y[i];
  }
  return Math.abs(area / 2);
}

function classify(tags, closed) {
  if (tags.building && tags.building !== "no" && closed) return "building";
  if (tags.highway) {
    const walking = ["footway", "pedestrian", "path", "steps", "cycleway", "bridleway", "corridor", "platform"];
    return walking.includes(tags.highway) ? "sidewalk" : "road";
  }
  if (closed && (tags.leisure === "park" || tags.landuse && /grass|forest|meadow|recreation_ground|village_green|allotments/.test(tags.landuse) || tags.natural === "wood" || tags.natural === "grassland")) return "green";
  if (closed && (tags.natural === "water" || tags.water || tags.landuse === "reservoir" || tags.waterway === "riverbank")) return "water";
  return null;
}

function numeric(value) {
  if (!value) return null;
  const parsed = Number.parseFloat(String(value).replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 && parsed < 500 ? parsed : null;
}

function toFeature(element) {
  const tags = element.tags || {};
  const geometry = (element.geometry || []).filter((point) => Number.isFinite(point.lon) && Number.isFinite(point.lat)).map((point) => [point.lon, point.lat]);
  if (geometry.length < 2) return null;
  const closed = geometry.length >= 4 && geometry[0][0] === geometry.at(-1)[0] && geometry[0][1] === geometry.at(-1)[1];
  const type = classify(tags, closed);
  if (!type) return null;
  const isArea = ["building", "green", "water"].includes(type);
  if (isArea && !closed) return null;
  const height = numeric(tags["building:height"] || tags.height);
  const levels = numeric(tags["building:levels"]);
  const heightMeters = height || (levels ? levels * 3.2 : null);
  const defaultWidths = { motorway: 12, trunk: 10, primary: 9, secondary: 7, tertiary: 6, residential: 5, service: 3.5, footway: 1.8, pedestrian: 3, path: 1.5, cycleway: 2 };
  const widthMeters = numeric(tags.width) || defaultWidths[tags.highway] || null;
  const coordinates = isArea ? [geometry] : geometry;
  return {
    type: "Feature",
    id: `osm:${element.type}:${element.id}`,
    properties: {
      id: `osm:${element.type}:${element.id}`,
      name: tags.name || tags["name:es"] || `${type} ${element.id}`,
      trastoType: type,
      osmId: element.id,
      osmType: element.type,
      source: "OpenStreetMap",
      heightMeters,
      heightEstimated: type === "building" && heightMeters === null,
      levels: levels || null,
      widthMeters,
      widthEstimated: (type === "road" || type === "sidewalk") && !numeric(tags.width),
      highway: tags.highway || null,
      surface: tags.surface || null,
      building: tags.building || null,
      tags,
      color: type === "building" ? "#a9b5bf" : type === "road" ? "#d4b98a" : type === "sidewalk" ? "#c6cbd0" : type === "green" ? "#70a96a" : "#4b9dc4",
    },
    geometry: isArea ? { type: "Polygon", coordinates } : { type: "LineString", coordinates },
  };
}

export async function onRequestPost({ request }) {
  try {
    const body = await request.json();
    const ring = body?.polygon;
    if (!Array.isArray(ring) || ring.length < 3 || ring.length > MAX_VERTICES) {
      return Response.json({ message: `El polígono debe tener entre 3 y ${MAX_VERTICES} vértices.` }, { status: 400 });
    }
    const points = ring.map((point) => [Number(point?.[0]), Number(point?.[1])]);
    if (points.some(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat) || lon < -180 || lon > 180 || lat < -85 || lat > 85)) {
      return Response.json({ message: "El polígono contiene coordenadas inválidas." }, { status: 400 });
    }
    const area = polygonAreaKm2(points);
    if (area > MAX_AREA_KM2) {
      return Response.json({ message: `La zona ocupa aproximadamente ${area.toFixed(2)} km². Divide el área en polígonos de máximo ${MAX_AREA_KM2} km² para no sobrecargar el servicio OSM.` }, { status: 413 });
    }
    const poly = points.map(([lon, lat]) => `${lat} ${lon}`).join(" ");
    const query = `[out:json][timeout:45];(way["building"](poly:"${poly}");way["highway"](poly:"${poly}");way["leisure"="park"](poly:"${poly}");way["landuse"~"grass|forest|meadow|recreation_ground|village_green|allotments"](poly:"${poly}");way["natural"~"wood|grassland|water"](poly:"${poly}");way["waterway"="riverbank"](poly:"${poly}");way["landuse"="reservoir"](poly:"${poly}"););out tags geom;`;
    let data = null;
    let lastError = null;
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8", "Accept": "application/json", "User-Agent": "Trasto-City-Builder/0.2" },
          body: query,
          signal: AbortSignal.timeout(55_000),
        });
        if (!response.ok) throw new Error(`Overpass respondió HTTP ${response.status}.`);
        const raw = await response.text();
        if (raw.length > MAX_RESPONSE_CHARS) throw new Error("La respuesta OSM supera el límite de tamaño. Divide el polígono.");
        data = JSON.parse(raw);
        break;
      } catch (error) { lastError = error; }
    }
    if (!data) throw lastError || new Error("Los servidores de OpenStreetMap no respondieron.");
    const allFeatures = (data.elements || []).map(toFeature).filter(Boolean);
    const features = allFeatures.slice(0, 15000);
    const truncated = allFeatures.length > features.length;
    const counts = features.reduce((acc, feature) => {
      const key = feature.properties.trastoType;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    return Response.json({
      source: "OpenStreetMap",
      license: "ODbL",
      attribution: "© OpenStreetMap contributors",
      fetchedAt: new Date().toISOString(),
      areaKm2: Number(area.toFixed(3)),
      counts,
      truncated,
      features,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({
      message: error instanceof Error ? error.message : "No se pudo consultar OpenStreetMap.",
    }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
