# Trasto

**Constructor geográfico de una Bogotá digital en Roblox.** Eliges una ruta del GTFS de TransMilenio, marcas a mano el territorio y Trasto lo construye en Roblox Studio sobre el relieve real.

## Flujo

1. **Ruta:** carga el GTFS estático oficial, busca por código, nombre o destino y elige la variante. Verás el recorrido, los paraderos y su perfil de elevación.
2. **Zona:** dibuja uno o varios polígonos. La zona se ajusta a una rejilla global de celdas.
3. **Ajustes:** escala (0,28 m por stud por defecto), edificios, carriles, andenes y anillo de paisaje.
4. **Exportar:** descarga el paquete `.json`.
5. **Roblox Studio:** plugin Trasto → *Elegir archivo* → *Construir*.

Una segunda ruta o zona **solo genera las celdas que faltan**. Su hilo y sus paraderos sí se añaden sobre lo ya construido.

## Qué se construye

| Elemento | Cómo |
|---|---|
| Relieve | Terrain de Roblox con ocupación fraccionaria, una sola superficie continua |
| Calzadas, andenes, ciclorrutas | Material del propio Terrain. La rasante se suaviza a lo largo del eje y la sección es plana. Sin cuñas |
| Pasto, bosque, agua | `Grass`, `LeafyGrass`, `Water` según OSM (incluye multipolígonos) |
| Edificios | Muros verticales desde la cota más baja bajo la huella; cubierta en losas alineadas con las fachadas |
| Carriles | Piezas delgadas que siguen la pendiente, solo si OSM declara `lanes` |
| Rutas | Hilo de neón soldado con `WeldConstraint`, un tramo por celda |
| Paraderos | Poste, señal y nombre; únicos por `stop_id` |

```
Workspace/Trasto
├── Sectores/Celda_x_z/{Edificios, Marcas_viales, Puentes_altura_estimada}
└── Transporte
    ├── Rutas/<código - destino>/Tramo_<celda>
    └── Paraderos/<nombre [id]>
```

## Fuentes

- Cartografía: OpenStreetMap vía Overpass (ODbL).
- Elevación: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen/Tilezen) en AWS, codificación Terrarium.
- Transporte: solo GTFS **estático** de TransMilenio (<https://gtfs.transmilenio.gov.co/>). Si el portal no publica el ZIP, puedes cargar desde tu equipo el ZIP oficial que ya tengas. No hay datos en tiempo real.

## Límites conocidos

Lee [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#límites). Lo principal: el relieve global es de baja resolución (~30 m en origen), las alturas de puentes son estimadas, los túneles se omiten y el resultado todavía debe revisarse visualmente en Roblox Studio.

## Desarrollo

Node.js 22 o superior.

```bash
npm install
npm run dev          # interfaz (sin /api)
npm run build
npx wrangler dev     # interfaz compilada + API del Worker
npm test             # motor geográfico, GTFS y Worker
npm run test:plugin  # plugin con API de Roblox simulada (requiere liblua5.4)
```

El despliegue usa `wrangler.jsonc`: Worker `trasto`, estáticos en `dist/` y API en `worker/`.

## Atribución

© OpenStreetMap contributors (ODbL). Elevación: Terrain Tiles (Mapzen/Tilezen; fuentes y atribuciones en <https://github.com/tilezen/joerd/blob/master/docs/attribution.md>). GTFS: TRANSMILENIO S.A.
