// ---------- Akun ----------
document.addEventListener("change", async (e) => { const c = e.target.closest("[data-active]"); if (!c) return;
  try { await api("POST", "/api/accounts/active", { accountId: c.dataset.active, active: c.checked }); await load(); toast(c.checked ? "Akun ikut jadwal." : "Akun tidak ikut jadwal."); } catch (err) { toast(err.message, true); c.checked = !c.checked; } });
const FBCHK = {};
function renderAccounts() {
  const healthBadge = (a) => { const t = a.health; if (!t || !t.configured) return "";
    const cls = { ok: "ok", warn: "warn", bad: "bad" }[t.level] || "idle", ic = { ok: "✓", warn: "!", bad: "✕" }[t.level] || "–";
    const exp = t.expiresAt ? ` Berakhir ${new Date(t.expiresAt * 1000).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}.` : "";
    return `<div style="margin-bottom:8px"><span class="badge ${cls}"><span aria-hidden="true">${ic}</span>${esc(t.message)}</span>${exp ? `<div class="mute small" style="margin-top:3px">${exp.trim()}</div>` : ""}</div>`; };
  const fbBadge = (a) => { const c = FBCHK[a.id];
    if (!a.fb) return `<span class="badge idle"><span aria-hidden="true">–</span>Belum tersambung</span>`;
    if (!c) return `<span class="badge info"><span aria-hidden="true">●</span>Token terisi (belum dicek)</span>`;
    return c.ok ? `<span class="badge ok"><span aria-hidden="true">✓</span>Tersambung: ${esc(c.page_name)}</span>` : `<span class="badge bad"><span aria-hidden="true">✕</span>Gagal: ${esc(c.error)}</span>`; };
  $("#accounts").innerHTML = `<div class="pagehead"><h2>Akun dan Page</h2><p>Tiap akun punya referensi teks dan Page Facebook sendiri. Semua pengaturan ada di sini. Nama dan foto diambil dari Page Facebook yang tersambung.</p>
      <button class="btn secondary sm" id="refProf" style="margin-top:8px">Segarkan nama dan foto</button></div>
    <div class="card" style="padding-top:6px">${S.accounts.map((a) => `<div class="acct" data-acc="${a.id}">
      <div><div class="acc-chip">${avatar(a.id)}<div>${esc(nameOf(a))}${nameOf(a) !== a.name ? `<div class="mute small" style="font-weight:400">${esc(a.name)}</div>` : ""}</div></div><button class="btn link sm" data-ren="${a.id}">Ubah label</button>
        <label class="small" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" data-active="${a.id}" ${a.active !== false ? "checked" : ""}> Ikut jadwal kalender</label>
        <div class="mute small" style="margin-top:6px">Teks siap pakai: ${a.texts_available} dari ${a.texts_total}</div></div>
      <div><h4>Referensi teks</h4>
        <label class="field" style="margin-top:0"><span class="lbl">Link reel atau halaman referensi</span><input class="wide f-ref" placeholder="https://www.facebook.com/…" value="${esc(a.reference_url || "")}"></label>
        <label class="field"><span class="lbl">Nama halaman (opsional)</span><input class="wide f-refname" value="${esc(a.reference_page || "")}"></label>
        <div class="row" style="margin-top:10px"><button class="btn secondary sm" data-saveref="${a.id}">Simpan referensi</button>${a.reference_url ? `<a class="btn link sm" href="${esc(a.reference_url)}" target="_blank" rel="noopener noreferrer">Buka link</a>` : `<span class="badge warn"><span aria-hidden="true">!</span>Link belum ada</span>`}</div></div>
      <div><h4>Page Facebook</h4><div style="margin-bottom:8px">${fbBadge(a)}</div>${healthBadge(a)}
        <label class="field" style="margin-top:0"><span class="lbl">Page ID</span><input class="wide f-pid" inputmode="numeric" placeholder="mis. 123456789012345" autocomplete="off"></label>
        <label class="field"><span class="lbl">Page Access Token (disimpan di .env, tidak pernah ditampilkan)</span><input class="wide f-tok" type="password" placeholder="${a.fb ? "•••• tersimpan. Isi hanya untuk menggantinya" : "tempel token di sini"}" autocomplete="off"></label>
        <div class="row" style="margin-top:10px"><button class="btn secondary sm" data-savefb="${a.id}">Simpan &amp; cek koneksi</button>${a.fb ? `<button class="btn link sm" data-chk="${a.id}">Cek koneksi</button>` : ""}</div></div>
      </div>`).join("")}</div>
    <details class="card"><summary style="cursor:pointer"><b>Cara mendapatkan Page ID dan token</b></summary>
      <ol class="small mute" style="line-height:1.7"><li>Buka <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a>, pilih app Anda, jenis <b>User Token</b>.</li>
      <li>Tambahkan izin <code class="cmd">pages_show_list</code>, <code class="cmd">pages_read_engagement</code>, <code class="cmd">pages_manage_posts</code>, lalu <b>Generate Access Token</b> dan pilih Page-nya.</li>
      <li>Jalankan <code class="cmd">me/accounts?fields=id,name,access_token</code>. <b>id</b> = Page ID, <b>access_token</b> = Page Access Token.</li>
      <li>Perpanjang lewat <a href="https://developers.facebook.com/tools/debug/accesstoken/" target="_blank" rel="noopener">Access Token Debugger</a> (Extend), jalankan lagi langkah 3 agar token Page tidak kedaluwarsa.</li></ol></details>`;
  document.querySelectorAll("[data-ren]").forEach((b) => (b.onclick = async () => {
    const a = acc(b.dataset.ren); const n = prompt("Nama akun:", a.name);
    if (n) { await api("POST", "/api/accounts/" + a.id, { name: n }); await load(); }
  }));
  document.querySelectorAll("[data-saveref]").forEach((b) => (b.onclick = async () => {
    const box = b.closest(".acct");
    try { await api("POST", "/api/accounts/" + b.dataset.saveref, { reference_url: box.querySelector(".f-ref").value, reference_page: box.querySelector(".f-refname").value }); await load(); toast("Referensi disimpan."); }
    catch (e) { toast(e.message, true); }
  }));
  $("#refProf")?.addEventListener("click", async () => {
    try { const r = await api("POST", "/api/fb/profiles", {}); await load(); const n = Object.values(r).filter((x) => x?.name).length; toast(n ? `Profil diperbarui untuk ${n} akun.` : "Belum ada akun tersambung untuk diambil profilnya.", !n); }
    catch (e) { toast(e.message, true); }
  });
  document.querySelectorAll("[data-savefb]").forEach((b) => (b.onclick = async () => {
    const box = b.closest(".acct"), id = b.dataset.savefb, pid = box.querySelector(".f-pid").value.trim(), tok = box.querySelector(".f-tok").value.trim();
    if (!pid || !tok) { if (!pid) shake(box.querySelector(".f-pid")); if (!tok) shake(box.querySelector(".f-tok")); return toast("Isi Page ID dan token dulu.", true); }
    b.disabled = true;
    try { const r = await api("POST", "/api/fb/credentials", { accountId: id, pageId: pid, token: tok }); FBCHK[id] = r; await load(); toast(r.ok ? `Tersambung ke Page “${r.page_name}”.` : "Tersimpan, tetapi koneksi gagal: " + r.error, !r.ok); }
    catch (e) { toast(e.message, true); } finally { b.disabled = false; }
  }));
  document.querySelectorAll("[data-chk]").forEach((b) => (b.onclick = async () => {
    try { FBCHK[b.dataset.chk] = (await api("POST", "/api/fb/check", { accountId: b.dataset.chk }))[0]; await api("POST", "/api/fb/health", {}); await load(); } catch (e) { toast(e.message, true); }
  }));
}
