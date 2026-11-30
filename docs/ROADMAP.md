# Hoja de ruta

## Hecho (v2)
- Relieve real en Terrain, rasantes viales, materiales de suelo y agua.
- Rejilla global incremental y paquete v2.
- GTFS leído por bloques en un Web Worker, buscador y perfil de elevación.
- Interfaz nueva, relieve 3D y edición de vértices.
- API en Cloudflare Workers.
- Plugin con importación de archivos, carpetas, hilo soldado y paraderos.

## Siguiente
1. Validar en Roblox Studio con un sector pequeño plano y otro en ladera; ajustar rasante, bordillos y colores.
2. Probar con el GTFS oficial real (tamaño y campos).
3. Horizonte de los Cerros Orientales en baja resolución.
4. Evaluar un modelo de terreno local de mayor resolución y su licencia.
5. Mallas (`EditableMesh` publicadas como assets) para bordes nítidos. Requiere decidir sobre la subida de assets a la cuenta.
6. Puentes con rampas, estaciones troncales y árboles de OSM.
7. Sincronización del proyecto entre dispositivos (D1/R2).

## Alcance
Solo GTFS estático oficial. Sin tiempo real. No se presentan datos de terceros como oficiales.
