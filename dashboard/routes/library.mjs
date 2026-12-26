// Rute data dasar: state, batch, video mentah, akun, kalender, unggah/media, halaman statis.
import fs from "node:fs";
import path from "node:path";
import { capacity } from "../allocator.mjs";
import { send, readBody } from "../lib/http.mjs";

export function libraryRoutes(ctx, { batchSvc, prepare, files }) {
  const { readJson, writeJson, fb, activeAccounts, PUBLIC } = ctx;
  const STATIC = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2" };

  return async function handle(req, res, url) {
    const p = url.pathname, get = req.method === "GET", post = req.method === "POST";
    if (p === "/api/state" && get) return send(res, 200, batchSvc.view());
    if (p === "/api/upload" && req.method === "PUT") return await files.upload(req, res, url);
    if (p === "/api/batches" && post) {
      const { sourceId } = await readBody(req);
      return send(res, 200, batchSvc.createBatch(sourceId));
    }
    let m;
    if ((m = p.match(/^\/api\/batches\/([\w]+)$/)) && req.method === "DELETE") {
      batchSvc.deleteBatch(m[1]);
      return send(res, 200, { ok: true });
    }
    if ((m = p.match(/^\/api\/sources\/([\w]+)$/)) && post) {
      const body = await readBody(req);
      const sources = readJson("sources.json");
      const s = sources.find((x) => x.id === m[1]);
      if (!s) return send(res, 404, { error: "Tidak ditemukan." });
      const gap = Math.floor(Number(body.gap));
      const segLen = Math.floor(Number(body.segLen ?? s.segLen));
      if (!(gap >= 0 && gap <= 600)) return send(res, 400, { error: "Jarak 0–600 detik." });
      if (!(segLen >= 12 && segLen <= 17)) return send(res, 400, { error: "Panjang potongan 12–17 detik." });
      s.gap = gap;
      s.segLen = segLen;
      writeJson("sources.json", sources);
      return send(res, 200, { ...s, capacity: capacity(s) });
    }
    if (p === "/api/accounts/active" && post) {
      const b = await readBody(req);
      return send(res, 200, fb.setActive(String(b.accountId), b.active === true));
    }
    if ((m = p.match(/^\/api\/accounts\/(\w+)$/)) && post) {
      const body = await readBody(req);
      const accounts = readJson("accounts.json");
      const a = accounts.find((x) => x.id === m[1]);
      if (!a) return send(res, 404, { error: "Tidak ditemukan." });
      if (typeof body.name === "string" && body.name.trim()) a.name = body.name.trim().slice(0, 60);
      if (typeof body.reference_url === "string") {
        const u = body.reference_url.trim();
        if (u && !/^https:\/\/([\w-]+\.)?(facebook\.com|fb\.watch|fb\.com)\//i.test(u)) return send(res, 400, { error: "Link referensi harus alamat https Facebook." });
        a.reference_url = u;
        if (u) delete a.reference_status; else a.reference_status = "unavailable";
      }
      if (typeof body.reference_page === "string") a.reference_page = body.reference_page.trim().slice(0, 80);
      writeJson("accounts.json", accounts);
      return send(res, 200, a);
    }
    if (p === "/api/calendar" && get) {
      const cal = fb.calendarPlan(Number(url.searchParams.get("days")) || 7);
      const stock = readJson("sources.json").reduce((n, s) => n + capacity(s, Math.max(1, activeAccounts().length)).batches, 0);
      return send(res, 200, { ...cal, sourceBatches: stock, queue: { on: prepare.isQueueOn(), remaining: prepare.readyItems().length } });
    }
    if (get && (m = p.match(/^\/profile\/(a\d+)\.jpg$/))) {
      const f = fb.profilePicPath(m[1]);
      if (!f) return send(res, 404, { error: "Belum ada foto." });
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600" });
      return res.end(fs.readFileSync(f));
    }
    if (p.startsWith("/media/")) return files.media(req, res, url);
    if (get && (p === "/" || p === "/index.html"))
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, "index.html")), "text/html; charset=utf-8");
    // Berkas statis dashboard (css/js) hanya dari folder public/.
    if (get && /^\/assets\/[\w.\-/]+\.(css|js|woff2)$/.test(p) && !p.includes("..")) {
      const full = path.join(PUBLIC, p.slice("/assets/".length));
      if (full.startsWith(PUBLIC + path.sep) && fs.existsSync(full)) {
        res.writeHead(200, { "Content-Type": STATIC[path.extname(full)], "Cache-Control": full.endsWith(".woff2") ? "public, max-age=86400" : "no-cache" });
        return res.end(fs.readFileSync(full));
      }
    }
    return false;
  };
}
