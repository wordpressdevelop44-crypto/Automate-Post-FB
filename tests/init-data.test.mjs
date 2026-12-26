import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureData } from "../scripts/lib/init-data.mjs";
import { startDashboard, startGraph } from "./helpers.mjs";

const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "fbauto-init-"));

test("clone baru: dashboard jalan dengan 4 akun kosong tanpa riwayat", async () => {
  const root = tmpRoot(), graph = await startGraph();
  let dash;
  try {
    dash = await startDashboard(root, graph.base);
    const read = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));
    const accounts = read("accounts.json");
    assert.deepEqual(accounts.map((a) => a.name), ["Akun 1", "Akun 2", "Akun 3", "Akun 4"]);
    assert.ok(accounts.every((a) => a.reference_url === "" && a.reference_page === ""));
    for (const f of ["reels.json", "batches.json", "sources.json"]) assert.deepEqual(read(f), [], f);
    assert.deepEqual(read("state.json"), {});
    for (const url of ["/api/state", "/api/calendar"]) assert.equal((await dash.api("GET", url)).status, 200, url);
    assert.equal(graph.calls.length, 0, "tanpa .env tidak boleh memanggil Facebook");
  } finally {
    dash?.stop();
    await graph.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("data yang sudah ada tidak ditimpa", () => {
  const root = tmpRoot();
  try {
    fs.mkdirSync(path.join(root, "data"));
    const file = path.join(root, "data", "accounts.json");
    fs.writeFileSync(file, '[{"id":"a1","name":"Milik saya"}]');
    ensureData(root);
    assert.equal(fs.readFileSync(file, "utf8"), '[{"id":"a1","name":"Milik saya"}]');
    assert.ok(fs.existsSync(path.join(root, "data", "state.json")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
