// "Siapkan minggu ini": isi teks ke batch menunggu, buat batch, lalu antre render berurutan. Tidak mengirim ke Facebook.
import crypto from "node:crypto";
import { capacity } from "../allocator.mjs";

const RENDER_RETRY_MS = 60 * 60 * 1000;

export function createPrepareService(ctx, batchSvc) {
  const { readJson, writeJson, renderer, fb, activeAccounts } = ctx;
  // Status antrean render disimpan di data/runtime.json agar tahan restart server.
  const RUNTIME = "runtime.json";
  const loadRuntime = () => { try { return readJson(RUNTIME); } catch { return {}; } };
  let queueOn = loadRuntime().queueOn === true;
  const isQueueOn = () => queueOn;
  const setQueue = (on, why) => {
    if (queueOn === on) return;
    queueOn = on;
    try { writeJson(RUNTIME, { ...loadRuntime(), queueOn: on, updated: new Date().toISOString() }); } catch { /* abaikan */ }
    fb.audit(on ? "queue_start" : "queue_stop", { why });
  };

  const readyItems = () => {
    const act = new Set(activeAccounts().map((a) => a.id));
    const reels = Object.fromEntries(readJson("reels.json").map((r) => [r.id, r]));
    return readJson("batches.json").flatMap((b) => b.items.filter((i) => i.status === "ready" && act.has(i.account_id) && reels[i.reel_id]?.verified).map((i) => ({ batchId: b.id, accountId: i.account_id })));
  };

  /** Teks yang tidak boleh dipakai lagi: sudah ada di batch, terjadwal, atau diposting. */
  function usedTexts(batches) {
    const used = new Set(batches.flatMap((b) => b.items.map((i) => i.reel_id).filter(Boolean)));
    for (const [id, st] of Object.entries(readJson("state.json"))) if (["scheduled", "posted"].includes(st.status)) used.add(id);
    return used;
  }

  /** Pasangkan teks terverifikasi yang belum terpakai ke item "waiting_text". `apply` menulis ke batches. */
  function fillWaiting(batches, reels, used, apply) {
    const act = activeAccounts();
    let n = 0;
    for (const b of batches) for (const i of b.items) {
      if (i.status !== "waiting_text" || !act.some((a) => a.id === i.account_id)) continue;
      const r = reels.find((x) => x.account === i.account_id && x.verified && !used.has(x.id));
      if (!r) continue;
      used.add(r.id);
      if (apply) { i.reel_id = r.id; i.status = "ready"; }
      n++;
    }
    return n;
  }

  function preparePlan() {
    const act = activeAccounts(), nAct = act.length;
    const batches = readJson("batches.json"), reels = readJson("reels.json");
    const used = usedTexts(batches);
    const fills = fillWaiting(batches, reels, used, false);
    const remaining = Object.fromEntries(act.map((a) => [a.id, reels.filter((r) => r.account === a.id && r.verified && !used.has(r.id)).length]));
    const wanted = Math.max(0, ...Object.values(remaining));
    const stock = nAct ? readJson("sources.json").reduce((n, s) => n + capacity(s, nAct).batches, 0) : 0;
    const newBatches = Math.min(wanted, stock);
    const newVideos = Object.values(remaining).reduce((n, r) => n + Math.min(r, newBatches), 0);
    const renders = readyItems().length + fills + newVideos;
    const plan = { fills, newBatches, wantedBatches: wanted, stock, renders, remaining };
    plan.hash = crypto.createHash("sha256").update(JSON.stringify({ fills, newBatches, renders, remaining })).digest("hex").slice(0, 16);
    return plan;
  }

  function prepareRun(plan) {
    const cur = preparePlan();
    if (cur.hash !== plan.hash) throw new Error("Rencana berubah sejak Anda tinjau. Tinjau ulang.");
    const act = activeAccounts();
    const batches = readJson("batches.json"), reels = readJson("reels.json");
    const used = usedTexts(batches);
    const filled = fillWaiting(batches, reels, used, true);
    if (filled) writeJson("batches.json", batches);
    let created = 0, note = "";
    for (let n = 0; n < cur.newBatches; n++) {
      const src = readJson("sources.json").filter((s) => capacity(s, act.length).batches > 0).sort((a, b) => capacity(b, act.length).batches - capacity(a, act.length).batches)[0];
      if (!src) break;
      try { batchSvc.createBatch(src.id); created++; } catch (e) { note = e.message; break; }
    }
    const queued = readyItems().length;
    setQueue(queued > 0, "siapkan minggu ini");
    fb.audit("prepare", { filled, created, queued, note });
    return { filled, created, queued, note };
  }

  // ---------- produksi otomatis: batch dan render tanpa klik ----------
  const autoOn = () => { try { return readJson("settings.json").autoProduce === true; } catch { return false; } };
  let lastPlan = "";
  function autoProduce() {
    const batches = readJson("batches.json");
    let changed = renderer.reconcile(batches);
    // Render gagal: langsung diulang sekali, lalu tiap jam. Dilewati hanya bila render lain sudah berhasil
    // sesudah kegagalan pertama (kalau semuanya gagal, masalahnya di komputer, bukan di video ini).
    const lastOk = Math.max(0, ...batches.flatMap((b) => b.items.map((i) => i.rendered_at || 0)));
    for (const b of batches) for (const i of b.items) {
      if (i.status !== "failed" || i.cancelled) continue;
      if (!i.retried) Object.assign(i, { status: "ready", retried: true, first_failed: Date.now() });
      else if (!i.failed_at) i.failed_at = Date.now();
      else if (Date.now() - i.failed_at < RENDER_RETRY_MS) continue;
      else if (i.late && lastOk > i.first_failed) { i.status = "skipped"; fb.audit("render_skip", { account: i.account_id, why: i.error || "" }); }
      else { Object.assign(i, { status: "ready", late: true }); delete i.failed_at; }
      if (i.status === "ready") delete i.error;
      changed = true;
    }
    if (changed) writeJson("batches.json", batches);
    const plan = preparePlan();
    // Rencana yang sama tidak dicoba ulang terus bila pembuatan batch gagal.
    if ((plan.fills || plan.newBatches) && plan.hash !== lastPlan) { lastPlan = plan.hash; prepareRun(plan); }
    else if (readyItems().length) setQueue(true, "produksi otomatis");
  }

  function renderNext() {
    const batches = readJson("batches.json");
    if (renderer.reconcile(batches)) writeJson("batches.json", batches);
    if (batches.some((b) => b.items.some((i) => i.status === "rendering"))) return;
    const next = readyItems()[0];
    if (!next) { setQueue(false, "antrean kosong"); return; }
    try { renderer.startRender(next.batchId, next.accountId); }
    catch (e) {
      if (!autoOn()) throw e;
      // Mode otomatis: tandai item ini gagal supaya antrean tidak macet di item yang sama.
      const cur = readJson("batches.json");
      const item = cur.find((b) => b.id === next.batchId)?.items.find((i) => i.account_id === next.accountId);
      if (item) { Object.assign(item, { status: "failed", error: e.message }); writeJson("batches.json", cur); }
      fb.audit("render_error", { account: next.accountId, reason: e.message });
    }
  }

  function tick() {
    try {
      if (autoOn()) autoProduce();
      if (queueOn) renderNext();
    } catch (e) { console.error("antrean render:", e.message); setQueue(false, e.message); }
  }

  /** Antrean render berurutan: satu render pada satu waktu, hanya item "ready". Item gagal tidak diulang otomatis. */
  function startQueueTimer() {
    return setInterval(tick, 4000);
  }

  return { preparePlan, prepareRun, readyItems, isQueueOn, setQueue, startQueueTimer, tick };
}
