// Antrean render harus tahan restart: status disimpan di data/runtime.json dan dipulihkan saat server hidup lagi.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeSandbox, startGraph, startDashboard } from "./helpers.mjs";

test("antrean aktif dipulihkan setelah restart; berhenti sendiri bila kosong dan tercatat di log", async () => {
  const sb = makeSandbox(), g = await startGraph();
  // item siap render untuk a1 (agar antrean tidak langsung kosong) -> tetapi file video mentah tidak ada, jadi akan berhenti dengan galat
  fs.writeFileSync(path.join(sb.root, "data/runtime.json"), JSON.stringify({ queueOn: true }));
  const d = await startDashboard(sb.root, g.base);
  try {
    const c = await d.api("GET", "/api/calendar");
    assert.equal(c.body.queue.on, true, "status antrean dipulihkan dari runtime.json");
    // tanpa item siap, tick berikutnya (4 dtk) menghentikan antrean dan menyimpan perubahannya
    await new Promise((r) => setTimeout(r, 5500));
    assert.equal((await d.api("GET", "/api/calendar")).body.queue.on, false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(sb.root, "data/runtime.json"), "utf8")).queueOn, false);
    const ev = (await d.api("GET", "/api/events?limit=10")).body.events;
    assert.ok(ev.some((e) => e.type === "queue_stop"));
  } finally { d.stop(); await g.stop(); sb.clean(); }
});

test("antrean mati tidak menyala sendiri saat server start tanpa runtime.json", async () => {
  const sb = makeSandbox(), g = await startGraph();
  const d = await startDashboard(sb.root, g.base);
  try { assert.equal((await d.api("GET", "/api/calendar")).body.queue.on, false); }
  finally { d.stop(); await g.stop(); sb.clean(); }
});

import { pickMusic } from "../dashboard/services/music.mjs";
test("pickMusic: tidak mengulang lagu terakhir, titik mulai di dalam lagu", () => {
  const cat = [{ file: "a", duration: 100 }, { file: "b", duration: 20 }];
  for (let i = 0; i < 50; i++) { const m = pickMusic(cat, "a"); assert.equal(m.file, "b"); assert.equal(m.startSec, 0); }
  const m = pickMusic(cat, "b", () => 0.999); assert.equal(m.file, "a"); assert.ok(m.startSec <= 70);
  assert.equal(pickMusic([{ file: "x", duration: 50 }], "x").file, "x");
  assert.equal(pickMusic([], null), null);
});
