// ---------- Jadwal & Posting ----------
let AUTO = null, autoRes = null;
async function planAuto() {
  try { AUTO = await api("GET", "/api/schedule/plan"); autoRes = null; renderPosts(); } catch (e) { toast(e.message, true); }
}
// ---------- Log kejadian ----------
let EV = { events: [], interrupted: [] };
async function loadEvents() { try { EV = await api("GET", "/api/events?limit=40"); } catch { /* abaikan */ } }
const EVT = { publish: "Kirim ke Facebook", cancel: "Batal jadwal", sync: "Sinkron status", credentials_saved: "Simpan kredensial", account_active: "Ikut jadwal", queue_start: "Antrean render mulai", queue_stop: "Antrean render berhenti", prepare: "Siapkan minggu ini", publish_begin: "Mulai kirim", auto_stop: "Jadwal otomatis berhenti", render_error: "Render gagal" };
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
  const ready = allItems().filter((x) => x.st.k === "rendered").length;
  let auto = "";
  if (autoRes) {
    auto = `<div class="card"><h2>Hasil penjadwalan</h2>${autoRes.map((r) => `<div class="todo"><span class="badge ${r.ok ? "ok" : "bad"}"><span aria-hidden="true">${r.ok ? "✓" : "✕"}</span>${r.ok ? "Terjadwal" : "Gagal"}</span>
      <div class="grow"><b>${esc(accName(r.accountId))}</b>${r.error ? `<div class="errtxt">${esc(r.error)}</div>` : ""}</div></div>`).join("")}
      <div class="row" style="margin-top:10px"><button class="btn secondary" id="autoClose">Selesai</button></div></div>`;
  } else if (AUTO) {
    auto = `<div class="card"><h2>Rencana jadwal otomatis</h2>
      <p class="sub">Slot kosong berikutnya per akun (pagi 03:00–05:00, malam 20:00–22:00 WIB; menit berbeda antar akun). Belum ada yang dikirim.</p>
      ${AUTO.items.length ? `<table class="list"><tr><th>Akun</th><th>Teks</th><th>Tayang</th><th>Page</th></tr>${AUTO.items.map((p) => `<tr><td><div class="acc-chip">${avatar(p.accountId)} ${esc(accName(p.accountId))}</div></td>
        <td><div class="txt-title">${esc(p.title)}</div><div class="txt-first small">${esc(p.firstLine)}</div></td><td>${esc(p.atLabel)}</td>
        <td>${p.canSend ? `<span class="badge ok"><span aria-hidden="true">✓</span>Siap kirim</span>` : `<span class="badge warn"><span aria-hidden="true">!</span>Belum tersambung</span>`}</td></tr>`).join("")}</table>` : `<div class="empty"><h3>Tidak ada video yang siap dijadwalkan</h3><p>Render video dulu di Antrean.</p></div>`}
      ${AUTO.problems.map((p) => `<div class="alert warn">${esc(p)}</div>`).join("")}
      <div class="row" style="margin-top:12px;justify-content:space-between">
        <button class="btn danger sm" id="autoClose">Tutup rencana</button>
        ${AUTO.items.some((p) => p.canSend) ? `<button class="btn primary" id="autoApply">Jadwalkan ${AUTO.items.filter((p) => p.canSend).length} video ke Facebook</button>` : ""}</div></div>`;
  } else {
    auto = `<div class="card"><div class="row"><div class="grow"><b>Jadwal otomatis</b>
      <div class="mute small">${ready ? `${ready} video siap dijadwalkan. Dashboard memilih slot kosong berikutnya tiap akun, Anda tinjau dulu sebelum dikirim.` : "Belum ada video siap dijadwalkan. Render video dulu di Antrean."}</div></div>
      <button class="btn ${ready ? "primary" : "secondary"}" id="autoPlan" ${ready ? "" : "disabled"}>Susun jadwal otomatis</button></div></div>`;
  }
  $("#posts").innerHTML = `<div class="pagehead"><h2>Jadwal &amp; Posting</h2><p>Jadwalkan video yang sudah dirender ke Page Facebook, dan lihat riwayatnya.</p></div>
    <div class="card"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="autoSchedule" ${S.autoSchedule ? "checked" : ""}> <b>Jadwalkan otomatis</b></label>
      <p class="mute small">Video yang selesai dirender langsung diunggah dan dijadwalkan ke slot kosong, paling cepat 3 jam ke depan, tanpa Anda tinjau. Video yang pernah Anda batalkan tidak dikirim lagi. Bila ada kegagalan, saklar mati sendiri.</p>
      ${autoStopNote()}</div>${auto}
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Riwayat</h2><button class="btn secondary sm" id="syncFb">Sinkronkan dengan Facebook</button></div><p class="mute small" style="margin-top:4px">Status diperiksa otomatis tiap 10 menit: video yang sudah tayang jadi “Diposting”, yang dihapus di Facebook kembali “Siap dijadwalkan”.</p>${rows.length ? `<table class="list"><tr><th>Akun</th><th>Teks</th><th>Status</th><th>Tayang</th><th></th></tr>
      ${rows.map((t) => `<tr><td><div class="acc-chip">${avatar(t.account)} ${esc(accName(t.account))}</div></td>
        <td><div class="txt-title">${esc(t.title)}</div><div class="txt-first small">${esc(t.first)}</div></td>
        <td>${t.status === "posted" ? `<span class="badge ok"><span aria-hidden="true">✓</span>Diposting</span>` : `<span class="badge info"><span aria-hidden="true">◷</span>Terjadwal</span>`}</td>
        <td>${t.status === "scheduled" ? esc(when(t.scheduled_for)) : esc(t.updated ? new Date(t.updated + "T12:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "")}</td>
        <td>${t.status === "posted" && t.fb_video_id ? `<a class="btn secondary sm" target="_blank" rel="noopener" href="https://www.facebook.com/reel/${esc(t.fb_video_id)}">Buka di Facebook</a>` : ""}${t.status === "scheduled" ? `<button class="btn danger sm" data-cancelsched="${esc(t.id)}">Batalkan jadwal</button>` : ""}</td></tr>`).join("")}
      </table>` : `<div class="empty"><div class="big">📅</div><h3>Belum ada yang dijadwalkan atau diposting</h3>
        <p>Video berstatus “Siap dijadwalkan” akan muncul di sini setelah dikirim.</p><button class="btn secondary" data-goto="queue">Lihat antrean</button></div>`}</div>`;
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
  $("#autoPlan")?.addEventListener("click", planAuto);
  $("#autoClose")?.addEventListener("click", () => { AUTO = null; autoRes = null; renderPosts(); });
  $("#autoApply")?.addEventListener("click", async () => {
    const n = AUTO.items.filter((p) => p.canSend).length;
    if (!(await ask(`Jadwalkan ${n} video ke Facebook?`, AUTO.items.filter((p) => p.canSend).map((p) => `${accName(p.accountId)}: ${p.atLabel}`).join("\n") + "\n\nVideo diunggah sekarang dan tayang otomatis pada jam itu. Membatalkannya harus lewat Facebook.", `Jadwalkan ${n} video`))) return;
    const btn = $("#autoApply"); btn.disabled = true; btn.textContent = "Mengunggah… jangan tutup halaman ini";
    try { const r = await api("POST", "/api/schedule/apply", { hash: AUTO.hash, confirm: true }); autoRes = r.results; AUTO = null; await load(); }
    catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = "Coba lagi"; }
  });
}

// ---------- Batalkan jadwal ----------
async function cancelSchedule(reelId) {
  let plan;
  try { plan = await api("POST", "/api/publish/cancel-plan", { reelId }); } catch (e) { return toast(e.message, true); }
  const ok = await ask("Batalkan jadwal ini?",
    `${accName(plan.accountId)}: ${plan.firstLine}\nRencana tayang: ${plan.atLabel}\n\nVideo dihapus dari jadwal Facebook dan kembali menjadi “Siap dijadwalkan”. Anda bisa menjadwalkannya lagi nanti.`, "Batalkan jadwal");
  if (!ok) return;
  try { const r = await api("POST", "/api/publish/cancel", { reelId, hash: plan.hash, confirm: true }); await leave(document.querySelector(`[data-cancelsched="${CSS.escape(reelId)}"]`)?.closest(".item")); await load(); toast(r.alreadyGone ? "Video sudah tidak ada di Facebook. Status dikembalikan ke siap dijadwalkan." : "Jadwal dibatalkan. Video kembali siap dijadwalkan."); }
  catch (e) { toast(e.message, true); }
}

// ---------- Dialog jadwalkan / posting satu video ----------
const toWibInput = (iso) => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 16);
async function openPublish(batchId, accountId) {
  const item = S.batches.find((b) => b.id === batchId)?.items.find((i) => i.account_id === accountId);
  const txt = item?.reel_id ? textOf(item.reel_id) : null;
  let opts; try { opts = await api("GET", "/api/publish/options?accountId=" + accountId); } catch (e) { return toast(e.message, true); }
  const f = { mode: "schedule", when: opts.suggestion ? toWibInput(opts.suggestion.at) : "", caption: "Did you know 🫣", tags: [...opts.defaultTags] };
  const d = $("#pub"), body = $("#pubBody");
  const close = () => d.close();
  const head = `<h3>Jadwalkan / posting</h3><p class="mute" style="margin-bottom:10px">${esc(accName(accountId))} · ${esc(txt?.title || "")}: ${esc(txt?.first || "")}</p>`;

  const step1 = (err) => {
    body.innerHTML = head + `
      <div class="seg" role="radiogroup" aria-label="Kapan tayang">
        <label class="${f.mode === "schedule" ? "on" : ""}"><input type="radio" name="m" value="schedule" ${f.mode === "schedule" ? "checked" : ""}> <b>Jadwalkan</b><div class="mute small">Tayang otomatis pada jam pilihan</div></label>
        <label class="${f.mode === "now" ? "on" : ""}"><input type="radio" name="m" value="now" ${f.mode === "now" ? "checked" : ""}> <b>Posting sekarang</b><div class="mute small">Langsung tayang</div></label></div>
      <div id="whenBox" class="${f.mode === "schedule" ? "" : "hide"}"><label class="field"><span class="lbl">Waktu tayang (WIB)${opts.suggestion ? ` · saran slot: ${esc(opts.suggestion.label)}` : ""}</span><input type="datetime-local" id="pWhen" value="${esc(f.when)}"></label></div>
      <label class="field"><span class="lbl">Caption</span><textarea id="pCap" rows="2">${esc(f.caption)}</textarea></label>
      <div class="field"><span class="lbl">Hashtag (maksimal 5)</span><div class="tagpick" id="pTags">${opts.allowedTags.map((t) => `<label class="${f.tags.includes(t) ? "on" : ""}"><input type="checkbox" class="hide" value="${esc(t)}" ${f.tags.includes(t) ? "checked" : ""}>${esc(t)}</label>`).join("")}</div></div>
      ${err ? `<div class="alert bad">${esc(err)}</div>` : ""}
      <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn secondary" id="pCancel">Batal</button><button class="btn primary" id="pReview">Tinjau</button></div>`;
    body.querySelectorAll('input[name=m]').forEach((r) => (r.onchange = () => { f.mode = r.value; f.caption = $("#pCap").value; f.when = $("#pWhen")?.value || f.when; step1(); }));
    body.querySelectorAll("#pTags label").forEach((l) => (l.onclick = (e) => {
      e.preventDefault(); const t = l.querySelector("input").value, on = f.tags.includes(t);
      if (!on && f.tags.length >= 5) return toast("Maksimal 5 hashtag.", true);
      f.tags = on ? f.tags.filter((x) => x !== t) : [...f.tags, t]; l.classList.toggle("on", !on);
    }));
    $("#pCancel").onclick = close;
    $("#pReview").onclick = async () => {
      f.caption = $("#pCap").value; f.when = $("#pWhen")?.value || "";
      if (f.mode === "schedule" && !f.when) return step1("Pilih waktu tayang dulu.");
      try {
        const plan = await api("POST", "/api/publish/plan", { batchId, accountId, at: f.mode === "schedule" ? f.when + ":00+07:00" : undefined, caption: f.caption, tags: f.tags });
        let pg = ""; try { const c = (await api("POST", "/api/fb/check", { accountId }))[0]; pg = c.ok ? c.page_name : ""; if (!c.ok) plan.warnings.push(c.configured ? "Koneksi ke Page gagal: " + c.error : "Page belum tersambung."), plan.canSend = false; } catch (_) {}
        step2(plan, pg);
      } catch (e) { step1(e.message); }
    };
  };

  const step2 = (plan, pageName) => {
    const now = !plan.at;
    body.innerHTML = head + `<div class="review"><dl>
        <dt>Page</dt><dd><b>${esc(pageName || "(belum tersambung)")}</b></dd>
        <dt>Tayang</dt><dd><b>${now ? "Sekarang juga" : esc(plan.atLabel)}</b></dd>
        <dt>Video</dt><dd>${esc(plan.outFile)} (${plan.sizeMB} MB)</dd>
        <dt>Caption</dt><dd style="white-space:pre-wrap">${esc(plan.description)}</dd></dl>
      ${plan.warnings.map((w) => `<div class="alert warn">${esc(w)}</div>`).join("")}
      ${now ? `<div class="alert bad"><b>Tidak bisa ditarik otomatis.</b> Video langsung tayang di Page. Menghapusnya harus lewat Facebook.</div>` : `<div class="alert warn">Video diunggah sekarang dan tayang sendiri pada jam itu. Membatalkan jadwal harus lewat Facebook.</div>`}</div>
      <div class="row" style="margin-top:16px;justify-content:space-between"><button class="btn secondary" id="pBack">Ubah</button>
        <button class="btn ${now ? "danger" : "primary"}" id="pSend" ${plan.canSend ? "" : "disabled"}>${now ? `Posting sekarang ke “${esc(pageName)}”` : `Jadwalkan ${esc(plan.atLabel)}`}</button></div>`;
    $("#pBack").onclick = () => step1();
    $("#pSend").onclick = async () => {
      body.innerHTML = head + `<div class="alert ok" id="pProg">Mengunggah ke Facebook… ini bisa memakan waktu satu menit. Jangan tutup halaman.</div>`;
      try {
        const r = await api("POST", "/api/publish/send", { batchId, accountId, at: plan.at, caption: plan.caption, tags: plan.tags, hash: plan.hash, confirm: true });
        await load();
        body.innerHTML = head + `<div class="alert ok"><b>${r.scheduled ? "Terjadwal." : "Terposting."}</b> Facebook masih memproses video beberapa saat.</div>
          <div class="row" style="margin-top:14px;justify-content:flex-end">${r.scheduled ? "" : `<a class="btn secondary" target="_blank" rel="noopener" href="https://www.facebook.com/reel/${esc(r.videoId)}">Buka di Facebook</a>`}<button class="btn primary" id="pDone">Selesai</button></div>`;
        $("#pDone").onclick = close;
      } catch (e) {
        body.innerHTML = head + `<div class="alert bad"><b>Gagal.</b> ${esc(e.message)}</div><div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn secondary" id="pDone">Tutup</button></div>`;
        $("#pDone").onclick = close;
      }
    };
  };
  step1(); d.showModal();
}

