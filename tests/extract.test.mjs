// Tes ekstraksi dua tahap (daftar reel + baca teks tanpa login). agy TIDAK dijalankan (DASH_NO_LAUNCH=1 di helper).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeSandbox, startGraph, startDashboard } from "./helpers.mjs";
import { parseReelRefs, mergeIds, createExtractor } from "../dashboard/extract.mjs";

let sb, g, d;
before(async () => { sb = makeSandbox(); g = await startGraph(); d = await startDashboard(sb.root, g.base); });
after(async () => { d.stop(); await g.stop(); sb.clean(); });

const inbox = (f) => path.join(sb.root, "data", "inbox", f);
const readInbox = (f) => fs.readFileSync(inbox(f), "utf8");
const IDS = ["1000000000001", "1000000000002", "1000000000003", "1000000000004", "1000000000005"]; // tertua → terbaru

test("parseReelRefs: ID dan link reel diterima, link share/lain ditolak, duplikat dibuang", () => {
  const r = parseReelRefs(`
    # komentar
    https://www.facebook.com/reel/1000000000001
    https://m.facebook.com/reel/1000000000002/?s=fb_shorts_profile&stack_idx=0
    1000000000003, 1000000000003
    https://www.facebook.com/share/r/contohLink/
    https://jahat.example/reel/1000000000009
    abc
  `);
  assert.deepEqual(r.ids, ["1000000000001", "1000000000002", "1000000000003"]);
  assert.equal(r.rejected.length, 3);
  assert.deepEqual(parseReelRefs(["12345", "12345", "x"]).ids, ["12345"]);
});

test("mergeIds: tambah di belakang; pindai lengkap menjadi acuan urutan", () => {
  assert.deepEqual(mergeIds(["1", "2"], ["2", "3"], false), ["1", "2", "3"]);
  assert.deepEqual(mergeIds(["3", "9"], ["1", "2", "3"], true), ["1", "2", "3", "9"]);
});

test("baca teks ditolak bila daftar reel belum ada", async () => {
  const r = await d.api("POST", "/api/extract/start", { accountId: "a1", count: 2 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /daftar/i);
});

test("impor manual: validasi, urutan, dan pengaman Origin", async () => {
  assert.equal((await d.api("POST", "/api/index/import", { accountId: "a1", text: "bukan link" })).status, 400);
  assert.equal((await d.api("POST", "/api/index/import", { accountId: "a1", text: IDS[0] }, { origin: "https://jahat.example" })).status, 403);
  assert.equal((await d.api("POST", "/api/index/import", { accountId: "zz", text: IDS[0] })).status, 400);
  // tempel dari tab Reels (terbaru di atas) → disimpan tertua di depan
  const r = await d.api("POST", "/api/index/import", { accountId: "a1", text: [...IDS].reverse().join("\n") + "\nsampah", order: "newest" });
  assert.equal(r.status, 200);
  assert.equal(r.body.added, 5);
  assert.equal(r.body.rejected, 1);
  assert.deepEqual(sb.read("reel-index.json").a1.reels, IDS);
  const again = await d.api("POST", "/api/index/import", { accountId: "a1", text: IDS.join("\n") });
  assert.equal(again.body.added, 0, "tidak ada duplikat");
  const sum = (await d.api("GET", "/api/index")).body.find((x) => x.account_id === "a1");
  assert.equal(sum.count, 5);
  assert.equal(sum.remaining, 5);
  assert.equal(sum.complete, false);
});

test("ekspor lalu impor di mesin lain menghasilkan daftar yang sama", async () => {
  const ex = await d.api("GET", "/api/index/export?accountId=a1");
  assert.equal(ex.status, 200);
  assert.deepEqual(ex.body.text.trim().split("\n"), IDS);
  assert.equal((await d.api("GET", "/api/index/export?accountId=a4")).status, 400, "akun tanpa daftar");
});

test("baca teks: ambil ID tertua yang belum diekstrak, browser bersih tanpa login", async () => {
  // reel tertua sudah punya teks → dilewati
  const reels = sb.read("reels.json");
  reels.push({ id: IDS[0], account: "a1", source_url: `https://www.facebook.com/reel/${IDS[0]}`, title: "T", lines: ["x"], verified: true });
  sb.write("reels.json", reels);

  const r = await d.api("POST", "/api/extract/start", { accountId: "a1", count: 2 });
  assert.equal(r.status, 200);
  assert.equal(r.body.launched, false, "tes tidak boleh menjalankan agy");
  assert.deepEqual(r.body.job.targets, [IDS[1], IDS[2]]);

  const prompt = readInbox(`${r.body.job.id}.prompt.txt`);
  assert.ok(prompt.indexOf(IDS[1]) > 0 && prompt.indexOf(IDS[1]) < prompt.indexOf(IDS[2]), "urut tertua dulu");
  assert.ok(!prompt.includes(IDS[0]) && !prompt.includes(IDS[3]));
  assert.ok(prompt.includes('server MCP "chrome-anon"'));
  assert.ok(!/tab Reels/.test(prompt), "tidak menyuruh scroll tab Reels");
  assert.match(prompt, /CAPTCHA/);

  const st = JSON.parse(readInbox(`${r.body.job.id}.settings.json`));
  assert.ok(st.permissions.allow.includes("mcp(chrome-anon/*)"));
  assert.ok(!st.permissions.allow.includes("mcp(chrome-fb/*)"));
  assert.ok(st.permissions.deny.includes("mcp(chrome-fb/*)") && st.permissions.deny.includes("mcp(chrome-devtools/*)"));
  assert.ok(st.permissions.deny.some((x) => x.startsWith("write_file(") && x.endsWith("/data/reel-index.json)")));
});

test("baca teks: ID yang hasilnya belum diproses tidak diambil lagi", async () => {
  const first = await d.api("POST", "/api/extract/start", { accountId: "a1", count: 1 });
  const id = first.body.job.id;
  assert.deepEqual(first.body.job.targets, [IDS[1]]);
  fs.writeFileSync(inbox(`${id}.result.json`), JSON.stringify([{ source_url: `https://www.facebook.com/reel/${IDS[1]}`, title: "DID YOU KNOW", lines: ["a"], confident: true }]));
  const next = await d.api("POST", "/api/extract/start", { accountId: "a1", count: 1 });
  assert.deepEqual(next.body.job.targets, [IDS[2]], "IDS[1] masih menunggu ditinjau");
  // setelah disimpan pemilik, ia masuk reels.json dan tetap tidak diambil
  const acc = await d.api("POST", "/api/inbox/accept", { job: id, index: 0, edits: { source_url: `https://www.facebook.com/reel/${IDS[1]}`, title: "DID YOU KNOW", lines: ["a"] } });
  assert.equal(acc.status, 200);
  assert.equal(sb.read("state.json")[IDS[1]].status, "verified");
});

test("baca teks: semua sudah diekstrak → ditolak dengan pesan jelas", async () => {
  const reels = sb.read("reels.json");
  for (const id of IDS.slice(2)) reels.push({ id, account: "a1", source_url: `https://www.facebook.com/reel/${id}`, title: "T", lines: ["x"], verified: true });
  sb.write("reels.json", reels);
  const r = await d.api("POST", "/api/extract/start", { accountId: "a1", count: 3 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /sudah diekstrak/);
});

test("kumpulkan daftar: pakai chrome-fb, hasil divalidasi, digabung saat disimpan pemilik", async () => {
  assert.equal((await d.api("POST", "/api/index/start", { accountId: "a2" })).status, 400, "akun tanpa link referensi");
  const r = await d.api("POST", "/api/index/start", { accountId: "a4" });
  assert.equal(r.status, 200);
  assert.equal(r.body.launched, false);
  const id = r.body.job.id;
  const prompt = readInbox(`${id}.prompt.txt`);
  assert.ok(prompt.includes('server MCP "chrome-fb"') && /tab Reels/.test(prompt) && /reached_end/.test(prompt));
  const st = JSON.parse(readInbox(`${id}.settings.json`));
  assert.ok(st.permissions.allow.includes("mcp(chrome-fb/*)") && st.permissions.deny.includes("mcp(chrome-anon/*)"));

  // hasil rusak → status error, tidak bisa disimpan
  fs.writeFileSync(inbox(`${id}.result.json`), JSON.stringify({ reached_end: true, reel_ids: ["bukan-id"] }));
  let item = (await d.api("GET", "/api/inbox")).body.find((j) => j.job.id === id);
  assert.equal(item.status, "error");
  assert.equal((await d.api("POST", "/api/index/accept", { job: id })).status, 400);

  // hasil benar: terbaru di depan; disimpan tertua di depan
  const newest = ["2000000000003", "2000000000002", "2000000000001"];
  fs.writeFileSync(inbox(`${id}.result.json`), JSON.stringify({ reached_end: true, reel_ids: newest, notes: "ok" }));
  item = (await d.api("GET", "/api/inbox")).body.find((j) => j.job.id === id);
  assert.equal(item.status, "ready");
  assert.equal(item.index.count, 3);
  assert.equal(item.items.length, 0);
  assert.equal(sb.read("reel-index.json").a4, undefined, "belum disimpan sebelum pemilik menekan tombol");

  const acc = await d.api("POST", "/api/index/accept", { job: id });
  assert.equal(acc.status, 200);
  assert.deepEqual(sb.read("reel-index.json").a4.reels, [...newest].reverse());
  assert.equal(sb.read("reel-index.json").a4.complete, true);
  assert.equal(sb.read("reel-index.json").a4.source, "agy");
  assert.equal((await d.api("POST", "/api/index/accept", { job: id })).status, 400, "tidak bisa disimpan dua kali");
  assert.equal((await d.api("POST", "/api/index/accept", { job: "x../../etc" })).status, 400, "id tugas tidak valid");
});

test("daftar yang selesai dikumpulkan agy langsung tersimpan", async (t) => {
  const { ex, box } = localExtractor(t, 1);
  const { job } = ex.startIndexJob("a4");
  const jobPath = `inbox/${job.id}.job.json`;
  box.write(jobPath, { ...box.read(jobPath), pid: 999999999 }); // proses agy sudah selesai
  box.write(`inbox/${job.id}.result.json`, { reached_end: true, reel_ids: ["5000000000002", "5000000000001"] });
  ex.listInbox();
  assert.deepEqual(box.read("reel-index.json").a4.reels, ["5000000000001", "5000000000002"]);
  assert.equal(box.read(jobPath).accepted, true);
});

test("kumpulkan daftar tidak menyentuh reels.json dan state.json", async () => {
  const before = JSON.stringify([sb.read("reels.json").filter((r) => r.account === "a4"), Object.keys(sb.read("state.json")).length]);
  const id = (await d.api("POST", "/api/index/start", { accountId: "a4" })).body.job.id;
  fs.writeFileSync(inbox(`${id}.result.json`), JSON.stringify({ reached_end: false, reel_ids: ["2000000000009"] }));
  await d.api("POST", "/api/index/accept", { job: id });
  assert.equal(JSON.stringify([sb.read("reels.json").filter((r) => r.account === "a4"), Object.keys(sb.read("state.json")).length]), before);
  const a4 = sb.read("reel-index.json").a4;
  assert.equal(a4.reels.at(-1), "2000000000009");
  assert.equal(a4.complete, true, "pindai parsial tidak menurunkan status lengkap sebelumnya");
});

/** Ekstraktor langsung di folder sementara, tanpa agy. */
function localExtractor(t, count) {
  process.env.DASH_NO_LAUNCH = "1";
  const box = makeSandbox();
  t.after(box.clean);
  const DATA = path.join(box.root, "data");
  const ex = createExtractor({ ROOT: box.root, DATA, readJson: box.read, writeJson: box.write });
  const ids = Array.from({ length: count }, (_, i) => String(3000000000001 + i));
  ex.importLinks("a1", ids.join("\n"));
  const result = (job, list = job.targets, lines = ["x"]) => fs.writeFileSync(path.join(DATA, "inbox", `${job.id}.result.json`),
    JSON.stringify(list.map((id) => ({ source_url: `https://www.facebook.com/reel/${id}`, title: "T", lines }))));
  const jobFile = (id) => box.read(`inbox/${id}.job.json`);
  return { ex, box, ids, result, jobFile };
}
const tick = () => new Promise((r) => setTimeout(r, 5)); // id tugas dibuat dari jam

test("ekstrak semua: tugas berikutnya hanya dibuat bila hasil tugas ini lengkap", async (t) => {
  const { ex, ids, result, jobFile } = localExtractor(t, 25);
  const first = ex.startAll("a1").job;
  assert.deepEqual(first.targets, ids.slice(0, 10));
  result(first);
  await tick();
  const second = ex.continueChain(first.id).job;
  assert.deepEqual(second.targets, ids.slice(10, 20));
  assert.equal(second.chain, true);
  assert.equal(ex.continueChain(first.id), null, "tidak bersambung dua kali");

  result(second, second.targets.slice(0, 3)); // agy terhenti di tengah
  assert.equal(ex.continueChain(second.id), null);
  assert.match(jobFile(second.id).chain_note, /tidak lengkap/);
});

test("ekstrak semua: berhenti bila tanpa teks atau daftar habis", async (t) => {
  const { ex, result, jobFile } = localExtractor(t, 4);
  const job = ex.startAll("a1").job;
  result(job, job.targets, []);
  assert.equal(ex.continueChain(job.id), null);
  assert.match(jobFile(job.id).chain_note, /tidak ada teks/);

  const other = localExtractor(t, 4);
  const last = other.ex.startAll("a1").job;
  other.result(last);
  assert.equal(other.ex.continueChain(last.id), null);
  assert.match(other.jobFile(last.id).chain_note, /sudah diekstrak/);
});

test("lewati selamanya: reel tidak diambil lagi; buang biasa: diambil lagi", async (t) => {
  const { ex, ids, result } = localExtractor(t, 3);
  const job = ex.startJob("a1", 2).job;
  result(job);
  ex.rejectItem(job.id, 0, true);
  ex.rejectItem(job.id, 1);
  await tick();
  assert.deepEqual(ex.startJob("a1", 10).job.targets, [ids[1], ids[2]]);
});

test("sesuai video mentah: hanya kekurangan per akun yang diekstrak, akun demi akun", async (t) => {
  const { ex, result, jobFile } = localExtractor(t, 30);
  ex.importLinks("a4", Array.from({ length: 30 }, (_, i) => String(4000000000001 + i)).join("\n"));
  // sandbox: a1 punya teks belum dipakai r2 dan r5; a4 punya r3 dan satu slot menunggu teks
  const need = Object.fromEntries(ex.textNeed().map((n) => [n.account_id, n]));
  assert.deepEqual(Object.keys(need), ["a1", "a4"], "akun nonaktif tidak dihitung");
  assert.equal(need.a1.need, need.a1.slots - need.a1.unused);
  assert.equal(need.a4.slots, need.a1.slots + 1);

  let job = ex.startNeeded().job;
  const taken = { a1: 0, a4: 0 };
  for (let i = 0; job && i < 10; i++) {
    taken[job.account_id] += job.count;
    result(job);
    await tick();
    const id = job.id;
    job = ex.continueChain(id)?.job;
    if (!job) assert.match(jobFile(id).chain_note, /Selesai/);
  }
  assert.deepEqual(taken, { a1: need.a1.take, a4: need.a4.take });
  assert.ok(ex.textNeed().every((n) => n.need === 0), "hasil yang menunggu dicek ikut dihitung");
  assert.throws(() => ex.startNeeded(), /Tidak ada yang bisa diekstrak/);
});

test("ekstrak sesuai kebutuhan wajib confirm dan Origin lokal", async () => {
  assert.equal((await d.api("POST", "/api/extract/needed", {})).status, 400);
  assert.equal((await d.api("POST", "/api/extract/needed", { confirm: true }, { origin: "https://jahat.example" })).status, 403);
});

test("video baru yang diunggah saat ekstraksi berjalan ikut terambil di akhir rangkaian", async (t) => {
  const { ex, box, result } = localExtractor(t, 60);
  let job = ex.startNeeded().job;
  const before = job.count + job.quota;
  box.write("sources.json", [...box.read("sources.json"), { id: "s2", duration: 60, used: [] }]);
  let taken = 0;
  for (let i = 0; job && i < 10; i++) {
    taken += job.count;
    result(job);
    await tick();
    job = ex.continueChain(job.id)?.job;
  }
  assert.equal(taken, before + 2, "60 detik = 4 potongan = 2 per akun");
});
