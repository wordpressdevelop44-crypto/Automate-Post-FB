// ---------- Utama ----------
function updateCounts() {
  const items = allItems();
  const need = items.filter((x) => x.st.k === "ready" || x.st.k === "failed").length;
  const q = document.querySelector('#tabs [data-tab="queue"]');
  q.querySelector(".count")?.remove();
  if (need) q.insertAdjacentHTML("beforeend", `<span class="count" title="${need} video menunggu dirender">${need}</span>`);
  renderTop();
}
// Ringkasan status di header atas: koneksi Facebook, token, antrean render.
function renderTop() {
  const el = $("#topStatus"); if (!el) return;
  const acts = S.accounts.filter((a) => a.active !== false);
  const ok = acts.filter((a) => a.fb).length;
  const bad = S.accounts.filter((a) => a.health && ["warn", "bad"].includes(a.health.level)).length;
  const rendering = allItems().filter((x) => x.st.k === "rendering").length;
  const chip = (cls, ic, t) => `<span class="badge ${cls}"><span aria-hidden="true">${ic}</span>${t}</span>`;
  el.innerHTML = chip(ok === acts.length && acts.length ? "ok" : "warn", ok === acts.length && acts.length ? "✓" : "!", `Facebook: ${ok}/${acts.length} akun tersambung`)
    + (bad ? chip("bad", "!", `${bad} token perlu perhatian`) : "")
    + (rendering ? chip("info live", "↻", `${rendering} video dirender`) : "");
}
async function load() {
  const [s, cal] = await Promise.all([api("GET", "/api/state"), api("GET", "/api/calendar?days=7").catch(() => null)]);
  S = s; CAL = cal; await loadEvents(); render();
}
function render() {
  renderOverview(); renderQueue(); renderPosts(); renderSources(); renderAccounts(); renderCalendar(); updateCounts();
  if (!$("#extract").querySelector("textarea")) renderExtract();
  trackChanges();
}
TABS.forEach((t) => ($("#" + t).innerHTML = skeleton()));
showTab(location.hash.slice(1), true);
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
load().then(() => { playEnter(document.querySelector("main section:not(.hide)")); loadInbox(); });
setInterval(loadInbox, 5000);
loadAuto();
setInterval(loadAuto, 5000);
