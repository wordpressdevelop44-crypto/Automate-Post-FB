// ---------- Kalender ----------
let CAL = null;
const STAGE = {
  scheduled: ["Terjadwal", "◷"], ready: ["Siap jadwal", "✓"], render: ["Perlu render", "↻"], batch: ["Perlu batch", "●"],
  verify: ["Cek teks", "!"], need: ["Butuh teks", "+"], past: ["Lewat", "–"],
};
async function loadCal() { try { CAL = await api("GET", "/api/calendar?days=7"); } catch (e) { CAL = null; } renderCalendar(); if (S.accounts.length) renderOverview(); trackChanges(); }
function renderCalendar() {
  const el = $("#calendar");
  if (!CAL) { el.innerHTML = `<div class="pagehead"><h2>Kalender</h2></div><div class="empty"><p>Memuat kalender…</p></div>`; return; }
  const dayName = (d) => { const x = new Date(d + "T00:00:00Z"); return x.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };
  const rows = CAL.accounts.flatMap((a) => ["pagi", "malam"].map((w) => ({ a, w })));
  const cellOf = (a, d, w) => a.cells.find((c) => c.day === d && c.window === w);
  const grid = `<div class="calwrap"><table class="cal"><tr><th></th>${CAL.days.map((d) => `<th class="${d === CAL.today ? "today" : ""}">${d === CAL.today ? "Hari ini · " : ""}${dayName(d)}</th>`).join("")}</tr>
    ${rows.map(({ a, w }) => `<tr><td class="rowh"><div class="acc-chip">${avatar(a.accountId)}<div>${esc(accName(a.accountId))}<div class="mute small">${w === "pagi" ? "Pagi 03–05" : "Malam 20–22"}</div></div></div></td>
      ${CAL.days.map((d) => { const c = cellOf(a, d, w); if (!c) return "<td></td>"; const s = STAGE[c.stage];
        return `<td><div class="cell ${c.stage}" data-sk="cal:${a.accountId}:${d}:${w}" data-sv="${c.stage}" title="${esc(c.first || s[0])}"><b><span aria-hidden="true">${s[1]}</span> ${s[0]}</b>${c.stage === "past" ? "" : `<span>${c.label.split(", ").pop().replace(" WIB", "")}</span>`}${c.first ? `<small>${esc(c.first)}</small>` : ""}</div></td>`; }).join("")}</tr>`).join("")}</table></div>
    <div class="legend">${["scheduled", "ready", "render", "batch", "verify", "need"].map((k) => `<span><i class="cell ${k}"></i>${STAGE[k][0]}</span>`).join("")}</div>`;
  const T = CAL.totals, N = CAL.needs;
  const byAcc = (k) => N.filter((n) => n[k]).map((n) => `${accName(n.accountId)}: ${n[k]}`).join(" · ");
  const steps = [];
  if (T.need) steps.push({ n: T.need, t: "Ekstrak teks dari reel referensi", d: byAcc("need") + ". Satu kali ekstrak maksimal 10 teks per akun.", go: "extract", btn: "Buka Ekstrak Teks" });
  if (T.verify) steps.push({ n: T.verify, t: "Cek dan simpan teks hasil ekstrak", d: byAcc("verify"), go: "extract", btn: "Buka Ekstrak Teks" });
  if (T.batch) steps.push({ n: T.batch, t: "Buat batch (potong video mentah)", d: byAcc("batch"), go: "queue", btn: "Buka Antrean" });
  if (T.render) steps.push({ n: T.render, t: "Render video", d: byAcc("render"), go: "queue", btn: "Buka Antrean" });
  if (T.ready) steps.push({ n: T.ready, t: "Jadwalkan video yang sudah dirender", d: byAcc("ready") + ". Slot otomatis ada di tab Jadwal & Posting.", go: "posts", btn: "Susun jadwal" });
  const warns = [];
  for (const n of N) { if (!n.hasReference) warns.push(`${accName(n.accountId)} belum punya link referensi yang benar, jadi teksnya tidak bisa diekstrak.`); if (!n.connected) warns.push(`${accName(n.accountId)} belum tersambung ke Page Facebook.`); }
  const lack = CAL.batchesNeeded - CAL.sourceBatches;
  if (lack > 0) warns.push(`Stok video mentah hanya cukup untuk ${CAL.sourceBatches} batch, minggu ini butuh sekitar ${CAL.batchesNeeded}. Unggah ${lack} video mentah lagi di tab Video Mentah.`);
  el.innerHTML = `<div class="pagehead"><h2>Kalender 7 hari</h2><p>Dua slot posting per akun per hari (pagi dan malam, WIB). Warna menunjukkan sudah sampai tahap mana tiap slot.</p></div>
    <div class="card"><h2>Akun yang diikutkan</h2><p class="mute small">Untuk uji coba cukup 2 akun. Nyalakan akun lain di tab Akun saat sudah siap, kalender langsung menghitung ulang.</p>
      <div class="row">${CAL.allAccounts.map((a) => `<span class="badge ${a.active ? "ok" : "idle"}"><span aria-hidden="true">${a.active ? "✓" : "–"}</span>${esc(accName(a.id))}: ${a.active ? "ikut" : "tidak ikut"}</span>`).join("")}</div></div>
    <div class="card">${grid}</div>
    <div class="card"><h2>Siapkan otomatis</h2>
      <p class="mute small">Mengisi teks terverifikasi ke batch yang menunggu, membuat batch baru dari video mentah, lalu merender satu per satu. Tidak mengekstrak teks dan tidak mengirim apa pun ke Facebook.</p>
      <div class="row"><button class="btn primary" id="prep">Siapkan minggu ini</button>${CAL.queue?.on ? `<span class="badge info"><span aria-hidden="true">↻</span>Antrean render berjalan, sisa ${CAL.queue.remaining} video</span><button class="btn secondary sm" id="prepStop">Hentikan antrean</button>` : ""}</div></div>
    <div class="card"><h2>Yang perlu dikerjakan agar 7 hari penuh</h2>
      ${steps.length ? steps.map((s) => `<div class="todo"><span class="badge warn">${s.n}</span><div style="flex:1"><div><b>${esc(s.t)}</b></div><div class="mute small">${esc(s.d)}</div></div><button class="btn secondary sm" data-goto="${s.go}">${s.btn}</button></div>`).join("") : `<div class="done-all"><span aria-hidden="true">✓</span>Semua slot 7 hari sudah terjadwal.</div>`}
      ${warns.map((w) => `<div class="alert warn" style="margin-top:10px"><span aria-hidden="true">!</span> ${esc(w)}</div>`).join("")}</div>`;
}

document.addEventListener("click", async (e) => {
  if (e.target.dataset?.ack) { await api("POST", "/api/events/ack", { reelId: e.target.dataset.ack }); await load(); return toast("Peringatan ditandai sudah dicek."); }
  if (e.target.id === "syncFb") { e.target.disabled = true; try { const r = await api("POST", "/api/sync", {}); await load(); const c = (k) => r.results.filter((x) => x.result === k).length;
      toast(r.skipped ? "Sedang ada proses lain, coba lagi sebentar." : `Sinkron selesai: ${c("posted")} tayang, ${c("removed")} dihapus di Facebook, ${c("error")} gagal dicek.`, !r.skipped && c("error") > 0); } catch (err) { toast(err.message, true); } e.target.disabled = false; return; }
  if (e.target.id === "prepStop") { await api("POST", "/api/prepare/stop", {}); toast("Antrean render dihentikan. Render yang sedang berjalan tetap selesai."); return loadCal(); }
  if (e.target.id !== "prep") return;
  let p; try { p = await api("GET", "/api/prepare/plan"); } catch (err) { return toast(err.message, true); }
  if (!p.fills && !p.newBatches && !p.renders) return toast("Belum ada yang bisa disiapkan. Ekstrak dan simpan teks dulu, atau unggah video mentah.");
  const lines = [];
  if (p.fills) lines.push(`• Isi ${p.fills} slot batch yang menunggu teks`);
  if (p.newBatches) lines.push(`• Buat ${p.newBatches} batch baru dari video mentah`);
  if (p.wantedBatches > p.stock) lines.push(`• Stok video mentah hanya cukup ${p.stock} dari ${p.wantedBatches} batch yang dibutuhkan`);
  lines.push(`• Render ${p.renders} video, satu per satu (sekitar 1 menit tiap video)`);
  if (!(await ask("Siapkan video untuk minggu ini?", lines.join("\n") + "\n\nTidak ada yang dikirim ke Facebook. Penjadwalan tetap Anda lakukan sendiri.", "Mulai siapkan"))) return;
  try { const r = await api("POST", "/api/prepare/run", { confirm: true, hash: p.hash }); await load(); toast(`Selesai disiapkan: ${r.filled} diisi, ${r.created} batch baru, ${r.queued} video antre render.${r.note ? " " + r.note : ""}`); }
  catch (err) { toast(err.message, true); }
});

