// Tampilan state dan pengelolaan batch (satu batch = satu video mentah dipotong untuk akun aktif).
import fs from "node:fs";
import path from "node:path";
import { capacity, pickSegments } from "../allocator.mjs";

export function createBatchService(ctx) {
  const { ROOT, readJson, writeJson, renderer, fb, activeAccounts } = ctx;

  /** Slot kosong milik akun yang tidak aktif dilepas, potongan videonya bisa dipakai akun aktif. */
  function releaseInactive() {
    const active = new Set(activeAccounts().map((a) => a.id));
    if (!active.size) return;
    const batches = readJson("batches.json");
    const freed = new Set();
    for (const b of batches) b.items = b.items.filter((i) => {
      if (active.has(i.account_id) || i.status !== "waiting_text" || i.reel_id) return true;
      freed.add(`${b.id}|${i.account_id}`);
      return false;
    });
    if (!freed.size) return;
    const sources = readJson("sources.json");
    for (const s of sources) s.used = (s.used || []).filter((u) => !freed.has(`${u.batch_id}|${u.account_id}`));
    writeJson("sources.json", sources);
    writeJson("batches.json", batches.filter((b) => b.items.length));
  }

  function view() {
    releaseInactive();
    const nAct = Math.max(1, activeAccounts().length);
    const sources = readJson("sources.json").map((s) => ({ ...s, capacity: capacity(s, nAct) }));
    const batches = readJson("batches.json");
    if (renderer.reconcile(batches)) writeJson("batches.json", batches);
    renderer.decorate(batches);
    const reels = readJson("reels.json");
    const usedReel = new Set(batches.flatMap((b) => b.items.map((i) => i.reel_id).filter(Boolean)));
    const accounts = readJson("accounts.json").map((a) => ({
      ...a,
      texts_total: reels.filter((r) => r.account === a.id).length,
      texts_available: reels.filter((r) => r.account === a.id && r.verified && !usedReel.has(r.id)).length,
    }));
    // Status per teks (rendered/scheduled/posted) untuk tampilan. Tidak membawa token apa pun.
    const state = readJson("state.json");
    const texts = reels.map((r) => ({
      id: r.id, account: r.account, title: r.title, first: r.lines?.[0] || "", verified: !!r.verified,
      status: state[r.id]?.status || (r.verified ? "verified" : "extracted"),
      scheduled_for: state[r.id]?.scheduled_for || null,
      fb_video_id: state[r.id]?.fb_video_id || null,
      updated: state[r.id]?.updated || null,
      // Dibatalkan atau dihapus pemilik: tidak dikirim lagi.
      dropped: !!(state[r.id]?.cancelled_schedule || state[r.id]?.removed_on_facebook),
      send_failed: state[r.id]?.send_failed?.error || "",
    }));
    const profiles = fb.readProfiles();
    // profile: nama dan foto Page dari Facebook (null bila belum pernah diambil). pic memakai ?v supaya cache browser ikut berganti.
    const profile = (id) => { const p = profiles[id]; return p?.name ? { name: p.name, pic: p.pic ? `/profile/${id}.jpg?v=${Date.parse(p.fetched) || 0}` : null } : null; };
    return { autoProduce: ctx.extractor.settings().autoProduce, autoSchedule: ctx.extractor.settings().autoSchedule, accounts: accounts.map((a) => ({ ...a, fb: fb.configured(a.id), health: ctx.state.healthCache[a.id] || null, profile: profile(a.id) })), sources, batches, texts };
  }

  function createBatch(sourceId) {
    const sources = readJson("sources.json");
    const src = sources.find((s) => s.id === sourceId);
    if (!src) throw new Error("Video mentah tidak ditemukan.");
    const accounts = activeAccounts();
    if (!accounts.length) throw new Error("Tidak ada akun aktif.");
    const batches = readJson("batches.json");
    const reels = readJson("reels.json");
    const usedReel = new Set(batches.flatMap((b) => b.items.map((i) => i.reel_id).filter(Boolean)));
    // Teks yang sudah dijadwalkan/diposting tidak dipakai lagi, walau batch lamanya sudah dihapus.
    for (const [id, st] of Object.entries(readJson("state.json"))) if (["scheduled", "posted"].includes(st.status)) usedReel.add(id);

    const segs = pickSegments(src, accounts.length);
    const takenNow = new Set();
    const items = accounts.map((a, i) => {
      const reel = reels.find((r) => r.account === a.id && r.verified && !usedReel.has(r.id) && !takenNow.has(r.id));
      if (reel) takenNow.add(reel.id);
      return { account_id: a.id, start: segs[i].start, end: segs[i].end, reel_id: reel ? reel.id : null, status: reel ? "ready" : "waiting_text" };
    });
    const batch = { id: "b" + Date.now().toString(36), source_id: src.id, created: new Date().toISOString(), items };
    src.used.push(...segs.map((s, i) => ({ ...s, batch_id: batch.id, account_id: accounts[i].id })));
    batches.push(batch);
    writeJson("sources.json", sources);
    writeJson("batches.json", batches);
    return batch;
  }

  function deleteBatch(id) {
    const batches = readJson("batches.json");
    const b = batches.find((x) => x.id === id);
    if (!b) throw new Error("Batch tidak ditemukan.");
    if (b.items.some((i) => !["ready", "waiting_text", "failed", "skipped"].includes(i.status)))
      throw new Error("Batch sudah diproses, tidak bisa dihapus.");
    const sources = readJson("sources.json");
    const src = sources.find((s) => s.id === b.source_id);
    if (src) src.used = src.used.filter((u) => u.batch_id !== id);
    writeJson("sources.json", sources);
    writeJson("batches.json", batches.filter((x) => x.id !== id));
  }

  /** Hapus video mentah beserta filenya. Video yang sudah dirender tetap ada; yang belum ikut dihapus. */
  function deleteSource(id) {
    const sources = readJson("sources.json");
    const src = sources.find((s) => s.id === id);
    if (!src) throw new Error("Video mentah tidak ditemukan.");
    const batches = readJson("batches.json");
    renderer.reconcile(batches);
    const mine = batches.filter((b) => b.source_id === id);
    if (mine.some((b) => b.items.some((i) => i.status === "rendering")))
      throw new Error("Video ini sedang dirender. Tunggu selesai atau batalkan rendernya dulu.");
    // File dihapus lebih dulu: kalau gagal (sedang dipakai), data tidak berubah.
    const raw = path.join(ROOT, "assets", "raw");
    const file = path.join(ROOT, "assets", src.file);
    if (file.startsWith(raw + path.sep) && !sources.some((s) => s.id !== id && s.file === src.file)) fs.rmSync(file, { force: true });
    let removed = 0;
    for (const b of mine) {
      const keep = b.items.filter((i) => i.status === "rendered");
      removed += b.items.length - keep.length;
      b.items = keep;
    }
    writeJson("sources.json", sources.filter((s) => s.id !== id));
    writeJson("batches.json", batches.filter((b) => b.items.length));
    return { removed };
  }

  /**
   * Buang file yang tidak diperlukan lagi:
   * - hasil render yang sudah terkirim ke Facebook (terjadwal atau diposting), beserta log dan props-nya;
   * - video mentah yang potongannya sudah habis dan semua videonya sudah dirender.
   * File yang sedang dibuka dilewati dan dicoba lagi pada putaran berikutnya.
   */
  function cleanup() {
    const state = readJson("state.json"), batches = readJson("batches.json");
    const rm = (file) => { try { fs.rmSync(file, { force: true }); return true; } catch { return false; } };
    for (const b of batches) for (const i of b.items) {
      if (i.status !== "rendered" || !["scheduled", "posted"].includes(state[i.reel_id]?.status)) continue;
      const k = `${b.id}-${i.account_id}`;
      for (const f of [["out", `${k}.mp4`], ["data", "renders", `${k}.log`], ["data", "renders", `${k}.props.json`]]) rm(path.join(ROOT, ...f));
    }
    const nAct = activeAccounts().length;
    if (!nAct) return;
    for (const src of readJson("sources.json")) {
      // Video yang belum pernah dipotong tidak dihapus, sependek apa pun.
      if (!src.used?.length || capacity(src, nAct).batches > 0) continue;
      if (batches.some((b) => b.source_id === src.id && b.items.some((i) => !["rendered", "skipped"].includes(i.status)))) continue;
      try { deleteSource(src.id); fb.audit("source_cleanup", { why: src.name }); } catch { /* dicoba lagi nanti */ }
    }
  }

  return { view, createBatch, deleteBatch, deleteSource, cleanup };
}
