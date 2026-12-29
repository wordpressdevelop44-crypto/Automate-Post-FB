// Rute produksi: ekstrak teks, render, hasil render, dan "siapkan minggu ini".
import { send, readBody, confirmRequired } from "../lib/http.mjs";

export function pipelineRoutes(ctx, { prepare, auto }) {
  const { extractor, renderer } = ctx;
  return async function handle(req, res, url) {
    const p = url.pathname, get = req.method === "GET", post = req.method === "POST";
    if (p === "/api/auto" && get) return send(res, 200, auto.status());
    if (p === "/api/auto" && post) {
      const b = await readBody(req);
      if (b.on !== true) { auto.stop(); return send(res, 200, { ok: true }); }
      if (b.confirm !== true) return confirmRequired(res);
      return send(res, 200, auto.start());
    }
    if (p === "/api/prepare/plan" && get) return send(res, 200, prepare.preparePlan());
    if (p === "/api/prepare/run" && post) {
      const b = await readBody(req);
      if (b.confirm !== true) return confirmRequired(res);
      return send(res, 200, prepare.prepareRun({ hash: String(b.hash) }));
    }
    if (p === "/api/prepare/stop" && post) { prepare.setQueue(false, "dihentikan pengguna"); extractor.setSettings({ autoProduce: false }); return send(res, 200, { ok: true }); }
    if (p === "/api/inbox" && get) return send(res, 200, extractor.listInbox());
    if (p === "/api/extract/start" && post) {
      const { accountId, count } = await readBody(req);
      return send(res, 200, extractor.startJob(String(accountId), count));
    }
    if (p === "/api/extract/all" && post) {
      const { accountId } = await readBody(req);
      return send(res, 200, extractor.startAll(String(accountId)));
    }
    if (p === "/api/extract/need" && get) return send(res, 200, extractor.textNeed());
    if (p === "/api/extract/needed" && post) {
      const b = await readBody(req);
      if (b.confirm !== true) return confirmRequired(res);
      return send(res, 200, extractor.startNeeded());
    }
    if (p === "/api/settings" && get) return send(res, 200, extractor.settings());
    if (p === "/api/settings" && post) {
      return send(res, 200, extractor.setSettings((await readBody(req)) || {}));
    }
    // Daftar reel: kumpulkan (login), tempel/impor manual, ekspor ke mesin lain.
    if (p === "/api/index" && get) return send(res, 200, extractor.indexSummary());
    if (p === "/api/index/start" && post) {
      const { accountId } = await readBody(req);
      return send(res, 200, extractor.startIndexJob(String(accountId)));
    }
    if (p === "/api/index/accept" && post) {
      const { job } = await readBody(req);
      return send(res, 200, extractor.acceptIndex(String(job)));
    }
    if (p === "/api/index/reject" && post) {
      const { job } = await readBody(req);
      extractor.rejectIndex(String(job));
      return send(res, 200, { ok: true });
    }
    if (p === "/api/index/import" && post) {
      const { accountId, text, order } = await readBody(req);
      const out = extractor.importLinks(String(accountId), String(text ?? ""), order === "newest" ? "newest" : "oldest");
      extractor.extractIfAuto();
      return send(res, 200, out);
    }
    if (p === "/api/index/export" && get) {
      return send(res, 200, { text: extractor.exportIndex(String(url.searchParams.get("accountId") || "")) });
    }
    if (p === "/api/extract/cancel" && post) {
      const { job } = await readBody(req);
      extractor.cancelJob(String(job));
      return send(res, 200, { ok: true });
    }
    if (p === "/api/inbox/accept" && post) {
      const b = await readBody(req);
      return send(res, 200, extractor.acceptItem(String(b.job), Number(b.index), b.edits));
    }
    if (p === "/api/inbox/reject" && post) {
      const b = await readBody(req);
      extractor.rejectItem(String(b.job), Number(b.index), b.skip === true);
      return send(res, 200, { ok: true });
    }
    if (p === "/api/render" && post) {
      const { batchId, accountId } = await readBody(req);
      return send(res, 200, renderer.startRender(String(batchId), String(accountId)));
    }
    if (p === "/api/render/cancel" && post) {
      const { batchId, accountId } = await readBody(req);
      renderer.cancelRender(String(batchId), String(accountId));
      return send(res, 200, { ok: true });
    }
    if (p.startsWith("/out/") && get) return renderer.serveOut(req, res, decodeURIComponent(p.slice(5)), send);
    return false;
  };
}
