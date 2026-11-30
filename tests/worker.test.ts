import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore: módulo JavaScript del Worker
import worker from "../worker/index.js";
// @ts-ignore
import { extractZipLinks } from "../worker/gtfs.js";

(globalThis as any).caches = { default: { match: async () => undefined, put: async () => {} } };
const call = (path: string) => worker.fetch(new Request(`https://trasto.test${path}`), { ASSETS: { fetch: async () => new Response("spa") } }, { waitUntil() {} });

test("la API valida entradas y el resto va a los estáticos", async () => {
  assert.equal((await call("/api/osm?bbox=0,0,1,1")).status, 400);
  assert.equal((await call("/api/dem/13/99999/1.png")).status, 400);
  assert.equal((await call("/api/nada")).status, 404);
  assert.equal(await (await call("/")).text(), "spa");
});

test("solo acepta ZIP del dominio oficial", () => {
  const html = `<a href="/files/gtfs.zip">a</a><a href="https://otro.com/gtfs.zip">b</a><a href="http://gtfs.transmilenio.gov.co/x.zip">c</a>`;
  assert.deepEqual(extractZipLinks(html), ["https://gtfs.transmilenio.gov.co/files/gtfs.zip"]);
});
