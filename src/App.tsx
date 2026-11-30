import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import MapView, { type MapHandle } from "./components/MapView.tsx";
import Profile from "./components/Profile.tsx";
import { runEngine } from "./lib/engine.ts";
import { searchRoutes, type GtfsFeed, type GtfsVariant, type ImportedGtfsRoute } from "./lib/gtfs.ts";
import { MAX_CELLS, SCALES, cellMeters, planCells, voxelMeters, type Plan } from "./lib/plan.ts";
import { emptyProject, migrateLegacy, type Project, type ProjectRoute } from "./lib/project.ts";
import { load, save } from "./lib/store.ts";
import type { BuildResult } from "./workers/protocol.ts";
import type { LonLat } from "./geo/types.ts";

type Step = "ruta" | "zona" | "ajustes" | "exportar";
const STEPS: { id: Step; label: string }[] = [
  { id: "ruta", label: "Ruta" }, { id: "zona", label: "Zona" }, { id: "ajustes", label: "Ajustes" }, { id: "exportar", label: "Exportar" },
];
const PROJECT_KEY = "project:v2";
const FEED_KEY = "gtfs:v2";
const fmt = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

const toProjectRoute = (entry: ImportedGtfsRoute, variant: GtfsVariant): ProjectRoute => ({
  id: variant.id, code: entry.route.shortName, name: entry.route.longName, headsign: variant.label, color: entry.route.color,
  feedDate: entry.feedDate, shape: variant.shape, stops: variant.stops, visible: true,
});

function pointAlong(shape: LonLat[], fraction: number): LonLat {
  const lengths = shape.slice(1).map((p, i) => Math.hypot(p[0] - shape[i][0], p[1] - shape[i][1]));
  let rest = fraction * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (rest <= lengths[i]) {
      const t = lengths[i] ? rest / lengths[i] : 0;
      return [shape[i][0] + (shape[i + 1][0] - shape[i][0]) * t, shape[i][1] + (shape[i + 1][1] - shape[i][1]) * t];
    }
    rest -= lengths[i];
  }
  return shape[shape.length - 1];
}

export default function App() {
  const map = useRef<MapHandle>(null);
  const [project, setProject] = useState<Project>(emptyProject);
  const [loaded, setLoaded] = useState(false);
  const [feed, setFeed] = useState<GtfsFeed | null>(null);
  const [step, setStep] = useState<Step>("ruta");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [routeId, setRouteId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [focusId, setFocusId] = useState("");
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<LonLat[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [relief, setRelief] = useState(false);
  const [busy, setBusy] = useState<{ text: string; ratio: number | null } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [profile, setProfile] = useState<{ id: string; data: { km: number; meters: number }[] } | null>(null);
  const [result, setResult] = useState<BuildResult | null>(null);

  useEffect(() => {
    void (async () => {
      setProject((await load<Project>(PROJECT_KEY)) ?? migrateLegacy());
      setFeed((await load<GtfsFeed>(FEED_KEY)) ?? null);
      setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => void save(PROJECT_KEY, project).then((ok) => {
      if (!ok) setNotice({ text: "El navegador no permitió guardar el proyecto. Se perderá al cerrar.", error: true });
    }), 300);
    return () => clearTimeout(timer);
  }, [project, loaded]);

  const { settings } = project;
  const ledgerKey = String(settings.metersPerStud);
  const built = useMemo(() => new Set(project.ledger[ledgerKey]?.full ?? []), [project.ledger, ledgerKey]);

  const planned = useMemo((): { plan: Plan | null; error: string } => {
    const polygons = project.sectors.filter((s) => s.active).map((s) => s.coordinates);
    if (drawing && draft.length > 2) polygons.push(draft);
    if (!polygons.length) return { plan: null, error: "" };
    try { return { plan: planCells(polygons, settings.metersPerStud, settings.contextRing), error: "" }; }
    catch (error) { return { plan: null, error: (error as Error).message }; }
  }, [project.sectors, draft, drawing, settings.metersPerStud, settings.contextRing]);
  const plan = planned.plan;
  const newCells = plan ? plan.cells.filter(([x, z]) => !built.has(`${x}_${z}`)).length : 0;
  const side = cellMeters(settings.metersPerStud);
  const area = plan ? (plan.cells.length * side * side) / 1e6 : 0;
  const pendingContext = useMemo(() => {
    if (!plan) return [];
    if (!settings.onlyMissing) return plan.context;
    const done = new Set([...(project.ledger[ledgerKey]?.context ?? []), ...built]);
    return plan.context.filter(([x, z]) => !done.has(`${x}_${z}`));
  }, [plan, settings.onlyMissing, project.ledger, ledgerKey, built]);
  const emitted = plan ? (settings.onlyMissing ? newCells : plan.cells.length) + pendingContext.length : 0;
  const tooBig = !!plan && plan.cells.length + plan.context.length > MAX_CELLS;

  const entry = feed?.routes.find((r) => r.route.routeId === routeId);
  const variant = entry?.variants.find((v) => v.id === variantId);
  const preview = useMemo(() => (entry && variant && !project.routes.some((r) => r.id === variant.id) ? toProjectRoute(entry, variant) : null), [entry, variant, project.routes]);
  const matches = useMemo(() => (feed ? searchRoutes(feed.routes, deferredQuery) : []), [feed, deferredQuery]);
  const focus = preview ?? project.routes.find((r) => r.id === focusId) ?? null;

  useEffect(() => {
    if (!focus || focus.shape.length < 2) { setProfile(null); return; }
    let alive = true;
    setProfile(null);
    runEngine<{ km: number; meters: number }[]>({ type: "profile", shape: focus.shape })
      .then((data) => alive && setProfile({ id: focus.id, data }))
      .catch((error: Error) => alive && setNotice({ text: `Relieve no disponible: ${error.message}`, error: true }));
    return () => { alive = false; };
  }, [focus?.id]);

  const importZip = async (buffer: ArrayBuffer) => {
    const parsed = await runEngine<GtfsFeed>({ type: "gtfs", buffer }, (stage) => setBusy({ text: stage, ratio: null }));
    setFeed(parsed);
    setRouteId(""); setVariantId("");
    const stored = await save(FEED_KEY, parsed);
    const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    const expired = parsed.validTo && parsed.validTo < today ? " Atención: la vigencia del feed ya terminó." : "";
    setNotice({ text: `GTFS cargado: ${parsed.routes.length} rutas.${expired}${stored ? "" : " No se pudo guardar; tendrás que cargarlo de nuevo."} ${parsed.warnings.join(" ")}`, error: !!expired });
  };

  const guard = async (text: string, task: () => Promise<void>) => {
    setBusy({ text, ratio: null }); setNotice(null);
    try { await task(); } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setBusy(null); }
  };

  const downloadOfficial = () => guard("Consultando el portal oficial", async () => {
    const response = await fetch("/api/gtfs?download=1", { cache: "no-store" });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("zip")) {
      const status = (await response.json().catch(() => ({}))) as { message?: string };
      throw new Error(status.message ?? `La API respondió HTTP ${response.status}.`);
    }
    setBusy({ text: "Descargando GTFS oficial", ratio: null });
    await importZip(await response.arrayBuffer());
  });

  const addRoute = () => {
    if (!preview) return;
    setProject((p) => ({ ...p, routes: [...p.routes, preview] }));
    setFocusId(preview.id);
    setRouteId(""); setVariantId(""); setQuery("");
  };

  const chooseVariant = (target: ImportedGtfsRoute, id: string) => {
    setRouteId(target.route.routeId);
    setVariantId(id);
    const chosen = target.variants.find((v) => v.id === id);
    if (chosen) map.current?.fit(chosen.shape.length ? chosen.shape : chosen.stops.map((s) => s.coordinate));
  };

  const startDrawing = () => { setStep("zona"); setEditingId(null); setDraft([]); setDrawing(true); setRelief(false); };
  const cancelDrawing = () => { setDrawing(false); setDraft([]); };
  const finishDrawing = useCallback(() => {
    if (draft.length < 3) return;
    setProject((p) => ({ ...p, sectors: [...p.sectors, { id: crypto.randomUUID(), name: `Sector ${p.sectors.length + 1}`, coordinates: draft, active: true }] }));
    setDrawing(false); setDraft([]);
  }, [draft]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).tagName === "INPUT") return;
      if (event.key === "Escape") { cancelDrawing(); setEditingId(null); }
      if (!drawing) return;
      if (event.key === "Enter") finishDrawing();
      if (event.key === "Backspace" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z")) { event.preventDefault(); setDraft((d) => d.slice(0, -1)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawing, finishDrawing]);

  const patchSector = (id: string, patch: Partial<Project["sectors"][number]>) => setProject((p) => ({ ...p, sectors: p.sectors.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const setting = <K extends keyof Project["settings"]>(key: K, value: Project["settings"][K]) => { setResult(null); setProject((p) => ({ ...p, settings: { ...p.settings, [key]: value } })); };

  const download = (json: string) => {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `trasto-bogota-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const generate = () => guard("Preparando", async () => {
    if (!plan) return;
    setResult(null);
    const previous = project.ledger[ledgerKey] ?? { full: [], context: [] };
    const output = await runEngine<BuildResult>({
      type: "build",
      request: {
        cells: plan.cells,
        context: pendingContext,
        builtCells: settings.onlyMissing ? [...built] : [],
        routes: project.routes.filter((r) => r.visible).map(({ visible: _visible, ...route }) => route),
        options: { metersPerStud: settings.metersPerStud, buildings: settings.buildings, laneMarkings: settings.laneMarkings, estimateSidewalks: settings.estimateSidewalks },
      },
    }, (text, done, total) => setBusy({ text: total > 1 ? `${text} (${done}/${total})` : text, ratio: total > 1 ? done / total : null }));
    setResult(output);
    download(output.json);
    setProject((p) => ({ ...p, ledger: { ...p.ledger, [ledgerKey]: {
      full: [...new Set([...previous.full, ...output.fullKeys])], context: [...new Set([...previous.context, ...output.contextKeys])],
    } } }));
  });

  const forget = () => {
    if (!window.confirm("¿Olvidar las celdas exportadas con esta escala? La próxima exportación incluirá todo otra vez.")) return;
    setProject((p) => { const ledger = { ...p.ledger }; delete ledger[ledgerKey]; return { ...p, ledger }; });
  };

  return (
    <div className="app">
      <MapView ref={map} drawing={drawing} draft={draft} onDraft={setDraft} onFinish={finishDrawing} sectors={project.sectors} editingId={editingId}
        onSectorEdit={(id, coordinates) => patchSector(id, { coordinates })} routes={project.routes} preview={preview} plan={plan} built={built}
        metersPerStud={settings.metersPerStud} relief={relief} />

      <div className="map-tools">
        <button className={relief ? "on" : ""} aria-pressed={relief} onClick={() => setRelief(!relief)}>Relieve 3D</button>
        <button onClick={() => map.current?.home()}>Bogotá</button>
      </div>

      <aside className="panel">
        <header className="panel-head">
          <div className="logo" aria-hidden="true"><i /><i /><i /></div>
          <div><h1>Trasto</h1><p>Constructor geográfico de Bogotá</p></div>
        </header>
        <nav className="steps">
          {STEPS.map((s, i) => (
            <button key={s.id} className={step === s.id ? "current" : ""} aria-current={step === s.id ? "step" : undefined} onClick={() => setStep(s.id)}>
              <b>{i + 1}</b>{s.label}
            </button>
          ))}
        </nav>

        <div className="panel-body">
          {step === "ruta" && <>
            {!feed ? (
              <section className="card">
                <h2>Cargar el GTFS de TransMilenio</h2>
                <p>Trasto lee rutas, trazados y paraderos del GTFS estático oficial.</p>
                <button className="primary" disabled={!!busy} onClick={() => void downloadOfficial()}>Descargar del portal oficial</button>
              </section>
            ) : (
              <>
                <input className="search" type="search" placeholder="Busca por código, nombre o destino" value={query} aria-label="Buscar ruta" onChange={(e) => { setQuery(e.target.value); setRouteId(""); setVariantId(""); }} />
                <ul className="results">
                  {matches.map((item) => (
                    <li key={item.route.routeId} className={item.route.routeId === routeId ? "open" : ""}>
                      <button onClick={() => chooseVariant(item, item.variants[0].id)}>
                        <span className="badge" style={{ background: item.route.color }}>{item.route.shortName}</span>
                        <span className="grow">{item.route.longName || item.variants[0].headsign}</span>
                        <small>{item.variants.length} var.</small>
                      </button>
                      {item.route.routeId === routeId && <div className="variants">
                        {item.variants.map((v) => (
                          <label key={v.id}>
                            <input type="radio" name="variant" checked={v.id === variantId} onChange={() => chooseVariant(item, v.id)} />
                            <span>{v.label}<small>{v.stops.length} paraderos · {v.tripCount} viajes{v.shape.length ? "" : " · sin trazado"}</small></span>
                          </label>
                        ))}
                        <button className="primary" disabled={!preview} onClick={addRoute}>{preview ? "Añadir al proyecto" : "Ya está en el proyecto"}</button>
                      </div>}
                    </li>
                  ))}
                  {!matches.length && <li className="empty">Ninguna ruta coincide con “{query}”.</li>}
                </ul>
              </>
            )}
            <div className="feed-line">
              {feed && <span>Feed {feed.feedDate}{feed.validTo ? ` · vigente hasta ${feed.validTo}` : ""}</span>}
              {feed && <button className="link" disabled={!!busy} onClick={() => void downloadOfficial()}>Actualizar</button>}
              <label className="link">Cargar ZIP oficial desde mi equipo
                <input type="file" accept=".zip,application/zip" hidden disabled={!!busy} onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void guard("Leyendo archivo", async () => importZip(await file.arrayBuffer()));
                }} />
              </label>
            </div>
            {project.routes.length > 0 && <section>
              <h2>Rutas del proyecto</h2>
              <ul className="items">
                {project.routes.map((r) => (
                  <li key={r.id} className={r.id === focusId ? "selected" : ""}>
                    <input type="checkbox" aria-label={`Incluir ruta ${r.code}`} checked={r.visible} onChange={(e) => setProject((p) => ({ ...p, routes: p.routes.map((x) => (x.id === r.id ? { ...x, visible: e.target.checked } : x)) }))} />
                    <button className="grow" onClick={() => { setFocusId(r.id); setRouteId(""); setVariantId(""); map.current?.fit(r.shape); }}>
                      <span className="badge" style={{ background: r.color }}>{r.code}</span><span>{r.headsign}</span>
                    </button>
                    <button className="remove" aria-label={`Quitar ruta ${r.code}`} onClick={() => setProject((p) => ({ ...p, routes: p.routes.filter((x) => x.id !== r.id) }))}>×</button>
                  </li>
                ))}
              </ul>
              <button className="primary" onClick={startDrawing}>Marcar la zona a calcar</button>
            </section>}
            {!project.routes.length && <button className="secondary" onClick={startDrawing}>Dibujar una zona sin ruta</button>}
          </>}

          {step === "zona" && <>
            <section className="card">
              <h2>{drawing ? `Dibujando · ${draft.length} puntos` : "Selecciona el territorio"}</h2>
              <p>{drawing ? "Haz clic para añadir puntos alrededor del tramo. Cierra tocando el primer punto o con Enter. Retroceso deshace y Esc cancela." : "Traza un polígono sobre el tramo que quieres construir. Puedes usar varios sectores a la vez."}</p>
              {drawing
                ? <div className="row"><button className="primary" disabled={draft.length < 3} onClick={finishDrawing}>Cerrar polígono</button><button className="secondary" disabled={!draft.length} onClick={() => setDraft(draft.slice(0, -1))}>Deshacer</button><button className="secondary" onClick={cancelDrawing}>Cancelar</button></div>
                : <button className="primary" onClick={startDrawing}>Dibujar polígono</button>}
            </section>
            {project.sectors.length > 0 && <ul className="items">
              {project.sectors.map((s) => (
                <li key={s.id}>
                  <input type="checkbox" aria-label={`Usar ${s.name}`} checked={s.active} onChange={(e) => patchSector(s.id, { active: e.target.checked })} />
                  <input className="name" value={s.name} aria-label="Nombre del sector" onFocus={() => map.current?.fit(s.coordinates)} onChange={(e) => patchSector(s.id, { name: e.target.value })} />
                  <button className={editingId === s.id ? "mini on" : "mini"} onClick={() => { cancelDrawing(); setEditingId(editingId === s.id ? null : s.id); map.current?.fit(s.coordinates); }}>{editingId === s.id ? "Listo" : "Editar"}</button>
                  <button className="remove" aria-label={`Eliminar ${s.name}`} onClick={() => { setEditingId(null); setProject((p) => ({ ...p, sectors: p.sectors.filter((x) => x.id !== s.id) })); }}>×</button>
                </li>
              ))}
            </ul>}
            {editingId && <p className="hint">Arrastra los puntos. Los puntos azules claros crean un vértice; clic derecho lo borra.</p>}
            {planned.error && <p className="warn">{planned.error}</p>}
          </>}

          {step === "ajustes" && <>
            <section>
              <h2>Escala</h2>
              <div className="options">
                {SCALES.map((s) => (
                  <label key={s.value} className={settings.metersPerStud === s.value ? "picked" : ""}>
                    <input type="radio" name="scale" checked={settings.metersPerStud === s.value} onChange={() => setting("metersPerStud", s.value)} />
                    <span><strong>{s.label}</strong><small>{s.hint}</small></span>
                  </label>
                ))}
              </div>
              <p className="hint">Usa una sola escala por lugar de Roblox. Con esta, cada punto de terreno cubre {fmt.format(voxelMeters(settings.metersPerStud))} m y cada celda {fmt.format(side)} m de lado.</p>
            </section>
            <section>
              <h2>Contenido</h2>
              <label className="check"><input type="checkbox" checked={settings.buildings} onChange={(e) => setting("buildings", e.target.checked)} /><span>Edificios<small>Altura de OSM; si falta, se estima y queda marcada</small></span></label>
              <label className="check"><input type="checkbox" checked={settings.laneMarkings} onChange={(e) => setting("laneMarkings", e.target.checked)} /><span>Líneas de carril<small>Solo en vías cuyo número de carriles está en OSM</small></span></label>
              <label className="check"><input type="checkbox" checked={settings.estimateSidewalks} onChange={(e) => setting("estimateSidewalks", e.target.checked)} /><span>Andenes estimados<small>Para calles urbanas sin dato de andén</small></span></label>
              <label className="field"><span>Paisaje alrededor<small>Celdas de solo relieve, sin ciudad</small></span>
                <select value={settings.contextRing} onChange={(e) => setting("contextRing", Number(e.target.value))}>
                  {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? "Sin anillo" : `${n} celda${n > 1 ? "s" : ""}`}</option>)}
                </select>
              </label>
            </section>
          </>}

          {step === "exportar" && <>
            <label className="check"><input type="checkbox" checked={settings.onlyMissing} onChange={(e) => setting("onlyMissing", e.target.checked)} /><span>Generar solo lo que falta<small>Las celdas ya exportadas no se repiten; las rutas nuevas sí se trazan sobre ellas</small></span></label>
            {built.size > 0 && <button className="link" onClick={forget}>Olvidar las {built.size} celdas exportadas</button>}
            {planned.error && <p className="warn">{planned.error}</p>}
            {tooBig && <p className="warn">Máximo {MAX_CELLS} celdas por archivo. Reduce la zona, el anillo o usa otra escala.</p>}
            <button className="primary big" disabled={!plan || tooBig || !!busy || drawing} onClick={() => void generate()}>Generar y descargar</button>
            {!plan && <p className="hint">Primero dibuja o activa un sector en el paso Zona.</p>}
            {result && <section className="card success">
              <h2>Archivo generado</h2>
              {result.stats.cells + result.stats.contextCells === 0 && <p><b>No hay terreno nuevo.</b> El archivo solo añade rutas y paraderos sobre lo ya construido.</p>}
              <p>{result.stats.cells} celdas de ciudad, {result.stats.contextCells} de paisaje, {result.stats.buildings} edificios, {result.stats.routes} rutas y {result.stats.stops} paraderos.</p>
              {result.stats.skippedTunnels > 0 && <p>Se omitieron {result.stats.skippedTunnels} tramos en túnel.</p>}
              {result.stats.bridgeSegments > 0 && <p>La altura de los puentes es estimada: los datos no la incluyen.</p>}
              <button className="secondary" onClick={() => download(result.json)}>Descargar otra vez</button>
              <p>En Roblox Studio: abre el plugin Trasto y pulsa <b>Elegir archivo</b>.</p>
            </section>}
          </>}
        </div>

        <footer className="summary">
          <div><strong>{plan ? fmt.format(area) : "—"}</strong><span>km² de ciudad</span></div>
          <div><strong>{plan ? plan.cells.length : "—"}</strong><span>celdas</span></div>
          <div><strong>{plan ? newCells : "—"}</strong><span>nuevas</span></div>
          <div><strong>{plan ? `${fmt.format(emitted * 0.012)}+` : "—"}</strong><span>MB aprox.</span></div>
        </footer>
        {(busy || notice) && <div className={`status ${notice?.error ? "error" : ""}`} role="status">
          <span>{busy ? busy.text : notice?.text}</span>
          {!busy && <button aria-label="Cerrar aviso" onClick={() => setNotice(null)}>×</button>}
          {busy && <i style={busy.ratio === null ? undefined : { width: `${busy.ratio * 100}%`, animation: "none" }} />}
        </div>}
      </aside>

      {plan && <div className="legend"><span><i className="new" />Por generar</span><span><i className="built" />Ya exportada</span>{plan.context.length > 0 && <span><i className="context" />Paisaje</span>}</div>}
      {focus && profile?.id === focus.id && !drawing && <Profile data={profile.data} color={focus.color} onHover={(f) => map.current?.marker(f === null ? null : pointAlong(focus.shape, f))} />}
    </div>
  );
}
