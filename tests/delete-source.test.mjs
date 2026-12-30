import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeSandbox, startDashboard } from "./helpers.mjs";

test("hapus video mentah: wajib confirm, hasil render tetap, sisanya dan filenya hilang", async (t) => {
  const box = makeSandbox();
  const file = path.join(box.root, "assets/raw/v.mp4");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "x");
  box.write("sources.json", [{ id: "s9", name: "v", file: "raw/v.mp4", duration: 60, used: [] }]);
  box.write("batches.json", [{ id: "b9", source_id: "s9", items: [{ account_id: "a1", status: "rendered", reel_id: "r1" }, { account_id: "a4", status: "waiting_text", reel_id: null }] }]);
  const dash = await startDashboard(box.root);
  t.after(async () => { await dash.stop(); box.clean(); });

  assert.equal((await dash.api("DELETE", "/api/sources/s9", {})).status, 400);
  assert.ok(fs.existsSync(file));
  const r = await dash.api("DELETE", "/api/sources/s9", { confirm: true });
  assert.equal(r.status, 200);
  assert.ok(!fs.existsSync(file));
  assert.deepEqual(box.read("sources.json"), []);
  assert.deepEqual(box.read("batches.json")[0].items.map((i) => i.account_id), ["a1"]);
});
