import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap } from "maplibre-gl";

type Tool = "select" | "polygon";
type SavedPolygon = {
  id: string;
  name: string;
  coordinates: [number, number][];
  createdAt: string;
};

const bogota: [number, number] = [-74.0817, 4.6097];
const STORAGE_KEY = "trasto:bogota:polygons";

function readPolygons(): SavedPolygon[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value ? (JSON.parse(value) as SavedPolygon[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const activeToolRef = useRef<Tool>("select");
  const draftRef = useRef<[number, number][]>([]);
  const [activeTool, setActiveTool] = useState<Tool>("select");
  const [mapReady, setMapReady] = useState(false);
  const [layerOpen, setLayerOpen] = useState(true);
  const [draftCoords, setDraftCoords] = useState<[number, number][]>([]);
  const [polygons, setPolygons] = useState<SavedPolygon[]>(readPolygons);
  const [notice, setNotice] = useState("Explora Bogotá o selecciona Polígono para comenzar a dibujar.");

  const changeTool = (tool: Tool) => {
    activeToolRef.current = tool;
    setActiveTool(tool);
    if (tool === "polygon") {
      mapRef.current?.doubleClickZoom.disable();
      setNotice("Haz clic sobre el mapa para añadir vértices. Doble clic para terminar.");
    } else {
      mapRef.current?.doubleClickZoom.enable();
      setNotice("Modo selección. Tus polígonos guardados permanecen en el proyecto local.");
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
    const name = window.prompt("Nombre para este polígono:", `POLIGONO_${String(polygons.length + 1).padStart(3, "0")}`);
    if (name === null) {
      setNotice("Dibujo cancelado. Puedes continuar editando el área.");
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setNotice("El polígono necesita un nombre. Vuelve a terminar el dibujo.");
      return;
    }
    const polygon: SavedPolygon = {
      id: crypto.randomUUID(),
      name: trimmed,
      coordinates: coords,
      createdAt: new Date().toISOString(),
    };
    const next = [...polygons, polygon];
    setPolygons(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    updateDraft([]);
    changeTool("select");
    setNotice(`“${trimmed}” guardado en este navegador.`);
  };

  const removePolygon = (id: string) => {
    const next = polygons.filter((polygon) => polygon.id !== id);
    setPolygons(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setNotice("Polígono eliminado del almacenamiento local.");
  };

  const goToBogota = () => mapRef.current?.flyTo({ center: bogota, zoom: 12, duration: 900 });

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
          "trasto-polygons": {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          },
        },
        layers: [
          {
            id: "osm",
            type: "raster",
            source: "osm",
            paint: {
              "raster-saturation": -0.82,
              "raster-contrast": 0.12,
              "raster-brightness-min": 0.08,
              "raster-brightness-max": 0.78,
            },
          },
        ],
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
      setMapReady(true);
    });

    map.on("click", (event) => {
      if (activeToolRef.current !== "polygon") return;
      const next: [number, number][] = [...draftRef.current, [event.lngLat.lng, event.lngLat.lat]];
      updateDraft(next);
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
  }, [polygons]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getSource("trasto-polygons")) return;

    const features: GeoJSON.Feature[] = polygons.map((polygon) => ({
      type: "Feature",
      properties: { id: polygon.id, name: polygon.name, saved: true },
      geometry: {
        type: "Polygon",
        coordinates: [[...polygon.coordinates, polygon.coordinates[0]]],
      },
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

    (map.getSource("trasto-polygons") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features,
    });
  }, [polygons, draftCoords, mapReady]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && activeToolRef.current === "polygon") {
        updateDraft([]);
        changeTool("select");
        setNotice("Dibujo cancelado.");
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && draftRef.current.length) {
        event.preventDefault();
        updateDraft(draftRef.current.slice(0, -1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Trasto inicio">
          <span className="brand-mark">T</span>
          <span>trasto</span>
          <span className="brand-tag">CITY BUILDER</span>
        </a>
        <div className="topbar-center">
          <span className="project-dot" />
          <span className="project-name">Bogotá, Colombia</span>
          <span className="topbar-separator">/</span>
          <span className="muted">Proyecto local</span>
        </div>
        <div className="topbar-actions">
          <span className="connection"><i /> {mapReady ? "Mapa conectado" : "Conectando mapa"}</span>
          <button className="button button-primary" type="button" disabled title="El guardado en la nube llegará con Cloudflare D1">Guardar proyecto</button>
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <div className="sidebar-heading">
            <div>
              <span className="eyebrow">ESPACIO DE TRABAJO</span>
              <h1>Explorador</h1>
            </div>
            <button className="icon-button" title="Volver a Bogotá" onClick={goToBogota}>⌖</button>
          </div>

          <div className="search-box">
            <span>⌕</span>
            <input aria-label="Buscar lugar" placeholder="Búsqueda geográfica (próximamente)" disabled />
            <kbd>⌘ K</kbd>
          </div>

          <div className="section-label">PROYECTO</div>
          <div className="project-card">
            <span className="project-icon">⌂</span>
            <span className="project-card-copy"><strong>Bogotá</strong><small>Colombia · EPSG:4326</small></span>
            <span className="chevron">›</span>
          </div>

          <div className="section-row">
            <span className="section-label">CAPAS DEL MAPA</span>
            <button className="text-button" onClick={() => setLayerOpen(!layerOpen)}>{layerOpen ? "Ocultar" : "Mostrar"}</button>
          </div>
          {layerOpen && <div className="layer-list">
            <label className="layer-item"><input type="checkbox" defaultChecked disabled /><span className="layer-swatch roads" /><span><strong>Mapa base</strong><small>OpenStreetMap</small></span></label>
            <label className="layer-item"><input type="checkbox" disabled /><span className="layer-swatch buildings" /><span><strong>Edificios</strong><small>Datos vectoriales · Próximamente</small></span></label>
            <label className="layer-item"><input type="checkbox" disabled /><span className="layer-swatch green" /><span><strong>Zonas verdes</strong><small>OpenStreetMap · Próximamente</small></span></label>
            <label className="layer-item"><input type="checkbox" disabled /><span className="layer-swatch transit" /><span><strong>Transporte público</strong><small>GTFS · Próximamente</small></span></label>
          </div>}

          <div className="sidebar-divider" />
          <div className="section-row">
            <span className="section-label">POLÍGONOS</span>
            <span className="count-pill">{polygons.length}</span>
          </div>
          {polygons.length === 0 && draftCoords.length === 0 ? (
            <button className="empty-state" type="button" onClick={() => changeTool("polygon")}>
              <span className="empty-icon">⬡</span>
              <strong>Sin polígonos todavía</strong>
              <small>Dibuja una manzana o sector de Bogotá para comenzar.</small>
              <span className="empty-action">＋ Crear polígono</span>
            </button>
          ) : (
            <div className="polygon-list">
              {polygons.map((polygon) => (
                <div className="polygon-item" key={polygon.id}>
                  <button className="polygon-focus" onClick={() => mapRef.current?.fitBounds(
                    polygon.coordinates.reduce(
                      (bounds, point) => bounds.extend(point),
                      new maplibregl.LngLatBounds(polygon.coordinates[0], polygon.coordinates[0]),
                    ),
                    { padding: 70, maxZoom: 17 },
                  )}>
                    <span className="polygon-symbol">⬡</span>
                    <span><strong>{polygon.name}</strong><small>{polygon.coordinates.length} vértices</small></span>
                  </button>
                  <button className="delete-polygon" title={`Eliminar ${polygon.name}`} onClick={() => removePolygon(polygon.id)}>×</button>
                </div>
              ))}
              {draftCoords.length > 0 && <div className="draft-status">Dibujo en curso · {draftCoords.length} puntos</div>}
              <button className="add-polygon" onClick={() => changeTool("polygon")}>＋ Nuevo polígono</button>
            </div>
          )}

          <div className="sidebar-footer">
            <div className="source-status"><span className="status-dot" /><span>Cartografía © OpenStreetMap</span></div>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Atribución y licencia ↗</a>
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
            <div className="map-toolbar-right">
              <span className="map-coordinate">Bogotá · Colombia</span>
              <span className="zoom-label">{mapReady ? "Mapa listo" : "Cargando mapa..."}</span>
            </div>
          </div>
          <div className={activeTool === "polygon" ? "map-canvas drawing" : "map-canvas"} ref={mapContainer} />
          <div className="map-hint">
            <span className="hint-icon">i</span>
            {notice}
          </div>
          <div className="map-legend"><span className="legend-dot" /> OpenStreetMap <span className="legend-divider" /> MapLibre GL</div>
        </section>
      </section>
    </main>
  );
}