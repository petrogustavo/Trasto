# Trasto

**Trasto** es una herramienta para digitalizar sectores de ciudades reales y convertirlos en escenarios 3D dentro de Roblox Studio.

El primer objetivo es Bogotá, Colombia.

## Objetivo del producto

1. Explorar Bogotá en un visor geográfico.
2. Consultar calles, edificios, zonas verdes y transporte desde fuentes abiertas.
3. Dibujar y guardar polígonos geográficos.
4. Preparar geometrías con una escala coherente en metros y studs.
5. Enviar paquetes al plugin de Roblox Studio.
6. Construir calles, andenes, zonas verdes, edificios y rutas como objetos organizados.
7. Recordar importaciones para evitar duplicados y permitir actualizaciones.

## Fuentes y tecnologías

- **OpenStreetMap:** cartografía y datos geográficos, con atribución ODbL.
- **MapLibre GL JS:** visor cartográfico.
- **Overpass API:** consultas de elementos OSM, respetando límites y políticas de uso.
- **React + TypeScript + Vite:** aplicación web.
- **Cloudflare Workers, D1 y R2:** API, metadatos y paquetes.
- **Roblox Studio + Luau:** plugin y construcción 3D.

No se utiliza CARTO.

## Principios

- La geometría importada procede de datos vectoriales, no de capturas del mapa.
- La escala inicial propuesta es 1 metro real = 1 stud, configurable por proyecto.
- Cada elemento conserva su identificador y procedencia.
- Las importaciones son incrementales y no duplican elementos.
- Los datos faltantes se identifican; no se inventan como datos reales.
- Las alturas estimadas se distinguen de las alturas verificadas.
- Se respetan las licencias y atribuciones de cada fuente.

## Estado

**Prototipo funcional en desarrollo.** La web permite explorar Bogotá, dibujar polígonos, importar rutas GTFS disponibles y exportar un paquete JSON. El plugin inicial de Roblox Studio convierte esos elementos en geometría básica dentro de Workspace.

## Desarrollo local

Requisitos: Node.js 20 o superior y npm.

```bash
npm install
npm run dev
```

## Estructura prevista

- `src/map`: visor y capas cartográficas.
- `src/editor`: herramientas de dibujo y edición.
- `src/projects`: proyectos y polígonos.
- `src/services`: clientes de API y fuentes de datos.
- `workers/api`: backend Cloudflare.
- `roblox/Trasto`: plugin Luau.
- `docs`: arquitectura, datos y decisiones técnicas.

## Plugin de Roblox Studio\n\nEl código del plugin está en `roblox/Trasto/Trasto.plugin.lua`. Consulta `roblox/Trasto/README.md` para instalarlo. El plugin consume paquetes JSON exportados desde la web y organiza rutas, paraderos y elementos urbanos por categorías. Construye calles/andenes como segmentos y edificios como perímetros verticales con altura informada o estimada.\n\n## Atribución

© OpenStreetMap contributors. Los datos de OpenStreetMap se distribuyen bajo la Open Database License (ODbL). Consulta https://www.openstreetmap.org/copyright.


## Constructor urbano y plugin Roblox

Dibuja una zona y pulsa **OSM** para consultar edificios, calles, andenes/caminos, zonas verdes y agua mediante Overpass API. La descarga está limitada a polígonos de hasta 4 km² por consulta. Las geometrías y etiquetas se guardan localmente y se incluyen al exportar el paquete `trasto-roblox`.

El plugin organiza los elementos en `Workspace/Trasto_Import` por categorías y conserva IDs OSM/GTFS. Los edificios se representan con sus perímetros y altura cuando OSM la informa; si falta, se usa una altura visual estimada y queda marcada como tal. Vías y recorridos se construyen como segmentos. La versión actual no genera todavía mallas trianguladas sólidas para huellas cóncavas, interiores de edificios ni sincronización web-en-vivo.
