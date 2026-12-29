import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createBatchService } from "../dashboard/services/batches.mjs";
import { makeSandbox, REPO } from "./helpers.mjs";

test("slot kosong akun tidak aktif dilepas, yang lain tetap", (t) => {
  const box = makeSandbox();
  t.after(box.clean);
  box.write("accounts.json", box.read("accounts.json").map((a) => ({ ...a, active: a.id === "a1" })));
  const used = (id, account) => ({ batch_id: id, account_id: account, start: 0, end: 15 });
  box.write("batches.json", [
    { id: "b1", source_id: "s1", items: [{ account_id: "a1", status: "rendered", reel_id: "r1" }, { account_id: "a2", status: "waiting_text", reel_id: null }] },
    { id: "b2", source_id: "s1", items: [{ account_id: "a2", status: "waiting_text", reel_id: null }] },
  ]);
  box.write("sources.json", [{ id: "s1", name: "v", file: "raw/v.mp4", duration: 100, used: [used("b1", "a1"), used("b1", "a2"), used("b2", "a2")] }]);
  process.env.DASH_ROOT = box.root;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  createBatchService(ctx).view();
  const batches = box.read("batches.json");
  assert.deepEqual(batches.map((b) => [b.id, b.items.map((i) => i.account_id)]), [["b1", ["a1"]]]);
  assert.deepEqual(box.read("sources.json")[0].used.map((u) => u.account_id), ["a1"]);
});
