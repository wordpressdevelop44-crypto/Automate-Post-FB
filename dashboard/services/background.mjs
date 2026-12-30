// Pekerjaan latar: sinkron status ke Facebook (10 menit) dan cek kesehatan token (1 jam). Keduanya hanya membaca.
export function createBackground(ctx) {
  const { fb, state } = ctx;
  async function runSync() {
    if (state.sending || state.syncing) return { skipped: true, results: [] };
    state.syncing = true;
    try {
      const results = await fb.syncStatuses();
      // Satu galat per akun, ditampilkan di Ringkasan.
      state.syncErrors = [...new Map(results.filter((r) => r.result === "error").map((r) => [r.accountId, r])).values()];
      return { skipped: false, results };
    }
    finally { state.syncing = false; }
  }
  async function refreshHealth() {
    try { state.healthCache = Object.fromEntries((await fb.allTokenHealth()).map((h) => [h.id, h])); } catch { /* biarkan cache lama */ }
    return state.healthCache;
  }
  function start() {
    if (process.env.DASH_NO_SYNC) return;
    // Ekstraksi yang terpotong karena server mati dilanjutkan (hanya bila review otomatis menyala).
    setTimeout(() => ctx.extractor.extractIfAuto(), 10000);
    setTimeout(() => refreshHealth(), 5000);
    setTimeout(() => fb.refreshProfiles().catch(() => {}), 8000);
    setInterval(() => fb.refreshProfiles().catch(() => {}), 6 * 60 * 60 * 1000);
    setInterval(() => refreshHealth(), 60 * 60 * 1000);
    setTimeout(() => runSync().catch(() => {}), 15000);
    setInterval(() => runSync().catch(() => {}), 10 * 60 * 1000);
  }
  return { runSync, refreshHealth, start };
}
