import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createBatchService } from "../dashboard/services/batches.mjs";
import { createPrepareService } from "../dashboard/services/prepare.mjs";
import { makeSandbox, REPO } from "./helpers.mjs";

function setup(t, autoProduce) {
  const box = makeSandbox();
  t.after(box.clean);
  box.write("settings.json", { autoProduce });
  process.env.DASH_ROOT = box.root;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  return { box, prepare: createPrepareService(ctx, createBatchService(ctx)) };
}

test("saklar mati: tidak ada yang berubah sendiri", (t) => {
  const { box, prepare } = setup(t, false);
  const before = JSON.stringify(box.read("batches.json"));
  prepare.tick();
  assert.equal(JSON.stringify(box.read("batches.json")), before);
});

test("saklar nyala: slot diisi, batch dibuat, render gagal diulang sekali saja", (t) => {
  const { box, prepare } = setup(t, true);
  box.write("reels.json", [...box.read("reels.json"), { id: "r7", account: "a1", title: "T", lines: ["x"], verified: true }]);
  const items = () => box.read("batches.json").flatMap((b) => b.items);
  // video mentah sandbox tidak ada, jadi tiap percobaan render gagal
  for (let i = 0; i < 12; i++) prepare.tick();
  assert.equal(items().find((x) => x.reel_id === "r3")?.account_id, "a4", "slot yang menunggu diisi");
  assert.equal(box.read("batches.json").length, 2, "satu batch baru untuk r7, tidak terus bertambah");
  assert.ok(items().some((x) => x.reel_id === "r7"));
  for (const used of ["r2", "r5"]) assert.ok(!items().some((x) => x.reel_id === used), "teks terjadwal/diposting tidak dipakai lagi");
  for (const x of items().filter((i) => ["r3", "r7"].includes(i.reel_id))) {
    assert.equal(x.status, "failed");
    assert.equal(x.retried, true);
  }
});
