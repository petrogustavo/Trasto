// Genera paquetes sintéticos con el motor real para las pruebas del plugin.
import { buildPackage } from "../../src/geo/build.ts";
import { elements, options, route, slope } from "../fixture.ts";

const base = { elements, elevation: slope, contextCells: [], now: "x" };
const a = buildPackage({ ...base, cells: [[0, 0]], routes: [route], options });
const second = { ...route, id: "R2:0", code: "T2" };
const b = buildPackage({ ...base, cells: [[0, 0], [1, 0]], routes: [route, second], options });
// La segunda importación comparte el paradero S1 y añade una ruta; incluye S2 en la celda nueva.
const scale = { ...a, grid: { ...a.grid, metersPerStud: 1 } };
process.stdout.write(JSON.stringify({ a, b, scale }));
