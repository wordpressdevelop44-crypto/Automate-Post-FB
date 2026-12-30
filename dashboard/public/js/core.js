let S = { accounts: [], sources: [], batches: [], texts: [] };
const $ = (s) => document.querySelector(s);
const TABS = ["overview", "calendar", "queue", "posts", "extract", "sources", "accounts"];
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const acc = (id) => S.accounts.find((a) => a.id === id);
// Nama tampilan: nama kustom dari pemilik > nama Page dari Facebook > label bawaan "Akun N".
const nameOf = (a) => !a ? "" : (!/^Akun \d+$/.test(a.name || "") ? a.name : a.profile?.name || a.name);
const accName = (id) => acc(id) ? nameOf(acc(id)) : id;
const srcOf = (id) => S.sources.find((s) => s.id === id);
const textOf = (id) => S.texts.find((t) => t.id === id);
const COLORS = ["#1356c9", "#17692f", "#8a3ffc", "#b54708"];
// Foto Page bila ada; kalau tidak ada (atau gagal dimuat) lingkaran berwarna dengan nomor akun.
const avatar = (id) => {
  const i = Math.max(0, S.accounts.findIndex((a) => a.id === id)), a = S.accounts[i], label = a?.name || id;
  const num = esc(label.replace(/\D+/g, "") || label[0]), bg = COLORS[i % 4];
  if (a?.profile?.pic) return `<img class="avatar pic" src="${esc(a.profile.pic)}" alt="" title="${esc(label)}" data-n="${num}" data-c="${bg}">`;
  return `<span class="avatar" style="background:${bg}" aria-hidden="true">${num}</span>`;
};
document.addEventListener("error", (e) => {
  const im = e.target; if (!im.matches?.("img.avatar.pic")) return;
  const s = document.createElement("span"); s.className = "avatar"; s.style.background = im.dataset.c; s.setAttribute("aria-hidden", "true"); s.textContent = im.dataset.n; im.replaceWith(s);
}, true);
const when = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) + " WIB" : "";

// Tombol yang baru diklik menampilkan spinner selama permintaan tulis berjalan (bukan polling GET).
async function api(method, url, body) {
  const el = method !== "GET" && document.activeElement?.classList?.contains("btn") ? document.activeElement : null;
  el?.classList.add("busy");
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Gagal");
    return j;
  } finally { el?.classList.remove("busy"); }
}
function toast(msg, bad) {
  const d = document.createElement("div"); d.className = "toast" + (bad ? " bad" : ""); d.textContent = msg;
  $("#toasts").append(d);
  setTimeout(() => { d.classList.add("out"); setTimeout(() => d.remove(), 280); }, bad ? 7000 : 3500);
}
function ask(title, text, okLabel) {
  return new Promise((res) => {
    $("#dlgT").textContent = title; $("#dlgP").textContent = text; $("#dlgOk").textContent = okLabel;
    const d = $("#dlg"); const done = (v) => { d.close(); res(v); };
    $("#dlgOk").onclick = () => done(true); $("#dlgNo").onclick = () => done(false); d.oncancel = () => res(false);
    d.showModal();
  });
}
const copyBtn = (cmd) => `<code class="cmd">${esc(cmd)}</code> <button class="btn link sm" data-copy="${esc(cmd)}">Salin</button>`;
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-copy]"); if (!c) return;
  navigator.clipboard?.writeText(c.dataset.copy).then(() => toast("Perintah disalin."));
});

// ---------- Status ----------
// Status item batch digabung dengan status teks (terjadwal/diposting) supaya satu label jujur.
function itemStatus(i) {
  const t = i.reel_id ? textOf(i.reel_id) : null;
  if (t?.status === "posted") return { k: "posted", cls: "ok", ic: "✓", label: "Sudah diposting" };
  if (t?.status === "scheduled") return { k: "scheduled", cls: "info", ic: "◷", label: "Terjadwal" + (t.scheduled_for ? " · " + when(t.scheduled_for) : "") };
  if (t?.dropped && i.status === "rendered") return { k: "dropped", cls: "idle", ic: "–", label: "Dibatalkan, tidak dikirim lagi" };
  if (t?.send_failed && i.status === "rendered") return { k: "send_failed", cls: "bad", ic: "✕", label: "Gagal dikirim, dilewati" };
  switch (i.status) {
    case "skipped": return { k: "skipped", cls: "idle", ic: "–", label: "Dilewati, render gagal terus" };
    case "waiting_text": return { k: "waiting_text", cls: "warn", ic: "!", label: "Menunggu teks" };
    case "ready": return { k: "ready", cls: "info", ic: "●", label: "Siap dirender" };
    case "rendering": return { k: "rendering", cls: "info", ic: "↻", label: "Merender" + (i.progress ? " " + Math.round((i.progress.done / i.progress.total) * 100) + "%" : "…") };
    case "rendered": return { k: "rendered", cls: "ok", ic: "✓", label: "Siap dijadwalkan" };
    case "failed": return { k: "failed", cls: "bad", ic: "✕", label: "Render gagal" };
    default: return { k: i.status, cls: "idle", ic: "•", label: i.status };
  }
}
// key (opsional) membuat perubahan status terdeteksi dan lencananya "membal" sekali (lihat trackChanges).
const badge = (s, key) => `<span class="badge ${s.cls}${s.k === "rendering" ? " live" : ""}"${key ? ` data-sk="${esc(key)}" data-sv="${s.k}"` : ""}><span aria-hidden="true">${s.ic}</span>${esc(s.label)}</span>`;

function allItems() { return S.batches.flatMap((b) => b.items.map((i) => ({ b, i, st: itemStatus(i) }))); }

// ---------- Tab ----------
function showTab(t, first) {
  if (!TABS.includes(t)) t = "overview";
  const wasShown = !$("#" + t).classList.contains("hide");
  document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
  TABS.forEach((x) => $("#" + x).classList.toggle("hide", x !== t));
  const cur = document.querySelector(`#tabs [data-tab="${t}"] .lbl`);
  if (cur && $("#pageTitle")) $("#pageTitle").textContent = cur.textContent;
  if (location.hash !== "#" + t) history.replaceState(null, "", "#" + t);
  moveMark(first);
  if (!first && !wasShown) playEnter($("#" + t));
}
document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
document.addEventListener("click", (e) => { const g = e.target.closest("[data-goto]"); if (g) { showTab(g.dataset.goto); scrollTo(0, 0); } });


// ---------- Animasi ----------
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Penanda menu aktif meluncur ke tombol yang dipilih. */
function moveMark(first) {
  const nav = $("#tabs"), b = nav?.querySelector('[aria-selected="true"]'); if (!b) return;
  if (first) { nav.classList.add("still"); requestAnimationFrame(() => requestAnimationFrame(() => nav.classList.remove("still"))); }
  nav.style.setProperty("--my", b.offsetTop + "px"); nav.style.setProperty("--mh", b.offsetHeight + "px");
  nav.style.setProperty("--mx", b.offsetLeft + "px"); nav.style.setProperty("--mw", b.offsetWidth + "px");
  // Di layar sempit menu bisa digeser: bawa tab aktif ke tengah supaya selalu terlihat.
  if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2, behavior: first ? "auto" : "smooth" });
}
window.addEventListener("resize", () => moveMark(true));
document.fonts?.ready.then(() => moveMark(true));
/** Angka naik dari 0 (ringkasan, donat, legenda). */
function countUp(root) {
  root.querySelectorAll(".pipe td.n, .donut svg text[font-size='30'], .legend b").forEach((el) => {
    const to = parseInt(el.textContent, 10); if (!(to > 0)) return;
    const t0 = performance.now(); el.textContent = "0";
    const tick = (t) => { const p = Math.min((t - t0) / 900, 1); el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    setTimeout(() => { el.textContent = String(to); }, 1000); // jaga-jaga bila rAF dijeda (tab latar)
  });
}
/** Putar animasi masuk satu tab. Hanya dipanggil saat tab dibuka, tidak tiap data diperbarui. */
function playEnter(sec) {
  if (!sec || REDUCED) return;
  sec.classList.remove("enter");
  sec.querySelectorAll(".pipe tr, .item, table.list tr, table.cal tr").forEach((r, i) => r.style.setProperty("--r", Math.min(i, 12)));
  sec.querySelectorAll("svg[role=img] rect").forEach((r) => r.style.setProperty("--bd", Math.round((parseFloat(r.getAttribute("x")) || 0) / (r.ownerSVGElement?.viewBox.baseVal.width || 640) * 500)));
  void sec.offsetWidth; sec.classList.add("enter"); countUp(sec);
  clearTimeout(sec._et); sec._et = setTimeout(() => sec.classList.remove("enter"), 1600);
}
/** Lencana atau slot kalender yang statusnya berubah sejak render sebelumnya mendapat efek sekali. */
const SKV = {};
/** Isi data-label tiap sel dari judul kolom, supaya tabel bisa tampil sebagai kartu di ponsel (CSS). */
function labelTables() {
  document.querySelectorAll("table.list, table.pipe").forEach((t) => {
    const h = t.querySelector("tr:has(th)"); if (!h) return;
    const L = [...h.children].map((c) => c.textContent.trim());
    t.querySelectorAll("tr").forEach((r) => { if (r !== h) [...r.children].forEach((c, i) => c.setAttribute("data-label", L[i] ?? "")); });
  });
}
function trackChanges() {
  labelTables();
  document.querySelectorAll("[data-sk]").forEach((el) => {
    const k = el.dataset.sk, v = el.dataset.sv;
    if (k in SKV && SKV[k] !== v) el.classList.add(el.classList.contains("cell") ? "flash" : "pop");
    SKV[k] = v;
  });
}
/** Elemen memudar dan menyusut sebelum dihapus dari daftar. */
function leave(el) { if (!el || REDUCED) return Promise.resolve(); el.classList.add("leaving"); return sleep(300); }
function shake(el) { if (!el) return; el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); el.addEventListener("animationend", () => el.classList.remove("shake"), { once: true }); }
document.addEventListener("invalid", (e) => shake(e.target), true);
const skeleton = () => `<div class="card"><div class="sk" style="height:22px;width:38%"></div><div class="sk" style="height:14px;width:62%;margin-top:12px"></div><div class="sk" style="height:70px;margin-top:16px"></div></div><div class="card"><div class="sk" style="height:22px;width:30%"></div><div class="sk" style="height:110px;margin-top:16px"></div></div>`;
