import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createFolderWatch } from "../dashboard/services/folder.mjs";
import { makeSandbox, REPO } from "./helpers.mjs";

test("video di folder video-mentah dipindahkan sekali, ganda dibuang, rusak disisihkan", async (t) => {
  const box = makeSandbox();
  t.after(box.clean);
  box.write("sources.json", []);
  process.env.DASH_ROOT = box.root;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  fs.mkdirSync(ctx.RAW, { recursive: true });
  const watch = createFolderWatch(ctx, { probe: async (f) => (f.endsWith("rusak.mp4") ? 0 : 60) });
  const drop = (n, body) => fs.writeFileSync(path.join(watch.DIR, n), body);
  drop("jalan.mp4", "isi"); drop("rusak.mp4", "xx"); drop("catatan.txt", "abaikan");

  assert.equal(await watch.scan(), 0, "pemeriksaan pertama hanya mencatat ukuran");
  assert.equal(await watch.scan(), 1);
  const [src] = box.read("sources.json");
  assert.equal(src.duration, 60);
  assert.ok(fs.existsSync(path.join(box.root, "assets", src.file)));
  assert.ok(!fs.existsSync(path.join(watch.DIR, "jalan.mp4")));
  assert.ok(fs.existsSync(path.join(watch.DIR, "gagal", "rusak.mp4")));
  assert.ok(fs.existsSync(path.join(watch.DIR, "catatan.txt")));

  drop("salinan.mp4", "isi");
  await watch.scan(); await watch.scan();
  assert.equal(box.read("sources.json").length, 1);
  assert.ok(!fs.existsSync(path.join(watch.DIR, "salinan.mp4")));
});
