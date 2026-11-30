import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { cellRing } from "../geo/grid.ts";
import type { LonLat } from "../geo/types.ts";
import type { Plan } from "../lib/plan.ts";
import type { Sector, ProjectRoute } from "../lib/project.ts";

export const BOGOTA: LonLat = [-74.0721, 4.62];

export type MapHandle = { fit: (points: LonLat[]) => void; home: () => void; marker: (point: LonLat | null) => void };

type Props = {
  drawing: boolean;
  draft: LonLat[];
  onDraft: (points: LonLat[]) => void;
  onFinish: () => void;
  sectors: Sector[];
  onSectorEdit: (id: string, points: LonLat[]) => void;
  editingId: string | null;
  routes: ProjectRoute[];
  preview: ProjectRoute | null;
  plan: Plan | null;
  built: Set<string>;
  metersPerStud: number;
  relief: boolean;
};

type Collection = GeoJSON.FeatureCollection;
const collection = (features: GeoJSON.Feature[]): Collection => ({ type: "FeatureCollection", features });
const feature = (geometry: GeoJSON.Geometry, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", geometry, properties });

const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    fit(points) {
      if (!map.current || !points.length) return;
      const bounds = points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
      const wide = window.innerWidth > 820;
      map.current.fitBounds(bounds, { padding: wide ? { top: 90, bottom: 190, left: 90, right: 90 } : 40, maxZoom: 16.5, duration: 700 });
    },
    home() { map.current?.flyTo({ center: BOGOTA, zoom: 11.6, pitch: latest.current.relief ? 62 : 0, bearing: 0 }); },
    marker(point) {
      markerRef.current?.remove();
      markerRef.current = point && map.current ? new maplibregl.Marker({ color: "#111827", scale: 0.7 }).setLngLat(point).addTo(map.current) : null;
    },
  }));

  useEffect(() => {
    const dem = { type: "raster-dem" as const, tiles: [`${window.location.origin}/api/dem/{z}/{x}/{y}.png`], tileSize: 256, maxzoom: 13, encoding: "terrarium" as const };
    const instance = new maplibregl.Map({
      container: container.current!, center: BOGOTA, zoom: 11.6, maxZoom: 19, maxPitch: 75,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: "© OpenStreetMap contributors" },
          dem: { ...dem, attribution: "Elevación: Terrain Tiles (AWS Open Data)" },
          "dem-shade": dem,
        },
        layers: [
          { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -0.45, "raster-contrast": -0.04 } },
          { id: "shade", type: "hillshade", source: "dem-shade", paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#3b4a3f" } },
        ],
      },
    });
    map.current = instance;
    instance.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    instance.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    instance.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    instance.on("load", () => {
      for (const id of ["cells", "sectors", "routes", "stops", "draft", "handles"]) instance.addSource(id, { type: "geojson", data: collection([]) });
      const state = ["match", ["get", "state"], "built", "#64748b", "context", "#a16207", "#0f9d6b"] as maplibregl.ExpressionSpecification;
      instance.addLayer({ id: "cells-fill", type: "fill", source: "cells", paint: { "fill-color": state, "fill-opacity": ["match", ["get", "state"], "context", 0.07, 0.17] } });
      instance.addLayer({ id: "cells-line", type: "line", source: "cells", paint: { "line-color": state, "line-width": 0.8, "line-opacity": 0.7 } });
      instance.addLayer({ id: "sectors-line", type: "line", source: "sectors", paint: { "line-color": "#111827", "line-width": 2, "line-dasharray": [2, 1.5] } });
      instance.addLayer({ id: "routes-casing", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 8 } });
      instance.addLayer({ id: "routes-line", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "preview"], 5.5, 4] } });
      instance.addLayer({ id: "stops", type: "circle", source: "stops", minzoom: 11, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 16, 6], "circle-color": "#ffffff", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2.5 } });
      instance.addLayer({ id: "draft-fill", type: "fill", source: "draft", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#2563eb", "fill-opacity": 0.1 } });
      instance.addLayer({ id: "draft-line", type: "line", source: "draft", paint: { "line-color": "#2563eb", "line-width": 2.5 } });
      instance.addLayer({ id: "handles", type: "circle", source: "handles", paint: { "circle-radius": ["case", ["get", "middle"], 4.5, 7], "circle-color": ["case", ["get", "middle"], "#93b4f8", "#ffffff"], "circle-stroke-color": "#2563eb", "circle-stroke-width": 2.5 } });
      setReady(true);
    });

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    instance.on("mouseenter", "stops", (event) => {
      const stop = event.features?.[0];
      if (!stop || latest.current.drawing) return;
      popup.setLngLat(event.lngLat).setText(String(stop.properties.label)).addTo(instance);
    });
    instance.on("mouseleave", "stops", () => popup.remove());

    // Edición de vértices: arrastrar, insertar desde el punto medio, clic derecho para borrar.
    let dragging: number | null = null;
    let suppressClick = false;
    const editPoints = () => {
      const p = latest.current;
      return p.drawing ? p.draft : p.sectors.find((s) => s.id === p.editingId)?.coordinates ?? [];
    };
    const commit = (points: LonLat[]) => {
      const p = latest.current;
      if (p.drawing) p.onDraft(points); else if (p.editingId) p.onSectorEdit(p.editingId, points);
    };
    const move = (event: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (dragging === null) return;
      const points = [...editPoints()];
      points[dragging] = [event.lngLat.lng, event.lngLat.lat];
      commit(points);
    };
    const release = () => {
      if (dragging === null) return;
      dragging = null;
      instance.dragPan.enable();
      setTimeout(() => (suppressClick = false), 60);
    };
    const grab = (event: maplibregl.MapLayerMouseEvent | maplibregl.MapLayerTouchEvent) => {
      const handle = event.features?.[0];
      if (!handle) return;
      event.preventDefault();
      suppressClick = true;
      const index = Number(handle.properties.index);
      if (handle.properties.middle) {
        const points = [...editPoints()];
        points.splice(index + 1, 0, [event.lngLat.lng, event.lngLat.lat]);
        commit(points);
        dragging = index + 1;
      } else dragging = index;
      instance.dragPan.disable();
    };
    instance.on("mousedown", "handles", (e) => { if (e.originalEvent.button === 0) grab(e); });
    instance.on("touchstart", "handles", grab);
    instance.on("mousemove", move);
    instance.on("touchmove", move);
    instance.on("mouseup", release);
    instance.on("touchend", release);
    window.addEventListener("mouseup", release);
    instance.on("contextmenu", "handles", (event) => {
      const handle = event.features?.[0];
      const points = editPoints();
      if (!handle || handle.properties.middle || (!latest.current.drawing && points.length <= 3)) return;
      commit(points.filter((_, i) => i !== Number(handle.properties.index)));
    });
    instance.on("click", (event) => {
      const p = latest.current;
      if (!p.drawing || suppressClick) return;
      const first = p.draft[0];
      if (first && p.draft.length >= 3) {
        const pixel = instance.project(first);
        if (Math.hypot(pixel.x - event.point.x, pixel.y - event.point.y) < 12) { p.onFinish(); return; }
      }
      p.onDraft([...p.draft, [event.lngLat.lng, event.lngLat.lat]]);
    });

    return () => { window.removeEventListener("mouseup", release); instance.remove(); map.current = null; };
  }, []);

  const set = (id: string, data: Collection) => (map.current?.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);

  useEffect(() => {
    if (!ready) return;
    const shown = [...props.routes.filter((r) => r.visible), ...(props.preview ? [props.preview] : [])];
    set("routes", collection(shown.filter((r) => r.shape.length > 1).map((r) => feature({ type: "LineString", coordinates: r.shape }, { color: r.color, preview: r === props.preview }))));
    set("stops", collection(shown.flatMap((r) => r.stops.map((s) => feature({ type: "Point", coordinates: s.coordinate }, { color: r.color, label: s.code ? `${s.name} · ${s.code}` : s.name })))));
  }, [ready, props.routes, props.preview]);

  useEffect(() => {
    if (!ready) return;
    set("sectors", collection(props.sectors.filter((s) => s.active || s.id === props.editingId).map((s) => feature({ type: "LineString", coordinates: [...s.coordinates, s.coordinates[0]] }))));
    const points = props.drawing ? props.draft : props.sectors.find((s) => s.id === props.editingId)?.coordinates ?? [];
    const closed = points.length > 2;
    set("draft", collection(points.length > 1 ? [feature(closed ? { type: "Polygon", coordinates: [[...points, points[0]]] } : { type: "LineString", coordinates: points })] : []));
    const handles = points.map((p, index) => feature({ type: "Point", coordinates: p }, { index, middle: false }));
    points.forEach((p, index) => {
      if (index === points.length - 1 && !closed) return;
      const next = points[(index + 1) % points.length];
      handles.push(feature({ type: "Point", coordinates: [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2] }, { index, middle: true }));
    });
    set("handles", collection(handles));
    const canvas = map.current!.getCanvas();
    canvas.style.cursor = props.drawing ? "crosshair" : "";
    if (props.drawing) map.current!.doubleClickZoom.disable(); else map.current!.doubleClickZoom.enable();
  }, [ready, props.sectors, props.draft, props.drawing, props.editingId]);

  useEffect(() => {
    if (!ready) return;
    const make = ([cx, cz]: [number, number], state: string) => feature({ type: "Polygon", coordinates: [cellRing(cx, cz, props.metersPerStud)] }, { state });
    set("cells", collection(props.plan ? [
      ...props.plan.cells.map((c) => make(c, props.built.has(`${c[0]}_${c[1]}`) ? "built" : "new")),
      ...props.plan.context.map((c) => make(c, "context")),
    ] : []));
  }, [ready, props.plan, props.built, props.metersPerStud]);

  useEffect(() => {
    if (!ready) return;
    // Exageración 1: el relieve que se ve es el real.
    map.current!.setTerrain(props.relief ? { source: "dem", exaggeration: 1 } : null);
    map.current!.easeTo({ pitch: props.relief ? 62 : 0, duration: 700 });
  }, [ready, props.relief]);

  return <div ref={container} className="map" aria-label="Mapa de Bogotá" />;
});

export default MapView;
