import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createBatchService } from "../dashboard/services/batches.mjs";
import { createPrepareService } from "../dashboard/services/prepare.mjs";
import { createAuto } from "../dashboard/services/auto.mjs";
import { makeSandbox, startDashboard, REPO } from "./helpers.mjs";

function setup(t) {
  const box = makeSandbox();
  t.after(box.clean);
  process.env.DASH_ROOT = box.root;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  const prepare = createPrepareService(ctx, createBatchService(ctx));
  return { box, ctx, auto: createAuto(ctx, { prepare }) };
}

test("saklar utama menyalakan dan mematikan ketiganya", (t) => {
  const { auto } = setup(t);
  auto.start();
  let s = auto.status();
  assert.deepEqual([s.autoReview, s.autoProduce, s.autoSchedule], [true, true, true]);
  auto.stop();
  s = auto.status();
  assert.deepEqual([s.autoReview, s.autoProduce, s.autoSchedule], [false, false, false]);
});

test("render yang dihentikan tombol Berhenti diantrekan lagi saat dinyalakan", (t) => {
  const { box, auto } = setup(t);
  const batches = box.read("batches.json");
  Object.assign(batches[0].items[0], { status: "failed", stopped: true, cancelled: true, error: "dihentikan" });
  box.write("batches.json", batches);
  auto.start();
  const item = box.read("batches.json")[0].items[0];
  assert.equal(item.status, "ready");
  assert.equal(item.cancelled, undefined);
});

test("peringatan: galat sinkron dan ekstraksi terhenti", (t) => {
  const { box, ctx, auto } = setup(t);
  ctx.state.syncErrors = [{ accountId: "a1", reason: "izin kurang" }];
  box.write("inbox/xabc.job.json", { id: "xabc", kind: "extract", account_id: "a1", count: 1, created: "2026-01-01T00:00:00Z", handled: [], targets: [], problem: "CAPTCHA" });
  box.write("inbox/xabc.result.json", []);
  const text = auto.status().warnings.map((w) => w.text).join(" | ");
  assert.match(text, /izin kurang/);
  assert.match(text, /CAPTCHA/);
});

test("menyalakan lewat API wajib confirm dan Origin yang benar", async (t) => {
  const box = makeSandbox();
  const dash = await startDashboard(box.root);
  t.after(async () => { await dash.stop(); box.clean(); });
  assert.equal((await dash.api("POST", "/api/auto", { on: true })).status, 400);
  assert.equal((await dash.api("POST", "/api/auto", { on: true, confirm: true }, { origin: "https://jahat.example" })).status, 403);
  assert.equal(fs.existsSync(path.join(box.root, "data/settings.json")), false);
});
