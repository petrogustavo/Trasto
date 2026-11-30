# Trasto — Hoja de ruta

## MVP 0.1 — Visor cartográfico
- [x] Crear aplicación React + TypeScript + Vite.
- [x] Integrar MapLibre GL JS.
- [x] Centrar el mapa inicialmente en Bogotá.
- [x] Utilizar teselas raster de OpenStreetMap con atribución visible.
- [ ] Verificar instalación y compilación local.
- [ ] Añadir búsqueda geográfica real.
- [ ] Definir proveedor de teselas adecuado para producción según sus condiciones de uso.

## MVP 0.2 — Digitalización
- [x] Dibujar polígonos sobre el mapa mediante clics y doble clic.
- [x] Deshacer el último vértice y cancelar el dibujo.
- [x] Guardar polígonos en el almacenamiento local del navegador.
- [x] Listar, enfocar y eliminar polígonos guardados.
- [ ] Editar vértices de polígonos ya guardados.
- [ ] Validar geometrías (autointersecciones, anillos y área).
- [ ] Guardar polígonos y proyectos en Cloudflare D1.
- [x] Consultar elementos OSM dentro de un polígono.

## MVP 0.3 — Motor geográfico
- [ ] Convertir coordenadas a un sistema métrico local.
- [ ] Configurar escala metros/studs por proyecto.
- [ ] Recortar y simplificar geometrías.
- [ ] Crear un formato de paquete versionado.

## MVP 0.4 — Plugin Roblox
- [x] Crear plugin Luau inicial con ventana acoplable y pegado de paquete JSON.
- [x] Exportar un paquete JSON versionado desde la web y consumirlo desde el plugin mediante pegado.\n- [ ] Sincronizar proyectos directamente por API entre web y plugin.
- [ ] Descargar paquetes por lotes.
- [x] Construcción inicial de calles, andenes, zonas verdes y perímetros de edificios desde geometrías OSM.
- [x] Guardar IDs estables por elemento y reemplazar la carpeta existente al reimportar.

## MVP 0.5 — Transporte público: GTFS estático
- [x] Importar paquetes GTFS ZIP desde el navegador.
- [x] Buscar rutas por código o nombre y elegir variante/sentido.
- [x] Dibujar geometría desde `shapes.txt` sin inventar trazados ausentes.
- [x] Mostrar paraderos de `stops.txt` asociados a los viajes.
- [x] Relacionar rutas, viajes, variantes y paraderos mediante los archivos GTFS.
- [x] Agrupar rutas y paraderos en carpetas dentro del explorador.
- [x] Guardar las rutas importadas en el almacenamiento local del navegador.
- [ ] Detectar y descargar automáticamente el ZIP estático desde el portal oficial de TransMilenio.
- [ ] Validar los archivos obligatorios y la fecha de publicación antes de importar.
- [ ] Mostrar la fecha de vigencia del feed a partir de `feed_info.txt` o los calendarios.
- [ ] Recordar rutas y polígonos en Cloudflare D1/R2 para sincronizarlos entre dispositivos.
- [ ] Comparar versiones del GTFS y previsualizar cambios entre publicaciones.

## Alcance de transporte definido
Trasto utilizará exclusivamente **GTFS estático**. No se implementarán GTFS-Realtime, posiciones de vehículos, alertas operativas ni actualizaciones en vivo.

Archivos GTFS estáticos que se utilizarán cuando estén presentes:
- `agency.txt`: operador o agencia.
- `routes.txt`: rutas y sus identificadores.
- `trips.txt`: viajes y variantes.
- `stops.txt`: paraderos y estaciones.
- `stop_times.txt`: secuencia de paraderos por viaje.
- `shapes.txt`: geometría real de los recorridos.
- `calendar.txt` y `calendar_dates.txt`: días de operación.
- `feed_info.txt`: información y vigencia de la publicación.

Para dibujar una línea se requiere geometría válida en `shapes.txt`. Si el feed no la incluye, Trasto mostrará los paraderos disponibles y no inventará el recorrido.

## Estado de implementación actual
El visor, el dibujo de polígonos, la consulta OSM por zona, la importación del GTFS estático oficial (cuando el portal publique un ZIP) y la exportación Roblox están implementados en `main`. Los datos de polígonos, rutas y entorno urbano se guardan localmente en el navegador; no existe todavía sincronización cloud.

El endpoint `/api/gtfs` consulta el estado del portal oficial `https://gtfs.transmilenio.gov.co/`. Actualmente sirve como comprobación de disponibilidad: todavía no identifica ni descarga un archivo ZIP estático. No se habilita carga manual ni se sustituye la fuente oficial por terceros.

## Decisiones de datos
- CARTO no forma parte de la arquitectura.
- OpenStreetMap es la fuente inicial de datos y cartografía.
- Las teselas estándar de OpenStreetMap sirven para desarrollo y pruebas ligeras; antes de producción se debe elegir un proveedor de teselas compatible con el uso previsto o alojar una infraestructura propia.
- Respetar atribución y ODbL de OpenStreetMap.
- Respetar la licencia y atribución del conjunto GTFS publicado por TransMilenio.
- No inferir alturas reales cuando los datos no las contienen.
- No sustituir la fuente oficial por feeds de terceros ni presentar datos de terceros como oficiales.

## Fuente oficial GTFS
Portal: https://gtfs.transmilenio.gov.co/

**Estado observado el 29-11-2026:** el portal mostraba 0 archivos, 0 B y un aviso de mantenimiento. Por tanto, la descarga automática del GTFS estático queda pendiente hasta que el portal publique un ZIP descargable y se pueda validar su enlace y contenido.

La prioridad técnica siguiente es localizar el enlace o mecanismo oficial de descarga del ZIP estático, verificar su estructura y conectar ese archivo al importador existente. No se añadirá ninguna integración de tiempo real.


## Integración web → Roblox (primera versión)
- La web exporta `trasto-bogota.roblox.json` con polígonos, recorridos GTFS visibles y paraderos.
- El paquete usa coordenadas WGS84, origen local en Bogotá y escala inicial de 1 metro = 1 stud.
- El plugin `roblox/Trasto/Trasto.plugin.lua` ofrece una ventana acoplable, valida el formato/versionado y crea una carpeta `Workspace/Trasto_Import`.
- Las rutas y vías se construyen como segmentos, los paraderos como puntos y los edificios como perímetros verticales. Las huellas complejas, los interiores sólidos y las superficies trianguladas siguen pendientes.
- Los IDs estables permiten sustituir la carpeta del elemento al volver a importar, evitando duplicados.
- El intercambio inicial es por exportación JSON y pegado en el plugin; la sincronización directa web↔plugin y el guardado en la nube siguen pendientes.


## Entrega 0.6 — Constructor urbano inicial
- [x] Consultar vías, caminos, edificios, parques/zonas verdes y agua de OSM por polígono mediante Overpass API.
- [x] Limitar tamaño de consultas y validar coordenadas para evitar consultas masivas.
- [x] Conservar etiquetas OSM, IDs, alturas medidas y metadatos de estimación.
- [x] Mostrar edificios extruidos, vías, andenes, zonas verdes y agua en el mapa.
- [x] Guardar datos urbanos en el navegador y exportarlos en el paquete Roblox.
- [x] Plugin organiza categorías y crea segmentos de calles, andenes, rutas, paraderos y perímetros 3D de edificios.
- [ ] Mallas sólidas trianguladas para edificios y polígonos, multipolígonos/relaciones OSM y recorte geométrico preciso.
- [ ] Persistencia D1/R2 y sincronización directa web↔plugin.
- [ ] Prueba de ejecución dentro de Roblox Studio y medición de rendimiento en zonas extensas.
