// Logika Facebook bersama untuk CLI (scripts/*.mjs) dan dashboard. Tidak punya efek samping saat di-import.
// Aturan (AGENTS.md): publish hanya untuk video "rendered" + teks verified; hashtag maks 5 dari daftar; token hanya di .env.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ensureData } from "./init-data.mjs";

export const ALLOWED_TAGS = ["#DidYouKnow", "#interestingfacts", "#historyfacts", "#nowayfacts", "#SuccessStory", "#inspiration", "#history", "#motivation"];
export const DEFAULT_TAGS = ["#DidYouKnow", "#interestingfacts", "#nowayfacts"];
const WIB = 7 * 3600 * 1000;
const WINDOWS = [{ name: "pagi", startMin: 3 * 60, lenMin: 120 }, { name: "malam", startMin: 20 * 60, lenMin: 120 }];
const LEAD_MIN = 15;
const MAX_DAYS = 60;

export function createPublisher({ ROOT, graphBase }) {
  ensureData(ROOT);
  const DATA = path.join(ROOT, "data");
  const ENV = path.join(ROOT, ".env");
  const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8").replace(/^\uFEFF/, ""));
  const writeJson = (f, v) => {
    const p = path.join(DATA, f);
    fs.writeFileSync(p + ".tmp", JSON.stringify(v, null, 2) + "\n");
    fs.renameSync(p + ".tmp", p);
  };
  const fail = (m) => { throw new Error(m); };

  // ---------- Log kejadian (audit) ----------
  // Satu baris JSON per kejadian di data/events.jsonl. Tidak pernah memuat token atau nilai kredensial.
  const EVENTS = path.join(DATA, "events.jsonl");
  function audit(type, fields = {}) {
    try {
      if (fs.existsSync(EVENTS) && fs.statSync(EVENTS).size > 2 * 1024 * 1024) fs.renameSync(EVENTS, EVENTS + ".1");
      fs.appendFileSync(EVENTS, JSON.stringify({ t: new Date().toISOString(), type, ...fields }) + "\n");
    } catch { /* log tidak boleh menggagalkan aksi */ }
  }
  /** Pengiriman yang dimulai tetapi tidak tercatat selesai (server mati di tengah unggah). Video yatim mungkin ada di Facebook. */
  function interruptedPublishes() {
    const ev = readEvents(500).reverse(); // lama -> baru
    const open = new Map();
    for (const e of ev) {
      if (e.type === "publish_begin") open.set(e.reelId, e);
      else if (e.type === "publish" || e.type === "publish_ack") open.delete(e.reelId);
    }
    return [...open.values()];
  }
  function readEvents(limit = 100) {
    if (!fs.existsSync(EVENTS)) return [];
    const lines = fs.readFileSync(EVENTS, "utf8").split(/\r?\n/).filter(Boolean);
    return lines.slice(-Math.max(1, Math.min(500, limit))).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  }

  // ---------- .env ----------
  function loadEnv() {
    const env = {};
    if (!fs.existsSync(ENV)) return env;
    for (const line of fs.readFileSync(ENV, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    return env;
  }
  const base = () => graphBase || `https://graph.facebook.com/${loadEnv().FB_GRAPH_VERSION || "v21.0"}`;
  const creds = (accountId) => {
    const e = loadEnv(), k = accountId.toUpperCase();
    return { pageId: e[`FB_PAGE_ID_${k}`] || "", token: e[`FB_PAGE_TOKEN_${k}`] || "" };
  };
  /** Menulis/ mengganti pasangan ID+token di .env tanpa menyentuh baris lain. Nilai tidak pernah dikembalikan. */
  function saveCredentials(accountId, pageId, token) {
    if (!/^a\d+$/.test(accountId)) fail("Akun tidak valid.");
    if (!/^\d{5,25}$/.test(String(pageId))) fail("Page ID harus berupa angka.");
    if (!/^[\w\-.]{20,}$/.test(String(token))) fail("Token tidak terlihat valid (terlalu pendek atau ada karakter aneh).");
    const k = accountId.toUpperCase();
    const want = { [`FB_PAGE_ID_${k}`]: pageId, [`FB_PAGE_TOKEN_${k}`]: token };
    let lines = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/) : [];
    for (const [key, val] of Object.entries(want)) {
      const i = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
      if (i >= 0) lines[i] = `${key}=${val}`; else lines.push(`${key}=${val}`);
    }
    fs.writeFileSync(ENV, lines.filter((l, i, a) => l !== "" || i < a.length - 1).join("\n").replace(/\n*$/, "\n"));
    audit("credentials_saved", { account: accountId });
  }
  const configured = (accountId) => { const c = creds(accountId); return !!(c.pageId && c.token); };

  // ---------- Graph API ----------
  async function call(url, init) {
    const r = await fetch(url, init);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j?.error?.message || `HTTP ${r.status}`);
    return j;
  }
  const form = (o) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)]));

  async function checkConnection(accountId) {
    const { pageId, token } = creds(accountId);
    if (!pageId || !token) return { id: accountId, configured: false, ok: false };
    try {
      const j = await call(`${base()}/${pageId}?fields=name&access_token=${encodeURIComponent(token)}`);
      return { id: accountId, configured: true, ok: true, page_name: j.name, page_id: pageId };
    } catch (e) { return { id: accountId, configured: true, ok: false, error: e.message, page_id: pageId }; }
  }

  // ---------- Profil Page (nama + foto) ----------
  // Hanya membaca dari Facebook. Foto disimpan lokal di data/profiles/ supaya tampilan tidak bergantung pada tautan CDN yang kedaluwarsa.
  // Token hanya dipakai untuk permintaan ke Graph, tidak pernah ikut ke unduhan foto atau ke berkas profil.
  const PROFILES = "profiles.json", PICDIR = path.join(DATA, "profiles"), MAX_PIC = 2 * 1024 * 1024;
  const picHostOk = (u) => {
    try { const x = new URL(u); return (x.protocol === "https:" && /(^|\.)(fbcdn\.net|facebook\.com|fbsbx\.com)$/.test(x.hostname)) || x.origin === new URL(base()).origin; }
    catch { return false; }
  };
  function readProfiles() { try { return readJson(PROFILES); } catch { return {}; } }
  /** Jalur berkas foto profil lokal bila ada, selain itu null. */
  function profilePicPath(accountId) { const f = path.join(PICDIR, accountId + ".jpg"); return /^a\d+$/.test(accountId) && fs.existsSync(f) ? f : null; }
  async function refreshProfile(accountId) {
    const { pageId, token } = creds(accountId);
    if (!pageId || !token) return null;
    const j = await call(`${base()}/${pageId}?fields=${encodeURIComponent("name,picture.width(120).height(120){url,is_silhouette}")}&access_token=${encodeURIComponent(token)}`);
    const pic = j.picture?.data;
    let hasPic = false;
    if (pic?.url && !pic.is_silhouette && picHostOk(pic.url)) {
      try {
        const r = await fetch(pic.url); // tanpa token
        const buf = Buffer.from(await r.arrayBuffer());
        if (r.ok && /^image\//.test(r.headers.get("content-type") || "") && buf.length > 0 && buf.length <= MAX_PIC) {
          fs.mkdirSync(PICDIR, { recursive: true });
          fs.writeFileSync(path.join(PICDIR, accountId + ".jpg"), buf);
          hasPic = true;
        }
      } catch { /* foto gagal diunduh: tetap simpan nama */ }
    }
    if (!hasPic) try { fs.rmSync(path.join(PICDIR, accountId + ".jpg"), { force: true }); } catch { /* abaikan */ }
    const all = readProfiles();
    all[accountId] = { name: String(j.name || "").slice(0, 120), pic: hasPic, fetched: new Date().toISOString() };
    writeJson(PROFILES, all);
    return all[accountId];
  }
  async function refreshProfiles() {
    const out = {};
    for (const a of readJson("accounts.json")) {
      if (!configured(a.id)) continue;
      try { out[a.id] = await refreshProfile(a.id); } catch (e) { out[a.id] = { error: e.message }; }
    }
    return out;
  }

  // ---------- Rencana publish ----------
  const wibLabel = (ms) => new Date(ms + WIB).toLocaleString("id-ID", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(/\./g, ":") + " WIB";
  const hashOf = (o) => crypto.createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 16);

  /** Validasi penuh. Melempar Error berisi alasan yang bisa ditampilkan ke pemilik. */
  function planPublish(batchId, accountId, { at, caption, tags } = {}) {
    const batch = readJson("batches.json").find((b) => b.id === batchId) || fail(`Batch ${batchId} tidak ditemukan.`);
    const item = batch.items.find((i) => i.account_id === accountId) || fail(`Akun ${accountId} tidak ada di batch ini.`);
    if (!item.reel_id) fail("Item ini belum punya teks.");
    const reel = readJson("reels.json").find((r) => r.id === item.reel_id) || fail("Teks tidak ditemukan.");
    if (reel.verified !== true) fail("Teks belum terverifikasi.");
    const state = readJson("state.json");
    const st = state[item.reel_id]?.status;
    if (st !== "rendered") fail(`Status video "${st}". Hanya video berstatus "rendered" yang bisa diposting (yang sudah diposting atau dijadwalkan tidak boleh diulang).`);
    const file = path.join(ROOT, item.out_file || "");
    if (!item.out_file || !fs.existsSync(file)) fail("File hasil render tidak ada.");
    const size = fs.statSync(file).size;
    if (!size) fail("File hasil render kosong.");

    let tagList = Array.isArray(tags) ? tags : typeof tags === "string" && tags ? tags.split(",").map((t) => t.trim()).filter(Boolean) : reel.hashtags || DEFAULT_TAGS;
    if (tagList.length > 5) fail("Hashtag maksimal 5.");
    const bad = tagList.filter((t) => !ALLOWED_TAGS.some((a) => a.toLowerCase() === t.toLowerCase()));
    if (bad.length) fail(`Hashtag di luar daftar yang diizinkan: ${bad.join(", ")}`);
    const headline = String(caption ?? reel.caption ?? "Did you know 🫣").trim();
    if (!headline) fail("Caption tidak boleh kosong.");
    const description = `${headline}\n\n${tagList.join(" ")}`;

    let atSec = null;
    if (at) {
      const t = new Date(at);
      if (Number.isNaN(t.getTime())) fail("Format waktu jadwal salah.");
      const mins = (t.getTime() - Date.now()) / 60000;
      if (mins < 10) fail("Waktu jadwal harus minimal 10 menit dari sekarang.");
      if (mins > 75 * 24 * 60) fail("Waktu jadwal terlalu jauh (maks. sekitar 75 hari).");
      atSec = Math.floor(t.getTime() / 1000);
    }
    const warnings = [];
    if (atSec) {
      const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }).format(new Date(atSec * 1000)));
      if (!((h >= 3 && h < 5) || (h >= 20 && h < 22))) warnings.push("Di luar slot 03:00–05:00 / 20:00–22:00 WIB (aturan proyek).");
    }
    const { pageId } = creds(accountId);
    if (!configured(accountId)) warnings.push("ID/token Page akun ini belum diisi, jadi belum bisa dikirim.");
    const plan = {
      batchId, accountId, reelId: item.reel_id, outFile: item.out_file, sizeMB: +(size / 1048576).toFixed(1),
      pageId: pageId || null, title: reel.title, firstLine: reel.lines?.[0] || "",
      at: atSec, atLabel: atSec ? wibLabel(atSec * 1000) : null, caption: headline, tags: tagList, description, warnings,
      canSend: configured(accountId),
    };
    plan.hash = hashOf({ batchId, accountId, pageId, size, atSec, description });
    return plan;
  }

  /** Kirim ke Facebook. Mengubah state.json hanya jika seluruh tahap berhasil. */
  async function executePublish(plan, onStep = () => {}) {
    const meta = { reelId: plan.reelId, account: plan.accountId, mode: plan.at ? "schedule" : "now", at: plan.at ? new Date(plan.at * 1000).toISOString() : null };
    audit("publish_begin", meta);
    try {
      const r = await doPublish(plan, onStep);
      audit("publish", { ...meta, ok: true, videoId: r.videoId });
      return r;
    } catch (e) { audit("publish", { ...meta, ok: false, error: e.message }); throw e; }
  }
  async function doPublish(plan, onStep) {
    const cur = planPublish(plan.batchId, plan.accountId, { at: plan.at ? plan.at * 1000 : undefined, caption: plan.caption, tags: plan.tags });
    if (cur.hash !== plan.hash) fail("Rencana berubah sejak ditinjau. Tinjau ulang sebelum mengirim.");
    if (!cur.canSend) fail("ID/token Page belum diisi.");
    const { pageId, token } = creds(plan.accountId);
    const file = path.join(ROOT, cur.outFile);
    const size = fs.statSync(file).size;
    onStep("Memulai sesi unggah…");
    const start = await call(`${base()}/${pageId}/video_reels`, { method: "POST", body: form({ upload_phase: "start", access_token: token }) });
    if (!start.video_id || !start.upload_url) fail("Respons start dari Facebook tidak lengkap.");
    onStep("Mengunggah video…");
    await call(start.upload_url, { method: "POST", headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(size), "Content-Type": "application/octet-stream" }, body: fs.readFileSync(file) });
    onStep("Menyelesaikan…");
    const fin = { upload_phase: "finish", video_id: start.video_id, description: cur.description, access_token: token };
    if (cur.at) Object.assign(fin, { video_state: "SCHEDULED", scheduled_publish_time: cur.at }); else fin.video_state = "PUBLISHED";
    try { await call(`${base()}/${pageId}/video_reels`, { method: "POST", body: form(fin) }); }
    catch (e) { fail(`${e.message} (video sudah terunggah di Facebook dengan ID ${start.video_id} tetapi belum terbit; cek Page sebelum mengulang)`); }
    const state = readJson("state.json");
    state[cur.reelId] = { ...state[cur.reelId], status: cur.at ? "scheduled" : "posted", fb_video_id: start.video_id, fb_page_id: pageId, updated: new Date().toISOString().slice(0, 10), ...(cur.at ? { scheduled_for: new Date(cur.at * 1000).toISOString() } : {}) };
    writeJson("state.json", state);
    return { videoId: start.video_id, scheduled: !!cur.at };
  }

  // ---------- Batalkan jadwal ----------
  /** Validasi sebelum membatalkan: harus berstatus "scheduled" dan punya ID video Facebook. */
  function planCancel(reelId) {
    const state = readJson("state.json");
    const st = state[reelId];
    if (!st) fail("Teks tidak ditemukan.");
    if (st.status !== "scheduled") fail(`Status video "${st.status}". Hanya video yang masih terjadwal yang bisa dibatalkan.`);
    if (!st.fb_video_id || !st.fb_page_id) fail("ID video Facebook tidak tercatat, jadi tidak bisa dibatalkan dari sini. Batalkan lewat Facebook.");
    const reel = readJson("reels.json").find((r) => r.id === reelId);
    const accountId = reel?.account;
    if (!accountId) fail("Akun untuk teks ini tidak ditemukan.");
    const { pageId } = creds(accountId);
    if (!configured(accountId)) fail("ID/token Page akun ini belum diisi.");
    if (pageId !== st.fb_page_id) fail("Page di .env berbeda dari Page tempat video dijadwalkan. Batalkan lewat Facebook.");
    const label = st.scheduled_for ? wibLabel(new Date(st.scheduled_for).getTime()) : "";
    const plan = { reelId, accountId, videoId: st.fb_video_id, pageId, title: reel.title, firstLine: reel.lines?.[0] || "", atLabel: label };
    plan.hash = hashOf({ reelId, videoId: plan.videoId, pageId });
    return plan;
  }
  /** Hapus video terjadwal di Facebook, lalu kembalikan status lokal ke "rendered". */
  async function executeCancel(plan) {
    const meta = { reelId: plan.reelId, account: plan.accountId, videoId: plan.videoId };
    try { const r = await doCancel(plan); audit("cancel", { ...meta, ok: true, alreadyGone: r.alreadyGone }); return r; }
    catch (e) { audit("cancel", { ...meta, ok: false, error: e.message }); throw e; }
  }
  async function doCancel(plan) {
    const cur = planCancel(plan.reelId);
    if (cur.hash !== plan.hash) fail("Rencana berubah sejak ditinjau. Tinjau ulang.");
    const { token } = creds(cur.accountId);
    // Pastikan benar-benar masih terjadwal. Kalau sudah tayang, jangan dihapus dari sini.
    let gone = false;
    try {
      const j = await call(`${base()}/${cur.videoId}?fields=status&access_token=${encodeURIComponent(token)}`);
      const ps = j.status?.publishing_phase?.publish_status;
      if (ps && ps !== "scheduled") fail(`Video sudah berstatus "${ps}" di Facebook, jadi tidak dibatalkan dari sini. Kelola lewat Facebook.`);
    } catch (e) {
      if (GONE_RE.test(e.message)) gone = true; // sudah terhapus di Facebook
      else throw e;
    }
    if (!gone) await call(`${base()}/${cur.videoId}?access_token=${encodeURIComponent(token)}`, { method: "DELETE" });
    const state = readJson("state.json");
    const { fb_video_id, fb_page_id, scheduled_for, ...rest } = state[cur.reelId];
    state[cur.reelId] = { ...rest, status: "rendered", updated: new Date().toISOString().slice(0, 10), cancelled_schedule: { fb_video_id, scheduled_for, at: new Date().toISOString() } };
    writeJson("state.json", state);
    return { videoId: cur.videoId, alreadyGone: gone };
  }

  // ---------- Kesehatan token ----------
  /** Periksa token lewat debug_token (hanya baca). Tidak pernah mengembalikan nilai token. */
  async function tokenHealth(accountId) {
    const { pageId, token } = creds(accountId);
    if (!pageId || !token) return { id: accountId, configured: false, level: "idle", message: "Belum diisi." };
    const now = Math.floor(Date.now() / 1000);
    let d;
    try {
      const j = await call(`${base()}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`);
      d = j.data || {};
    } catch (e) { return { id: accountId, configured: true, level: "bad", message: `Token tidak bisa diperiksa: ${e.message}`, checked: now }; }
    const expiresAt = d.expires_at ? d.expires_at : null;
    const dataAt = d.data_access_expires_at ? d.data_access_expires_at : null;
    const days = (t) => (t ? Math.floor((t - now) / 86400) : null);
    const out = { id: accountId, configured: true, valid: d.is_valid === true, type: d.type || null, expiresAt, dataAccessExpiresAt: dataAt, daysLeft: days(expiresAt), dataDaysLeft: days(dataAt), canPost: (d.scopes || []).includes("pages_manage_posts"), checked: now };
    const left = [out.daysLeft, out.dataDaysLeft].filter((x) => x !== null);
    const minLeft = left.length ? Math.min(...left) : null;
    if (!out.valid) { out.level = "bad"; out.message = "Token tidak valid lagi. Buat token baru lalu simpan di tab Akun."; }
    else if (out.type && out.type !== "PAGE") { out.level = "bad"; out.message = `Ini ${out.type === "USER" ? "User Token" : `token jenis ${out.type}`}, bukan Page Access Token, jadi video tidak bisa diposting. Ambil access_token milik Page lewat me/accounts, lalu simpan di tab Akun.`; }
    else if (!out.canPost) { out.level = "bad"; out.message = "Token tidak punya izin pages_manage_posts, jadi tidak bisa memposting."; }
    else if (minLeft !== null && minLeft < 3) { out.level = "bad"; out.message = `Token habis dalam ${Math.max(minLeft, 0)} hari. Buat token baru sekarang.`; }
    else if (!(d.scopes || []).includes("pages_read_engagement")) { out.level = "warn"; out.message = "Token tidak punya izin pages_read_engagement, jadi status tayang tidak bisa dipantau."; }
    else if (minLeft !== null && minLeft < 14) { out.level = "warn"; out.message = `Token habis dalam ${minLeft} hari. Siapkan token baru.`; }
    else { out.level = "ok"; out.message = minLeft === null ? "Token valid, tanpa tanggal kedaluwarsa." : out.daysLeft === null ? `Token valid dan tidak kedaluwarsa. Akses data sisa ${minLeft} hari (diperpanjang saat token dipakai).` : `Token valid, sisa ${minLeft} hari.`; }
    return out;
  }
  async function allTokenHealth() {
    const out = [];
    for (const a of readJson("accounts.json")) out.push(await tokenHealth(a.id));
    return out;
  }

  // ---------- Sinkron status dengan Facebook ----------
  const GONE_RE = /does not exist|cannot be loaded|unsupported get request|not found/i;
  /**
   * Cek video berstatus "scheduled" ke Facebook (hanya baca). Sudah tayang -> "posted".
   * Sudah tidak ada di Facebook -> kembali "rendered" (dengan jejak). Galat lain (token, jaringan) TIDAK mengubah apa pun.
   */
  async function syncStatuses() {
    const state = readJson("state.json"), reels = readJson("reels.json");
    const out = [];
    for (const [reelId, st] of Object.entries(state)) {
      if (st.status !== "scheduled" || !st.fb_video_id) continue;
      const accountId = reels.find((r) => r.id === reelId)?.account;
      const { token } = accountId ? creds(accountId) : {};
      if (!token) { out.push({ reelId, accountId, result: "skipped", reason: "token belum diisi" }); continue; }
      try {
        const j = await call(`${base()}/${st.fb_video_id}?fields=status&access_token=${encodeURIComponent(token)}`);
        const ps = j.status?.publishing_phase?.publish_status;
        if (ps === "published") {
          const cur = readJson("state.json");
          if (cur[reelId]?.status === "scheduled") { cur[reelId] = { ...cur[reelId], status: "posted", updated: new Date().toISOString().slice(0, 10), posted_confirmed: new Date().toISOString() }; writeJson("state.json", cur); }
          audit("sync", { reelId, account: accountId, result: "posted" });
          out.push({ reelId, accountId, result: "posted" });
        } else out.push({ reelId, accountId, result: "unchanged", publishStatus: ps || null });
      } catch (e) {
        if (GONE_RE.test(e.message)) {
          const cur = readJson("state.json");
          if (cur[reelId]?.status === "scheduled") {
            const { fb_video_id, fb_page_id, scheduled_for, ...rest } = cur[reelId];
            cur[reelId] = { ...rest, status: "rendered", updated: new Date().toISOString().slice(0, 10), removed_on_facebook: { fb_video_id, scheduled_for, at: new Date().toISOString() } };
            writeJson("state.json", cur);
          }
          audit("sync", { reelId, account: accountId, result: "removed" });
          out.push({ reelId, accountId, result: "removed" });
        } else out.push({ reelId, accountId, result: "error", reason: e.message });
      }
    }
    return out;
  }

  // ---------- Slot otomatis ----------
  function slotTime(accounts, accountId, day, w) {
    const n = accounts.length, k = accounts.findIndex((a) => a.id === accountId);
    const baseMin = ((k + 0.5) / n) * w.lenMin;
    const h = crypto.createHash("sha256").update(`${accountId}|${day}|${w.name}`).digest();
    const jitter = (h[0] / 255 - 0.5) * 2 * Math.min(8, w.lenMin / n / 2 - 1);
    const [y, m, d] = day.split("-").map(Number);
    return Date.UTC(y, m - 1, d, 0, Math.round(w.startMin + baseMin + jitter)) - WIB;
  }
  const wibDay = (ms) => new Date(ms + WIB).toISOString().slice(0, 10);
  function* slotsFor(accounts, accountId, fromMs) {
    for (let i = 0; i < MAX_DAYS; i++) {
      const day = wibDay(fromMs + i * 86400000);
      for (const w of WINDOWS) { const t = slotTime(accounts, accountId, day, w); if (t >= fromMs) yield { t, key: `${day}|${w.name}` }; }
    }
  }
  /** Slot kosong berikutnya per akun (tanpa antrean), untuk saran waktu di UI. */
  function nextSlot(accountId, skipKeys = new Set()) {
    const accounts = readJson("accounts.json");
    for (const s of slotsFor(accounts, accountId, Date.now() + LEAD_MIN * 60000)) if (!skipKeys.has(s.key)) return s;
    return null;
  }
  function usedSlots() {
    const accounts = readJson("accounts.json"), state = readJson("state.json");
    const reels = Object.fromEntries(readJson("reels.json").map((r) => [r.id, r]));
    const used = Object.fromEntries(accounts.map((a) => [a.id, new Set()]));
    for (const [rid, s] of Object.entries(state)) {
      const acc = reels[rid]?.account;
      if (!acc || s.status !== "scheduled" || !s.scheduled_for) continue;
      const ms = new Date(s.scheduled_for).getTime();
      const mins = Math.floor(((ms + WIB) % 86400000) / 60000);
      const w = WINDOWS.find((x) => mins >= x.startMin - 60 && mins < x.startMin + x.lenMin + 60);
      if (w) used[acc]?.add(`${wibDay(ms)}|${w.name}`);
    }
    return used;
  }
  function suggestSlot(accountId) {
    const s = nextSlot(accountId, usedSlots()[accountId] || new Set());
    return s ? { at: new Date(s.t).toISOString(), label: wibLabel(s.t) } : null;
  }
  function slotsPreview(days) {
    const accounts = readJson("accounts.json");
    return accounts.map((a) => { const out = []; for (const s of slotsFor(accounts, a.id, Date.now() + LEAD_MIN * 60000)) { if (out.length >= days * 2) break; out.push(wibLabel(s.t)); } return { id: a.id, slots: out }; });
  }
  /** Susun jadwal otomatis untuk semua video "rendered" yang belum diposting/dijadwalkan. */
  function planSchedule({ leadMin = LEAD_MIN } = {}) {
    const accounts = readJson("accounts.json"), state = readJson("state.json");
    const reels = Object.fromEntries(readJson("reels.json").map((r) => [r.id, r]));
    const used = usedSlots();
    const items = [];
    const problems = [];
    for (const b of [...readJson("batches.json")].sort((x, y) => String(x.created).localeCompare(String(y.created)))) {
      for (const i of b.items) {
        if (!i.reel_id || !i.out_file || !reels[i.reel_id]?.verified || state[i.reel_id]?.status !== "rendered") continue;
        if (!fs.existsSync(path.join(ROOT, i.out_file))) continue;
        let pick = null;
        for (const s of slotsFor(accounts, i.account_id, Date.now() + leadMin * 60000)) if (!used[i.account_id].has(s.key)) { pick = s; break; }
        if (!pick) { problems.push(`${i.account_id}: tidak ada slot kosong dalam ${MAX_DAYS} hari.`); continue; }
        used[i.account_id].add(pick.key);
        try { items.push(planPublish(b.id, i.account_id, { at: pick.t })); }
        catch (e) { problems.push(`${i.account_id}: ${e.message}`); }
      }
    }
    return { items, problems, hash: hashOf(items.map((x) => x.hash)) };
  }

  // ---------- Kalender mingguan ----------
  /** Akun yang ikut dijadwalkan. Default aktif; set "active": false di accounts.json untuk menonaktifkan. */
  const isActive = (a) => a.active !== false;
  /**
   * Peta N hari ke depan: tiap akun aktif punya 2 slot per hari (pagi, malam). Slot terisi video
   * terjadwal bila ada; sisanya diisi berurutan oleh item yang paling dekat siap tayang.
   * Tahap: scheduled, ready (sudah render), render (dalam batch, belum render), batch (teks terverifikasi
   * belum masuk batch), verify (teks belum dicek), need (belum ada teks).
   */
  function calendarPlan(days = 7) {
    days = Math.max(1, Math.min(14, Math.floor(Number(days)) || 7));
    const accounts = readJson("accounts.json"), state = readJson("state.json");
    const reels = readJson("reels.json"), batches = readJson("batches.json");
    const inBatch = new Set(batches.flatMap((b) => b.items.map((i) => i.reel_id).filter(Boolean)));
    const now = Date.now(), nowDay = wibDay(now);
    const dayList = Array.from({ length: days }, (_, i) => wibDay(now + i * 86400000));
    const stageOf = (r) => {
      const st = state[r.id]?.status;
      if (st === "posted" || st === "scheduled") return null;
      if (st === "rendered") return "ready";
      if (!r.verified) return "verify";
      return inBatch.has(r.id) ? "render" : "batch";
    };
    const order = { ready: 0, render: 1, batch: 2, verify: 3 };
    const out = [], needs = [];
    for (const a of accounts.filter(isActive)) {
      const pool = reels.filter((r) => r.account === a.id && stageOf(r))
        .map((r) => ({ r, stage: stageOf(r) })).sort((x, y) => order[x.stage] - order[y.stage]);
      const sched = new Map();
      for (const r of reels.filter((x) => x.account === a.id && state[x.id]?.status === "scheduled" && state[x.id].scheduled_for)) {
        const ms = new Date(state[r.id].scheduled_for).getTime();
        const mins = Math.floor(((ms + WIB) % 86400000) / 60000);
        const w = WINDOWS.find((x) => mins >= x.startMin - 60 && mins < x.startMin + x.lenMin + 60);
        if (w) sched.set(`${wibDay(ms)}|${w.name}`, { r, ms });
      }
      const cells = []; const count = { scheduled: 0, ready: 0, render: 0, batch: 0, verify: 0, need: 0 };
      for (const day of dayList) for (const w of WINDOWS) {
        const t = slotTime(accounts, a.id, day, w), key = `${day}|${w.name}`;
        const cell = { accountId: a.id, day, window: w.name, at: new Date(t).toISOString(), label: wibLabel(t) };
        const hit = sched.get(key);
        if (hit) { Object.assign(cell, { stage: "scheduled", at: new Date(hit.ms).toISOString(), label: wibLabel(hit.ms), reelId: hit.r.id, first: hit.r.lines?.[0] || "" }); }
        else if (t < now + LEAD_MIN * 60000) { cell.stage = "past"; }
        else { const p = pool.shift(); if (p) Object.assign(cell, { stage: p.stage, reelId: p.r.id, first: p.r.lines?.[0] || "" }); else cell.stage = "need"; }
        if (count[cell.stage] !== undefined) count[cell.stage]++;
        cells.push(cell);
      }
      out.push({ accountId: a.id, cells, count });
      needs.push({ accountId: a.id, ...count, connected: configured(a.id), hasReference: !!a.reference_url && a.reference_status !== "unavailable" });
    }
    const batchNeed = (n) => Math.ceil(n / Math.max(1, accounts.filter(isActive).length));
    const totals = needs.reduce((t, n) => ({ need: t.need + n.need, verify: t.verify + n.verify, batch: t.batch + n.batch, render: t.render + n.render, ready: t.ready + n.ready }), { need: 0, verify: 0, batch: 0, render: 0, ready: 0 });
    return { days: dayList, today: nowDay, accounts: out, needs, totals, batchesNeeded: batchNeed(Math.max(0, ...needs.map((n) => n.need + n.verify + n.batch))), activeAccounts: accounts.filter(isActive).map((a) => a.id), allAccounts: accounts.map((a) => ({ id: a.id, name: a.name, active: isActive(a) })) };
  }
  function setActive(accountId, active) {
    const accounts = readJson("accounts.json");
    const a = accounts.find((x) => x.id === accountId);
    if (!a) fail("Akun tidak ditemukan.");
    a.active = !!active;
    writeJson("accounts.json", accounts);
    audit("account_active", { account: accountId, active: a.active });
    return { id: accountId, active: a.active };
  }

  return { ALLOWED_TAGS, DEFAULT_TAGS, loadEnv, configured, saveCredentials, checkConnection, planPublish, executePublish, audit, readEvents, interruptedPublishes, planCancel, executeCancel, tokenHealth, allTokenHealth, syncStatuses, planSchedule, calendarPlan, setActive, suggestSlot, slotsPreview, wibLabel, readProfiles, refreshProfile, refreshProfiles, profilePicPath };
}
