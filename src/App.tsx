import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap } from "maplibre-gl";
import { parseGtfsZip, type ImportedGtfsRoute, type GtfsStop } from "./lib/gtfs";

type Tool = "select" | "polygon";
type UrbanFeature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;
type SavedPolygon = {
  id: string;
  name: string;
  coordinates: [number, number][];
  createdAt: string;
};
type SavedTransitRoute = {
  id: string;
  gtfsRouteId: string;
  variantId: string;
  code: string;
  longName: string;
  color: string;
  variantLabel: string;
  shape: [number, number][];
  stops: GtfsStop[];
  feedDate: string;
  visible: boolean;
};

const bogota: [number, number] = [-74.0817, 4.6097];
const STORAGE_KEY = "trasto:bogota:polygons";
const TRANSIT_STORAGE_KEY = "trasto:bogota:transit";
const URBAN_STORAGE_KEY = "trasto:bogota:urban";

function readLocal<T>(key: string): T[] {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T[]) : [];
  } catch {
    return [];
  }
}

function saveLocal<T>(key: string, value: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Browser storage can be unavailable or full; the current session remains usable.
  }
}

export default function App() {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const activeToolRef = useRef<Tool>("select");
  const draftRef = useRef<[number, number][]>([]);
  const polygonsRef = useRef<SavedPolygon[]>([]);
  const transitRef = useRef<SavedTransitRoute[]>([]);
  const [activeTool, setActiveTool] = useState<Tool>("select");
  const [mapReady, setMapReady] = useState(false);
  const [layerOpen, setLayerOpen] = useState(true);
  const [draftCoords, setDraftCoords] = useState<[number, number][]>([]);
  const [polygons, setPolygons] = useState<SavedPolygon[]>(() => readLocal<SavedPolygon>(STORAGE_KEY));
  const [transitRoutes, setTransitRoutes] = useState<SavedTransitRoute[]>(() => readLocal<SavedTransitRoute>(TRANSIT_STORAGE_KEY));
  const [urbanFeatures, setUrbanFeatures] = useState<UrbanFeature[]>(() => readLocal<UrbanFeature>(URBAN_STORAGE_KEY));
  const [urbanBusy, setUrbanBusy] = useState<string>("");
  const [showBuildings, setShowBuildings] = useState(true);
  const [showGreen, setShowGreen] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [notice, setNotice] = useState("Explora Bogotá o conecta los datos de transporte para cargar rutas y paraderos.");
  const [feedRoutes, setFeedRoutes] = useState<ImportedGtfsRoute[]>([]);
  const [feedDate, setFeedDate] = useState("");
  const [routeSearch, setRouteSearch] = useState("");
  const [selectedRouteId, setSelectedRouteId] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState("");
  const [transitFolderOpen, setTransitFolderOpen] = useState(true);
  const [openRouteFolders, setOpenRouteFolders] = useState<Record<string, boolean>>({});
  const [openStopFolders, setOpenStopFolders] = useState<Record<string, boolean>>({});

  polygonsRef.current = polygons;
  transitRef.current = transitRoutes;

  const selectedFeedRoute = feedRoutes.find((entry) => entry.route.routeId === selectedRouteId);
  const selectedVariant = selectedFeedRoute?.variants.find((variant) => variant.id === selectedVariantId);
  const filteredFeedRoutes = useMemo(() => {
    const term = routeSearch.trim().toLocaleLowerCase();
    if (!term) return feedRoutes.slice(0, 30);
    return feedRoutes.filter(({ route }) =>
      route.shortName.toLocaleLowerCase().includes(term) ||
      route.longName.toLocaleLowerCase().includes(term) ||
      route.description.toLocaleLowerCase().includes(term),
    ).slice(0, 50);
  }, [feedRoutes, routeSearch]);

  const changeTool = (tool: Tool) => {
    activeToolRef.current = tool;
    setActiveTool(tool);
    if (tool === "polygon") {
      mapRef.current?.doubleClickZoom.disable();
      setNotice("Haz clic sobre el mapa para añadir vértices. Doble clic para terminar.");
    } else {
      mapRef.current?.doubleClickZoom.enable();
      setNotice("Modo selección. Tus polígonos permanecen guardados en este navegador.");
    }
  };

  const updateDraft = (coords: [number, number][]) => {
    draftRef.current = coords;
    setDraftCoords(coords);
  };

  const finishPolygon = () => {
    const coords = [...draftRef.current];
    if (coords.length < 3) {
      setNotice("Un polígono necesita al menos 3 puntos. Añade más vértices.");
      return;
    }
    const name = window.prompt("Nombre para este polígono:", `POLIGONO_${String(polygonsRef.current.length + 1).padStart(3, "0")}`);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setNotice("El polígono necesita un nombre.");
      return;
    }
    const polygon: SavedPolygon = {
      id: crypto.randomUUID(),
      name: trimmed,
      coordinates: coords,
      createdAt: new Date().toISOString(),
    };
    const next = [...polygonsRef.current, polygon];
    setPolygons(next);
    saveLocal(STORAGE_KEY, next);
    updateDraft([]);
    changeTool("select");
    setNotice(`“${trimmed}” guardado en este navegador.`);
  };

  const importUrbanArea = async (polygon: SavedPolygon) => {
    setUrbanBusy(polygon.id);
    try {
      const response = await fetch("/api/osm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ polygon: polygon.coordinates }),
      });
      const result = await response.json() as { features?: UrbanFeature[]; message?: string; counts?: Record<string, number> };
      if (!response.ok || !Array.isArray(result.features)) throw new Error(result.message || "No se pudieron consultar los datos de OpenStreetMap.");
      const incoming = result.features;
      const ids = new Set(incoming.map((feature) => String(feature.id ?? feature.properties?.id ?? "")));
      const retained = urbanFeatures.filter((feature) => !ids.has(String(feature.id ?? feature.properties?.id ?? "")));
      const next = [...retained, ...incoming];
      setUrbanFeatures(next);
      saveLocal(URBAN_STORAGE_KEY, next);
      const bounds = polygon.coordinates.reduce((box, point) => box.extend(point), new maplibregl.LngLatBounds(polygon.coordinates[0], polygon.coordinates[0]));
      mapRef.current?.fitBounds(bounds, { padding: 90, maxZoom: 17, duration: 650 });
      const count = incoming.length;
      setNotice(count ? `Entorno OSM importado: ${count} elementos para “${polygon.name}”. ${result.counts ? Object.entries(result.counts).map(([key, value]) => `${key}: ${value}`).join(" · ") : ""}` : "OpenStreetMap no devolvió elementos para esta zona.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Error consultando OpenStreetMap.");
    } finally {
      setUrbanBusy("");
    }
  };

  const removePolygon = (id: string) => {
    const next = polygonsRef.current.filter((polygon) => polygon.id !== id);
    setPolygons(next);
    saveLocal(STORAGE_KEY, next);
    setNotice("Polígono eliminado del almacenamiento local.");
  };

  const loadGtfsBuffer = (buffer: ArrayBuffer, sourceLabel: string) => {
    const parsed = parseGtfsZip(buffer);
    if (!parsed.length) throw new Error("El paquete GTFS no contiene rutas con viajes asociados.");
    setFeedRoutes(parsed);
    setFeedDate(parsed[0]?.feedDate ?? "Fecha no indicada");
    setSelectedRouteId("");
    setSelectedVariantId("");
    setRouteSearch(sourceLabel === "official" || sourceLabel === "online" ? "688" : "");
    setNotice(`Datos GTFS cargados: ${parsed.length} rutas. Busca y añade las que necesites.`);
  };

  const loadOnlineGtfs = async () => {
    setFeedBusy(true);
    setFeedError("");
    try {
      const response = await fetch("/api/gtfs?download=1", { cache: "no-store" });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("application/zip")) {
        const status = await response.json().catch(() => ({})) as { message?: string };
        throw new Error(status.message || "El GTFS estático oficial no está disponible para descarga en este momento.");
      }
      loadGtfsBuffer(await response.arrayBuffer(), "official");
      setNotice("GTFS estático oficial descargado e importado automáticamente desde TransMilenio.");
    } catch (error) {
      setFeedError(error instanceof Error ? error.message : "No se pudo descargar el GTFS oficial.");
    } finally {
      setFeedBusy(false);
    }
  };

  const addSelectedRoute = () => {
    if (!selectedFeedRoute || !selectedVariant) return;
    const exists = transitRef.current.some((item) => item.gtfsRouteId === selectedFeedRoute.route.routeId && item.variantId === selectedVariant.id);
    if (exists) {
      setNotice(`La variante ${selectedFeedRoute.route.shortName} ya está en la carpeta de transporte.`);
      return;
    }
    const saved: SavedTransitRoute = {
      id: crypto.randomUUID(),
      gtfsRouteId: selectedFeedRoute.route.routeId,
      variantId: selectedVariant.id,
      code: selectedFeedRoute.route.shortName,
      longName: selectedFeedRoute.route.longName,
      color: selectedFeedRoute.route.color,
      variantLabel: selectedVariant.label,
      shape: selectedVariant.shape,
      stops: selectedVariant.stops,
      feedDate: selectedFeedRoute.feedDate,
      visible: true,
    };
    const next = [...transitRef.current, saved];
    setTransitRoutes(next);
    saveLocal(TRANSIT_STORAGE_KEY, next);
    setOpenRouteFolders((current) => ({ ...current, [saved.id]: true }));
    setNotice(`Ruta ${saved.code} añadida con ${saved.shape.length} puntos de trazado y ${saved.stops.length} paraderos.`);
  };

  const updateTransit = (next: SavedTransitRoute[]) => {
    setTransitRoutes(next);
    saveLocal(TRANSIT_STORAGE_KEY, next);
  };

  const focusRoute = (route: SavedTransitRoute) => {
    const points = route.shape.length ? route.shape : route.stops.map((stop) => stop.coordinate);
    if (!points.length) return;
    const bounds = points.reduce(
      (current, point) => current.extend(point),
      new maplibregl.LngLatBounds(points[0], points[0]),
    );
    mapRef.current?.fitBounds(bounds, { padding: 90, maxZoom: 16, duration: 700 });
  };

  const focusStop = (stop: GtfsStop) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: stop.coordinate, zoom: 17, duration: 650 });
    new maplibregl.Popup({ closeButton: true, offset: 12 })
      .setLngLat(stop.coordinate)
      .setText(stop.code ? `${stop.name} · ${stop.code}` : stop.name)
      .addTo(map);
  };

  const goToBogota = () => mapRef.current?.flyTo({ center: bogota, zoom: 12, duration: 900 });

  const exportForRoblox = () => {
    const features: Record<string, unknown>[] = [];
    polygons.forEach((polygon) => {
      const ring = [...polygon.coordinates, polygon.coordinates[0]];
      features.push({
        id: `polygon:${polygon.id}`,
        type: "polygon",
        name: polygon.name,
        color: "#91c95b",
        coordinates: [ring],
        properties: { source: "Trasto polygon", createdAt: polygon.createdAt },
      });
    });
    urbanFeatures.forEach((feature) => {
      const geometry = feature.geometry;
      const properties = feature.properties ?? {};
      const featureType = String(properties.trastoType ?? "urban");
      const geometryCoordinates = geometry.type === "Polygon" || geometry.type === "LineString" || geometry.type === "Point" ? geometry.coordinates : null;
      if (!geometryCoordinates) return;
      features.push({
        id: String(feature.id ?? properties.id ?? crypto.randomUUID()),
        type: featureType,
        name: String(properties.name ?? featureType),
        color: String(properties.color ?? "#9aa7b2"),
        coordinates: geometryCoordinates,
        properties,
      });
    });
    transitRoutes.filter((route) => route.visible).forEach((route) => {
      if (route.shape.length >= 2) {
        features.push({
          id: `route:${route.id}`,
          type: "route",
          name: `Ruta ${route.code} - ${route.variantLabel}`,
          color: route.color,
          coordinates: route.shape,
          properties: { routeCode: route.code, feedDate: route.feedDate, gtfsRouteId: route.gtfsRouteId },
        });
      }
      route.stops.forEach((stop) => features.push({
        id: `stop:${route.id}:${stop.stopId}`,
        type: "stop",
        name: stop.name,
        color: route.color,
        coordinates: stop.coordinate,
        properties: { stopId: stop.stopId, stopCode: stop.code, routeCode: route.code },
      }));
    });
    if (!features.length) {
      setNotice("Añade polígonos o rutas visibles antes de exportar a Roblox.");
      return;
    }
    const payload = {
      format: "trasto-roblox",
      version: 1,
      project: { name: "Bogotá", city: "Bogotá", country: "Colombia" },
      coordinateSystem: "WGS84",
      scale: { metersPerStud: 1 },
      origin: bogota,
      attribution: ["© OpenStreetMap contributors", "GTFS estático de TransMilenio (cuando aplique)"],
      exportedAt: new Date().toISOString(),
      featureCount: features.length,
      features,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = "trasto-bogota.roblox.json";
    link.click();
    URL.revokeObjectURL(objectUrl);
    setNotice(`Paquete de Roblox exportado: ${features.length} elementos. Pégalo en el plugin Trasto de Roblox Studio.`);
  };


  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      center: bogota,
      zoom: 12,
      minZoom: 3,
      maxZoom: 19,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap contributors",
          },
        },
        layers: [{
          id: "osm",
          type: "raster",
          source: "osm",
          paint: {
            "raster-saturation": -0.82,
            "raster-contrast": 0.12,
            "raster-brightness-min": 0.08,
            "raster-brightness-max": 0.78,
          },
        }],
      },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");

    map.on("load", () => {
      map.addSource("trasto-polygons", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "trasto-polygons-fill",
        type: "fill",
        source: "trasto-polygons",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#a5e65a", "fill-opacity": 0.18 },
      });
      map.addLayer({
        id: "trasto-polygons-line",
        type: "line",
        source: "trasto-polygons",
        paint: { "line-color": "#b5f36d", "line-width": 2.5, "line-dasharray": [2, 1] },
      });
      map.addLayer({
        id: "trasto-polygons-points",
        type: "circle",
        source: "trasto-polygons",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 5, "circle-color": "#c5ff7a", "circle-stroke-width": 2, "circle-stroke-color": "#182111" },
      });
      map.addSource("trasto-urban", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "urban-green", type: "fill", source: "trasto-urban", filter: ["==", ["get", "trastoType"], "green"], paint: { "fill-color": "#70a96a", "fill-opacity": 0.38 } });
      map.addLayer({ id: "urban-water", type: "fill", source: "trasto-urban", filter: ["==", ["get", "trastoType"], "water"], paint: { "fill-color": "#4b9dc4", "fill-opacity": 0.48 } });
      map.addLayer({ id: "urban-buildings", type: "fill-extrusion", source: "trasto-urban", filter: ["==", ["get", "trastoType"], "building"], paint: { "fill-extrusion-color": "#a9b5bf", "fill-extrusion-height": ["coalesce", ["to-number", ["get", "heightMeters"]], 8], "fill-extrusion-base": 0, "fill-extrusion-opacity": 0.78 } });
      map.addLayer({ id: "urban-roads", type: "line", source: "trasto-urban", filter: ["==", ["get", "trastoType"], "road"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#e0c89b", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1, 17, 5], "line-opacity": 0.88 } });
      map.addLayer({ id: "urban-sidewalks", type: "line", source: "trasto-urban", filter: ["==", ["get", "trastoType"], "sidewalk"], layout: { "line-cap": "round" }, paint: { "line-color": "#c6cbd0", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1, 18, 3], "line-dasharray": [1.5, 1] } });
      map.addSource("trasto-transit", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "trasto-transit-lines",
        type: "line",
        source: "trasto-transit",
        filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 15, 5],
          "line-opacity": 0.92,
        },
      });
      map.addLayer({
        id: "trasto-transit-stops",
        type: "circle",
        source: "trasto-transit",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3, 16, 6],
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });
      map.addLayer({
        id: "trasto-transit-stop-labels",
        type: "symbol",
        source: "trasto-transit",
        filter: ["==", ["geometry-type"], "Point"],
        minzoom: 15,
        layout: {
          "text-field": ["get", "label"],
          "text-size": 10,
          "text-offset": [0, 1.25],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#17202a",
          "text-halo-width": 1.5,
        },
      });
      setMapReady(true);
    });

    map.on("click", (event) => {
      if (activeToolRef.current !== "polygon") return;
      const next: [number, number][] = [...draftRef.current, [event.lngLat.lng, event.lngLat.lat]];
      draftRef.current = next;
      setDraftCoords(next);
      setNotice(`${next.length} vértice(s). Doble clic para cerrar y guardar el polígono.`);
    });

    map.on("dblclick", (event) => {
      if (activeToolRef.current !== "polygon") return;
      event.preventDefault();
      finishPolygon();
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("trasto-polygons") as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    const features: GeoJSON.Feature[] = polygons.map((polygon) => ({
      type: "Feature",
      properties: { id: polygon.id, name: polygon.name, saved: true },
      geometry: { type: "Polygon", coordinates: [[...polygon.coordinates, polygon.coordinates[0]]] },
    }));
    if (draftCoords.length >= 2) {
      features.push({
        type: "Feature",
        properties: { draft: true },
        geometry: draftCoords.length >= 3
          ? { type: "Polygon", coordinates: [[...draftCoords, draftCoords[0]]] }
          : { type: "LineString", coordinates: draftCoords },
      });
    }
    draftCoords.forEach((coordinate, index) => {
      features.push({
        type: "Feature",
        properties: { vertex: index + 1 },
        geometry: { type: "Point", coordinates: coordinate },
      });
    });
    source.setData({ type: "FeatureCollection", features });
  }, [polygons, draftCoords, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("trasto-transit") as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    const features: GeoJSON.Feature[] = [];
    transitRoutes.filter((route) => route.visible).forEach((route) => {
      if (route.shape.length >= 2) {
        features.push({
          type: "Feature",
          properties: { routeId: route.id, code: route.code, color: route.color },
          geometry: { type: "LineString", coordinates: route.shape },
        });
      }
      route.stops.forEach((stop) => {
        features.push({
          type: "Feature",
          properties: {
            routeId: route.id,
            stopId: stop.stopId,
            name: stop.name,
            color: route.color,
            label: stop.code || stop.stopId,
          },
          geometry: { type: "Point", coordinates: stop.coordinate },
        });
      });
    });
    source.setData({ type: "FeatureCollection", features });
  }, [transitRoutes, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("trasto-urban") as maplibregl.GeoJSONSource | undefined;
    source?.setData({ type: "FeatureCollection", features: urbanFeatures });
  }, [urbanFeatures, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const [id, visible] of [["urban-buildings", showBuildings], ["urban-green", showGreen], ["urban-roads", showRoads], ["urban-sidewalks", showRoads], ["urban-water", showGreen]] as const) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
  }, [showBuildings, showGreen, showRoads, mapReady]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && activeToolRef.current === "polygon") {
        draftRef.current = [];
        updateDraft([]);
        changeTool("select");
        setNotice("Dibujo cancelado.");
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && draftRef.current.length) {
        event.preventDefault();
        const next = draftRef.current.slice(0, -1);
        draftRef.current = next;
        updateDraft(next);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Trasto inicio">
          <span className="brand-mark">T</span><span>trasto</span><span className="brand-tag">CITY BUILDER</span>
        </a>
        <div className="topbar-center">
          <span className="project-dot" /><span className="project-name">Bogotá, Colombia</span>
          <span className="topbar-separator">/</span><span className="muted">Proyecto local</span>
        </div>
        <div className="topbar-actions">
          <span className="connection"><i /> {mapReady ? "Mapa conectado" : "Conectando mapa"}</span>
          <button className="button button-primary export-button" type="button" onClick={exportForRoblox}>↗ Exportar a Roblox</button>
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <div className="sidebar-heading">
            <div><span className="eyebrow">ESPACIO DE TRABAJO</span><h1>Explorador</h1></div>
            <button className="icon-button" title="Volver a Bogotá" onClick={goToBogota}>⌖</button>
          </div>

          <div className="search-box">
            <span>⌕</span><input aria-label="Buscar lugar" placeholder="Búsqueda geográfica (próximamente)" disabled /><kbd>⌘ K</kbd>
          </div>

          <div className="section-label">PROYECTO</div>
          <div className="project-card">
            <span className="project-icon">⌂</span>
            <span className="project-card-copy"><strong>Bogotá</strong><small>Colombia · EPSG:4326</small></span>
            <span className="chevron">›</span>
          </div>
          <div className="workspace-stats">
            <div><strong>{polygons.length}</strong><span>Polígonos</span></div>
            <div><strong>{transitRoutes.length}</strong><span>Rutas</span></div>
            <div><strong>{urbanFeatures.length}</strong><span>Elementos OSM</span></div>
          </div>

          <div className="section-row">
            <span className="section-label">CAPAS DEL MAPA</span>
            <button className="text-button" onClick={() => setLayerOpen(!layerOpen)}>{layerOpen ? "Ocultar" : "Mostrar"}</button>
          </div>
          {layerOpen && <div className="layer-list">
            <label className="layer-item"><input type="checkbox" defaultChecked disabled /><span className="layer-swatch roads" /><span><strong>Mapa base</strong><small>OpenStreetMap</small></span></label>
            <label className="layer-item"><input type="checkbox" checked={showBuildings} onChange={(event) => setShowBuildings(event.target.checked)} /><span className="layer-swatch buildings" /><span><strong>Edificios</strong><small>Huella y altura disponible</small></span></label>
            <label className="layer-item"><input type="checkbox" checked={showGreen} onChange={(event) => setShowGreen(event.target.checked)} /><span className="layer-swatch green" /><span><strong>Zonas verdes y agua</strong><small>OpenStreetMap</small></span></label>
            <label className="layer-item"><input type="checkbox" checked={showRoads} onChange={(event) => setShowRoads(event.target.checked)} /><span className="layer-swatch roads" /><span><strong>Calles y andenes</strong><small>Vías y caminos etiquetados</small></span></label>
          </div>}

          <div className="sidebar-divider" />
          <div className="section-row">
            <span className="section-label">POLÍGONOS</span><span className="count-pill">{polygons.length}</span>
          </div>
          {polygons.length === 0 && draftCoords.length === 0 ? (
            <button className="empty-state" type="button" onClick={() => changeTool("polygon")}>
              <span className="empty-icon">⬡</span><strong>Sin polígonos todavía</strong>
              <small>Dibuja una manzana o sector de Bogotá para comenzar.</small><span className="empty-action">＋ Crear polígono</span>
            </button>
          ) : (
            <div className="polygon-list">
              {polygons.map((polygon) => (
                <div className="polygon-item" key={polygon.id}>
                  <button className="polygon-focus" onClick={() => mapRef.current?.fitBounds(
                    polygon.coordinates.reduce((bounds, point) => bounds.extend(point), new maplibregl.LngLatBounds(polygon.coordinates[0], polygon.coordinates[0])),
                    { padding: 70, maxZoom: 17 },
                  )}>
                    <span className="polygon-symbol">⬡</span><span><strong>{polygon.name}</strong><small>{polygon.coordinates.length} vértices</small></span>
                  </button>
                  <button className="urban-load-button" title={`Importar entorno OSM de ${polygon.name}`} disabled={urbanBusy === polygon.id} onClick={() => void importUrbanArea(polygon)}>{urbanBusy === polygon.id ? "…" : "OSM"}</button>
                  <button className="delete-polygon" title={`Eliminar ${polygon.name}`} onClick={() => removePolygon(polygon.id)}>×</button>
                </div>
              ))}
              {draftCoords.length > 0 && <div className="draft-status">Dibujo en curso · {draftCoords.length} puntos</div>}
              <button className="add-polygon" onClick={() => changeTool("polygon")}>＋ Nuevo polígono</button>
            </div>
          )}

          <div className="urban-summary"><strong>Entorno urbano</strong><span>{urbanFeatures.length} elementos descargados</span><small>Selecciona “OSM” en una zona dibujada para cargar edificios, vías, andenes, zonas verdes y agua.</small></div>
          <div className="sidebar-divider" />
          <div className="section-row">
            <span className="section-label">TRANSPORTE PÚBLICO</span><span className="count-pill">{transitRoutes.length}</span>
          </div>
          <div className="transit-import">
            <button className="import-gtfs-button online-feed-button" type="button" onClick={() => void loadOnlineGtfs()} disabled={feedBusy}>
              <span>{feedBusy ? "◌" : "↻"}</span>{feedBusy ? "Conectando con TransMilenio..." : "Descargar GTFS oficial automáticamente"}
            </button>
            <div className="feed-source-meta"><span className="live-indicator" /> Fuente oficial · gtfs.transmilenio.gov.co</div>
            {feedDate && <small className="feed-date">Datos: {feedDate}</small>}
            {feedError && <div className="feed-error">{feedError}</div>}
          </div>

          {feedRoutes.length > 0 && (
            <div className="route-picker">
              <label htmlFor="route-search">Buscar ruta del GTFS</label>
              <input id="route-search" value={routeSearch} onChange={(event) => setRouteSearch(event.target.value)} placeholder="Ej. 688" />
              <div className="route-results">
                {filteredFeedRoutes.map(({ route }) => (
                  <button key={route.routeId} className={selectedRouteId === route.routeId ? "route-result selected" : "route-result"} onClick={() => {
                    setSelectedRouteId(route.routeId);
                    const entry = feedRoutes.find((item) => item.route.routeId === route.routeId);
                    setSelectedVariantId(entry?.variants[0]?.id ?? "");
                  }}>
                    <span className="route-color" style={{ background: route.color }} />
                    <span><strong>{route.shortName}</strong><small>{route.longName || "Nombre no informado"}</small></span>
                  </button>
                ))}
                {filteredFeedRoutes.length === 0 && <small className="no-results">No hay coincidencias para ese código en el archivo.</small>}
              </div>
              {selectedFeedRoute && <>
                <label htmlFor="route-variant">Variante / sentido</label>
                <select id="route-variant" value={selectedVariantId} onChange={(event) => setSelectedVariantId(event.target.value)}>
                  {selectedFeedRoute.variants.map((variant) => <option key={variant.id} value={variant.id}>{variant.label}</option>)}
                </select>
                {selectedVariant && <div className="variant-summary">
                  <span>{selectedVariant.shape.length} puntos de trazado</span><span>{selectedVariant.stops.length} paraderos</span>
                  {selectedVariant.shape.length < 2 && <small>Este viaje no trae geometría shape; Trasto no inventará una línea.</small>}
                </div>}
                <button className="add-polygon add-route-button" disabled={!selectedVariant} onClick={addSelectedRoute}>＋ Añadir al mapa y carpeta</button>
              </>}
            </div>
          )}

          <div className="transit-tree">
            <button className="tree-folder-root" onClick={() => setTransitFolderOpen(!transitFolderOpen)}>
              <span>{transitFolderOpen ? "▾" : "▸"}</span><span className="folder-icon">▣</span><strong> SITP · GTFS importado</strong>
              <span className="tree-count">{transitRoutes.length}</span>
            </button>
            {transitFolderOpen && transitRoutes.map((route) => (
              <div className="tree-route" key={route.id}>
                <div className="tree-route-row">
                  <button className="tree-toggle" onClick={() => setOpenRouteFolders((current) => ({ ...current, [route.id]: !current[route.id] }))}>{openRouteFolders[route.id] ? "▾" : "▸"}</button>
                  <span className="folder-icon">📁</span>
                  <button className="tree-route-name" onClick={() => focusRoute(route)}><strong>{route.code}</strong><small>{route.variantLabel}</small></button>
                  <input aria-label={`Mostrar ruta ${route.code}`} type="checkbox" checked={route.visible} onChange={(event) => updateTransit(transitRef.current.map((item) => item.id === route.id ? { ...item, visible: event.target.checked } : item))} />
                  <button className="delete-polygon tree-delete" title="Quitar ruta" onClick={() => updateTransit(transitRef.current.filter((item) => item.id !== route.id))}>×</button>
                </div>
                {openRouteFolders[route.id] && <div className="tree-children">
                  <button className="tree-child" onClick={() => focusRoute(route)}><span className="route-line-icon" style={{ background: route.color }} /> Trazado <small>{route.shape.length ? `${route.shape.length} pts` : "No disponible"}</small></button>
                  <button className="tree-child" onClick={() => setOpenStopFolders((current) => ({ ...current, [route.id]: !current[route.id] }))}><span className="stop-icon">●</span> Paraderos <small>{route.stops.length}</small><span>{openStopFolders[route.id] ? "▾" : "▸"}</span></button>
                  {openStopFolders[route.id] && route.stops.map((stop) => (
                    <button className="tree-stop" key={stop.stopId + stop.sequence} onClick={() => focusStop(stop)}>
                      <span className="stop-marker">●</span><span>{stop.name}</span>
                    </button>
                  ))}
                  <div className="tree-source">Fuente GTFS · {route.feedDate}</div>
                </div>}
              </div>
            ))}
            {transitRoutes.length === 0 && <div className="tree-empty">Descarga el GTFS oficial para buscar rutas y añadirlas al mapa.</div>}
          </div>

          <div className="sidebar-footer">
            <div className="source-status"><span className="status-dot" /><span>Cartografía © OpenStreetMap</span></div>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Atribución OSM ↗</a>
            <a href="https://www.transmilenio.gov.co/" target="_blank" rel="noreferrer">Datos de TransMilenio ↗</a>
            <a href="https://gtfs.transmilenio.gov.co/" target="_blank" rel="noreferrer">Portal oficial GTFS ↗</a>
            <a href="https://datosabiertos.bogota.gov.co/dataset/especificacion-gtfs-general-transport-feed-specification-sitp" target="_blank" rel="noreferrer">Licencia y datos abiertos ↗</a>
          </div>
        </aside>

        <section className="map-workspace">
          <div className="map-toolbar">
            <div className="tool-group">
              <button className={activeTool === "select" ? "tool active" : "tool"} onClick={() => changeTool("select")} title="Seleccionar">↖ <span>Seleccionar</span></button>
              <button className={activeTool === "polygon" ? "tool active" : "tool"} onClick={() => changeTool("polygon")} title="Dibujar polígono">⬡ <span>Polígono</span></button>
              {activeTool === "polygon" && <>
                <button className="tool" onClick={() => updateDraft(draftRef.current.slice(0, -1))} disabled={!draftCoords.length}>↶ <span>Deshacer punto</span></button>
                <button className="tool" onClick={finishPolygon} disabled={draftCoords.length < 3}>✓ <span>Terminar</span></button>
                <button className="tool" onClick={() => { updateDraft([]); changeTool("select"); }}>× <span>Cancelar</span></button>
              </>}
            </div>
            <div className="map-toolbar-right"><span className="map-coordinate">Bogotá · Colombia</span><span className="zoom-label">{mapReady ? "Mapa listo" : "Cargando mapa..."}</span></div>
          </div>
          <div className={activeTool === "polygon" ? "map-canvas drawing" : "map-canvas"} ref={mapContainer} />
          <div className="map-hint"><span className="hint-icon">i</span>{notice}</div>
          <div className="map-legend"><span className="legend-dot" /> OpenStreetMap <span className="legend-divider" /> Rutas SITP <span className="legend-divider" /> MapLibre GL</div>
        </section>
      </section>
    </main>
  );
}