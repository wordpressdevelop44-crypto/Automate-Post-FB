// Jadwal otomatis: video yang sudah dirender dijadwalkan ke slot kosong tanpa klik. Hanya berjalan bila
// pemilik menyalakan saklarnya. Bila gagal:
// - jaringan putus sebelum tahap penerbitan: video belum tayang, dicoba lagi;
// - masalah akun (token, izin, batas Facebook): saklar mati;
// - selain itu video itu dilewati dan yang lain lanjut; tiga kegagalan beruntun mematikan saklar.
// Yang gagal di tahap penerbitan tidak pernah dikirim ulang, supaya tidak ada video ganda di Page.
export const AUTO_LEAD_MIN = 3 * 60; // paling cepat 3 jam ke depan, masih sempat dibatalkan
export const RETRY_MIN = 5;
export const MAX_FAILS = 3;
const ACCOUNT_RE = /access token|oauth|permission|session|\(#(4|10|17|32|190|200)\)|limit|spam|blocked|temporarily/i;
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
      p.canSend && active.has(p.accountId) && !st[p.reelId]?.cancelled_schedule && !st[p.reelId]?.removed_on_facebook && !st[p.reelId]?.send_failed);
  }

  let retryAt = 0, fails = 0;
  function skip(item, error, uploaded) {
    const st = readJson("state.json");
    st[item.reelId] = { ...st[item.reelId], send_failed: { error, uploaded, at: new Date().toISOString() } };
    writeJson("state.json", st);
    fb.audit("send_skip", { account: item.accountId, ok: false, error });
  }
  async function tick() {
    if (!isOn() || state.sending || state.syncing || Date.now() < retryAt) return;
    state.sending = true;
    try {
      // Pengiriman yang terputus bisa meninggalkan video di Facebook; pemilik harus mengeceknya dulu.
      if (fb.interruptedPublishes().length) return stop("Ada pengiriman yang terputus. Cek Page, lalu tandai sudah dicek.");
      for (const item of plan()) {
        if (!isOn()) return;
        let step = "";
        try { await fb.executePublish(item, (s) => { step = s; }); state.sendRetry = ""; fails = 0; }
        catch (e) {
          // "Menyelesaikan…" adalah tahap yang menerbitkan. Jaringan putus di situ: hasilnya tidak diketahui.
          const publishing = step.startsWith("Menyelesaikan");
          if (!NETWORK_RE.test(e.message)) {
            if (ACCOUNT_RE.test(e.message)) return stop(e.message);
            skip(item, e.message, publishing);
            if (++fails < MAX_FAILS) continue;
            fails = 0;
            return stop(`${MAX_FAILS} video gagal beruntun. Terakhir: ${e.message}`);
          }
          if (publishing) { skip(item, e.message, true); return stop(e.message); }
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
