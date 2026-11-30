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
- [ ] Integrar datos GTFS disponibles para Bogotá.
- [ ] Visualizar rutas y paraderos.
- [ ] Recordar rutas y polígonos digitalizados.
- [ ] Comparar versiones y previsualizar actualizaciones.

## Estado de implementación actual\n\nEl visor y el dibujo básico están implementados en la rama `main`. Los polígonos se guardan únicamente en el navegador donde se dibujan; todavía no se sincronizan con Cloudflare ni con Roblox Studio. La consulta vectorial de OSM, la búsqueda y la importación 3D siguen pendientes.\n\n## Decisiones de datos
- CARTO no forma parte de la arquitectura.
- OpenStreetMap es la fuente inicial de datos y cartografía.
- Las teselas estándar de OpenStreetMap sirven para desarrollo y pruebas ligeras; antes de producción se debe elegir un proveedor de teselas compatible con el uso previsto o alojar una infraestructura propia.
- Respetar atribución y ODbL de OpenStreetMap.
- No inferir alturas reales cuando los datos no las contienen.
