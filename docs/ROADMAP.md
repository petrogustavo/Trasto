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
- [ ] Consultar elementos OSM dentro de un polígono.

## MVP 0.3 — Motor geográfico
- [ ] Convertir coordenadas a un sistema métrico local.
- [ ] Configurar escala metros/studs por proyecto.
- [ ] Recortar y simplificar geometrías.
- [ ] Crear un formato de paquete versionado.

## MVP 0.4 — Plugin Roblox
- [ ] Crear plugin Luau con ventana acoplable.
- [ ] Vincular plugin y proyecto.
- [ ] Descargar paquetes por lotes.
- [ ] Construir calles, andenes, zonas verdes y edificios.
- [ ] Guardar IDs estables para evitar duplicados.

## MVP 0.5 — Transporte y sincronización
- [x] Importar paquetes GTFS ZIP desde el navegador.
- [x] Buscar rutas por código o nombre y elegir variante/sentido.
- [x] Dibujar geometría desde shapes.txt sin inventar trazados ausentes.
- [x] Mostrar paraderos de stop_times.txt con marcadores y etiquetas al acercar el zoom.
- [x] Agrupar rutas y paraderos en carpetas SITP dentro del explorador.
- [x] Guardar las rutas importadas en el almacenamiento local del navegador.
- [ ] Conectar una fuente oficial de GTFS actualizada desde Cloudflare Worker.
- [ ] Recordar rutas y polígonos en Cloudflare D1/R2 para sincronizarlos entre dispositivos.
- [ ] Comparar versiones y previsualizar actualizaciones.

## Estado de implementación actual\n\nEl visor, el dibujo básico y la importación de GTFS ZIP están implementados en `main`. Las áreas y rutas importadas se guardan únicamente en el navegador; todavía no se sincronizan con Cloudflare ni con Roblox Studio. Para el transporte, el usuario debe importar un ZIP GTFS que incluya `routes.txt`, `trips.txt`, `stops.txt` y `stop_times.txt`; `shapes.txt` es necesario para dibujar el trazado real. Si no hay geometría, Trasto muestra los paraderos y no inventa una línea. La fecha del feed se toma de `feed_info.txt` cuando existe.\n\n## Decisiones de datos
- CARTO no forma parte de la arquitectura.
- OpenStreetMap es la fuente inicial de datos y cartografía.
- Las teselas estándar de OpenStreetMap sirven para desarrollo y pruebas ligeras; antes de producción se debe elegir un proveedor de teselas compatible con el uso previsto o alojar una infraestructura propia.
- Respetar atribución y ODbL de OpenStreetMap.
- No inferir alturas reales cuando los datos no las contienen.
