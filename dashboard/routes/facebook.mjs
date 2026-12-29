// Rute Facebook: koneksi, kredensial, rencana/kirim, batal jadwal, jadwal otomatis, sinkron, token, log.
import { send, readBody, confirmRequired } from "../lib/http.mjs";

export function facebookRoutes(ctx, { background, autoSchedule }) {
  const { readJson, fb, state } = ctx;
  const BUSY = "Masih ada pengiriman ke Facebook yang berjalan. Tunggu selesai dulu.";
  const STALE = "Rencana berubah sejak Anda tinjau. Tinjau ulang.";

  return async function handle(req, res, url) {
    const p = url.pathname, get = req.method === "GET", post = req.method === "POST";
    if (p === "/api/fb/check" && post) {
      const { accountId } = await readBody(req);
      const ids = accountId ? [String(accountId)] : readJson("accounts.json").map((a) => a.id);
      return send(res, 200, await Promise.all(ids.map((id) => fb.checkConnection(id))));
    }
    if (p === "/api/fb/credentials" && post) {
      const { accountId, pageId, token } = await readBody(req);
      if (!readJson("accounts.json").some((a) => a.id === accountId)) return send(res, 404, { error: "Akun tidak ditemukan." });
      fb.saveCredentials(String(accountId), String(pageId || "").trim(), String(token || "").trim());
      const chk = await fb.checkConnection(String(accountId)); // token tidak pernah dikembalikan
      if (chk.ok) await fb.refreshProfile(String(accountId)).catch(() => {});
      return send(res, 200, chk);
    }
    if (p === "/api/fb/profiles" && post) return send(res, 200, await fb.refreshProfiles()); // hanya membaca
    if (p === "/api/fb/health" && post) return send(res, 200, await background.refreshHealth());
    if (p === "/api/publish/options" && get) {
      const accountId = url.searchParams.get("accountId") || "";
      return send(res, 200, { allowedTags: fb.ALLOWED_TAGS, defaultTags: fb.DEFAULT_TAGS, suggestion: fb.suggestSlot(accountId) });
    }
    if (p === "/api/publish/plan" && post) {
      const b = await readBody(req);
      return send(res, 200, fb.planPublish(String(b.batchId), String(b.accountId), { at: b.at || undefined, caption: b.caption, tags: b.tags }));
    }
    if (p === "/api/publish/send" && post) {
      const b = await readBody(req);
      if (b.confirm !== true) return confirmRequired(res);
      if (state.sending) return send(res, 409, { error: BUSY });
      const plan = fb.planPublish(String(b.batchId), String(b.accountId), { at: b.at ? b.at * 1000 : undefined, caption: b.caption, tags: b.tags });
      if (plan.hash !== b.hash) return send(res, 409, { error: STALE });
      state.sending = true;
      try { return send(res, 200, await fb.executePublish(plan)); } finally { state.sending = false; }
    }
    if (p === "/api/publish/cancel-plan" && post) {
      const b = await readBody(req);
      return send(res, 200, fb.planCancel(String(b.reelId)));
    }
    if (p === "/api/publish/cancel" && post) {
      const b = await readBody(req);
      if (b.confirm !== true) return confirmRequired(res);
      if (state.sending) return send(res, 409, { error: BUSY });
      const plan = fb.planCancel(String(b.reelId));
      if (plan.hash !== b.hash) return send(res, 409, { error: STALE });
      state.sending = true;
      try { return send(res, 200, await fb.executeCancel(plan)); } finally { state.sending = false; }
    }
    if (p === "/api/schedule/plan" && get) return send(res, 200, fb.planSchedule());
    if (p === "/api/schedule/apply" && post) {
      const b = await readBody(req);
      if (b.confirm !== true) return confirmRequired(res);
      if (state.sending) return send(res, 409, { error: BUSY });
      const plan = fb.planSchedule();
      if (plan.hash !== b.hash) return send(res, 409, { error: "Rencana jadwal berubah sejak Anda tinjau. Tinjau ulang." });
      state.sending = true;
      const results = [];
      try {
        for (const item of plan.items) {
          const id = { batchId: item.batchId, accountId: item.accountId };
          if (!item.canSend) { results.push({ ...id, ok: false, error: "Page belum tersambung." }); continue; }
          try { const r = await fb.executePublish(item); results.push({ ...id, ok: true, videoId: r.videoId }); }
          catch (e) { results.push({ ...id, ok: false, error: e.message }); }
        }
      } finally { state.sending = false; }
      return send(res, 200, { results });
    }
    if (p === "/api/schedule/auto-preview" && get) return send(res, 200, { items: autoSchedule.plan().map((x) => ({ accountId: x.accountId, atLabel: x.atLabel })) });
    if (p === "/api/sync" && post) return send(res, 200, await background.runSync());
    if (p === "/api/events" && get) return send(res, 200, { events: fb.readEvents(Number(url.searchParams.get("limit")) || 100), interrupted: fb.interruptedPublishes() });
    if (p === "/api/events/ack" && post) {
      const b = await readBody(req);
      fb.audit("publish_ack", { reelId: String(b.reelId) });
      return send(res, 200, { ok: true });
    }
    return false;
  };
}
