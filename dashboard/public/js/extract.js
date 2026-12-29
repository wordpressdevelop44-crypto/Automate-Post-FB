// ---------- Ekstrak teks (agy) ----------
let AUTOREVIEW = false, INBOX = [], inboxKey = "", INDEXSUM = [], IDXMSG = "", EXMSG = "";
async function loadInbox() {
  try {
    let cfg;
    [INBOX, INDEXSUM, cfg] = await Promise.all([api("GET", "/api/inbox"), api("GET", "/api/index"), api("GET", "/api/settings")]);
    AUTOREVIEW = cfg.autoReview;
    const key = JSON.stringify([INBOX.map((j) => [j.job.id, j.status, j.log.length, j.items.map((i) => i.index), j.index?.accepted]), INDEXSUM, AUTOREVIEW]);
    if (key !== inboxKey) { inboxKey = key; renderExtract(); }
  } catch (e) { /* abaikan saat server berhenti */ }
}
const JOB_BADGE = { ready: ["info", "●", "Hasil siap ditinjau"], error: ["bad", "✕", "Hasil bermasalah"], running: ["info", "↻", "agy sedang bekerja…"], failed: ["bad", "✕", "Gagal"], waiting: ["idle", "•", "Menunggu agy"] };
// Kartu "Daftar reel" untuk akun yang dipilih: ringkasan, kumpulkan (login), tempel link, ekspor.
function renderIdxBox() {
  const box = $("#idxbox");
  const accId = $("#exAcc")?.value;
  if (!box || !accId) return;
  const acc = S.accounts.find((a) => a.id === accId);
  const s = INDEXSUM.find((x) => x.account_id === accId) || { count: 0, remaining: 0, complete: false, collected: "", source: "" };
  const running = INBOX.some((j) => j.job.kind === "index" && j.job.account_id === accId && ["running", "waiting"].includes(j.status));
  box.innerHTML = `<div class="row"><div class="grow"><b>Daftar reel</b>
      <div class="mute small">${s.count ? `${s.count} reel · ${s.remaining} belum diekstrak · ${s.complete ? "lengkap" : "belum tentu lengkap"} · ${s.source === "agy" ? "dikumpulkan agy" : "dari impor manual"}${s.collected ? " · " + esc(s.collected) : ""}` : "Belum ada daftar untuk akun ini."}</div></div>
      <button class="btn secondary sm" id="idxStart" ${acc?.reference_url && !running ? "" : "disabled"}>Kumpulkan daftar (butuh login)</button>
      <button class="btn secondary sm" id="idxExport" ${s.count ? "" : "disabled"}>Salin daftar</button></div>
    <details style="margin-top:8px"><summary class="mute small" style="cursor:pointer">Tempel link reel manual / impor dari mesin lain</summary>
      <textarea id="idxText" rows="4" class="wide" placeholder="Satu link atau ID per baris, mis. https://www.facebook.com/reel/1234567890123"></textarea>
      <div class="row" style="margin-top:6px"><label>Urutan <select id="idxOrder"><option value="oldest">Tertua di atas (seperti hasil Salin daftar)</option><option value="newest">Terbaru di atas (seperti tab Reels)</option></select></label>
      <button class="btn secondary sm" id="idxImport">Tambahkan ke daftar</button></div></details>
    <div id="idxmsg" class="mute small" style="margin-top:6px">${esc(IDXMSG)}</div>`;
  $("#idxStart").onclick = async () => {
    if (!(await ask("Kumpulkan daftar dengan akun login?", "agy memakai Chrome yang sudah login Facebook untuk scroll tab Reels pelan-pelan. Hanya ID reel yang disimpan. Lakukan jarang.", "Kumpulkan daftar"))) return;
    IDXMSG = ""; $("#idxmsg").textContent = "Membuat tugas…";
    try { const r = await api("POST", "/api/index/start", { accountId: accId }); IDXMSG = r.launched ? "agy dijalankan. Progres tampil di bawah." : "Tugas dibuat, tetapi agy gagal dijalankan."; $("#idxmsg").textContent = IDXMSG; inboxKey = ""; await loadInbox(); }
    catch (e) { IDXMSG = e.message; $("#idxmsg").textContent = IDXMSG; }
  };
  $("#idxExport").onclick = async () => {
    try {
      const r = await api("GET", "/api/index/export?accountId=" + encodeURIComponent(accId));
      await navigator.clipboard.writeText(r.text);
      IDXMSG = "Daftar disalin ke clipboard. Tempel di dashboard mesin lain (urutan: tertua di atas)."; $("#idxmsg").textContent = IDXMSG;
    } catch (e) { IDXMSG = e.message; $("#idxmsg").textContent = IDXMSG; }
  };
  $("#idxImport").onclick = async () => {
    try {
      const r = await api("POST", "/api/index/import", { accountId: accId, text: $("#idxText").value, order: $("#idxOrder").value });
      IDXMSG = `${r.added} reel baru, total ${r.total}.${r.rejected ? ` ${r.rejected} baris diabaikan (bukan link reel).` : ""}`; $("#idxmsg").textContent = IDXMSG;
      inboxKey = ""; await loadInbox();
    } catch (e) { IDXMSG = e.message; $("#idxmsg").textContent = IDXMSG; }
  };
}
function renderExtract() {
  const el = $("#extract");
  const usable = S.accounts.filter((a) => a.reference_url || (INDEXSUM.find((x) => x.account_id === a.id)?.count || 0) > 0 || a.active !== false);
  const prevAcc = $("#exAcc")?.value;
  let h = `<div class="pagehead"><h2>Ekstrak teks</h2><p>Dua tahap: (1) daftar link reel dikumpulkan sesekali dengan Chrome yang login, (2) teks dibaca lewat link langsung di browser bersih tanpa login. Anda cek hasilnya dulu sebelum disimpan.</p></div>
    <div class="card"><div class="row">
      <label>Akun <select id="exAcc">${usable.map((a) => `<option value="${a.id}" ${a.id === prevAcc ? "selected" : ""}>${esc(nameOf(a))} · ${esc(a.reference_page || "referensi")}</option>`).join("")}</select></label>
    </div>
    <div id="idxbox" style="margin-top:12px"></div></div>
    <div class="card"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="autoReview" ${AUTOREVIEW ? "checked" : ""}> <b>Review otomatis</b></label>
      <p class="mute small">Tiap reel difoto, dibaca dua kali oleh model berbeda, lalu dibandingkan. Yang cocok langsung tersimpan sebagai terverifikasi tanpa Anda cek. Yang gagal setelah 3 kali pengambilan dilewati.</p></div>
    <div class="card"><div class="row">
      <label>Jumlah video <input id="exCount" type="number" min="1" max="10" value="3" style="width:70px"></label>
      <button class="btn primary" id="exStart" ${usable.length ? "" : "disabled"}>Baca teks dari daftar (tanpa login)</button>
      <button class="btn secondary" id="exAll" ${usable.length ? "" : "disabled"}>Ekstrak semua</button></div>
      <div id="exmsg" class="mute small" style="margin-top:8px">${esc(EXMSG)}</div>
      <details style="margin-top:10px"><summary class="mute small" style="cursor:pointer">Cara kerja</summary>
        <p class="mute small">Tombol mengambil reel tertua dari daftar yang belum diekstrak, lalu menjalankan agy di latar belakang dengan browser bersih <code>chrome-anon</code> (tanpa login; pop-up login hanya ditutup). Jika muncul CAPTCHA atau dinding login, agy berhenti. “Ekstrak semua” mengerjakan seluruh sisa daftar, 10 reel per tugas, dan berhenti sendiri bila satu tugas tidak lengkap. Password tidak pernah lewat dashboard. Halaman memeriksa progres tiap 5 detik.</p>
        <p class="mute small">Setup sekali per mesin: <code>agy mcp add chrome-anon -- npx.cmd -y chrome-devtools-mcp@latest --isolated --headless</code></p></details></div>`;
  // Tugas yang sudah selesai tanpa sisa hasil dilipat jadi riwayat, supaya yang aktif tidak tertutup.
  const isHist = (j) => (j.job.kind === "index" ? (j.index?.accepted || !["running", "waiting", "ready"].includes(j.status)) : j.items.length === 0) && !["running", "waiting"].includes(j.status);
  const hist = INBOX.filter(isHist), active = INBOX.filter((j) => !isHist(j));
  if (INBOX.length === 0) h += `<div class="card empty"><div class="big">📝</div><h3>Belum ada tugas ekstraksi</h3><p>Pilih akun, kumpulkan atau tempel daftar reel, lalu klik “Baca teks dari daftar”.</p></div>`;
  else if (active.length === 0) h += `<div class="card empty"><div class="big">✓</div><h3>Tidak ada hasil yang menunggu dicek</h3><p>Semua hasil sudah diproses. Mulai ekstraksi baru kalau butuh teks tambahan.</p></div>`;
  if (hist.length) h += `<details class="card"><summary style="cursor:pointer"><b>Riwayat tugas selesai (${hist.length})</b></summary>
    <table class="list" style="margin-top:10px">${hist.map((j) => { const jb = JOB_BADGE[j.status] || ["idle", "•", j.status]; const done = j.status === "ready" ? ["ok", "✓", "Selesai diproses"] : jb;
      return `<tr><td>${esc(accName(j.job.account_id))} · ${j.job.kind === "index" ? "daftar reel" : j.job.count + " video"}</td><td class="mute small">${new Date(j.job.created).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
      <td><span class="badge ${done[0]}"><span aria-hidden="true">${done[1]}</span>${done[2]}</span>${j.error ? `<div class="errtxt">${esc(j.error)}</div>` : ""}${j.job.summary ? `<div class="mute small">${esc(j.job.summary)}</div>` : ""}${j.job.chain_note ? `<div class="mute small">${esc(j.job.chain_note)}</div>` : ""}</td></tr>`; }).join("")}</table></details>`;
  for (const j of active) {
    const jb = JOB_BADGE[j.status] || ["idle", "•", j.status];
    const isIdx = j.job.kind === "index";
    h += `<div class="card"><div class="row"><div class="grow"><b>${esc(accName(j.job.account_id))} · ${isIdx ? "kumpulkan daftar reel" : j.job.count + " video"}</b>
      <div class="mute small">Tugas ${esc(j.job.id)} · ${new Date(j.job.created).toLocaleString("id-ID")}</div></div>
      <span class="badge ${jb[0]}"><span aria-hidden="true">${jb[1]}</span>${jb[2]}</span>
      ${j.status === "running" ? `<button class="btn secondary sm" data-cancel="${j.job.id}">Batalkan</button>` : ""}</div>`;
    if (j.job.chain && j.status === "running") h += `<p class="mute small">Ekstrak semua aktif: tugas berikutnya dibuat otomatis setelah ini selesai.</p>`;
    if (j.job.summary) h += `<p class="mute small">${esc(j.job.summary)}</p>`;
    if (j.job.chain_note) h += `<p class="mute small">${esc(j.job.chain_note)}</p>`;
    if (j.status === "running") h += `<p class="mute small">Biasanya beberapa menit. Anda boleh pindah tab, proses jalan terus.</p>`;
    if (j.status === "waiting") h += `<p class="mute small">Belum ada hasil (tugas lama tanpa proses latar belakang).</p>`;
    if (j.status === "error" || j.status === "failed") h += `<div class="errtxt">${esc(j.error)}</div>`;
    if (j.log) h += `<details style="margin-top:6px"><summary class="mute small" style="cursor:pointer">Keluaran agy</summary><pre class="log">${esc(j.log)}</pre></details>`;
    if (isIdx && j.status === "ready" && j.index) {
      h += `<p>agy menemukan <b>${j.index.count}</b> reel. ${j.index.reached_end ? `<span class="badge ok"><span aria-hidden="true">✓</span>Sampai ujung daftar</span>` : `<span class="badge warn"><span aria-hidden="true">!</span>Belum sampai ujung</span>`}</p>
        ${j.index.notes ? `<div class="mute small">Catatan agy: ${esc(j.index.notes)}</div>` : ""}
        <div class="row" style="margin-top:10px;justify-content:space-between"><button class="btn primary" data-idx-ok="${j.job.id}">Simpan ke daftar</button>
        <button class="btn danger sm" data-idx-no="${j.job.id}">Buang hasil ini</button></div><div class="errtxt" data-idx-msg></div>`;
    } else if (j.status === "ready" && j.items.length === 0) h += `<p class="mute small">Semua hasil tugas ini sudah diproses.</p>`;
    for (const i of j.items) {
      h += `<div class="item-ex exitem" data-job="${j.job.id}" data-idx="${i.index}">
        <div class="row"><b>Video ${i.index + 1}</b>
          ${i.source_url ? `<a href="${esc(i.source_url)}" target="_blank" rel="noopener noreferrer">Buka reel asli</a>` : '<span class="mute">Tautan tidak ada</span>'}
          ${i.confident ? `<span class="badge ok"><span aria-hidden="true">✓</span>agy yakin</span>` : `<span class="badge warn"><span aria-hidden="true">!</span>agy ragu, cek teliti</span>`}</div>
        ${i.notes ? `<div class="mute small">Catatan agy: ${esc(i.notes)}</div>` : ""}
        <label class="field"><span class="lbl">Judul</span><input class="f-title wide" value="${esc(i.title)}"></label>
        <label class="field"><span class="lbl">Isi (satu baris per butir)</span><textarea class="f-lines" rows="${Math.max(4, i.lines.length + 1)}">${esc(i.lines.join("\n"))}</textarea></label>
        <label class="field"><span class="lbl">Penutup (opsional)</span><textarea class="f-outro" rows="2">${esc(i.outro.join("\n"))}</textarea></label>
        <div class="row" style="margin-top:12px;justify-content:space-between">
          <button class="btn primary" data-ok>Simpan teks (sudah saya cek)</button>
          <span class="row"><button class="btn secondary sm" data-no>Coba ekstrak lagi</button>
          <button class="btn danger sm" data-skip>Lewati selamanya</button></span></div><div class="errtxt" data-msg></div></div>`;
    }
    h += `</div>`;
  }
  el.innerHTML = h;
  renderIdxBox();
  $("#exAcc")?.addEventListener("change", renderIdxBox);
  el.querySelectorAll("[data-idx-ok]").forEach((b) => (b.onclick = async () => {
    try { const r = await api("POST", "/api/index/accept", { job: b.dataset.idxOk }); toast(`Daftar disimpan: ${r.added} baru, total ${r.total}.`); inboxKey = ""; await loadInbox(); }
    catch (e) { b.closest(".card").querySelector("[data-idx-msg]").textContent = e.message; }
  }));
  el.querySelectorAll("[data-idx-no]").forEach((b) => (b.onclick = async () => {
    if (!(await ask("Buang hasil daftar ini?", "Daftar tidak disimpan. Anda bisa mengumpulkan ulang nanti.", "Buang hasil"))) return;
    try { await api("POST", "/api/index/reject", { job: b.dataset.idxNo }); inboxKey = ""; await loadInbox(); } catch (e) { toast(e.message, true); }
  }));
  $("#autoReview").onchange = async (e) => {
    const on = e.target.checked;
    if (on && !(await ask("Nyalakan review otomatis?", "Teks yang lolos langsung tersimpan dan siap dipakai, tanpa Anda cek dulu.", "Nyalakan"))) { e.target.checked = false; return; }
    try { await api("POST", "/api/settings", { autoReview: on }); inboxKey = ""; await load(); await loadInbox(); } catch (err) { toast(err.message, true); }
  };
  $("#exStart")?.addEventListener("click", async () => {
    EXMSG = ""; $("#exmsg").textContent = "Membuat tugas…";
    try {
      const r = await api("POST", "/api/extract/start", { accountId: $("#exAcc").value, count: Number($("#exCount").value) });
      EXMSG = r.launched ? "agy dijalankan di latar belakang (tanpa login). Progres tampil di bawah." : "Tugas dibuat, tetapi agy gagal dijalankan."; $("#exmsg").textContent = EXMSG;
      inboxKey = ""; await loadInbox();
    } catch (e) { EXMSG = e.message; $("#exmsg").textContent = EXMSG; }
  });
  $("#exAll")?.addEventListener("click", async () => {
    const accountId = $("#exAcc").value;
    if (!(await ask("Ekstrak semua reel tersisa?", "agy membaca seluruh sisa daftar, 10 reel per tugas, tanpa perlu diklik lagi. Bisa lama, dan Facebook mungkin membatasi bila terlalu banyak. Hasil tetap Anda cek sebelum disimpan. Berhenti lewat tombol Batalkan.", "Ekstrak semua"))) return;
    EXMSG = ""; $("#exmsg").textContent = "Membuat tugas…";
    try {
      const r = await api("POST", "/api/extract/all", { accountId });
      EXMSG = r.launched ? "Ekstrak semua berjalan. Progres tampil di bawah." : "Tugas dibuat, tetapi agy gagal dijalankan."; $("#exmsg").textContent = EXMSG;
      inboxKey = ""; await loadInbox();
    } catch (e) { EXMSG = e.message; $("#exmsg").textContent = EXMSG; }
  });
  el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
    if (!(await ask("Batalkan ekstraksi?", "agy dihentikan. Hasil yang belum disimpan tidak akan masuk.", "Batalkan ekstraksi"))) return;
    try { await api("POST", "/api/extract/cancel", { job: b.dataset.cancel }); inboxKey = ""; await loadInbox(); } catch (e) { toast(e.message, true); }
  }));
  el.querySelectorAll(".item-ex").forEach((box) => {
    const job = box.dataset.job, index = Number(box.dataset.idx), msg = box.querySelector("[data-msg]");
    box.querySelector("[data-ok]").onclick = async () => {
      const src = INBOX.find((x) => x.job.id === job).items.find((x) => x.index === index);
      const edits = { source_url: src.source_url, title: box.querySelector(".f-title").value, lines: box.querySelector(".f-lines").value.split("\n"), outro: box.querySelector(".f-outro").value.split("\n"), notes: src.notes };
      try { await api("POST", "/api/inbox/accept", { job, index, edits }); await load(); inboxKey = ""; await loadInbox(); toast("Teks disimpan sebagai terverifikasi."); }
      catch (e) { msg.textContent = e.message; }
    };
    box.querySelector("[data-no]").onclick = async () => {
      if (!(await ask("Coba ekstrak lagi nanti?", "Hasil ini dibuang, dan reel ini diambil lagi pada ekstraksi berikutnya.", "Buang dan coba lagi"))) return;
      try { await api("POST", "/api/inbox/reject", { job, index }); inboxKey = ""; await loadInbox(); } catch (e) { msg.textContent = e.message; }
    };
    box.querySelector("[data-skip]").onclick = async () => {
      if (!(await ask("Lewati reel ini selamanya?", "Hasil ini dibuang, dan reel ini tidak akan diekstrak lagi.", "Lewati selamanya"))) return;
      try { await api("POST", "/api/inbox/reject", { job, index, skip: true }); inboxKey = ""; await loadInbox(); } catch (e) { msg.textContent = e.message; }
    };
  });
}

