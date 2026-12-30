// ---------- Jadwal & Posting ----------
// ---------- Log kejadian ----------
let EV = { events: [], interrupted: [] };
async function loadEvents() { try { EV = await api("GET", "/api/events?limit=40"); } catch { /* abaikan */ } }
const EVT = { publish: "Kirim ke Facebook", cancel: "Batal jadwal", sync: "Sinkron status", credentials_saved: "Simpan kredensial", account_active: "Ikut jadwal", queue_start: "Antrean render mulai", queue_stop: "Antrean render berhenti", prepare: "Siapkan minggu ini", publish_begin: "Mulai kirim", auto_stop: "Jadwal otomatis berhenti", render_error: "Render gagal", source_cleanup: "Video mentah habis, dihapus", folder_video: "Video dari folder video-mentah", render_skip: "Render dilewati", send_skip: "Video dilewati" };
function eventsCard() {
  const rows = EV.events.filter((e) => e.type !== "publish_begin");
  if (!rows.length) return "";
  const note = (e) => e.type === "publish" ? `${accName(e.account)} · ${e.mode === "schedule" ? "dijadwalkan" : "langsung"}${e.ok ? ` · ID ${e.videoId}` : ""}`
    : e.type === "cancel" ? `${accName(e.account)} · video ${e.videoId}` : e.type === "sync" ? `${accName(e.account)} · ${e.result === "posted" ? "sudah tayang" : "dihapus di Facebook"}`
    : e.type === "prepare" ? `${e.filled} diisi, ${e.created} batch, ${e.queued} antre` : e.account ? accName(e.account) : e.why || "";
  return `<details class="card"><summary style="cursor:pointer"><b>Log kejadian (${rows.length} terbaru)</b></summary>
    <table class="list" style="margin-top:8px"><tr><th>Waktu</th><th>Kejadian</th><th>Rincian</th><th>Hasil</th></tr>
    ${rows.map((e) => `<tr><td class="small">${esc(new Date(e.t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</td><td>${esc(EVT[e.type] || e.type)}</td><td class="small">${esc(note(e))}${e.error ? `<div class="errtxt">${esc(e.error)}</div>` : ""}</td>
      <td>${e.ok === false ? '<span class="badge bad"><span aria-hidden="true">✕</span>Gagal</span>' : '<span class="badge ok"><span aria-hidden="true">✓</span>OK</span>'}</td></tr>`).join("")}</table></details>`;
}
// Alasan jadwal otomatis terakhir berhenti, selama saklarnya masih mati.
function autoStopNote() {
  const last = S.autoSchedule ? null : EV.events.find((e) => e.type === "auto_stop");
  return last ? `<div class="alert warn">Berhenti sendiri ${esc(new Date(last.t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}: ${esc(last.error)}</div>` : "";
}
function renderPosts() {
  const rows = S.texts.filter((t) => ["scheduled", "posted"].includes(t.status))
    .sort((a, b) => String(b.scheduled_for || b.updated).localeCompare(String(a.scheduled_for || a.updated)));
  $("#posts").innerHTML = `<div class="pagehead"><h2>Jadwal &amp; Posting</h2><p>Video dijadwalkan otomatis ke Page Facebook. Di sini Anda melihat riwayatnya atau membatalkan jadwal.</p></div>
    <div class="card"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="autoSchedule" ${S.autoSchedule ? "checked" : ""}> <b>Jadwalkan otomatis</b></label>
      <p class="mute small">Video yang selesai dirender langsung diunggah dan dijadwalkan ke slot kosong, paling cepat 3 jam ke depan, tanpa Anda tinjau. Video yang pernah Anda batalkan tidak dikirim lagi. Bila ada kegagalan, saklar mati sendiri.</p>
      ${autoStopNote()}</div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Riwayat</h2><button class="btn secondary sm" id="syncFb">Sinkronkan dengan Facebook</button></div><p class="mute small" style="margin-top:4px">Status diperiksa otomatis tiap 10 menit: video yang sudah tayang jadi “Diposting”, yang dihapus di Facebook keluar dari riwayat dan tidak dikirim lagi.</p>${rows.length ? `<table class="list"><tr><th>Akun</th><th>Teks</th><th>Status</th><th>Tayang</th><th></th></tr>
      ${rows.map((t) => `<tr><td><div class="acc-chip">${avatar(t.account)} ${esc(accName(t.account))}</div></td>
        <td><div class="txt-title">${esc(t.title)}</div><div class="txt-first small">${esc(t.first)}</div></td>
        <td>${t.status === "posted" ? `<span class="badge ok"><span aria-hidden="true">✓</span>Diposting</span>` : `<span class="badge info"><span aria-hidden="true">◷</span>Terjadwal</span>`}</td>
        <td>${t.status === "scheduled" ? esc(when(t.scheduled_for)) : esc(t.updated ? new Date(t.updated + "T12:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "")}</td>
        <td>${t.status === "posted" && t.fb_video_id ? `<a class="btn secondary sm" target="_blank" rel="noopener" href="https://www.facebook.com/reel/${esc(t.fb_video_id)}">Buka di Facebook</a>` : ""}${t.status === "scheduled" ? `<button class="btn danger sm" data-cancelsched="${esc(t.id)}">Batalkan jadwal</button>` : ""}</td></tr>`).join("")}
      </table>` : `<div class="empty"><div class="big">📅</div><h3>Belum ada yang dijadwalkan atau diposting</h3>
        <p>Video akan muncul di sini setelah dikirim otomatis.</p><button class="btn secondary" data-goto="queue">Lihat antrean</button></div>`}</div>`;
  $("#posts").insertAdjacentHTML("beforeend", eventsCard());
  $("#autoSchedule").onchange = async (e) => {
    const on = e.target.checked;
    try {
      if (on) {
        const { items } = await api("GET", "/api/schedule/auto-preview");
        const now = items.length ? `Sekarang ${items.length} video akan langsung dikirim:\n${items.slice(0, 8).map((p) => `${accName(p.accountId)}: ${p.atLabel}`).join("\n")}${items.length > 8 ? "\n…" : ""}` : "Belum ada video siap dikirim sekarang.";
        if (!(await ask("Nyalakan jadwal otomatis?", `Video akan diposting ke Page Facebook tanpa Anda tinjau.\n\n${now}`, "Nyalakan"))) { e.target.checked = false; return; }
      }
      await api("POST", "/api/settings", { autoSchedule: on }); await load();
    } catch (err) { e.target.checked = !on; toast(err.message, true); }
  };
  document.querySelectorAll("[data-cancelsched]").forEach((b) => (b.onclick = () => cancelSchedule(b.dataset.cancelsched)));
}

// ---------- Batalkan jadwal ----------
async function cancelSchedule(reelId) {
  let plan;
  try { plan = await api("POST", "/api/publish/cancel-plan", { reelId }); } catch (e) { return toast(e.message, true); }
  const ok = await ask("Batalkan jadwal ini?",
    `${accName(plan.accountId)}: ${plan.firstLine}\nRencana tayang: ${plan.atLabel}\n\nVideo dihapus dari jadwal Facebook dan tidak akan dikirim lagi.`, "Batalkan jadwal");
  if (!ok) return;
  try { const r = await api("POST", "/api/publish/cancel", { reelId, hash: plan.hash, confirm: true }); await leave(document.querySelector(`[data-cancelsched="${CSS.escape(reelId)}"]`)?.closest(".item")); await load(); toast(r.alreadyGone ? "Video sudah tidak ada di Facebook. Tidak akan dikirim lagi." : "Jadwal dibatalkan. Video tidak akan dikirim lagi."); }
  catch (e) { toast(e.message, true); }
}

