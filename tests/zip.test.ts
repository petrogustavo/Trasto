import { test } from "node:test";
import assert from "node:assert/strict";
import * as fflate from "fflate";
import { parseGtfsZip } from "../src/lib/gtfs.ts";

test("abre un ZIP real con carpeta interna (requiere fflate instalado)", () => {
  const enc = fflate.strToU8;
  const zip = fflate.zipSync({ feed: {
    "routes.txt": enc("route_id,route_short_name\nR,1\n"),
    "trips.txt": enc("route_id,trip_id\nR,t\n"),
    "stops.txt": enc("stop_id,stop_name,stop_lat,stop_lon\nA,A,4.6,-74.1\n"),
    "stop_times.txt": enc("trip_id,stop_id,stop_sequence\nt,A,1\n"),
  } });
  const feed = parseGtfsZip(zip.slice().buffer as ArrayBuffer);
  assert.equal(feed.routes[0].variants[0].stops.length, 1);
});
