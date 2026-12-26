// ---------- Video mentah ----------
function renderSources() {
  const el = $("#sources");
  let h = `<div class="pagehead"><h2>Video mentah</h2><p>Video latar. Setiap video dipotong jadi beberapa batch dengan jarak aman supaya potongan tidak tumpang tindih.</p></div>
    <div class="card"><label class="drop" id="drop"><b>Tarik file ke sini</b> atau klik untuk memilih<br><span class="small">mp4, mov, webm, atau mkv</span>
      <input type="file" id="file" accept="video/*" class="hide"></label>
      <div id="uprog" class="mute" style="margin-top:8px"></div><div id="uerr" class="errtxt"></div></div>`;
  if (S.sources.length === 0) h += `<div class="card empty"><div class="big">🎞️</div><h3>Belum ada video mentah</h3><p>Unggah satu video di atas untuk mulai membuat batch.</p></div>`;
  for (const s of S.sources) {
    h += `<div class="card"><div class="row"><div class="grow"><b>${esc(s.name)}</b>
      <div class="mute small">Durasi ${fmt(s.duration)} · ${s.used.length} potongan terpakai</div></div>
      <div style="text-align:right"><div class="stat">${s.capacity.batches}</div><div class="mute small" title="Batas atas. Alokator bisa menolak bila potongan aman tidak cukup.">batch tersisa (maks.)</div></div></div>
      <div class="bar" role="img" aria-label="Bagian video yang sudah terpakai">${s.used.map((u) => `<i style="left:${(u.start / s.duration) * 100}%;width:${Math.max(((u.end - u.start) / s.duration) * 100, 0.3)}%"></i>`).join("")}</div>
      <div class="mute small">Biru = bagian yang sudah dipakai</div>
      <details style="margin-top:12px"><summary class="mute" style="cursor:pointer">Pengaturan potongan</summary>
        <div class="row" style="margin-top:10px">
          <label>Jarak aman: <b id="gv-${s.id}">${s.gap}</b> dtk <input type="range" min="0" max="${Math.min(300, Math.floor(s.duration / 4))}" value="${s.gap}" data-gap="${s.id}"></label>
          <label>Panjang potongan: <select data-seg="${s.id}">${[12,13,14,15,16,17].map((n) => `<option ${n === s.segLen ? "selected" : ""}>${n}</option>`).join("")}</select> dtk</label>
          <button class="btn secondary" data-save="${s.id}">Simpan pengaturan</button>
          <span class="mute small" id="cap-${s.id}">${s.capacity.segments} potongan ≈ ${s.capacity.batches} batch</span></div></details></div>`;
  }
  el.innerHTML = h;
  const drop = $("#drop"), file = $("#file");
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) doUpload(e.dataTransfer.files[0]); };
  file.onchange = () => file.files[0] && doUpload(file.files[0]);
  el.querySelectorAll("[data-gap]").forEach((r) => (r.oninput = () => {
    const s = srcOf(r.dataset.gap); $("#gv-" + s.id).textContent = r.value;
    const seg = Number(el.querySelector(`[data-seg="${s.id}"]`).value), gap = Number(r.value);
    const per = Math.floor((s.duration - seg) / (seg + gap)) + 1;
    $("#cap-" + s.id).textContent = `≈ ${Math.floor(per / 4)} batch dari video kosong (tersimpan setelah klik Simpan)`;
  }));
  el.querySelectorAll("[data-save]").forEach((b) => (b.onclick = async () => {
    const id = b.dataset.save;
    try { await api("POST", "/api/sources/" + id, { gap: Number(el.querySelector(`[data-gap="${id}"]`).value), segLen: Number(el.querySelector(`[data-seg="${id}"]`).value) }); await load(); toast("Pengaturan disimpan."); }
    catch (e) { toast(e.message, true); }
  }));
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
    await new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("PUT", `/api/upload?name=${encodeURIComponent(file.name)}&duration=${Math.floor(dur)}`);
      x.upload.onprogress = (e) => { if (e.lengthComputable) $("#uprog").textContent = `Mengunggah… ${Math.round((e.loaded / e.total) * 100)}%`; };
      x.onload = () => {
        const j = JSON.parse(x.responseText);
        if (x.status !== 200) return reject(new Error(j.error || "Gagal"));
        $("#uprog").textContent = j.duplicate ? "Video ini sudah pernah diunggah (dikenali dari isinya), tidak dibuat ganda." : "Selesai.";
        resolve();
      };
      x.onerror = () => reject(new Error("Unggah gagal."));
      x.send(file);
    });
    await load();
  } catch (e) { $("#uerr").textContent = e.message; }
}

