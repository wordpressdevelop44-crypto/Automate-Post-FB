// ---------- Grafik (SVG polos, tanpa pustaka) ----------
// Warna selalu disertai teks/angka di legenda, jadi tidak ada informasi yang hanya mengandalkan warna.
const NARROW = matchMedia("(max-width:600px)");
NARROW.addEventListener("change", () => { if (typeof renderOverview === "function" && S.accounts.length) renderOverview(); });
const CH = { blue: "#3361f5", teal: "#16dbcc", pink: "#ff82ac", orange: "#ff9f1a", navy: "#1e2a4a", grey: "#dbe3f1", ink: "#5a6f96", grid: "#edf2f7" };

/** Batang bertumpuk: kesiapan slot posting 7 hari ke depan (dari /api/calendar). */
function weekBarChart() {
  if (!CAL || !CAL.accounts.length) return `<div class="empty"><p>Memuat data kalender…</p></div>`;
  const SEG = [
    { k: "scheduled", label: "Terjadwal", color: CH.blue, stages: ["scheduled"] },
    { k: "progress", label: "Dalam proses", color: CH.orange, stages: ["ready", "render", "batch", "verify"] },
    { k: "need", label: "Butuh teks", color: "#b8c6ee", stages: ["need"] },
    { k: "past", label: "Sudah lewat", color: "#e4e9f2", stages: ["past"] },
  ];
  const days = CAL.days.map((d) => {
    const cells = CAL.accounts.flatMap((a) => a.cells.filter((c) => c.day === d));
    return { d, counts: SEG.map((s) => cells.filter((c) => s.stages.includes(c.stage)).length) };
  });
  const max = Math.max(2, ...days.map((x) => x.counts.reduce((a, b) => a + b, 0)));
  const W = NARROW.matches ? 360 : 640, H = NARROW.matches ? 230 : 250, L = 34, B = 30, T = 10, R = 8, ph = H - B - T, pw = W - L - R, slot = pw / days.length, bw = Math.min(38, slot * 0.55);
  const y = (v) => T + ph - (v / max) * ph;
  const dn = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("id-ID", { weekday: "short", timeZone: "UTC" });
  let svg = "";
  for (let v = 0; v <= max; v += max > 8 ? 2 : 1) svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${CH.grid}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="${CH.ink}">${v}</text>`;
  days.forEach((day, i) => {
    const cx = L + slot * i + slot / 2; let acc = 0;
    SEG.forEach((s, si) => {
      const v = day.counts[si]; if (!v) return;
      const y1 = y(acc + v), h = y(acc) - y1 - 2; acc += v;
      svg += `<rect x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${Math.max(h, 2)}" rx="6" fill="${s.color}"><title>${dn(day.d)} ${day.d.slice(8)}: ${s.label} ${v}</title></rect>`;
    });
    svg += `<text x="${cx}" y="${H - 9}" text-anchor="middle" font-size="12.5" fill="${day.d === CAL.today ? CH.blue : CH.ink}" font-weight="${day.d === CAL.today ? 600 : 400}">${dn(day.d)}</text>`;
  });
  const summary = days.map((x) => `${dn(x.d)}: ${SEG.map((s, i) => x.counts[i] ? `${x.counts[i]} ${s.label.toLowerCase()}` : "").filter(Boolean).join(", ")}`).join("; ");
  const tot = SEG.map((s, i) => days.reduce((n, x) => n + x.counts[i], 0));
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kesiapan slot posting 7 hari. ${esc(summary)}" style="width:100%;height:auto;display:block">${svg}</svg>
    <div class="legend">${SEG.map((s, i) => `<span><i class="dot" style="background:${s.color}"></i>${s.label} <b>${tot[i]}</b></span>`).join("")}</div>`;
}

/** Donat: komposisi status semua teks/video. */
function statusDonut() {
  const order = [
    ["posted", "Diposting", CH.teal], ["scheduled", "Terjadwal", CH.blue], ["rendered", "Siap dijadwalkan", CH.pink],
    ["verified", "Teks terverifikasi", CH.orange], ["extracted", "Perlu dicek", CH.navy],
  ];
  const cnt = Object.fromEntries(order.map(([k]) => [k, 0]));
  for (const t of S.texts) cnt[t.status in cnt ? t.status : "extracted"]++;
  const total = Object.values(cnt).reduce((a, b) => a + b, 0);
  if (!total) return `<div class="empty"><p>Belum ada teks. Mulai dari tab Ekstrak Teks.</p></div>`;
  const r = 62, C = 2 * Math.PI * r; let off = 0, arcs = "";
  for (const [k, label, color] of order) {
    const v = cnt[k]; if (!v) continue;
    const len = (v / total) * C;
    arcs += `<circle cx="100" cy="100" r="${r}" fill="none" stroke="${color}" stroke-width="30" stroke-dasharray="${Math.max(len - 3, 0.5)} ${C - Math.max(len - 3, 0.5)}" stroke-dashoffset="${-off}" transform="rotate(-90 100 100)"><title>${label}: ${v}</title></circle>`;
    off += len;
  }
  const summary = order.filter(([k]) => cnt[k]).map(([k, l]) => `${l} ${cnt[k]}`).join(", ");
  return `<svg viewBox="0 0 200 200" role="img" aria-label="Komposisi status teks, total ${total}. ${esc(summary)}" style="width:190px;height:190px;flex:none">${arcs}
      <text x="100" y="98" text-anchor="middle" font-size="30" font-weight="600" fill="${CH.navy}">${total}</text><text x="100" y="118" text-anchor="middle" font-size="12.5" fill="${CH.ink}">teks</text></svg>
    <div class="legend col">${order.map(([k, l, c]) => `<span><i class="dot" style="background:${c}"></i>${l} <b>${cnt[k]}</b></span>`).join("")}</div>`;
}

function chartsHtml() {
  return `<div class="charts">
    <div class="card"><h2>Kesiapan 7 hari</h2><p class="sub">Slot posting per hari untuk akun yang ikut jadwal.</p>${weekBarChart()}</div>
    <div class="card"><h2>Status semua teks</h2><p class="sub">Dari ekstrak sampai diposting.</p><div class="donut">${statusDonut()}</div></div>
  </div>`;
}
