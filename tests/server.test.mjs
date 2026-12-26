// Tes end-to-end: dashboard sungguhan (proses terpisah) + server Graph tiruan + folder data sementara.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { makeSandbox, startGraph, startDashboard, FAKE_TOKEN } from "./helpers.mjs";

let sb, g, d;
before(async () => { sb = makeSandbox(); g = await startGraph(); d = await startDashboard(sb.root, g.base); });
after(async () => { d.stop(); await g.stop(); sb.clean(); });

const rawPost = (path, headers, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port: d.port, path, method: "POST", headers }, (res) => { let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => resolve({ status: res.statusCode, body: s })); });
  req.on("error", reject); req.end(body);
});
const future = (h) => new Date(Date.now() + h * 3600e3).toISOString();

test("state: ringkasan akun, tidak membocorkan token atau ID Page", async () => {
  const r = await d.api("GET", "/api/state");
  assert.equal(r.status, 200);
  const raw = JSON.stringify(r.body);
  assert.ok(!raw.includes(FAKE_TOKEN) && !raw.includes("FB_PAGE_TOKEN") && !raw.includes("1111111111111"));
  assert.equal(r.body.accounts.find((a) => a.id === "a1").fb, true);
  assert.equal(r.body.accounts.find((a) => a.id === "a2").fb, false);
});

test("pengaman: Origin asing, Host asing, tanpa confirm, hash salah", async () => {
  const body = { batchId: "b1", accountId: "a1", hash: "salah", confirm: true };
  assert.equal((await d.api("POST", "/api/publish/send", body, { origin: "https://jahat.example" })).status, 403);
  const host = await rawPost("/api/publish/send", { host: "jahat.example", "content-type": "application/json" }, JSON.stringify(body));
  assert.equal(host.status, 403);
  assert.equal((await d.api("POST", "/api/publish/send", { ...body, confirm: undefined })).status, 400);
  const bad = await d.api("POST", "/api/publish/send", body);
  assert.equal(bad.status, 409);
  assert.equal(g.calls.length, 0, "tidak boleh ada panggilan ke Facebook");
  for (const p of ["/api/schedule/apply", "/api/publish/cancel", "/api/prepare/run"]) {
    assert.equal((await d.api("POST", p, { hash: "x", reelId: "r2" })).status, 400, p + " tanpa confirm");
    assert.equal((await d.api("POST", p, { hash: "x", reelId: "r2", confirm: true }, { origin: "https://jahat.example" })).status, 403, p + " origin asing");
  }
});

test("kredensial: format tidak valid ditolak", async () => {
  const r = await d.api("POST", "/api/fb/credentials", { accountId: "a2", pageId: "123456", token: "pendek" });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Token/);
});

test("cek koneksi lewat server", async () => {
  const r = await d.api("POST", "/api/fb/check", { accountId: "a1" });
  assert.equal(r.status, 200);
  assert.equal(r.body[0].ok, true);
});

test("kalender dan akun aktif lewat API", async () => {
  const c = await d.api("GET", "/api/calendar?days=7");
  assert.equal(c.status, 200);
  assert.deepEqual(c.body.activeAccounts, ["a1", "a4"]);
  assert.equal(typeof c.body.sourceBatches, "number");
  const off = await d.api("POST", "/api/accounts/active", { accountId: "a4", active: false });
  assert.equal(off.body.active, false);
  assert.deepEqual((await d.api("GET", "/api/calendar")).body.activeAccounts, ["a1"]);
  await d.api("POST", "/api/accounts/active", { accountId: "a4", active: true });
});

test("siapkan minggu ini: rencana, hash salah ditolak, isi teks ke batch menunggu", async () => {
  const plan = await d.api("GET", "/api/prepare/plan");
  assert.equal(plan.status, 200);
  assert.equal(plan.body.fills, 1, "r3 mengisi item a4 yang menunggu teks");
  const bad = await d.api("POST", "/api/prepare/run", { confirm: true, hash: "salah" });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /berubah/);
});

test("alur penuh lewat HTTP: opsi -> rencana -> kirim terjadwal -> batal jadwal", async () => {
  assert.equal((await d.api("GET", "/api/publish/options?accountId=a1")).status, 200);
  const at = future(40);
  const plan = await d.api("POST", "/api/publish/plan", { batchId: "b1", accountId: "a1", at });
  const body = { batchId: "b1", accountId: "a1", at: plan.body.at, caption: plan.body.caption, tags: plan.body.tags, hash: plan.body.hash, confirm: true };
  assert.equal(plan.body.canSend, true);
  const sent = await d.api("POST", "/api/publish/send", body);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sb.read("state.json").r1.status, "scheduled");
  assert.equal((await d.api("POST", "/api/publish/send", body)).status, 400, "kirim ulang harus ditolak");
  const cp = await d.api("POST", "/api/publish/cancel-plan", { reelId: "r1" });
  assert.equal(cp.status, 200);
  const done = await d.api("POST", "/api/publish/cancel", { reelId: "r1", hash: cp.body.hash, confirm: true });
  assert.equal(done.status, 200);
  assert.equal(sb.read("state.json").r1.status, "rendered");
  assert.ok(g.calls.some((c) => c.method === "DELETE"));
});

test("batal jadwal ditolak untuk video yang tidak terjadwal", async () => {
  const r = await d.api("POST", "/api/publish/cancel-plan", { reelId: "r3" });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /terjadwal/);
});

test("sinkron lewat API: video tayang menjadi posted, Origin asing ditolak", async () => {
  assert.equal((await d.api("POST", "/api/sync", {}, { origin: "https://jahat.example" })).status, 403);
  const s = sb.read("state.json"); s.r2.status = "scheduled"; sb.write("state.json", s);
  g.mode = "published";
  const r = await d.api("POST", "/api/sync", {});
  assert.equal(r.status, 200);
  assert.ok(r.body.results.some((x) => x.reelId === "r2" && x.result === "posted"));
  assert.equal(sb.read("state.json").r2.status, "posted");
  g.mode = "scheduled";
});

test("kesehatan token lewat API: tampil di state tanpa membocorkan token, Origin asing ditolak", async () => {
  assert.equal((await d.api("POST", "/api/fb/health", {}, { origin: "https://jahat.example" })).status, 403);
  const r = await d.api("POST", "/api/fb/health", {});
  assert.equal(r.status, 200);
  assert.equal(r.body.a1.level, "ok");
  const st = await d.api("GET", "/api/state");
  assert.equal(st.body.accounts.find((a) => a.id === "a1").health.level, "ok");
  assert.ok(!JSON.stringify(st.body).includes(FAKE_TOKEN));
});

test("log dan antrean lewat API: kejadian terbaca, ack menghapus peringatan, antrean disimpan ke runtime.json", async () => {
  const ev = await d.api("GET", "/api/events?limit=5");
  assert.equal(ev.status, 200);
  assert.ok(Array.isArray(ev.body.events));
  assert.ok(!JSON.stringify(ev.body).includes(FAKE_TOKEN));
  assert.equal((await d.api("POST", "/api/events/ack", { reelId: "r1" }, { origin: "https://jahat.example" })).status, 403);
  assert.equal((await d.api("POST", "/api/events/ack", { reelId: "r1" })).status, 200);
  await d.api("POST", "/api/prepare/stop", {});
  assert.ok((await d.api("GET", "/api/events?limit=20")).body.events.length > 0);
});

test("halaman dan berkas statis: semua yang dirujuk index.html tersaji, jalur berbahaya ditolak", async () => {
  const html = await (await fetch(d.origin + "/")).text();
  const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 10, "css + modul js dirujuk");
  const css = await (await fetch(d.origin + "/assets/app.css")).text();
  for (const f of css.matchAll(/url\((\/assets\/[^)]+)\)/g)) assert.equal((await fetch(d.origin + f[1])).status, 200, "berkas font di CSS: " + f[1]);
  for (const r of refs) {
    const res = await fetch(d.origin + r);
    assert.equal(res.status, 200, r);
    assert.match(res.headers.get("content-type"), r.endsWith(".css") ? /text\/css/ : r.endsWith(".woff2") ? /font\/woff2/ : /javascript/);
  }
  for (const bad of ["/assets/../server.mjs", "/assets/%2e%2e/server.mjs", "/assets/js/../../server.mjs", "/assets/nope.js", "/assets/app.txt"]) {
    const res = await fetch(d.origin + bad);
    assert.ok([404, 400].includes(res.status), `${bad} -> ${res.status}`);
  }
  assert.equal((await fetch(d.origin + "/api/tidak-ada")).status, 404);
});

test("profil lewat server: ambil, tampil di /api/state, foto disajikan, jalur aneh ditolak", async () => {
  assert.equal((await d.api("GET", "/api/state")).body.accounts.find((a) => a.id === "a1").profile, null, "belum diambil");
  const r = await d.api("POST", "/api/fb/profiles", {});
  assert.equal(r.status, 200); assert.equal(r.body.a1.name, "Page Uji");
  const a1 = (await d.api("GET", "/api/state")).body.accounts.find((x) => x.id === "a1");
  assert.equal(a1.profile.name, "Page Uji"); assert.match(a1.profile.pic, /^\/profile\/a1\.jpg\?v=\d+$/);
  assert.equal((await d.api("GET", "/api/state")).body.accounts.find((x) => x.id === "a2").profile, null);
  const pic = await fetch(d.origin + "/profile/a1.jpg"); assert.equal(pic.status, 200); assert.match(pic.headers.get("content-type"), /image\/jpeg/);
  assert.equal((await fetch(d.origin + "/profile/a2.jpg")).status, 404);
  assert.notEqual((await fetch(d.origin + "/profile/..%2F..%2F.env")).status, 200);
  assert.ok(!JSON.stringify((await d.api("GET", "/api/state")).body).includes(FAKE_TOKEN));
});
