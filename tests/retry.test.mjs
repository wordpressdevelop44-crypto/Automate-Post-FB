import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createBatchService } from "../dashboard/services/batches.mjs";
import { createPrepareService } from "../dashboard/services/prepare.mjs";
import { makeSandbox, REPO } from "./helpers.mjs";

process.env.DASH_NO_LAUNCH = "1"; // jangan pernah menjalankan agy sungguhan

function setup(t, settings) {
  const box = makeSandbox();
  t.after(box.clean);
  box.write("settings.json", settings);
  process.env.DASH_ROOT = box.root;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  return { box, ctx, prepare: createPrepareService(ctx, createBatchService(ctx)) };
}

test("render yang gagal terus dilewati hanya bila render lain sudah berhasil", (t) => {
  const { box, prepare } = setup(t, { autoProduce: true });
  const old = Date.now() - 2 * 3600e3;
  const item = (extra) => ({ account_id: "a1", status: "failed", reel_id: "r1", retried: true, late: true, first_failed: old, failed_at: old, ...extra });
  const run = (others) => {
    box.write("batches.json", [{ id: "b1", source_id: "s1", items: [item(), ...others] }]);
    prepare.tick();
    return box.read("batches.json")[0].items[0].status;
  };
  assert.notEqual(run([]), "skipped");
  assert.equal(run([{ account_id: "a4", status: "rendered", reel_id: "r2", rendered_at: Date.now() }]), "skipped");
});

test("ekstraksi tidak dicoba lagi sendiri sesudah CAPTCHA atau dibatalkan", (t) => {
  const { box, ctx } = setup(t, { autoReview: true });
  box.write("reel-index.json", { a1: { reels: ["6000000000001", "6000000000002"] } });
  box.write("sources.json", [{ id: "s1", name: "v", file: "raw/v.mp4", duration: 300, used: [] }]);
  const jobs = () => ctx.extractor.listInbox().length;
  box.write("inbox/xaaa.job.json", { id: "xaaa", kind: "extract", account_id: "a1", count: 1, created: "2026-01-01T00:00:00Z", handled: [], targets: [], problem: "Facebook meminta login atau CAPTCHA." });
  box.write("inbox/xaaa.result.json", []);
  ctx.extractor.retryExtraction();
  assert.equal(jobs(), 1);
  box.write("inbox/xaaa.job.json", { ...box.read("inbox/xaaa.job.json"), problem: "agy gagal" });
  ctx.extractor.retryExtraction();
  assert.equal(jobs(), 2);
});
