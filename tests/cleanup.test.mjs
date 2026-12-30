import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createBatchService } from "../dashboard/services/batches.mjs";
import { makeSandbox, REPO } from "./helpers.mjs";

test("yang sudah terkirim dan video mentah yang habis dihapus, sisanya tetap", (t) => {
  const box = makeSandbox();
  t.after(box.clean);
  const at = (p) => path.join(box.root, p);
  const touch = (p) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), "x"); };
  for (const p of ["out/b1-a1.mp4", "out/b1-a4.mp4", "out/b2-a1.mp4", "assets/raw/habis.mp4", "assets/raw/sisa.mp4", "assets/raw/antre.mp4", "assets/raw/baru.mp4"]) touch(p);
  box.write("state.json", { r1: { status: "scheduled" }, r2: { status: "posted" }, r3: { status: "rendered" } });
  const item = (account_id, status, reel_id) => ({ account_id, status, reel_id });
  box.write("batches.json", [
    { id: "b1", source_id: "habis", items: [item("a1", "rendered", "r1"), item("a4", "rendered", "r3")] },
    { id: "b2", source_id: "antre", items: [item("a1", "rendered", "r2"), item("a4", "waiting_text", null)] },
  ]);
  const src = (id, duration, used) => ({ id, name: id, file: `raw/${id}.mp4`, duration, used });
  const seg = [{ start: 0, end: 15 }, { start: 15, end: 30 }];
  box.write("sources.json", [src("habis", 30, seg), src("sisa", 90, seg), src("antre", 30, seg), src("baru", 20, [])]);
  process.env.DASH_ROOT = box.root;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  createBatchService(ctx).cleanup();

  assert.ok(!fs.existsSync(at("out/b1-a1.mp4")), "terjadwal");
  assert.ok(!fs.existsSync(at("out/b2-a1.mp4")), "diposting");
  assert.ok(fs.existsSync(at("out/b1-a4.mp4")), "belum terkirim");
  assert.deepEqual(box.read("sources.json").map((s) => s.id), ["sisa", "antre", "baru"]);
  assert.ok(!fs.existsSync(at("assets/raw/habis.mp4")));
  assert.ok(fs.existsSync(at("assets/raw/antre.mp4")));
  assert.equal(box.read("batches.json")[0].items.length, 2, "catatan batch tetap ada");
});
