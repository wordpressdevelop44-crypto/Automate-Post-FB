import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { agreed, normalizeText, READERS, TIEBREAKER } from "../dashboard/review.mjs";
import { createExtractor } from "../dashboard/extract.mjs";
import { makeSandbox } from "./helpers.mjs";

const read = (lines, extra = {}) => ({ title: "DID YOU KNOW", lines, outro: [], confident: true, ...extra });

test("perbandingan: tanda kutip dan spasi tanda pisah diabaikan, angka dan kata tidak", () => {
  assert.equal(normalizeText("Same fruit \u2014just world\u2019s"), normalizeText("Same fruit\u2014just world's"));
  assert.ok(agreed([read(["Harga 100."]), read(["Harga 100."])]));
  assert.equal(agreed([read(["Harga 100."]), read(["Harga 108."])]), null);
  assert.equal(agreed([read(["Sama."]), read(["Sama."], { confident: false })]), null, "pembaca ragu tidak dihitung");
  assert.equal(agreed([read(["a"]), read(["b"]), read(["b"])]).lines[0], "b");
});

/** agy tiruan. plan[reel] = { texts: { model: teks }, blocked, noShot } */
function fakeAgy(plan, calls) {
  return async ({ cwd, model }) => {
    const task = fs.readFileSync(path.join(cwd, "tugas.txt"), "utf8");
    if (task.includes("tangkapan layar")) {
      calls.push("ambil");
      const list = [...task.matchAll(/^(\d+)\. https:\/\/www\.facebook\.com\/reel\/(\d+)$/gm)].map((m) => ({ n: Number(m[1]), reel: m[2] }));
      const blocked = list.some((x) => plan[x.reel]?.blocked);
      const reels = list.filter((x) => !plan[x.reel]?.blocked).map((x) => {
        if (!plan[x.reel]?.noShot) fs.writeFileSync(path.join(cwd, `${x.n}.png`), x.reel);
        return { n: x.n, ok: !plan[x.reel]?.noShot, notes: plan[x.reel]?.noShot ? "tidak ada teks" : "" };
      });
      fs.writeFileSync(path.join(cwd, "capture.json"), JSON.stringify({ blocked, reels }));
    } else {
      calls.push(model);
      assert.ok(!fs.existsSync(path.join(cwd, "result.json")), "pembaca tidak melihat hasil pembaca lain");
      const out = fs.readdirSync(cwd).filter((n) => n.endsWith(".png")).map((n) => {
        const reel = fs.readFileSync(path.join(cwd, n), "utf8");
        return { n: Number(n.slice(0, -4)), ...read([plan[reel].texts?.[model] ?? `Fakta ${reel}.`]) };
      });
      fs.writeFileSync(path.join(cwd, "result.json"), JSON.stringify(out));
    }
  };
}

async function runAuto(t, plan) {
  const box = makeSandbox();
  t.after(box.clean);
  const DATA = path.join(box.root, "data");
  const calls = [];
  const ex = createExtractor({ ROOT: box.root, DATA, readJson: box.read, writeJson: box.write, runAgy: fakeAgy(plan, calls) });
  ex.setAutoReview(true);
  ex.importLinks("a1", Object.keys(plan).join("\n"));
  const { job, launched } = ex.startJob("a1", 10);
  assert.equal(launched, true);
  for (let i = 0; i < 200 && ex.listInbox().find((j) => j.job.id === job.id).status === "running"; i++) await new Promise((r) => setTimeout(r, 10));
  const view = ex.listInbox().find((j) => j.job.id === job.id);
  const skipped = () => { try { return box.read("reel-skip.json").a1; } catch { return []; } };
  return { box, ex, view, calls, skipped, texts: () => box.read("reels.json").filter((r) => plan[r.id]) };
}

test("review otomatis: yang cocok tersimpan, yang tidak cocok dilewati setelah 3 pengambilan", async (t) => {
  const bad = { [READERS[0]]: "satu", [READERS[1]]: "dua", [TIEBREAKER]: "tiga" };
  const { view, calls, skipped, texts, box } = await runAuto(t, { "5000000000001": {}, "5000000000002": { texts: bad }, "5000000000003": { texts: { [READERS[1]]: "salah" } } });
  assert.deepEqual(texts().map((r) => r.id).sort(), ["5000000000001", "5000000000003"], "pembaca ketiga menjadi penentu");
  assert.equal(box.read("state.json")["5000000000001"].status, "verified");
  assert.match(texts()[0].notes, /review otomatis/);
  assert.deepEqual(skipped(), ["5000000000002"]);
  assert.equal(calls.filter((c) => c === "ambil").length, 3);
  assert.match(view.job.summary, /2 lolos, 1 dilewati/);
  assert.equal(view.items.length, 0, "tidak ada yang menunggu dicek");
});

test("review otomatis: CAPTCHA menghentikan proses tanpa melewati reel selamanya", async (t) => {
  const { view, calls, skipped, texts, ex } = await runAuto(t, { "6000000000001": { blocked: true }, "6000000000002": {} });
  assert.equal(calls.filter((c) => c === "ambil").length, 1);
  assert.deepEqual(skipped(), []);
  assert.deepEqual(texts().map((r) => r.id), ["6000000000002"]);
  assert.match(view.job.summary, /CAPTCHA/);
  assert.equal(ex.indexSummary().find((s) => s.account_id === "a1").remaining, 1);
});
