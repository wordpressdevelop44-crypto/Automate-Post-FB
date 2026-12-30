// ---------- Video mentah ----------
function renderSources() {
  const el = $("#sources");
  let h = `<div class="pagehead"><h2>Video mentah</h2><p>Video latar. Setiap video dipotong berurutan dari awal menjadi potongan 15–17 detik. Satu potongan menjadi satu video. File yang disalin ke folder <b>video-mentah</b> di folder proyek juga diproses sendiri.</p></div>
    <div class="card"><label class="drop" id="drop"><b>Tarik file ke sini</b> atau klik untuk memilih<br><span class="small">mp4, mov, webm, atau mkv</span>
      <input type="file" id="file" accept="video/*" class="hide"></label>
      <div id="uprog" class="mute" style="margin-top:8px"></div><div id="uerr" class="errtxt"></div></div>`;
  if (S.sources.length === 0) h += `<div class="card empty"><div class="big">🎞️</div><h3>Belum ada video mentah</h3><p>Unggah satu video di atas untuk mulai membuat batch.</p></div>`;
  for (const s of S.sources) {
    h += `<div class="card"><div class="row"><div class="grow"><b>${esc(s.name)}</b>
      <div class="mute small">Durasi ${fmt(s.duration)} · ${s.used.length} potongan terpakai · ${s.capacity.segments} tersisa</div></div>
      <div style="text-align:right"><div class="stat">${s.capacity.batches}</div><div class="mute small">batch tersisa</div></div></div>
      <div class="bar" role="img" aria-label="Bagian video yang sudah terpakai">${s.used.map((u) => `<i style="left:${(u.start / s.duration) * 100}%;width:${Math.max(((u.end - u.start) / s.duration) * 100, 0.3)}%"></i>`).join("")}</div>
      <div class="row" style="justify-content:space-between"><div class="mute small">Biru = bagian yang sudah dipakai</div>
        <button class="btn danger sm" data-delsrc="${esc(s.id)}">Hapus</button></div></div>`;
  }
  if (S.sources.length) h = h.replace('<div class="card"><label class="drop"', '<div class="card hide" id="needbox"></div><div class="card"><label class="drop"');
  el.innerHTML = h;
  el.querySelectorAll("[data-delsrc]").forEach((b) => (b.onclick = () => deleteSource(b.dataset.delsrc)));
  renderNeed();
  const drop = $("#drop"), file = $("#file");
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) doUpload(e.dataTransfer.files[0]); };
  file.onchange = () => file.files[0] && doUpload(file.files[0]);
}
async function deleteSource(id) {
  const src = srcOf(id);
  const pending = S.batches.filter((b) => b.source_id === id).flatMap((b) => b.items).filter((i) => i.status !== "rendered").length;
  if (!(await ask(`Hapus video "${src.name}"?`, `File video mentah dihapus permanen.${pending ? `\n\n${pending} video yang belum dirender ikut dihapus; teksnya bisa dipakai lagi.` : ""}\n\nVideo yang sudah dirender atau terjadwal tetap ada, tetapi tidak bisa dirender ulang.`, "Hapus"))) return;
  try { await api("DELETE", "/api/sources/" + id, { confirm: true }); await load(); toast("Video mentah dihapus."); }
  catch (e) { toast(e.message, true); }
}
// Kekurangan teks untuk potongan video yang tersedia.
function needText(list) {
  return list.filter((n) => n.need > 0).map((n) => `${accName(n.account_id)} kurang ${n.need}${n.take < n.need ? ` (daftar reel hanya cukup ${n.take})` : ""}`).join(", ");
}
async function renderNeed() {
  if (!$("#needbox")) return;
  let list;
  try { list = await api("GET", "/api/extract/need"); } catch { return; }
  const box = $("#needbox");
  if (!box) return;
  const total = list.reduce((n, x) => n + x.take, 0);
  box.innerHTML = `<div class="row"><div class="grow"><b>Teks untuk video mentah</b>
    <div class="mute small">${esc(needText(list) || "Stok teks sudah cukup untuk semua potongan.")}</div></div>
    ${total ? `<button class="btn primary" id="needGo">Ekstrak ${total} teks</button>` : ""}</div>`;
  box.classList.remove("hide");
  $("#needGo")?.addEventListener("click", () => startExtraction(""));
}
// Mengekstrak sejumlah kekurangan teks. Dipanggil otomatis setelah unggah, atau lewat tombol di kartu.
async function startExtraction(intro) {
  try {
    const list = await api("GET", "/api/extract/need");
    const total = list.reduce((n, x) => n + x.take, 0);
    if (!total) { if (needText(list)) toast(`${intro}${needText(list)}. Isi daftar reel dulu di tab Ekstrak Teks.`, true); return; }
    const r = await api("POST", "/api/extract/needed", { confirm: true });
    toast(r.launched ? `${intro}Ekstraksi ${total} teks berjalan otomatis.` : "Tugas dibuat, tetapi agy gagal dijalankan.", !r.launched);
    inboxKey = "";
    location.hash = "#extract";
  } catch (e) { toast(`${intro}${e.message}`, true); }
}
function getDuration(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video"); v.preload = "metadata";
    v.onloadedmetadata = () => { URL.revokeObjectURL(v.src); resolve(v.duration); };
    v.onerror = () => reject(new Error("Durasi video tidak bisa dibaca. Coba format mp4 (H.264)."));
    v.src = URL.createObjectURL(file);
  });
}
async function doUpload(file) {
  $("#uerr").textContent = "";
  try {
    const dur = await getDuration(file);
    let uploaded = null;
    await new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("PUT", `/api/upload?name=${encodeURIComponent(file.name)}&duration=${Math.floor(dur)}`);
      x.upload.onprogress = (e) => { if (e.lengthComputable) $("#uprog").textContent = `Mengunggah… ${Math.round((e.loaded / e.total) * 100)}%`; };
      x.onload = () => {
        const j = JSON.parse(x.responseText);
        if (x.status !== 200) return reject(new Error(j.error || "Gagal"));
        $("#uprog").textContent = j.duplicate ? "Video ini sudah pernah diunggah (dikenali dari isinya), tidak dibuat ganda." : "Selesai.";
        if (!j.duplicate) uploaded = j.source.id;
        resolve();
      };
      x.onerror = () => reject(new Error("Unggah gagal."));
      x.send(file);
    });
    await load();
    const added = uploaded && srcOf(uploaded);
    if (added) await startExtraction(`Video ini menghasilkan ${added.capacity.segments} potongan. `);
  } catch (e) { $("#uerr").textContent = e.message; }
}

