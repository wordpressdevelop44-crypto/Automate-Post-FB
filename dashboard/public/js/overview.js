// ---------- Ringkasan ----------
function renderOverview() {
  const items = allItems();
  const n = (k) => items.filter((x) => x.st.k === k).length;
  const todos = [];
  if (n("rendering")) todos.push({ ic: "↻", t: `${n("rendering")} video sedang dirender`, d: "Biarkan berjalan. Halaman memperbarui progres otomatis.", go: "queue", btn: "Lihat progres" });
  if (n("failed")) todos.push({ ic: "✕", t: `${n("failed")} render gagal`, d: "Coba render ulang. Kalau gagal lagi, lihat log di data/renders/.", go: "queue", btn: "Buka antrean" });
  if (n("ready")) todos.push({ ic: "●", t: `${n("ready")} video siap dirender`, d: "Teks sudah terverifikasi dan potongan video sudah dialokasikan.", go: "queue", btn: "Render sekarang" });
  if (n("rendered")) todos.push({ ic: "◷", t: `${n("rendered")} video siap dijadwalkan`, d: "Jadwalkan satu per satu dari Antrean, atau susun jadwal otomatis untuk semuanya di tab Jadwal & Posting.", go: "posts", btn: "Jadwalkan video" });
  for (const a of S.accounts) if (a.health && ["warn", "bad"].includes(a.health.level))
    todos.unshift({ ic: a.health.level === "bad" ? "✕" : "!", t: `Token Facebook ${nameOf(a)}: ${a.health.level === "bad" ? "perlu diganti" : "perlu dicek"}`, d: a.health.message, go: "accounts", btn: "Buka Akun" });
  for (const e of EV.interrupted || []) todos.unshift({ ic: "✕", t: `Pengiriman terputus: ${accName(e.account)}`, d: "Server berhenti saat mengunggah. Video mungkin sudah ada di Facebook tetapi belum terbit. Cek Page Facebook sebelum mengirim ulang.", go: "posts", btn: "Lihat log", ack: e.reelId });
  const waitingFor = (hasRef) => items.filter((x) => x.st.k === "waiting_text" && !!acc(x.i.account_id)?.reference_url === hasRef);
  const w1 = waitingFor(true), w0 = waitingFor(false);
  if (w1.length) todos.push({ ic: "!", t: `${w1.length} slot video menunggu teks`, d: `Akun: ${[...new Set(w1.map((x) => accName(x.i.account_id)))].join(", ")}. Ekstrak teks dari reel referensinya, lalu cek dan simpan.`, go: "extract", btn: "Ekstrak teks" });
  const noRef = S.accounts.filter((a) => a.active !== false && !a.reference_url);
  if (noRef.length) todos.push({ ic: "🔗", t: `${noRef.map((a) => esc(nameOf(a))).join(" dan ")} belum punya link referensi`, d: `${w0.length ? w0.length + " slot video menunggu teks dari akun ini. " : ""}Tanpa link referensi yang benar, teksnya tidak bisa diekstrak. Kirim link reel/halaman referensinya ke asisten.`, go: "accounts", btn: "Lihat akun" });
  const noFb = S.accounts.filter((a) => a.active !== false && !a.fb && a.reference_url);
  if (noFb.length) todos.push({ ic: "⚙", t: `${noFb.length} akun belum tersambung ke Facebook`, d: `${noFb.map((a) => esc(nameOf(a))).join(", ")}. Isi Page ID dan token di tab Akun.`, go: "accounts", btn: "Sambungkan Page" });
  if (S.sources.length === 0) todos.push({ ic: "⇪", t: "Belum ada video mentah", d: "Unggah video latar dulu untuk membuat batch.", go: "sources", btn: "Unggah video" });
  else if (S.accounts.some((a) => a.texts_available > 0) && S.sources.some((s) => s.capacity.batches > 0) && !n("ready"))
    todos.push({ ic: "+", t: "Ada teks terverifikasi yang belum dipakai", d: "Buat batch baru supaya teks itu mendapat potongan video.", go: "queue", btn: "Buat batch" });

  const stages = (id) => {
    const its = items.filter((x) => x.i.account_id === id && x.i.reel_id);
    const c = (f) => its.filter(f).length;
    return [S.accounts.find((a) => a.id === id).texts_available, c((x) => x.st.k === "ready" || x.st.k === "rendering" || x.st.k === "failed"), c((x) => x.st.k === "rendered"), c((x) => x.st.k === "scheduled"), c((x) => x.st.k === "posted")];
  };
  const cell = (v) => `<td class="n ${v ? "" : "zero"}">${v}</td>`;

  $("#overview").innerHTML = `
    <div class="pagehead"><h2>Ringkasan</h2><p>Satu pandangan untuk tahu apa yang perlu Anda lakukan sekarang.</p></div>
    ${autoCardHtml()}
    <div class="card"><h2>Langkah berikutnya</h2>
      ${todos.length ? todos.map((t, k) => `<div class="todo"><span class="ic" aria-hidden="true">${t.ic}</span>
        <div class="grow"><b>${t.t}</b><div class="mute small">${t.d}</div></div>
        <button class="btn ${k === 0 ? "primary" : "secondary"}" data-goto="${t.go}">${t.btn}</button>${t.ack ? `<button class="btn link sm" data-ack="${esc(t.ack)}">Sudah saya cek</button>` : ""}</div>`).join("")
        : `<div class="done-all"><span aria-hidden="true" style="font-size:22px">✓</span> Semua beres. Tidak ada yang perlu dikerjakan sekarang.</div>`}
    </div>
    ${chartsHtml()}
    <div class="card"><h2>Alur per akun</h2><p class="sub">Berapa video di tiap tahap: teks → render → jadwal → posting.</p>
      <table class="pipe"><tr><th>Akun</th><th>Teks belum dipakai</th><th>Antre render</th><th>Siap dijadwalkan</th><th>Terjadwal</th><th>Diposting</th><th>Facebook</th></tr>
      ${S.accounts.map((a) => `<tr><td><div class="acc-chip">${avatar(a.id)} ${esc(nameOf(a))}</div></td>${stages(a.id).map(cell).join("")}
        <td>${a.fb ? `<span class="badge ok"><span aria-hidden="true">✓</span>Tersambung</span>` : `<span class="badge idle"><span aria-hidden="true">–</span>Belum</span>`}</td></tr>`).join("")}
      </table></div>`;
}


// ---------- Saklar utama Otomatis ----------
let AUTOINFO = null;
const autoAny = () => AUTOINFO && (AUTOINFO.autoReview || AUTOINFO.autoProduce || AUTOINFO.autoSchedule);
function autoCardHtml() {
  if (!AUTOINFO) return "";
  const on = [AUTOINFO.autoReview, AUTOINFO.autoProduce, AUTOINFO.autoSchedule].filter(Boolean).length;
  const items = allItems(), n = (...k) => items.filter((x) => k.includes(x.st.k)).length;
  const steps = [
    ["Teks", AUTOINFO.extracting ? "sedang diekstrak" : `${AUTOINFO.needText} masih kurang`],
    ["Render", `${n("rendering")} berjalan · ${n("ready")} antre · ${n("failed")} gagal`],
    ["Jadwal", `${AUTOINFO.sending ? "sedang mengunggah · " : ""}${n("rendered")} menunggu`],
    ["Facebook", `${S.texts.filter((t) => t.status === "scheduled").length} terjadwal · ${S.texts.filter((t) => t.status === "posted").length} diposting`],
  ];
  const badgeHtml = on === 3 ? `<span class="badge ok"><span aria-hidden="true">✓</span>Menyala</span>` : on ? `<span class="badge warn"><span aria-hidden="true">!</span>Sebagian (${on} dari 3)</span>` : `<span class="badge idle"><span aria-hidden="true">–</span>Mati</span>`;
  return `<div class="card"><div class="row" style="justify-content:space-between"><div class="row"><h2 style="margin:0">Otomatis</h2>${badgeHtml}</div>
      <div class="row">${on < 3 ? `<button class="btn primary" id="autoOn">Nyalakan</button>` : ""}${on || AUTOINFO.extracting || n("rendering") ? `<button class="btn danger" id="autoOff">Berhenti</button>` : ""}</div></div>
    <p class="mute small">Unggah video mentah, lalu teks, render, dan jadwal posting berjalan sendiri.</p>
    <table class="list">${steps.map(([a, b]) => `<tr><td><b>${a}</b></td><td>${b}</td></tr>`).join("")}</table>
    ${AUTOINFO.warnings.map((w) => `<div class="alert warn"><b>${esc(w.title)}</b><div class="small">${esc(w.text)}</div><button class="btn link sm" data-goto="${w.go}">Buka</button></div>`).join("")}</div>`;
}
async function loadAuto() {
  try {
    const before = JSON.stringify(AUTOINFO);
    AUTOINFO = await api("GET", "/api/auto");
    // Saat otomatis menyala, server mengubah data sendiri: muat ulang angka di halaman.
    if (!$("#overview").classList.contains("hide") && (autoAny() || before !== JSON.stringify(AUTOINFO))) await refreshQueue();
  } catch (e) { /* abaikan saat server berhenti */ }
}
document.addEventListener("click", async (e) => {
  const id = e.target.closest("#autoOn, #autoOff")?.id;
  if (!id) return;
  try {
    if (id === "autoOff") {
      await api("POST", "/api/auto", { on: false });
      toast("Otomatis dihentikan. Unggahan yang sedang berjalan ke Facebook diselesaikan dulu.");
    } else {
      const { items } = await api("GET", "/api/schedule/auto-preview");
      const now = items.length ? `Sekarang ${items.length} video akan langsung dikirim:\n${items.slice(0, 8).map((p) => `${accName(p.accountId)}: ${p.atLabel}`).join("\n")}${items.length > 8 ? "\n…" : ""}` : "Belum ada video siap dikirim sekarang.";
      if (!(await ask("Nyalakan mode Otomatis?", `Teks diekstrak, video dirender, lalu diposting terjadwal ke Page Facebook tanpa Anda tinjau.\n\n${now}`, "Nyalakan"))) return;
      const r = await api("POST", "/api/auto", { on: true, confirm: true });
      toast(`Otomatis menyala. ${r.extraction}`);
    }
    await loadAuto(); await load();
  } catch (err) { toast(err.message, true); }
});
