import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachRow, parseGtfsFiles, searchRoutes } from "../src/lib/gtfs.ts";

const enc = (text: string) => new TextEncoder().encode(text);

test("CSV por bloques: comillas, saltos internos, CRLF y UTF-8 partido", () => {
  const out: string[] = [];
  forEachRow(enc('﻿a,b\r\n"Bogotá, D.C.","línea 1\nlínea 2"\r\n"con ""comillas""",ñ'), (get) => out.push(`${get("a")}|${get("b")}`), 3);
  assert.deepEqual(out, ["Bogotá, D.C.|línea 1\nlínea 2", 'con "comillas"|ñ']);
});

// Feed SINTÉTICO solo para pruebas.
const files = {
  "routes.txt": enc("route_id,route_short_name,route_long_name,route_color\nR1,688,Ruta de prueba Centro,E0352F\n"),
  "trips.txt": enc("route_id,trip_id,direction_id,trip_headsign,shape_id\nR1,t1,0,Norte,s1\nR1,t2,0,Norte,s1\n"),
  "stops.txt": enc("stop_id,stop_name,stop_lat,stop_lon\nA,Estación A,4.60,-74.08\nB,B,4.61,-74.08\n"),
  "stop_times.txt": enc("trip_id,stop_id,stop_sequence\nt1,A,1\nt2,B,2\nt2,A,1\n"),
  "shapes.txt": enc("shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\ns1,4.61,-74.08,2\ns1,4.60,-74.08,1\n"),
};

test("agrupa viajes en variantes y usa el viaje más completo", () => {
  const feed = parseGtfsFiles(files);
  const variant = feed.routes[0].variants[0];
  assert.equal(feed.routes[0].variants.length, 1);
  assert.equal(variant.tripId, "t2");
  assert.deepEqual(variant.stops.map((s) => s.stopId), ["A", "B"]);
  assert.deepEqual(variant.shape[0], [-74.08, 4.6]);
});

test("el buscador ignora tildes y prioriza el código", () => {
  const { routes } = parseGtfsFiles(files);
  assert.equal(searchRoutes(routes, "688").length, 1);
  assert.equal(searchRoutes(routes, "céntro").length, 1);
  assert.equal(searchRoutes(routes, "zzz").length, 0);
});

test("rechaza un ZIP incompleto", () => assert.throws(() => parseGtfsFiles({ "routes.txt": enc("a\n") }), /falta/));
