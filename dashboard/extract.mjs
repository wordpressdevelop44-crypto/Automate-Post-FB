// Ekstraksi teks reel lewat agy, dua tahap:
//  A. Kumpulkan daftar link reel (jarang, butuh login) → data/reel-index.json
//     startIndexJob → agy (browser chrome-fb, profil login) scroll tab Reels dan hanya menulis ID reel
//     acceptIndex   → dashboard memvalidasi lalu menggabungkan ID ke reel-index.json
//     importLinks / exportIndex → tempel link manual, atau pindahkan daftar antar mesin (laptop → RDP)
//  B. Baca teks (rutin, tanpa login):
//     startJob → ambil N ID tertua yang belum diekstrak dari reel-index.json, agy membuka link langsung
//                lewat browser bersih chrome-anon (tanpa login), hasil ke data/inbox/<id>.result.json
//     listInbox → dashboard menampilkan hasil untuk ditinjau
//     acceptItem → teks yang sudah Anda cek disimpan ke data/reels.json (verified: true)
// Hasil agy tidak pernah dipercaya begitu saja: divalidasi dan dicek manual dulu.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { capacity } from "./allocator.mjs";
import { reviewReels } from "./review.mjs";
import { pickModel } from "./models.mjs";

// Model bawaan agy untuk tugas ekstraksi. Daftar model: `agy models`.
const AGY_MODEL = "gemini-4-neon-medium";
const AGY_EFFORT = "medium";

// Server MCP browser. chrome-fb = profil Chrome yang sudah login (hanya untuk mengumpulkan daftar).
// chrome-anon = browser bersih sementara tanpa login (untuk membaca teks), didaftarkan sekali dengan:
//   agy mcp add chrome-anon -- npx.cmd -y chrome-devtools-mcp@latest --isolated --headless
export const BROWSER_LOGIN = "chrome-fb";
export const BROWSER_ANON = "chrome-anon";

const ID_RE = /^\d{5,25}$/;
const REEL_URL_RE = /^https:\/\/(?:www\.|m\.|web\.)?facebook\.com\/reel\/(\d{5,25})(?:[/?#].*)?$/;

/** Ambil ID reel dari daftar (array atau teks bebas: ID angka atau link facebook.com/reel/<id>). */
export function parseReelRefs(input) {
  const tokens = Array.isArray(input)
    ? input.map(String)
    : String(input ?? "").split(/\r?\n/).filter((l) => !l.trim().startsWith("#")).flatMap((l) => l.split(/[\s,;]+/));
  const ids = [], rejected = [], seen = new Set();
  for (let t of tokens) {
    t = t.trim();
    if (!t || t.startsWith("#")) continue;
    const id = ID_RE.test(t) ? t : t.match(REEL_URL_RE)?.[1];
    if (!id) { rejected.push(t.slice(0, 80)); continue; }
    if (!seen.has(id)) { seen.add(id); ids.push(id); }
  }
  return { ids, rejected };
}

/** Gabung ID baru ke daftar lama (keduanya tertua → terbaru). Hasil pindai lengkap menjadi acuan urutan. */
export function mergeIds(prev, ids, complete) {
  if (complete) {
    const set = new Set(ids);
    return [...ids, ...prev.filter((x) => !set.has(x))];
  }
  const set = new Set(prev);
  return [...prev, ...ids.filter((x) => !set.has(x))];
}

export function createExtractor({ ROOT, DATA, readJson, writeJson, runAgy }) {
  const INBOX = path.join(DATA, "inbox");
  fs.mkdirSync(INBOX, { recursive: true });
  const f = (id, ext) => path.join(INBOX, `${id}.${ext}`);

  // agy yang dijalankan server ini. Saat server berhenti, seluruh pohon prosesnya ikut dimatikan.
  const children = new Set();
  const killTreeSync = () => {
    for (const pid of children) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  };
  process.on("exit", killTreeSync);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
  const okId = (id) => /^x[a-z0-9]{4,12}$/.test(id);

  const readFile = (p) => JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));

  function reelIdFromUrl(url) {
    const m = String(url || "").match(/\/reel\/(\d+)|[?&]v=(\d+)|\/videos\/(\d+)/);
    return m ? m[1] || m[2] || m[3] : null;
  }

  // Tugas review otomatis yang sedang berjalan di server ini: id -> { cancelled, pid }.
  const reviews = new Map();
  const isRunning = (job) => (job.auto ? reviews.has(job.id) : alive(job.pid));

  // ---------- saklar otomatis (data/settings.json, awalnya mati) ----------
  const settings = () => {
    let s = {};
    try { s = readJson("settings.json"); } catch { /* belum ada */ }
    return { autoReview: s.autoReview === true, autoProduce: s.autoProduce === true, autoSchedule: s.autoSchedule === true };
  };
  function setSettings(patch) {
    const next = settings();
    for (const k of Object.keys(next)) if (typeof patch[k] === "boolean") next[k] = patch[k];
    writeJson("settings.json", next);
    return next;
  }
  const setAutoReview = (on) => setSettings({ autoReview: on === true });

  const alive = (pid) => {
    if (!pid) return false;
    try { process.kill(pid, 0); return true; } catch { return false; }
  };

  // ---------- daftar reel (data/reel-index.json) ----------
  const readIndex = () => { try { return readJson("reel-index.json"); } catch { return {}; } };
  const findAccount = (id) => readJson("accounts.json").find((a) => a.id === id);

  // Reel yang dipilih pemilik "Lewati selamanya" (data/reel-skip.json).
  const readSkip = () => { try { return readJson("reel-skip.json"); } catch { return {}; } };

  /** ID yang tidak perlu diambil lagi: sudah jadi teks, atau dilewati selamanya. */
  function extractedIds(accountId) {
    const out = new Set(readSkip()[accountId] || []);
    for (const r of readJson("reels.json")) {
      if (r.account !== accountId) continue;
      out.add(String(r.id));
      const u = reelIdFromUrl(r.source_url);
      if (u) out.add(u);
    }
    return out;
  }

  /** ID yang sedang dikerjakan tugas ekstraksi lain (berjalan, atau hasilnya belum diproses). */
  function pendingTargets(accountId) {
    const out = new Set();
    for (const name of fs.readdirSync(INBOX)) {
      const m = name.match(/^(x[a-z0-9]+)\.job\.json$/);
      if (!m) continue;
      let job;
      try { job = readFile(path.join(INBOX, name)); } catch { continue; }
      if ((job.kind || "extract") !== "extract" || job.account_id !== accountId) continue;
      const resFile = f(job.id, "result.json");
      if (!fs.existsSync(resFile)) {
        if (isRunning(job)) for (const t of job.targets || []) out.add(t);
        continue;
      }
      try {
        const arr = readFile(resFile);
        if (!Array.isArray(arr)) continue;
        arr.forEach((raw, i) => {
          if ((job.handled || []).includes(i)) return;
          const id = reelIdFromUrl(raw?.source_url);
          if (id) out.add(id);
        });
      } catch { /* hasil rusak: dilewati */ }
    }
    return out;
  }

  function indexSummary() {
    const idx = readIndex();
    return readJson("accounts.json").map((a) => {
      const e = idx[a.id];
      const reels = e?.reels || [];
      let remaining = 0;
      if (reels.length) {
        const done = extractedIds(a.id), pend = pendingTargets(a.id);
        remaining = reels.filter((id) => !done.has(id) && !pend.has(id)).length;
      }
      return { account_id: a.id, count: reels.length, remaining, complete: e?.complete === true, collected: e?.collected || "", source: e?.source || "" };
    });
  }

  function saveIndex(accountId, ids, { complete, source }) {
    const idx = readIndex();
    const prev = idx[accountId]?.reels || [];
    const merged = mergeIds(prev, ids, complete);
    const added = merged.length - prev.length;
    idx[accountId] = {
      collected: new Date().toISOString().slice(0, 10),
      complete: complete === true || (idx[accountId]?.complete === true && !complete),
      source: source || idx[accountId]?.source || "manual",
      reels: merged,
    };
    writeJson("reel-index.json", idx);
    return { added, total: merged.length, complete: idx[accountId].complete };
  }

  function exportIndex(accountId) {
    if (!findAccount(accountId)) throw new Error("Akun tidak ditemukan.");
    const e = readIndex()[accountId];
    if (!e?.reels?.length) throw new Error("Akun ini belum punya daftar reel.");
    return e.reels.join("\n") + "\n";
  }

  /** Tempel link/ID manual. order: "oldest" (default, seperti hasil ekspor) atau "newest" (seperti tampilan tab Reels). */
  function importLinks(accountId, text, order = "oldest") {
    if (!findAccount(accountId)) throw new Error("Akun tidak ditemukan.");
    const { ids, rejected } = parseReelRefs(text);
    if (ids.length === 0) throw new Error("Tidak ada link reel yang valid. Format: facebook.com/reel/<angka> atau ID angka, satu per baris.");
    if (ids.length > 5000) throw new Error("Terlalu banyak (maksimal 5000).");
    if (order === "newest") ids.reverse();
    return { ...saveIndex(accountId, ids, { complete: false, source: "manual" }), rejected: rejected.length };
  }

  // ---------- pengaturan izin & peluncuran agy ----------
  function writeSettings(id, browser) {
    // Izin hanya untuk sesi agy ini (lewat --settings, tidak disimpan permanen):
    //  - allow: tool browser yang dipakai tahap ini dan halaman Facebook saja. Tool lain tetap minta persetujuan.
    //  - deny: browser tahap lain, Chrome utama pemilik, serta file data dan kode proyek. Hasil hanya lewat data/inbox/.
    // (Penulisan di dalam folder proyek diizinkan bawaan oleh agy, jadi pembatasnya adalah deny.)
    const fwd = ROOT.replace(/\\/g, "/");
    const other = browser === BROWSER_ANON ? BROWSER_LOGIN : BROWSER_ANON;
    const settings = {
      permissions: {
        allow: [
          `mcp(${browser}/*)`,
          // Headless tidak bisa meminta persetujuan: izinkan menulis hanya file hasil tugas ini.
          `write_file(${fwd}/data/inbox/${id}.result.json)`,
          ...["www.facebook.com", "m.facebook.com", "web.facebook.com", "facebook.com"].flatMap((h) => [`execute_url(${h})`, `read_url(${h})`]),
        ],
        deny: [
          `mcp(${other}/*)`,
          // Jangan sentuh Chrome utama pemilik (server chrome-devtools memakai --autoConnect).
          "mcp(chrome-devtools/*)",
          ...["reels", "state", "accounts", "sources", "batches", "reel-index", "reel-skip", "settings"].map((n) => `write_file(${fwd}/data/${n}.json)`),
          // Catatan: wildcard folder pada deny terbukti TIDAK bekerja di agy, jadi hanya file persis yang dilindungi.
          `write_file(${fwd}/AGENTS.md)`,
          `write_file(${fwd}/package.json)`,
          `write_file(${fwd}/.env)`,
        ],
      },
    };
    fs.writeFileSync(f(id, "settings.json"), JSON.stringify(settings, null, 2) + "\n");
  }

  function launch(id, job) {
    // agy dijalankan di latar belakang (headless, tanpa jendela). Argumen berupa array,
    // nilainya dari id buatan server dan konstanta, bukan dari input pengguna.
    const args = [
      "--model", AGY_MODEL,
      "--effort", AGY_EFFORT,
      "--settings", `data\\inbox\\${id}.settings.json`,
      "--print-timeout", "900s",
      "-p", `Baca file data\\inbox\\${id}.prompt.txt lalu kerjakan persis instruksi di dalamnya.`,
    ];
    if (process.env.DASH_NO_LAUNCH) return false;
    args[1] = pickModel(AGY_MODEL);
    const fd = fs.openSync(f(id, "log"), "a");
    // TIDAK memakai detached: proses tanpa konsol membuat tiap server MCP turunan agy membuka
    // jendela cmd sendiri. Tanpa detached + windowsHide, semuanya berbagi satu konsol tersembunyi.
    const p = spawn("agy", args, { cwd: ROOT, stdio: ["ignore", fd, fd], windowsHide: true });
    p.on("error", (e) => fs.appendFileSync(f(id, "log"), `\n[gagal menjalankan agy: ${e.message}]\n`));
    p.on("exit", () => {
      children.delete(p.pid);
      try { saveFinishedIndexes(); continueChain(id); } catch (e) { fs.appendFileSync(f(id, "log"), `\n[ekstrak semua berhenti: ${e.message}]\n`); }
    });
    fs.closeSync(fd);
    if (!p.pid) return false;
    children.add(p.pid);
    job.pid = p.pid;
    fs.writeFileSync(f(id, "job.json"), JSON.stringify(job, null, 2) + "\n");
    return true;
  }

  const reelUrl = (id) => `https://www.facebook.com/reel/${id}`;

  // ---------- tahap B: baca teks tanpa login ----------
  function buildPrompt(job, account, targets) {
    const rel = `data\\inbox\\${job.id}.result.json`;
    return `Tugas: ekstrak teks overlay dari reel Facebook publik, urut dari yang tertua (sesuai daftar di bawah).
Baca AGENTS.md di folder ini dan ikuti aturannya. Aturan utama: teks harus PERSIS sama dengan di video, jangan direvisi, diringkas, atau diperbaiki.

Akun: ${account.name}${account.reference_page ? ` (referensi: ${account.reference_page})` : ""}

Cara kerja:
0. Pakai HANYA tool browser dari server MCP "${BROWSER_ANON}" (browser bersih tanpa login). Jangan memakai "${BROWSER_LOGIN}" atau "chrome-devtools".
1. Buka link di bawah SATU PER SATU, urut dari atas. Jangan berpindah reel dengan panah atau scroll di pemutar (itu meminta login); buka tiap link langsung.
${targets.map((id, i) => `   ${i + 1}. ${reelUrl(id)}`).join("\n")}
2. Jika muncul pop-up login "See more on Facebook", tutup dengan tombol X (Close). Itu diizinkan. JANGAN mengisi email, password, atau kode apa pun.
3. Jika halaman tetap memaksa login dan pop-up tidak bisa ditutup, atau muncul CAPTCHA / checkpoint / "verifikasi bahwa kamu manusia": BERHENTI. Jangan mencoba melewatinya. Tulis hasil dari reel yang sudah terbaca saja, dan jelaskan alasan berhenti di notes item terakhir.
4. Beri jeda sekitar 5–10 detik antar reel. Jangan membuka reel di luar daftar.
5. Untuk tiap reel: putar, ambil frame saat SELURUH teks overlay tampil, lalu salin teksnya persis. Jika teks muncul bertahap, pastikan semua barisnya terbaca. Isi source_url dengan link reel di atas.
6. Jika ada karakter yang tidak yakin (tertutup caption/tombol, buram, terpotong), JANGAN menebak. Tulis di notes dan set confident ke false. Jika reel tidak bisa dibuka atau tidak ada teks, isi lines dengan [] dan jelaskan di notes.

Hasil: tulis SATU file JSON ke ${rel} (hanya file ini, jangan mengubah file lain). Isinya array, satu objek per reel yang dicoba:
{"source_url": "<link reel>", "title": "<judul overlay, mis. DID YOU KNOW>", "lines": ["<baris 1>", "<baris 2>"], "outro": ["<baris penutup jika ada>"], "confident": true, "notes": ""}
Jangan memakai kata verified di hasilnya. Pengecekan akhir dilakukan pemilik lewat dashboard.
`;
  }

  function startJob(accountId, count, chain = null) {
    const account = findAccount(accountId);
    if (!account) throw new Error("Akun tidak ditemukan.");
    count = Math.floor(Number(count));
    if (!(count >= 1 && count <= 10)) throw new Error("Jumlah video 1–10.");
    const list = readIndex()[accountId]?.reels || [];
    if (list.length === 0) throw new Error("Akun ini belum punya daftar reel. Kumpulkan daftar dulu (butuh login) atau tempel link reel.");
    const done = extractedIds(accountId), pend = pendingTargets(accountId);
    const targets = list.filter((id) => !done.has(id) && !pend.has(id)).slice(0, count);
    if (targets.length === 0) throw new Error("Semua reel di daftar sudah diekstrak atau sedang dikerjakan. Kumpulkan ulang daftar untuk reel yang lebih baru.");

    const id = "x" + Date.now().toString(36);
    const job = { id, kind: "extract", account_id: accountId, count: targets.length, targets, created: new Date().toISOString(), handled: [], ...(chain ? { chain: true, ...chain } : {}) };
    fs.writeFileSync(f(id, "prompt.txt"), buildPrompt(job, account, targets));
    fs.writeFileSync(f(id, "job.json"), JSON.stringify(job, null, 2) + "\n");
    let launched;
    if (settings().autoReview) launched = startReview(job);
    else {
      writeSettings(id, BROWSER_ANON);
      launched = launch(id, job);
    }
    return { job, launched };
  }

  // ---------- review otomatis ----------
  /** Satu sesi agy di folder kerja sementara; selesai saat prosesnya keluar. */
  function spawnAgy(state, id, { cwd, model, prompt, settings: file }) {
    return new Promise((resolve) => {
      const fd = fs.openSync(f(id, "log"), "a");
      const p = spawn("agy", ["--model", pickModel(model), "--effort", AGY_EFFORT, "--settings", file, "--print-timeout", "900s", "-p", prompt], { cwd, stdio: ["ignore", fd, fd], windowsHide: true });
      fs.closeSync(fd);
      p.on("error", (e) => { fs.appendFileSync(f(id, "log"), `\n[gagal menjalankan agy: ${e.message}]\n`); resolve(); });
      p.on("exit", () => { children.delete(p.pid); resolve(); });
      if (p.pid) { children.add(p.pid); state.pid = p.pid; }
    });
  }

  function startReview(job) {
    if (!runAgy && process.env.DASH_NO_LAUNCH) return false;
    job.auto = true;
    fs.writeFileSync(f(job.id, "job.json"), JSON.stringify(job, null, 2) + "\n");
    const state = { cancelled: false, pid: null };
    reviews.set(job.id, state);
    runReview(job.id, state)
      .catch((e) => fs.appendFileSync(f(job.id, "log"), `\n[review gagal: ${e.message}]\n`))
      .finally(() => reviews.delete(job.id));
    return true;
  }

  async function runReview(id, state) {
    const job = readFile(f(id, "job.json"));
    const workDir = path.join(os.tmpdir(), "fbauto-review", id);
    const run = runAgy || ((o) => spawnAgy(state, id, o));
    const { error, items } = await reviewReels({ targets: job.targets, workDir, run, cancelled: () => state.cancelled });
    // Folder sementara yang masih terkunci (EPERM di Windows) tidak boleh menggagalkan hasil tugas.
    try { fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* dibiarkan di folder temp */ }

    // Hanya reel yang selesai diperiksa yang masuk hasil; sisanya akan diambil lagi.
    const done = items.filter((x) => x.status !== "unprocessed");
    fs.writeFileSync(f(id, "result.json"), JSON.stringify(done.map((x) => ({
      source_url: reelUrl(x.reel), title: x.data?.title || "", lines: x.data?.lines || [], outro: x.data?.outro || [],
      confident: x.status === "passed", notes: x.reason,
    })), null, 2) + "\n");

    const failures = [];
    done.forEach((x, index) => {
      try {
        if (x.status === "passed") acceptItem(id, index, { ...x.data, source_url: reelUrl(x.reel), notes: "" }, "Lolos review otomatis (dua pembacaan cocok).");
        else { rejectItem(id, index, true); failures.push(`${x.reel}: ${x.reason}`); }
      } catch (e) { failures.push(`${x.reel}: ${e.message}`); }
    });
    const passed = done.length - failures.length;
    const latest = readFile(f(id, "job.json"));
    latest.summary = `${passed} lolos, ${failures.length} dilewati${failures.length ? ` (${failures.join("; ")})` : ""}.${error ? ` ${error}` : ""}`;
    if (state.cancelled || error) latest.chain = false;
    if (error && !state.cancelled) latest.problem = error;
    fs.writeFileSync(f(id, "job.json"), JSON.stringify(latest, null, 2) + "\n");
    continueChain(id);
  }

  // ---------- ekstraksi bersambung: tugas 10 reel, satu per satu ----------
  // Data rangkaian di tugas: quota = sisa reel akun ini sesudah tugas ini (tidak ada = semua),
  // queue = akun berikutnya [{ account_id, count }].
  function listJobs() {
    return fs.readdirSync(INBOX).filter((n) => /^x[a-z0-9]+\.job\.json$/.test(n))
      .map((n) => { try { return readFile(path.join(INBOX, n)); } catch { return null; } }).filter(Boolean);
  }

  function assertNoChain() {
    if (listJobs().some((j) => j.chain && isRunning(j))) throw new Error("Ekstraksi otomatis sedang berjalan. Tunggu selesai atau batalkan dulu.");
  }

  function startAll(accountId) {
    assertNoChain();
    return startJob(accountId, 10, {});
  }

  const startQuota = (accountId, count, queue) => startJob(accountId, Math.min(10, count), { quota: count - Math.min(10, count), queue });

  /**
   * Kekurangan teks per akun aktif untuk semua video mentah:
   * slot batch yang menunggu teks + batch yang masih bisa dibuat - teks belum dipakai - yang sedang diekstrak.
   */
  function textNeed() {
    const accounts = readJson("accounts.json").filter((a) => a.active !== false);
    const items = readJson("batches.json").flatMap((b) => b.items);
    const used = new Set(items.map((i) => i.reel_id).filter(Boolean));
    const reels = readJson("reels.json");
    // Satu batch mengambil satu potongan per akun dari satu video mentah yang sama.
    const future = accounts.length ? readJson("sources.json").reduce((n, s) => n + capacity(s, accounts.length).batches, 0) : 0;
    const summary = indexSummary();
    return accounts.map((a) => {
      const slots = future + items.filter((i) => i.account_id === a.id && i.status === "waiting_text").length;
      const unused = reels.filter((r) => r.account === a.id && r.verified && !used.has(r.id)).length;
      const pending = pendingTargets(a.id).size;
      const need = Math.max(0, slots - unused - pending);
      const listed = summary.find((x) => x.account_id === a.id)?.remaining || 0;
      return { account_id: a.id, slots, unused, pending, need, take: Math.min(need, listed) };
    });
  }

  function startNeeded() {
    assertNoChain();
    const queue = textNeed().filter((n) => n.take > 0).map((n) => ({ account_id: n.account_id, count: n.take }));
    if (!queue.length) throw new Error("Tidak ada yang bisa diekstrak: stok teks sudah cukup, atau daftar reel masih kosong.");
    const [first, ...rest] = queue;
    return startQuota(first.account_id, first.count, rest);
  }

  /**
   * Dipanggil saat agy selesai. Tugas berikutnya hanya dibuat bila semua reel tugas ini ada di hasil.
   * Hasil tidak lengkap berarti agy terhenti (login, CAPTCHA, galat), jadi rangkaian dihentikan.
   */
  function continueChain(jobId) {
    const jf = f(jobId, "job.json");
    const job = readFile(jf);
    if (!job.chain) return null;
    job.chain = false;
    let next = null;
    let arr = [];
    try { arr = readFile(f(jobId, "result.json")); } catch { /* tanpa hasil */ }
    if (!Array.isArray(arr)) arr = [];
    const got = new Set(arr.map((r) => reelIdFromUrl(r?.source_url)));
    if (!job.targets.every((t) => got.has(t))) job.chain_note = "Ekstraksi otomatis berhenti: hasil tugas ini tidak lengkap. Cek catatan agy, lalu mulai lagi.";
    else if (!arr.some((r) => Array.isArray(r?.lines) && r.lines.length)) job.chain_note = "Ekstraksi otomatis berhenti: tidak ada teks yang terbaca di tugas ini. Cek catatan agy.";
    else {
      const queue = [...(job.queue || [])];
      const tries = [];
      if (job.quota === undefined) tries.push(() => startJob(job.account_id, 10, {}));
      else if (job.quota > 0) tries.push(() => startQuota(job.account_id, job.quota, queue));
      queue.forEach((q, i) => tries.push(() => startQuota(q.account_id, q.count, queue.slice(i + 1))));
      // Video mentah yang diunggah saat rangkaian berjalan menambah kebutuhan: hitung ulang di akhir.
      if (job.quota !== undefined) tries.push(() => startNeeded());
      job.chain_note = "";
      // Akun yang daftarnya habis dilewati, lanjut ke akun berikutnya.
      for (const run of tries) {
        try {
          next = run();
          job.chain_note = next.launched ? "" : "Ekstraksi otomatis berhenti: agy gagal dijalankan.";
          break;
        } catch (e) { job.chain_note = e.message; }
      }
      if (!next && job.quota !== undefined && !textNeed().some((n) => n.take > 0)) job.chain_note = "Selesai: tidak ada lagi teks yang perlu diekstrak.";
    }
    fs.writeFileSync(jf, JSON.stringify(job, null, 2) + "\n");
    return next;
  }

  // ---------- tahap A: kumpulkan daftar link (butuh login) ----------
  function buildIndexPrompt(job, account) {
    const rel = `data\\inbox\\${job.id}.result.json`;
    return `Tugas: kumpulkan DAFTAR ID reel dari satu Page Facebook. Jangan membaca teks videonya.
Baca AGENTS.md di folder ini dan ikuti aturannya.

Page referensi (${account.name}): ${account.reference_url}

Cara kerja:
0. Pakai HANYA tool browser dari server MCP "${BROWSER_LOGIN}" (Chrome khusus dengan profil login). Jangan memakai "${BROWSER_ANON}" atau "chrome-devtools".
1. Buka link di browser, lalu buka tab Reels page itu.
2. Scroll turun PELAN (jeda 2–3 detik tiap scroll) sampai tidak ada reel baru muncul setelah 3 kali scroll berturut-turut, atau sampai batas 400 reel. Jangan membuka reel satu per satu.
3. Dari halaman, kumpulkan semua angka ID dari tautan berbentuk /reel/<angka>. Catat sesuai urutan tampil di halaman (biasanya terbaru di atas), tanpa duplikat.
4. Jika halaman meminta login, JANGAN mengisi email, password, atau kode apa pun. Berhenti dan minta saya (pemilik) login sendiri di browser. Jika muncul CAPTCHA atau checkpoint, berhenti dan jelaskan.

Hasil: tulis SATU file JSON ke ${rel} (hanya file ini, jangan mengubah file lain). Isinya objek:
{"reached_end": true, "reel_ids": ["<id terbaru>", "...", "<id tertua>"], "notes": ""}
reached_end = true HANYA jika Anda benar-benar sudah sampai ujung daftar (tidak ada reel baru setelah scroll). Jika berhenti karena batas, login, atau kendala lain, isi false dan jelaskan di notes.
`;
  }

  function startIndexJob(accountId) {
    const account = findAccount(accountId);
    if (!account) throw new Error("Akun tidak ditemukan.");
    if (!account.reference_url) throw new Error("Akun ini belum punya link referensi.");
    const id = "x" + Date.now().toString(36);
    const job = { id, kind: "index", account_id: accountId, count: 0, created: new Date().toISOString(), handled: [] };
    fs.writeFileSync(f(id, "prompt.txt"), buildIndexPrompt(job, account));
    fs.writeFileSync(f(id, "job.json"), JSON.stringify(job, null, 2) + "\n");
    writeSettings(id, BROWSER_LOGIN);
    const launched = launch(id, job);
    return { job, launched };
  }

  function readIndexResult(jobId) {
    const obj = readFile(f(jobId, "result.json"));
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("Isi hasil bukan objek.");
    const { ids, rejected } = parseReelRefs(obj.reel_ids);
    if (ids.length === 0) throw new Error("Tidak ada ID reel yang valid di hasil.");
    return { newestFirst: ids, rejected: rejected.length, reached_end: obj.reached_end === true, notes: cleanStr(obj.notes, 500) };
  }

  function acceptIndex(jobId) {
    if (!okId(jobId) || !fs.existsSync(f(jobId, "job.json"))) throw new Error("Tugas tidak ditemukan.");
    const jf = f(jobId, "job.json");
    const job = readFile(jf);
    if (job.kind !== "index") throw new Error("Ini bukan tugas daftar reel.");
    if (job.accepted) throw new Error("Daftar ini sudah disimpan.");
    if (!fs.existsSync(f(jobId, "result.json"))) throw new Error("Belum ada hasil.");
    const r = readIndexResult(jobId);
    const out = saveIndex(job.account_id, [...r.newestFirst].reverse(), { complete: r.reached_end, source: "agy" });
    job.accepted = true;
    fs.writeFileSync(jf, JSON.stringify(job, null, 2) + "\n");
    return out;
  }

  function rejectIndex(jobId) {
    if (!okId(jobId) || !fs.existsSync(f(jobId, "job.json"))) throw new Error("Tugas tidak ditemukan.");
    const jf = f(jobId, "job.json");
    const job = readFile(jf);
    if (job.kind !== "index") throw new Error("Ini bukan tugas daftar reel.");
    job.accepted = true;
    fs.writeFileSync(jf, JSON.stringify(job, null, 2) + "\n");
  }

  // ---------- umum ----------
  function tailLog(id, n = 800) {
    try {
      const s = fs.readFileSync(f(id, "log"), "utf8").replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/^﻿/, "").trim();
      return s.slice(-n);
    } catch { return ""; }
  }

  function cancelJob(jobId) {
    if (!okId(jobId) || !fs.existsSync(f(jobId, "job.json"))) throw new Error("Tugas tidak ditemukan.");
    const job = readFile(f(jobId, "job.json"));
    const review = reviews.get(jobId);
    if (review) {
      review.cancelled = true;
      if (review.pid) spawn("taskkill", ["/PID", String(review.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
      fs.appendFileSync(f(jobId, "log"), "\n[dibatalkan dari dashboard]\n");
      return;
    }
    if (!alive(job.pid)) throw new Error("Tugas ini tidak sedang berjalan.");
    // Membatalkan juga menghentikan rangkaian "ekstrak semua".
    if (job.chain) fs.writeFileSync(f(jobId, "job.json"), JSON.stringify({ ...job, chain: false }, null, 2) + "\n");
    // pid berasal dari file tugas buatan server ini
    spawn("taskkill", ["/PID", String(Number(job.pid)), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
    fs.appendFileSync(f(jobId, "log"), "\n[dibatalkan dari dashboard]\n");
  }

  function cleanStr(s, max) {
    return typeof s === "string" ? s.replace(/\r/g, "").trim().slice(0, max) : "";
  }

  function normalize(raw) {
    const lines = (Array.isArray(raw.lines) ? raw.lines : []).map((x) => cleanStr(x, 300)).filter(Boolean).slice(0, 20);
    const outro = (Array.isArray(raw.outro) ? raw.outro : []).map((x) => cleanStr(x, 300)).filter(Boolean).slice(0, 5);
    const url = cleanStr(raw.source_url, 300);
    return {
      source_url: /^https:\/\/(www\.|m\.)?facebook\.com\//.test(url) || /^https:\/\/fb\.watch\//.test(url) ? url : "",
      title: cleanStr(raw.title, 100),
      lines,
      outro,
      confident: raw.confident === true,
      notes: cleanStr(raw.notes, 500),
    };
  }

  /** Mode otomatis: teks yang kurang langsung diambil begitu daftar reel bertambah. */
  function extractIfAuto() {
    if (!settings().autoReview) return;
    try { startNeeded(); } catch { /* stok cukup, daftar habis, atau ekstraksi sudah berjalan */ }
  }

  /**
   * Coba lagi ekstraksi yang gagal atau terpotong. Tidak dicoba lagi sendiri bila tugas terakhir
   * berhenti karena login/CAPTCHA atau dibatalkan pemilik: itu menunggu pemilik.
   */
  function retryExtraction() {
    const last = listInbox().find((j) => j.job.kind === "extract");
    if (last?.status === "running") return;
    if (last && /captcha|checkpoint|login|dibatalkan/i.test(`${last.job.problem} ${last.job.summary}`)) return;
    extractIfAuto();
  }

  /** Daftar yang selesai dikumpulkan agy langsung disimpan. Hasil yang tidak valid tetap menunggu di Ekstrak Teks. */
  function saveFinishedIndexes() {
    let saved = false;
    for (const job of listJobs()) {
      if (job.kind !== "index" || job.accepted || !job.pid || alive(job.pid)) continue;
      if (!fs.existsSync(f(job.id, "result.json"))) continue;
      try { acceptIndex(job.id); saved = true; } catch { /* hasil rusak */ }
    }
    if (saved) extractIfAuto();
  }

  function listInbox() {
    saveFinishedIndexes();
    const out = [];
    for (const name of fs.readdirSync(INBOX)) {
      const m = name.match(/^(x[a-z0-9]+)\.job\.json$/);
      if (!m) continue;
      const job = readFile(path.join(INBOX, name));
      const kind = job.kind === "index" ? "index" : "extract";
      const resFile = f(job.id, "result.json");
      let status = "waiting";
      let items = [];
      let index = null;
      let error = "";
      const hasResult = fs.existsSync(resFile);
      if (reviews.has(job.id)) status = "running";
      else if (!hasResult && job.auto) {
        status = "failed";
        error = "Review otomatis berhenti sebelum selesai.";
      } else if (!hasResult && job.pid) {
        if (alive(job.pid)) status = "running";
        else {
          status = "failed";
          error = "agy berhenti tanpa menulis hasil.";
        }
      }
      if (hasResult && !reviews.has(job.id)) {
        try {
          if (kind === "index") {
            const r = readIndexResult(job.id);
            index = { count: r.newestFirst.length, reached_end: r.reached_end, notes: r.notes, accepted: job.accepted === true };
          } else {
            const arr = readFile(resFile);
            if (!Array.isArray(arr)) throw new Error("Isi hasil bukan array.");
            items = arr.map((raw, i) => ({ index: i, ...normalize(raw || {}) })).filter((i) => !job.handled.includes(i.index));
          }
          status = "ready";
        } catch (e) {
          status = "error";
          error = "Hasil dari agy tidak bisa dibaca: " + e.message;
        }
      }
      out.push({
        job: { id: job.id, kind, account_id: job.account_id, count: job.count, created: job.created, chain: job.chain === true, chain_note: job.chain_note || "", auto: job.auto === true, summary: job.summary || "", problem: job.problem || "" },
        status, error, items, index,
        log: status === "running" || status === "failed" ? tailLog(job.id) : "",
      });
    }
    return out.sort((a, b) => b.job.created.localeCompare(a.job.created));
  }

  function markHandled(jobId, index) {
    const jf = f(jobId, "job.json");
    const job = readFile(jf);
    if (!job.handled.includes(index)) job.handled.push(index);
    fs.writeFileSync(jf, JSON.stringify(job, null, 2) + "\n");
  }

  function acceptItem(jobId, index, edits, checkedBy = "dicek pemilik lewat dashboard.") {
    if (!okId(jobId) || !fs.existsSync(f(jobId, "job.json"))) throw new Error("Tugas tidak ditemukan.");
    const job = readFile(f(jobId, "job.json"));
    if (job.handled.includes(index)) throw new Error("Item ini sudah diproses.");
    const item = normalize(edits || {});
    if (!item.title) throw new Error("Judul tidak boleh kosong.");
    if (item.lines.length === 0) throw new Error("Isi teks tidak boleh kosong.");

    const reels = readJson("reels.json");
    const rid = reelIdFromUrl(item.source_url) || "m" + Date.now().toString(36);
    if (reels.some((r) => r.id === rid)) throw new Error("Reel ini sudah ada di daftar teks.");
    const account = readJson("accounts.json").find((a) => a.id === job.account_id);
    reels.push({
      id: rid,
      account: job.account_id,
      source_url: item.source_url,
      source_page: account?.reference_page || "",
      title: item.title,
      lines: item.lines,
      outro: item.outro,
      verified: true,
      notes: `Diekstrak oleh agy (tugas ${jobId}), ${checkedBy}${item.notes ? " Catatan agy: " + item.notes : ""}`,
    });
    writeJson("reels.json", reels);
    const state = readJson("state.json");
    state[rid] = { status: "verified", updated: new Date().toISOString().slice(0, 10) };
    writeJson("state.json", state);
    markHandled(jobId, index);
    return { id: rid };
  }

  /** Buang satu hasil. skip = true: reel itu tidak akan diambil lagi. */
  function rejectItem(jobId, index, skip = false) {
    if (!okId(jobId) || !fs.existsSync(f(jobId, "job.json"))) throw new Error("Tugas tidak ditemukan.");
    if (skip) {
      const job = readFile(f(jobId, "job.json"));
      const arr = readFile(f(jobId, "result.json"));
      const rid = reelIdFromUrl(arr?.[index]?.source_url) || (arr?.length === job.targets?.length ? job.targets[index] : null);
      if (!rid) throw new Error("ID reel untuk hasil ini tidak diketahui, jadi tidak bisa dilewati.");
      const all = readSkip();
      all[job.account_id] = [...new Set([...(all[job.account_id] || []), rid])];
      writeJson("reel-skip.json", all);
    }
    markHandled(jobId, index);
  }

  return { settings, setSettings, setAutoReview, startJob, startAll, textNeed, startNeeded, continueChain, startIndexJob, acceptIndex, rejectIndex, importLinks, exportIndex, indexSummary, listInbox, extractIfAuto, retryExtraction, acceptItem, rejectItem, cancelJob };
}
