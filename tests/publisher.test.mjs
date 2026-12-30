import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createPublisher } from "../scripts/lib/publisher.mjs";
import { makeSandbox, startGraph, PAGE_A1, FAKE_TOKEN } from "./helpers.mjs";

let sb, g, P;
const at = (h) => Date.now() + h * 3600e3;
beforeEach(async () => { sb = makeSandbox(); g = await startGraph(); P = createPublisher({ ROOT: sb.root, graphBase: g.base }); });
afterEach(async () => { await g.stop(); sb.clean(); });

test("cek koneksi: tersambung, dan akun tanpa token ditandai belum diisi", async () => {
  const ok = await P.checkConnection("a1");
  assert.equal(ok.ok, true);
  assert.equal(ok.page_name, "Page Uji");
  const none = await P.checkConnection("a2");
  assert.deepEqual([none.configured, none.ok], [false, false]);
});

test("rencana posting: lolos untuk video rendered, caption dan hashtag bawaan", () => {
  const p = P.planPublish("b1", "a1", { at: at(30) });
  assert.equal(p.canSend, true);
  assert.equal(p.caption, "Did you know 🫣");
  assert.deepEqual(p.tags, ["#DidYouKnow", "#interestingfacts", "#nowayfacts"]);
  assert.match(p.hash, /^[0-9a-f]{16}$/);
});

test("rencana posting ditolak: sudah terjadwal/diposting, teks belum terverifikasi, tanpa teks", () => {
  const s = sb.read("state.json");
  s.r1.status = "scheduled"; sb.write("state.json", s);
  assert.throws(() => P.planPublish("b1", "a1", { at: at(30) }), /rendered/);
  s.r1.status = "rendered"; sb.write("state.json", s);
  const r = sb.read("reels.json"); r.find((x) => x.id === "r1").verified = false; sb.write("reels.json", r);
  assert.throws(() => P.planPublish("b1", "a1"), /belum terverifikasi/);
  assert.throws(() => P.planPublish("b1", "a4"), /belum punya teks/);
  assert.throws(() => P.planPublish("nope", "a1"), /tidak ditemukan/);
});

test("hashtag: maks 5 dan hanya dari daftar", () => {
  assert.throws(() => P.planPublish("b1", "a1", { tags: ["#DidYouKnow", "#history", "#motivation", "#inspiration", "#SuccessStory", "#nowayfacts"] }), /maksimal 5/);
  assert.throws(() => P.planPublish("b1", "a1", { tags: ["#foo"] }), /di luar daftar/);
  assert.equal(P.planPublish("b1", "a1", { tags: ["#history"] }).tags[0], "#history");
});

test("waktu jadwal: minimal 10 menit, maks ~75 hari, peringatan di luar slot", () => {
  assert.throws(() => P.planPublish("b1", "a1", { at: at(0.05) }), /10 menit/);
  assert.throws(() => P.planPublish("b1", "a1", { at: at(24 * 80) }), /terlalu jauh/);
  assert.throws(() => P.planPublish("b1", "a1", { at: "bukan tanggal" }), /Format waktu/);
  // 12:00 WIB = 05:00 UTC, di luar slot
  const d = new Date(Date.now() + 5 * 86400e3); d.setUTCHours(5, 0, 0, 0);
  assert.ok(P.planPublish("b1", "a1", { at: d }).warnings.some((w) => /Di luar slot/.test(w)));
});

test("kirim terjadwal: urutan start, unggah biner, finish SCHEDULED, lalu status tersimpan", async () => {
  const plan = P.planPublish("b1", "a1", { at: at(30) });
  const r = await P.executePublish(plan);
  assert.deepEqual(r, { videoId: "7777", scheduled: true });
  const post = g.calls.filter((c) => c.method === "POST");
  assert.equal(post.length, 3);
  assert.equal(post[0].form.upload_phase, "start");
  assert.equal(post[1].path, "/upload");
  assert.equal(post[1].bytes, 2048);
  assert.equal(post[1].headers.offset, "0");
  assert.equal(post[1].headers.file_size, "2048");
  assert.equal(post[1].headers.authorization, `OAuth ${FAKE_TOKEN}`);
  assert.equal(post[2].form.video_state, "SCHEDULED");
  assert.equal(post[2].form.scheduled_publish_time, String(plan.at));
  assert.match(post[2].form.description, /Did you know 🫣\n\n#DidYouKnow/);
  const st = sb.read("state.json").r1;
  assert.equal(st.status, "scheduled");
  assert.equal(st.fb_video_id, "7777");
  assert.equal(st.fb_page_id, PAGE_A1);
});

test("kirim langsung memakai video_state PUBLISHED dan status posted", async () => {
  const r = await P.executePublish(P.planPublish("b1", "a1"));
  assert.equal(r.scheduled, false);
  assert.equal(g.calls.at(-1).form.video_state, "PUBLISHED");
  assert.equal(sb.read("state.json").r1.status, "posted");
});

test("hash salah ditolak dan tidak ada panggilan ke Facebook", async () => {
  const plan = P.planPublish("b1", "a1", { at: at(30) });
  await assert.rejects(P.executePublish({ ...plan, hash: "salah" }), /berubah sejak ditinjau/);
  assert.equal(g.calls.length, 0);
  assert.equal(sb.read("state.json").r1.status, "rendered");
});

test("kirim ulang video yang sudah dikirim ditolak", async () => {
  const plan = P.planPublish("b1", "a1", { at: at(30) });
  await P.executePublish(plan);
  await assert.rejects(P.executePublish(plan), /rendered/);
});

test("gagal di tahap finish: status TIDAK berubah dan pesan menyebut ID video yatim", async () => {
  g.failFinish = true;
  await assert.rejects(P.executePublish(P.planPublish("b1", "a1", { at: at(30) })), /7777.*belum terbit/s);
  assert.equal(sb.read("state.json").r1.status, "rendered");
});

test("simpan kredensial: validasi format, tulis ke .env, nilai tidak pernah dikembalikan", () => {
  assert.throws(() => P.saveCredentials("a2", "abc", FAKE_TOKEN), /ID/i);
  assert.throws(() => P.saveCredentials("a2", "123456", "pendek"), /Token/);
  const ret = P.saveCredentials("a2", "2222222222", "T".repeat(40));
  assert.ok(!JSON.stringify(ret ?? {}).includes("TTTT"));
  const env = fs.readFileSync(path.join(sb.root, ".env"), "utf8");
  assert.match(env, /FB_PAGE_ID_A2=2222222222/);
  assert.match(env, new RegExp(`FB_PAGE_ID_A1=${PAGE_A1}`)); // baris lain utuh
  assert.equal(P.configured("a2"), true);
});

test("batal jadwal: hapus di Facebook lalu kembali rendered dengan jejak", async () => {
  const plan = P.planCancel("r2");
  assert.equal(plan.videoId, "9001");
  const r = await P.executeCancel(plan);
  assert.equal(r.alreadyGone, false);
  assert.ok(g.calls.some((c) => c.method === "DELETE" && c.path === "/v1/9001"));
  const st = sb.read("state.json").r2;
  assert.equal(st.status, "rendered");
  assert.equal(st.fb_video_id, undefined);
  assert.equal(st.cancelled_schedule.fb_video_id, "9001");
});

test("batal jadwal ditolak bila sudah tayang di Facebook (tanpa DELETE)", async () => {
  g.mode = "published";
  await assert.rejects(P.executeCancel(P.planCancel("r2")), /sudah berstatus "published"/);
  assert.ok(!g.calls.some((c) => c.method === "DELETE"));
  assert.equal(sb.read("state.json").r2.status, "scheduled");
});

test("batal jadwal: video sudah hilang di Facebook tetap mengembalikan status lokal", async () => {
  g.mode = "gone";
  const r = await P.executeCancel(P.planCancel("r2"));
  assert.equal(r.alreadyGone, true);
  assert.equal(sb.read("state.json").r2.status, "rendered");
});

test("batal jadwal: hash salah, bukan terjadwal, dan batal ganda ditolak", async () => {
  const plan = P.planCancel("r2");
  await assert.rejects(P.executeCancel({ ...plan, hash: "x" }), /berubah/);
  assert.throws(() => P.planCancel("r3"), /Hanya video yang masih terjadwal/);
  await P.executeCancel(plan);
  assert.throws(() => P.planCancel("r2"), /Hanya video yang masih terjadwal/);
});

test("batal jadwal ditolak bila Page di .env berbeda dari Page tempat dijadwalkan", () => {
  const s = sb.read("state.json"); s.r2.fb_page_id = "999"; sb.write("state.json", s);
  assert.throws(() => P.planCancel("r2"), /berbeda/);
});

test("sinkron: video yang sudah tayang di Facebook menjadi posted", async () => {
  g.mode = "published";
  const r = await P.syncStatuses();
  assert.deepEqual(r.map((x) => x.result), ["posted"]);
  const st = sb.read("state.json").r2;
  assert.equal(st.status, "posted");
  assert.equal(st.fb_video_id, "9001");
  assert.ok(st.posted_confirmed);
});

test("sinkron: masih terjadwal -> tidak berubah", async () => {
  const r = await P.syncStatuses();
  assert.equal(r[0].result, "unchanged");
  assert.equal(sb.read("state.json").r2.status, "scheduled");
});

test("sinkron: dihapus manual di Facebook -> kembali rendered dengan jejak", async () => {
  g.mode = "gone";
  assert.equal((await P.syncStatuses())[0].result, "removed");
  const st = sb.read("state.json").r2;
  assert.equal(st.status, "rendered");
  assert.equal(st.removed_on_facebook.fb_video_id, "9001");
  assert.equal(st.fb_video_id, undefined);
});

test("sinkron: galat lain (token ditolak) TIDAK mengubah status", async () => {
  const orig = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({ error: { message: "Error validating access token" } }), { status: 400 });
  try { assert.equal((await P.syncStatuses())[0].result, "error"); } finally { global.fetch = orig; }
  assert.equal(sb.read("state.json").r2.status, "scheduled");
});

test("sinkron: hanya membaca (tidak ada POST/DELETE) dan melewati akun tanpa token", async () => {
  const env = fs.readFileSync(path.join(sb.root, ".env"), "utf8").replace(/FB_PAGE_TOKEN_A1=.*/, "");
  fs.writeFileSync(path.join(sb.root, ".env"), env);
  assert.equal((await P.syncStatuses())[0].result, "skipped");
  assert.equal(g.calls.length, 0);
  fs.writeFileSync(path.join(sb.root, ".env"), env + `FB_PAGE_TOKEN_A1=${FAKE_TOKEN}\n`);
  await P.syncStatuses();
  assert.ok(g.calls.every((c) => c.method === "GET"));
});

const inDays = (n) => Math.floor(Date.now() / 1000) + n * 86400 + 600;

test("token sehat: valid, tidak kedaluwarsa, izin posting ada", async () => {
  const h = await P.tokenHealth("a1");
  assert.equal(h.level, "ok");
  assert.equal(h.expiresAt, null);
  assert.equal(h.canPost, true);
  assert.ok(!JSON.stringify(h).includes(FAKE_TOKEN));
});

test("token: peringatan <14 hari, bahaya <3 hari, sisa hari dihitung benar", async () => {
  g.debug = { ...g.debug, expires_at: inDays(10) };
  const w = await P.tokenHealth("a1");
  assert.equal(w.level, "warn");
  assert.equal(w.daysLeft, 10);
  g.debug = { ...g.debug, expires_at: inDays(2) };
  assert.equal((await P.tokenHealth("a1")).level, "bad");
  g.debug = { ...g.debug, expires_at: inDays(60) };
  assert.equal((await P.tokenHealth("a1")).level, "ok");
});

test("token: masa akses data yang hampir habis juga memicu peringatan", async () => {
  g.debug = { ...g.debug, data_access_expires_at: inDays(5) };
  const h = await P.tokenHealth("a1");
  assert.equal(h.level, "warn");
  assert.equal(h.dataDaysLeft, 5);
});

test("token: tidak valid, tanpa izin pages_manage_posts, atau ditolak Facebook = bahaya", async () => {
  g.debug = { ...g.debug, is_valid: false };
  assert.equal((await P.tokenHealth("a1")).level, "bad");
  g.debug = { is_valid: true, expires_at: 0, scopes: ["pages_show_list"] };
  const noScope = await P.tokenHealth("a1");
  assert.equal(noScope.level, "bad");
  assert.match(noScope.message, /pages_manage_posts/);
  g.debugStatus = 400;
  assert.equal((await P.tokenHealth("a1")).level, "bad");
});

test("token: User Token (bukan Page) = bahaya walau valid dan punya izin posting", async () => {
  g.debug = { ...g.debug, type: "USER" };
  const h = await P.tokenHealth("a1");
  assert.equal(h.level, "bad");
  assert.match(h.message, /User Token, bukan Page Access Token/);
});

test("token: akun belum diisi = idle dan tidak memanggil Facebook", async () => {
  const h = await P.tokenHealth("a2");
  assert.deepEqual([h.configured, h.level], [false, "idle"]);
  assert.equal(g.calls.length, 0);
});

test("token: hanya membaca (GET) ke Facebook", async () => {
  await P.allTokenHealth();
  assert.ok(g.calls.length >= 2 && g.calls.every((c) => c.method === "GET"));
});

test("log kejadian: kirim berhasil dicatat tanpa token, urut terbaru dulu", async () => {
  await P.executePublish(P.planPublish("b1", "a1", { at: at(30) }));
  const ev = P.readEvents(10);
  assert.equal(ev[0].type, "publish");
  assert.equal(ev[0].ok, true);
  assert.equal(ev[0].videoId, "7777");
  assert.equal(ev[1].type, "publish_begin");
  assert.ok(!JSON.stringify(ev).includes(FAKE_TOKEN));
});

test("log kejadian: kirim gagal dan batal dicatat dengan alasan", async () => {
  g.failFinish = true;
  await assert.rejects(P.executePublish(P.planPublish("b1", "a1", { at: at(30) })));
  const f = P.readEvents(5).find((e) => e.type === "publish");
  assert.equal(f.ok, false);
  assert.match(f.error, /finish gagal/);
  await P.executeCancel(P.planCancel("r2"));
  assert.equal(P.readEvents(1)[0].type, "cancel");
});

test("log kejadian: simpan kredensial hanya mencatat akun, tidak ada nilai", () => {
  P.saveCredentials("a2", "2222222222", "T".repeat(40));
  const e = P.readEvents(1)[0];
  assert.equal(e.type, "credentials_saved");
  assert.equal(e.account, "a2");
  assert.ok(!JSON.stringify(e).includes("TTTT") && !JSON.stringify(e).includes("2222222222"));
});

test("pengiriman terputus: publish_begin tanpa hasil terdeteksi, hilang setelah dicek atau selesai", () => {
  P.audit("publish_begin", { reelId: "r1", account: "a1", mode: "schedule" });
  assert.deepEqual(P.interruptedPublishes().map((x) => x.reelId), ["r1"]);
  P.audit("publish_ack", { reelId: "r1" });
  assert.equal(P.interruptedPublishes().length, 0);
  P.audit("publish_begin", { reelId: "r3", account: "a4" });
  P.audit("publish", { reelId: "r3", ok: true });
  assert.equal(P.interruptedPublishes().length, 0);
});

test("log kejadian: dirotasi bila terlalu besar dan baris rusak diabaikan", () => {
  fs.writeFileSync(path.join(sb.root, "data/events.jsonl"), "bukan json\n" + "x".repeat(2 * 1024 * 1024 + 10) + "\n");
  P.audit("sync", { reelId: "r1", result: "posted" });
  assert.ok(fs.existsSync(path.join(sb.root, "data/events.jsonl.1")));
  assert.equal(P.readEvents(10).length, 1);
});

// ---------- Profil Page ----------
test("profil: nama dan foto Page tersimpan lokal, tanpa token", async () => {
  const r = await P.refreshProfile("a1");
  assert.deepEqual([r.name, r.pic], ["Page Uji", true]);
  assert.ok(P.profilePicPath("a1"), "foto tersimpan di data/profiles/");
  assert.equal(P.readProfiles().a1.name, "Page Uji");
  const stored = fs.readFileSync(path.join(sb.root, "data", "profiles.json"), "utf8");
  assert.ok(!stored.includes(FAKE_TOKEN), "token tidak boleh ada di profiles.json");
  const picCall = g.calls.find((c) => c.path === "/pic.jpg");
  assert.ok(picCall && !picCall.query.access_token && !picCall.headers.authorization, "unduhan foto tanpa token");
});
test("profil: akun tanpa token dilewati, tanpa panggilan ke Facebook", async () => {
  assert.equal(await P.refreshProfile("a2"), null);
  assert.equal(P.profilePicPath("a2"), null);
});
test("profil: foto dari host asing ditolak tetapi nama tetap disimpan", async () => {
  g.picUrl = "https://evil.example.com/p.jpg";
  const r = await P.refreshProfile("a1");
  assert.deepEqual([r.name, r.pic], ["Page Uji", false]);
  assert.equal(P.profilePicPath("a1"), null);
});
test("profil: tanpa foto di Facebook berarti tidak ada foto lokal (foto lama dihapus)", async () => {
  await P.refreshProfile("a1"); assert.ok(P.profilePicPath("a1"));
  g.noPic = true;
  const r = await P.refreshProfile("a1");
  assert.equal(r.pic, false); assert.equal(P.profilePicPath("a1"), null);
});
test("profil: refreshProfiles hanya mengambil akun yang tersambung", async () => {
  const all = await P.refreshProfiles();
  assert.ok(all.a1?.name && !all.a2 && !all.a3);
});
