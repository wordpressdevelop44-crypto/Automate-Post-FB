// ---------- Antrean ----------
function videoActions(b, i, st) {
  const d = `data-b="${b.id}" data-a="${i.account_id}"`;
  if (st.k === "rendering") return `<button class="btn secondary sm" data-rcancel ${d}>Batalkan render</button>`;
  if (["rendered", "posted"].includes(st.k)) {
    const u = `/out/${b.id}-${i.account_id}.mp4`;
    return `${st.k === "rendered" ? `<button class="btn primary sm" data-publish ${d}>Jadwalkan / posting</button>` : ""}<a class="btn secondary sm" href="${u}" target="_blank" rel="noopener">▶ Putar</a>${st.k === "rendered" ? `<button class="btn link sm" data-render ${d}>Render ulang</button>` : ""}`;
  }
  if (st.k === "scheduled") return `<a class="btn secondary sm" href="/out/${b.id}-${i.account_id}.mp4" target="_blank" rel="noopener">▶ Putar</a><button class="btn danger sm" data-cancelsched="${esc(i.reel_id)}">Batalkan jadwal</button>`;
  if (st.k === "ready" || st.k === "failed") return `<button class="btn primary sm" data-render ${d}>Render video</button>`;
  return `<span class="mute small">Butuh teks dulu</span>`;
}
function renderQueue() {
  const hasSrc = S.sources.length > 0;
  let h = `<div class="pagehead"><h2>Antrean batch</h2><p>Satu batch = satu potongan video untuk tiap akun yang ikut jadwal.</p></div>
    <div class="card"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="autoProduce" ${S.autoProduce ? "checked" : ""}> <b>Buat video otomatis</b></label>
      <p class="mute small">Begitu teks tersedia, batch dibuat dan video dirender satu per satu tanpa klik. Menghentikan antrean atau menghapus batch mematikan saklar ini. Tidak ada yang dikirim ke Facebook.</p></div>
    <div class="card"><div class="row"><div class="grow"><b>Buat batch baru</b>
      <div class="mute small">Teks terverifikasi yang belum dipakai akan otomatis dipasangkan.</div></div>`;
  if (hasSrc) h += `<select id="newSrc" aria-label="Video mentah">${S.sources.map((s) => `<option value="${s.id}" ${s.capacity.batches ? "" : "disabled"}>${esc(s.name)} (${s.capacity.batches} batch)</option>`).join("")}</select>
      <button class="btn primary" id="newBatch">Buat batch</button>`;
  h += `</div>${hasSrc ? "" : `<div class="empty"><div class="big">🎬</div><h3>Belum ada video mentah</h3><p>Batch dibuat dari video latar. Unggah satu dulu.</p><button class="btn primary" data-goto="sources">Unggah video mentah</button></div>`}</div>`;

  if (hasSrc && S.batches.length === 0) h += `<div class="card empty"><div class="big">🗂️</div><h3>Belum ada batch</h3><p>Pilih video mentah di atas lalu klik “Buat batch”.</p></div>`;
  const openFirst = S.batches.length ? S.batches[S.batches.length - 1].id : null;
  for (const b of [...S.batches].reverse()) {
    const src = srcOf(b.source_id);
    const counts = b.items.map((i) => itemStatus(i));
    const summary = [["posted", "diposting"], ["scheduled", "terjadwal"], ["rendered", "siap dijadwalkan"], ["rendering", "dirender"], ["ready", "siap render"], ["failed", "gagal"], ["waiting_text", "menunggu teks"]]
      .map(([k, l]) => [counts.filter((c) => c.k === k).length, l]).filter(([c]) => c).map(([c, l]) => `${c} ${l}`).join(" · ");
    const deletable = b.items.every((i) => ["ready", "waiting_text", "failed"].includes(i.status));
    h += `<details class="card batch" ${b.id === openFirst || b.items.some((i) => i.status === "rendering") ? "open" : ""}><summary>
        <span class="chev" aria-hidden="true">▶</span><div class="grow"><b>${esc(src?.name ?? "Video mentah")}</b>
        <div class="mute small">Batch ${esc(b.id)} · dibuat ${new Date(b.created).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div></div>
        <span class="mute small">${summary}</span></summary>
      <div class="items">${b.items.map((i) => {
        const st = itemStatus(i), t = i.reel_id ? textOf(i.reel_id) : null;
        return `<div class="item">
          <div class="acc-chip">${avatar(i.account_id)}<div>${esc(accName(i.account_id))}<div class="mute small" style="font-weight:400">${fmt(i.start)}–${fmt(i.end)} · ${i.end - i.start} dtk</div></div></div>
          <div>${t ? `<div class="txt-title">${esc(t.title)}</div><div class="txt-first">${esc(t.first)}</div>` : `<div class="mute">Belum ada teks untuk akun ini.</div>`}</div>
          <div>${badge(st, b.id + ":" + i.account_id)}${st.k === "rendering" ? `<div class="meter" role="progressbar" aria-valuenow="${i.progress ? Math.round((i.progress.done / i.progress.total) * 100) : 0}" aria-valuemin="0" aria-valuemax="100"><b style="width:${i.progress ? Math.round((i.progress.done / i.progress.total) * 100) : 3}%"></b></div>` : ""}
            ${st.k === "failed" ? `<div class="errtxt">${esc(i.error || "Render berhenti sebelum selesai.")}</div>` : ""}</div>
          <div class="act">${videoActions(b, i, st)}</div></div>`;
      }).join("")}</div>
      ${deletable ? `<div class="danger-zone"><button class="btn danger sm" data-del="${b.id}">Hapus batch ini</button></div>` : ""}</details>`;
  }
  $("#queue").innerHTML = h;
  $("#autoProduce").onchange = async (e) => {
    const on = e.target.checked;
    if (on && !(await ask("Nyalakan buat video otomatis?", "Teks terverifikasi yang belum dipakai langsung dibuatkan batch dan dirender.", "Nyalakan"))) { e.target.checked = false; return; }
    try { await api("POST", "/api/settings", { autoProduce: on }); await load(); } catch (err) { toast(err.message, true); }
  };

  $("#newBatch")?.addEventListener("click", async () => {
    try { await api("POST", "/api/batches", { sourceId: $("#newSrc").value }); await load(); toast("Batch dibuat."); }
    catch (e) { toast(e.message, true); }
  });
  document.querySelectorAll("#queue [data-render]").forEach((b) => (b.onclick = async (e) => {
    e.preventDefault();
    try { await api("POST", "/api/render", { batchId: b.dataset.b, accountId: b.dataset.a }); await refreshQueue(); toast("Render dimulai."); }
    catch (err) { toast(err.message, true); }
  }));
  document.querySelectorAll("#queue [data-cancelsched]").forEach((b) => (b.onclick = () => cancelSchedule(b.dataset.cancelsched)));
  document.querySelectorAll("#queue [data-publish]").forEach((b) => (b.onclick = () => openPublish(b.dataset.b, b.dataset.a)));
  document.querySelectorAll("#queue [data-rcancel]").forEach((b) => (b.onclick = async () => {
    if (!(await ask("Batalkan render?", "Proses render video ini dihentikan. Anda bisa mulai lagi kapan saja.", "Batalkan render"))) return;
    try { await api("POST", "/api/render/cancel", { batchId: b.dataset.b, accountId: b.dataset.a }); await refreshQueue(); }
    catch (err) { toast(err.message, true); }
  }));
  document.querySelectorAll("#queue [data-del]").forEach((b) => (b.onclick = async () => {
    if (!(await ask("Hapus batch ini?", "Potongan video yang dialokasikan dibebaskan lagi. Teks tidak hilang.", "Hapus batch"))) return;
    try { await api("DELETE", "/api/batches/" + b.dataset.del); await leave(b.closest(".card")); await load(); } catch (e) { toast(e.message, true); }
  }));
}
async function refreshQueue() { try { S = await api("GET", "/api/state"); renderQueue(); renderOverview(); renderPosts(); updateCounts(); trackChanges(); } catch (e) {} }
setInterval(() => { if (S.batches.some((b) => b.items.some((i) => i.status === "rendering"))) refreshQueue(); }, 3000);

