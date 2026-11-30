import { test } from "node:test";
import assert from "node:assert/strict";
import { CELL_STUDS, project, unproject } from "../src/geo/grid.ts";
import { cellsForPolygon, dominantAngle, pointInRings, roofSlabs } from "../src/geo/geometry.ts";
import { base64Decode, base64Encode } from "../src/geo/encode.ts";
import { assembleRings, parseOsm } from "../src/geo/osm.ts";
import { MAT, createSurface } from "../src/geo/surface.ts";
import { buildPackage } from "../src/geo/build.ts";
import { bilinearSampler, decodeTerrarium, lonLatToPixel, tileId, TILE_SIZE } from "../src/geo/dem.ts";
import type { PackedCell, XZ } from "../src/geo/types.ts";
import { MPS, elements, options, route, slope } from "./fixture.ts";

const heightsOf = (cell: PackedCell) => {
  const bytes = base64Decode(cell.heights);
  return Array.from({ length: 4096 }, (_, i) => cell.minY + (bytes[2 * i] + 256 * bytes[2 * i + 1]) * 0.1);
};
const build = (cells: [number, number][]) => buildPackage({ elements, elevation: slope, cells, contextCells: [], routes: [route], options, now: "x" });

test("la proyección es reversible", () => {
  const [lon, lat] = unproject(project([-74.05, 4.65], MPS), MPS);
  assert.ok(Math.abs(lon + 74.05) < 1e-9 && Math.abs(lat - 4.65) < 1e-9);
});

test("Terrarium y muestreo continuo entre teselas", () => {
  assert.equal(decodeTerrarium(128, 0, 0), 0);
  assert.equal(decodeTerrarium(138, 40, 128), 2600.5);
  const [px, py] = lonLatToPixel(-74.07, 4.6);
  const tx = Math.floor(px / TILE_SIZE), ty = Math.floor(py / TILE_SIZE);
  const tiles = new Map<string, Float32Array>();
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    // rampa en coordenadas de píxel: el resultado debe ser exacto incluso en los bordes
    tiles.set(tileId(tx + dx, ty + dy), Float32Array.from({ length: 65536 }, (_, i) => (tx + dx) * 256 + (i % 256) + 0.5));
  }
  assert.ok(Math.abs(bilinearSampler(tiles)(-74.07, 4.6) - px) < 0.05);
});

test("las celdas cubren el polígono y un área cóncava no incluye lo que no toca", () => {
  const l: XZ[] = [[10, 10], [700, 10], [700, 200], [200, 200], [200, 700], [10, 700]];
  const cells = cellsForPolygon(l).map(String);
  assert.ok(cells.includes("0,0") && cells.includes("2,0") && cells.includes("0,2"));
  assert.ok(!cells.includes("2,2"));
});

test("base64 compatible con el estándar", () => {
  for (let n = 0; n < 8; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97) % 256);
    assert.equal(base64Encode(bytes), Buffer.from(bytes).toString("base64"));
    assert.deepEqual(base64Decode(base64Encode(bytes)), bytes);
  }
});

test("relaciones multipolígono: une tramos invertidos", () => {
  const rings = assembleRings([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[1, 1], [0, 0]]]);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 4);
});

test("cubierta sin cuñas: exacta en una huella en L girada", () => {
  const turn = (x: number, z: number): XZ => [x * Math.cos(0.4) - z * Math.sin(0.4), x * Math.sin(0.4) + z * Math.cos(0.4)];
  const ring = [turn(0, 0), turn(50, 0), turn(50, 20), turn(30, 20), turn(30, 50), turn(0, 50)];
  const angle = dominantAngle(ring);
  const slabs = roofSlabs([ring], angle, 3);
  const area = slabs.reduce((s, [, , u, v]) => s + u * v, 0);
  assert.ok(Math.abs(area - 1900) < 1, `área ${area}`);
  assert.ok(slabs.length <= 3);
  for (const [x, z] of slabs) assert.ok(pointInRings(x, z, [ring]));
});

test("la calle sigue la pendiente y su sección transversal es plana", () => {
  const city = parseOsm(elements.slice(0, 1), MPS);
  const surface = createSurface(city, slope, MPS);
  const a = surface.sampleGround(300, 128), b = surface.sampleGround(400, 128);
  assert.equal(a.material, MAT.asphalt);
  assert.ok(Math.abs((b.y - a.y) / 100 - 0.1) < 0.005, "pendiente longitudinal 10 %");
  assert.ok(Math.abs(surface.heightAt(300, 118) - surface.heightAt(300, 138)) < 0.05, "sin peralte inventado");
  const walk = surface.sampleGround(300, 128 + city.roads[0].carriage / 2 + 2);
  assert.equal(walk.material, MAT.pavement);
  assert.ok(walk.y > a.y, "bordillo");
  assert.equal(surface.sampleGround(300, 220).material, null);
});

test("sidewalk=no no genera andén", () => {
  const city = parseOsm([{ ...elements[1], tags: { highway: "residential", sidewalk: "no" } }], MPS);
  assert.equal(city.roads[0].leftWalk + city.roads[0].rightWalk, 0);
});

test("dos importaciones solapadas producen celdas idénticas", () => {
  const first = build([[0, 0]]);
  const second = build([[0, 0], [1, 0]]);
  assert.equal(first.cells[0].hash, second.cells.find((c) => c.key === "0_0")!.hash);
});

test("las celdas vecinas empalman sin escalones", () => {
  const pkg = build([[0, 0], [1, 0]]);
  const a = heightsOf(pkg.cells[0]), b = heightsOf(pkg.cells[1]);
  for (let k = 0; k < 64; k++) assert.ok(Math.abs(b[k * 64] - a[k * 64 + 63]) < 1.2, `fila ${k}`);
});

test("edificio, hilo, paraderos y marcas quedan asentados y asignados", () => {
  const pkg = build([[0, 0]]);
  const building = pkg.cells[0].buildings[0];
  assert.equal(pkg.cells[0].buildings.length, 1);
  assert.ok(building.base < building.top && building.heightEstimated);
  assert.equal(pkg.stats.skippedTunnels, 1);
  assert.equal(pkg.stops.length, 1);
  assert.ok(pkg.cells[0].markings.length > 0);
  for (const chunk of pkg.routes[0].chunks) {
    assert.equal(chunk.cell, "0_0");
    for (let i = 0; i < chunk.points.length; i += 3) assert.ok(chunk.points[i] >= -4 && chunk.points[i] <= CELL_STUDS + 4);
  }
});

test("celdas ya construidas: no se repiten, pero la ruta nueva conserva hilo y paraderos", () => {
  const all = build([[0, 0], [1, 0]]);
  const delta = buildPackage({ elements, elevation: slope, cells: [[0, 0], [1, 0]], contextCells: [], routes: [route], builtCells: new Set(["0_0"]), options, now: "x" });
  assert.deepEqual(delta.cells.map((c) => c.key), ["1_0"]);
  assert.deepEqual(delta.routes[0].chunks, all.routes[0].chunks);
  assert.deepEqual(delta.stops, all.stops);
});
