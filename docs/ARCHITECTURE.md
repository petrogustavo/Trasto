# Arquitectura

```
GTFS oficial ─┐
OSM (Overpass) ─┼─► Web Worker (src/geo) ─► paquete trasto-roblox v2 ─► plugin Luau
DEM Terrarium ─┘        alturas, materiales, edificios, hilo, paraderos     solo construye
        ▲
Cloudflare Worker (worker/): /api/gtfs · /api/osm · /api/dem
```

Toda la geografía se calcula en `src/geo`, en TypeScript puro y con pruebas. El plugin no interpreta coordenadas geográficas.

## Rejilla global (`grid.ts`)
- Ancla fija `-74.0817, 4.6097`; plano local con metros por grado WGS84. X = este, Z = sur.
- Datum vertical fijo: `Y = 0` equivale a 2500 m s. n. m.
- Celdas de 256 studs (64 × 64 columnas de 4 studs). A 0,28 m/stud miden 71,7 m.
- El plugin guarda en el primer import un desplazamiento horizontal (múltiplo de celda) para construir cerca del origen. Los siguientes lo reutilizan.
- Cambiar ancla, datum, celda o filtro del DEM obliga a subir `GRID_REVISION`.

## Suelo (`surface.ts`)
1. DEM Terrarium z13, bilineal continuo entre teselas, con filtro gaussiano fijo.
2. Rasante por vía: muestras cada 4 m y ventana simétrica que se reduce en los extremos, para que las vías que comparten nodo coincidan.
3. Dentro del corredor, la altura es la rasante (los cruces se ponderan). Hay 7 m de transición hacia el terreno natural.
4. Andén 0,15 m sobre la calzada.

La altura depende solo de la posición y de los datos fuente, no del polígono. Por eso las celdas vecinas de importaciones distintas empalman. Si OSM o el DEM cambian entre importaciones, puede aparecer un escalón; se corrige con *Reconstruir*.

## Incrementalidad
- La web lleva un registro por escala de las celdas exportadas.
- El plugin es la verificación definitiva: celdas por clave, rutas por `RouteId` y tramo, paraderos por `StopId`.
- Una celda de paisaje se convierte en ciudad, nunca al revés.
- Una celda interrumpida (`Complete = false`) se rehace.

## Dimensiones y estimaciones
| Dato | Prioridad |
|---|---|
| Ancho de vía | `width` → `lanes` × 3,2 m (3,5 en busway) → valor por clase |
| Andén | etiquetas `sidewalk*` → estimado por clase (desactivable); `no` y `separate` se respetan |
| Altura de edificio | `height` → `building:levels` × 3,1 m → 8 m (marcada `HeightEstimated`) |

## Límites
- **Resolución del relieve:** el origen es de unos 30 m y puede incluir techos y vegetación. No capta taludes, muros de contención ni diferencias de pocos metros. Un MDT local (por ejemplo, del IDECA, si su licencia lo permite) sería la mejora principal. El muestreador (`ElevationSampler`) se puede sustituir.
- **Bordes:** el Terrain usa vóxeles de 4 studs (~1,1 m a 0,28), así que los bordes entre asfalto, andén y pasto no son perfectamente nítidos y el bordillo de 0,15 m puede verse suavizado.
- **Puentes:** tablero interpolado entre extremos, sin cota real ni pilas. **Túneles:** se omiten.
- **Cerros lejanos:** solo existen las celdas de ciudad y el anillo de paisaje (hasta 3). Falta un horizonte lejano de baja resolución.
- **Estaciones troncales:** se marcan como paradero; no se modela la estación.
- **Edificios:** sin interiores ni cubiertas inclinadas; las fachadas diagonales escalonan el borde de la cubierta.
- **Roblox Studio:** las pruebas del plugin usan una API simulada. La apariencia del Terrain, los welds y el rendimiento deben comprobarse en Studio.
