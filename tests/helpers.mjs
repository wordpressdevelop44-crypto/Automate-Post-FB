// Bahan tes: folder proyek sementara berisi data buatan (bukan data asli) dan server Graph tiruan.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PAGE_A1 = "1111111111111";
export const PAGE_A4 = "4444444444444";
export const FAKE_TOKEN = "FAKE_TOKEN_FOR_TESTS_0123456789";

const j = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2));

/** Buat folder proyek palsu. Tiap tes mendapat salinan baru. */
export function makeSandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fbauto-"));
  for (const d of ["data", "out", "assets/raw"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  fs.writeFileSync(path.join(root, "out/b1-a1.mp4"), Buffer.alloc(2048, 7));
  fs.writeFileSync(path.join(root, "out/b1-a4.mp4"), Buffer.alloc(1024, 9));
  const D = (f) => path.join(root, "data", f);
  j(D("accounts.json"), [
    { id: "a1", name: "Akun 1", reference_url: "https://www.facebook.com/share/r/x/", reference_page: "P1", active: true },
    { id: "a2", name: "Akun 2", reference_url: "", reference_status: "unavailable", active: false },
    { id: "a3", name: "Akun 3", reference_url: "", reference_status: "unavailable", active: false },
    { id: "a4", name: "Akun 4", reference_url: "https://www.facebook.com/share/y/", reference_page: "P4", active: true },
  ]);
  const reel = (id, account, extra = {}) => ({ id, account, title: "DID YOU KNOW", lines: [`Fakta ${id}.`, "Baris dua."], verified: true, ...extra });
  j(D("reels.json"), [
    reel("r1", "a1"),                       // sudah dirender, siap jadwal
    reel("r2", "a1"),                       // terjadwal
    reel("r3", "a4"),                       // terverifikasi, belum masuk batch
    reel("r4", "a1", { verified: false }),  // belum dicek
    reel("r5", "a1"),                       // sudah diposting
    reel("r6", "a2"),                       // akun nonaktif
  ]);
  // Besok pukul 21:00 WIB (tengah jendela malam 20–22), apa pun jam tes dijalankan.
  // (Dulu "sekarang + 30 jam": jatuh di luar jendela posting pada jam tertentu dan membuat tes kalender gagal.)
  const tomorrow21Wib = () => {
    const w = new Date(Date.now() + 7 * 3600e3);
    return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() + 1, 14, 0, 0)).toISOString();
  };
  j(D("state.json"), {
    r1: { status: "rendered", updated: "2026-01-01" },
    r2: { status: "scheduled", fb_video_id: "9001", fb_page_id: PAGE_A1, scheduled_for: tomorrow21Wib(), updated: "2026-01-01" },
    r3: { status: "verified" },
    r5: { status: "posted", fb_video_id: "9005", fb_page_id: PAGE_A1, updated: "2026-01-01" },
    r6: { status: "verified" },
  });
  j(D("batches.json"), [
    { id: "b1", source_id: "s1", created: "2026-01-01T00:00:00.000Z", items: [
      { account_id: "a1", start: 0, end: 15, reel_id: "r1", status: "rendered", out_file: "out/b1-a1.mp4" },
      { account_id: "a4", start: 40, end: 55, reel_id: null, status: "waiting_text" },
    ] },
  ]);
  j(D("sources.json"), [{ id: "s1", name: "x.mp4", file: "raw/x.mp4", duration: 300, segLen: 15, gap: 10, offset: 0, used: [{ start: 0, end: 15, batch_id: "b1", account_id: "a1" }, { start: 40, end: 55, batch_id: "b1", account_id: "a4" }] }]);
  fs.writeFileSync(path.join(root, ".env"), [
    `FB_PAGE_ID_A1=${PAGE_A1}`, `FB_PAGE_TOKEN_A1=${FAKE_TOKEN}`,
    `FB_PAGE_ID_A4=${PAGE_A4}`, `FB_PAGE_TOKEN_A4=${FAKE_TOKEN}`, "",
  ].join("\n"));
  return { root, read: (f) => JSON.parse(fs.readFileSync(D(f), "utf8")), write: (f, v) => j(D(f), v), clean: () => fs.rmSync(root, { recursive: true, force: true }) };
}

/** Server Graph tiruan. `mode`: "scheduled" | "published" | "gone" untuk GET status video. */
export async function startGraph() {
  const g = { calls: [], mode: "scheduled", failFinish: false, url: "", debugStatus: 0, debug: { is_valid: true, type: "PAGE", expires_at: 0, data_access_expires_at: 0, scopes: ["pages_manage_posts", "pages_read_engagement", "pages_show_list"] } };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const u = new URL(req.url, "http://x");
      g.calls.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: req.headers, bytes: body.length, form: req.headers["content-type"]?.includes("urlencoded") ? Object.fromEntries(new URLSearchParams(body.toString())) : null });
      res.setHeader("content-type", "application/json");
      const reply = (code, o) => { res.statusCode = code; res.end(JSON.stringify(o)); };
      if (req.method === "GET") {
        if (u.pathname === "/v1/debug_token") return reply(g.debugStatus || 200, g.debugStatus ? { error: { message: "token ditolak" } } : { data: g.debug });
        if (u.pathname === "/pic.jpg") { res.setHeader("content-type", "image/jpeg"); res.statusCode = 200; return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9])); }
        if (/^\/v1\/(\d+)$/.test(u.pathname) && (u.searchParams.get("fields") || "").startsWith("name")) {
          const withPic = u.searchParams.get("fields").includes("picture");
          return reply(200, { name: "Page Uji", id: u.pathname.split("/").pop(), ...(withPic && !g.noPic ? { picture: { data: { url: g.picUrl || `${g.url}/pic.jpg`, is_silhouette: false } } } : {}) });
        }
        if (g.mode === "gone") return reply(400, { error: { message: "Unsupported get request. Object does not exist" } });
        return reply(200, { status: { publishing_phase: { publish_status: g.mode } } });
      }
      if (req.method === "DELETE") return reply(200, { success: true });
      if (u.pathname === "/upload") return reply(200, { success: true });
      if (/video_reels$/.test(u.pathname)) {
        const f = g.calls.at(-1).form || {};
        if (g.failStart) return reply(400, { error: { message: g.failStart } });
        if (f.upload_phase === "start") return reply(200, { video_id: "7777", upload_url: `${g.url}/upload` });
        if (g.failFinish) return reply(400, { error: { message: "finish gagal" } });
        return reply(200, { success: true });
      }
      reply(404, { error: { message: "tak dikenal" } });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  g.url = `http://127.0.0.1:${server.address().port}`;
  g.base = `${g.url}/v1`;
  g.stop = () => new Promise((r) => server.close(r));
  return g;
}

/** Jalankan dashboard sungguhan terhadap folder sementara. */
export async function startDashboard(root, graphBase) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(REPO, "dashboard/server.mjs")], {
    env: { ...process.env, DASH_NO_SYNC: "1", DASH_NO_LAUNCH: "1", DASH_ROOT: root, DASH_PORT: String(port), FB_GRAPH_BASE: `${graphBase}/` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server tidak siap")), 8000);
    child.stdout.on("data", (d) => { if (String(d).includes("Dashboard:")) { clearTimeout(t); resolve(); } });
    child.on("exit", (c) => reject(new Error("server berhenti: " + c)));
  });
  const origin = `http://127.0.0.1:${port}`;
  const api = async (method, p, body, headers = {}) => {
    const r = await fetch(origin + p, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { port, origin, api, stop: () => child.kill() };
}
