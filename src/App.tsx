import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap } from "maplibre-gl";

type Tool = "select" | "polygon";

const bogota: [number, number] = [-74.0817, 4.6097];

export default function App() {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [activeTool, setActiveTool] = useState<Tool>("select");
  const [mapReady, setMapReady] = useState(false);
  const [layerOpen, setLayerOpen] = useState(true);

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
    map.on("load", () => setMapReady(true));
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const goToBogota = () => mapRef.current?.flyTo({ center: bogota, zoom: 12, duration: 900 });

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
          <span className="muted">Proyecto sin guardar</span>
        </div>
        <div className="topbar-actions">
          <span className="connection"><i /> Mapa conectado</span>
          <button className="button button-primary" type="button" onClick={() => window.alert("El guardado de proyectos se habilitará en la siguiente etapa.")}>Guardar proyecto</button>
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
            <input aria-label="Buscar lugar" placeholder="Buscar calles, barrios..." />
            <kbd>⌘ K</kbd>
          </div>

          <div className="section-label">PROYECTO</div>
          <button className="project-card" type="button">
            <span className="project-icon">⌂</span>
            <span className="project-card-copy"><strong>Bogotá</strong><small>Colombia · EPSG:4326</small></span>
            <span className="chevron">›</span>
          </button>

          <div className="section-row">
            <span className="section-label">CAPAS DEL MAPA</span>
            <button className="text-button" onClick={() => setLayerOpen(!layerOpen)}>{layerOpen ? "Ocultar" : "Mostrar"}</button>
          </div>
          {layerOpen && <div className="layer-list">
            <label className="layer-item"><input type="checkbox" defaultChecked /><span className="layer-swatch roads" /><span><strong>Calles y vías</strong><small>OpenStreetMap</small></span></label>
            <label className="layer-item"><input type="checkbox" defaultChecked /><span className="layer-swatch buildings" /><span><strong>Edificios</strong><small>OpenStreetMap</small></span></label>
            <label className="layer-item"><input type="checkbox" /><span className="layer-swatch green" /><span><strong>Zonas verdes</strong><small>OpenStreetMap</small></span></label>
            <label className="layer-item"><input type="checkbox" /><span className="layer-swatch transit" /><span><strong>Transporte público</strong><small>GTFS · Próximamente</small></span></label>
          </div>}

          <div className="sidebar-divider" />
          <div className="section-row">
            <span className="section-label">DIGITALIZACIÓN</span>
            <span className="count-pill">0</span>
          </div>
          <button className="empty-state" type="button" onClick={() => setActiveTool("polygon")}>
            <span className="empty-icon">⬡</span>
            <strong>Sin polígonos todavía</strong>
            <small>Dibuja un área en el mapa para comenzar a digitalizar tu ciudad.</small>
            <span className="empty-action">＋ Crear polígono</span>
          </button>

          <div className="sidebar-footer">
            <div className="source-status"><span className="status-dot" /><span>Datos cartográficos de OpenStreetMap</span></div>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Atribución y licencia ↗</a>
          </div>
        </aside>

        <section className="map-workspace">
          <div className="map-toolbar">
            <div className="tool-group">
              <button className={activeTool === "select" ? "tool active" : "tool"} onClick={() => setActiveTool("select")} title="Seleccionar">↖ <span>Seleccionar</span></button>
              <button className={activeTool === "polygon" ? "tool active" : "tool"} onClick={() => setActiveTool("polygon")} title="Dibujar polígono">⬡ <span>Polígono</span></button>
            </div>
            <div className="map-toolbar-right">
              <span className="map-coordinate">4.6097° N, 74.0817° O</span>
              <span className="zoom-label">Bogotá · {mapReady ? "Mapa listo" : "Cargando mapa..."}</span>
            </div>
          </div>
          <div className="map-canvas" ref={mapContainer} />
          <div className="map-hint">
            <span className="hint-icon">i</span>
            {activeTool === "polygon" ? "Herramienta de polígonos seleccionada. El dibujo estará disponible en la siguiente etapa." : "Explora Bogotá. Selecciona la herramienta Polígono para preparar un área."}
          </div>
          <div className="map-legend"><span className="legend-dot" /> OpenStreetMap <span className="legend-divider" /> MapLibre GL</div>
        </section>
      </section>
    </main>
  );
}