// Jadwal otomatis: video yang sudah dirender dijadwalkan ke slot kosong tanpa klik. Hanya berjalan bila
// pemilik menyalakan saklarnya. Kegagalan mematikan saklar, kecuali jaringan putus sebelum tahap
// penerbitan: video belum tayang, jadi aman dicoba lagi tanpa risiko ganda di Page.
export const AUTO_LEAD_MIN = 3 * 60; // paling cepat 3 jam ke depan, masih sempat dibatalkan
export const RETRY_MIN = 5;
const NETWORK_RE = /fetch failed|network|socket|terminated|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/i;

export function createAutoSchedule(ctx) {
  const { readJson, writeJson, fb, state } = ctx;
  const isOn = () => { try { return readJson("settings.json").autoSchedule === true; } catch { return false; } };

  function stop(why) {
    writeJson("settings.json", { ...readJson("settings.json"), autoSchedule: false });
    fb.audit("auto_stop", { ok: false, error: why });
  }

  /** Video yang boleh dijadwalkan sendiri. Yang pernah dibatalkan atau dihapus pemilik tidak dikirim lagi. */
  function plan() {
    const active = new Set(ctx.activeAccounts().map((a) => a.id));
    const st = readJson("state.json");
    return fb.planSchedule({ leadMin: AUTO_LEAD_MIN }).items.filter((p) =>
      p.canSend && active.has(p.accountId) && !st[p.reelId]?.cancelled_schedule && !st[p.reelId]?.removed_on_facebook);
  }

  let retryAt = 0;
  async function tick() {
    if (!isOn() || state.sending || state.syncing || Date.now() < retryAt) return;
    state.sending = true;
    try {
      // Pengiriman yang terputus bisa meninggalkan video di Facebook; pemilik harus mengeceknya dulu.
      if (fb.interruptedPublishes().length) return stop("Ada pengiriman yang terputus. Cek Page, lalu tandai sudah dicek.");
      for (const item of plan()) {
        if (!isOn()) return;
        let step = "";
        try { await fb.executePublish(item, (s) => { step = s; }); state.sendRetry = ""; }
        catch (e) {
          // "Menyelesaikan…" adalah tahap yang menerbitkan: gagal di situ tidak pernah diulang.
          if (step.startsWith("Menyelesaikan") || !NETWORK_RE.test(e.message)) return stop(e.message);
          retryAt = Date.now() + RETRY_MIN * 60000;
          state.sendRetry = `${e.message}. Dicoba lagi tiap ${RETRY_MIN} menit.`;
          return;
        }
      }
    } catch (e) { stop(e.message); }
    finally { state.sending = false; }
  }

  return { plan, tick, start: () => setInterval(() => tick().catch((e) => console.error("jadwal otomatis:", e.message)), 30000) };
}
