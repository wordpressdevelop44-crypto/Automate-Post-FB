// Render video per item batch (1 video = 1 akun) dengan Remotion, di latar belakang tanpa jendela.
// Hanya satu render berjalan pada satu waktu. Status disinkronkan dari proses dan file keluaran.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pickMusic } from "./services/music.mjs";

export function createRenderer({ ROOT, DATA, readJson, writeJson }) {
  const RDIR = path.join(DATA, "renders");
  const OUT = path.join(ROOT, "out");
  fs.mkdirSync(RDIR, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  const CLI = path.join(ROOT, "node_modules", "@remotion", "cli", "remotion-cli.js");
  const key = (batchId, accountId) => `${batchId}-${accountId}`;
  const okKey = (s) => /^b[a-z0-9]+-a\d+$/.test(s);

  const children = new Set();
  const killTreeSync = () => {
    for (const pid of children) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  };
  process.on("exit", killTreeSync);

  const alive = (pid) => {
    if (!pid) return false;
    try { process.kill(pid, 0); return true; } catch { return false; }
  };

  const logPath = (k) => path.join(RDIR, `${k}.log`);
  const outPath = (k) => path.join(OUT, `${k}.mp4`);

  function logText(k) {
    try {
      return fs.readFileSync(logPath(k), "utf8").replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "\n");
    } catch { return ""; }
  }
  function progress(k) {
    // Remotion mencetak "Rendered n/N" lalu "Encoded n/N". Hitung kedua tahap sebagai satu progres.
    const all = [...logText(k).matchAll(/(Rendered|Encoded)\s+(\d+)\/(\d+)/g)];
    if (all.length === 0) return null;
    const [, phase, a, b] = all[all.length - 1];
    const total = Number(b);
    return { done: phase === "Encoded" ? Math.round(total / 2 + Number(a) / 2) : Math.round(Number(a) / 2), total };
  }

  function anyRendering(batches) {
    return batches.some((b) => b.items.some((i) => i.status === "rendering" && alive(i.pid)));
  }

  /** Samakan status dengan kenyataan (proses mati / file ada). Mengembalikan true jika ada perubahan. */
  function reconcile(batches) {
    let changed = false;
    for (const b of batches) for (const i of b.items) {
      if (!(i.status === "rendering" || (i.status === "failed" && !i.out_file)) || alive(i.pid)) continue;
      const k = key(b.id, i.account_id);
      // Sukses = file keluaran ada dan tidak kosong, serta log mencatat "Encoded N/N" (tahap terakhir Remotion).
      const ok = fs.existsSync(outPath(k)) && fs.statSync(outPath(k)).size > 0 && /Encoded\s+(\d+)\/\1\b/.test(logText(k));
      if (!ok && i.status === "failed") continue; // sudah gagal, tidak ada yang berubah
      i.status = ok ? "rendered" : "failed";
      if (ok) Object.assign(i, { out_file: `out/${k}.mp4`, rendered_at: Date.now() });
      else i.error = "Render berhenti sebelum selesai.";
      if (ok) delete i.error;
      delete i.pid;
      changed = true;
      if (ok && i.reel_id) {
        const state = readJson("state.json");
        state[i.reel_id] = { ...(state[i.reel_id] || {}), status: "rendered", rendered_file: i.out_file, updated: new Date().toISOString().slice(0, 10) };
        writeJson("state.json", state);
      }
    }
    return changed;
  }

  function decorate(batches) {
    for (const b of batches) for (const i of b.items) {
      if (i.status === "rendering") i.progress = progress(key(b.id, i.account_id));
      if (i.status === "rendered") i.has_file = fs.existsSync(outPath(key(b.id, i.account_id)));
    }
    return batches;
  }

  function startRender(batchId, accountId) {
    const batches = readJson("batches.json");
    reconcile(batches);
    const batch = batches.find((b) => b.id === batchId);
    if (!batch) throw new Error("Batch tidak ditemukan.");
    const item = batch.items.find((i) => i.account_id === accountId);
    if (!item) throw new Error("Item akun tidak ditemukan.");
    if (anyRendering(batches)) throw new Error("Masih ada render yang berjalan. Tunggu selesai dulu.");
    if (!["ready", "failed", "rendered"].includes(item.status)) throw new Error("Item ini belum siap dirender (teks belum ada).");

    const reel = readJson("reels.json").find((r) => r.id === item.reel_id);
    if (!reel) throw new Error("Teks untuk item ini belum ada.");
    if (!reel.verified) throw new Error("Teks belum terverifikasi.");
    const src = readJson("sources.json").find((s) => s.id === batch.source_id);
    if (!src) throw new Error("Video mentah tidak ditemukan.");
    if (!fs.existsSync(path.join(ROOT, "assets", src.file))) throw new Error("File video mentah hilang dari assets/raw/.");
    const account = readJson("accounts.json").find((a) => a.id === accountId);

    const dur = item.end - item.start;
    if (!(dur >= 12 && dur <= 17)) throw new Error("Durasi potongan harus 12–17 detik.");
    // jeda antar baris: semua baris + penutup harus muncul dengan sisa ±2 detik untuk dibaca
    const interval = Math.min(1.5, Math.max(0.6, (dur - 0.4 - 2) / (reel.lines.length + 1)));
    // lagu: tetap sama saat render ulang item yang sama; item baru diacak dari katalog (bukan lagu terakhir akun ini)
    let music = item.music;
    if (!(music && fs.existsSync(path.join(ROOT, "assets", music.file)))) {
      let catalog = [];
      try { catalog = readJson("music.json").filter((t) => fs.existsSync(path.join(ROOT, "assets", t.file))); } catch { /* katalog belum ada */ }
      const last = batches.flatMap((b) => b.items).filter((i) => i.account_id === accountId && i.music).map((i) => i.music).at(-1)?.file;
      music = pickMusic(catalog, last) || (account?.music && fs.existsSync(path.join(ROOT, "assets", account.music)) ? { file: account.music, startSec: 0 } : null);
      if (music) item.music = music;
    }
    const props = {
      title: reel.title,
      lines: reel.lines,
      outro: reel.outro || [],
      background: src.file,
      ...(music ? { music: music.file, musicStartSec: music.startSec } : {}),
      startFromSec: item.start,
      durationSec: dur,
      lineIntervalSec: Math.round(interval * 100) / 100,
      styleName: account?.style || "white-box",
      bullet: account?.bullet !== false,
    };

    const k = key(batchId, accountId);
    const propsFile = path.join(RDIR, `${k}.props.json`);
    fs.writeFileSync(propsFile, JSON.stringify(props, null, 2) + "\n");
    if (fs.existsSync(outPath(k))) fs.unlinkSync(outPath(k));
    fs.writeFileSync(logPath(k), "");
    const fd = fs.openSync(logPath(k), "a");
    const args = [CLI, "render", "remotion/index.ts", "FactReel", outPath(k), `--props=${propsFile}`, "--public-dir=assets", "--log=info"];
    const p = spawn(process.execPath, args, { cwd: ROOT, stdio: ["ignore", fd, fd], windowsHide: true });
    fs.closeSync(fd);
    p.on("error", (e) => fs.appendFileSync(logPath(k), `\n[gagal menjalankan render: ${e.message}]\n`));
    p.on("exit", () => children.delete(p.pid));
    children.add(p.pid);
    item.status = "rendering";
    delete item.cancelled;
    item.pid = p.pid;
    delete item.error;
    delete item.out_file;
    writeJson("batches.json", batches);
    return { key: k };
  }

  function cancelRender(batchId, accountId) {
    const batches = readJson("batches.json");
    const item = batches.find((b) => b.id === batchId)?.items.find((i) => i.account_id === accountId);
    if (!item || item.status !== "rendering" || !alive(item.pid)) throw new Error("Tidak ada render yang berjalan untuk item ini.");
    item.cancelled = true; // produksi otomatis tidak mengulang render yang dibatalkan pemilik
    writeJson("batches.json", batches);
    spawn("taskkill", ["/PID", String(Number(item.pid)), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
    fs.appendFileSync(logPath(key(batchId, accountId)), "\n[dibatalkan dari dashboard]\n");
  }

  function serveOut(req, res, name, send) {
    const k = name.replace(/\.mp4$/, "");
    if (!okKey(k) || !fs.existsSync(outPath(k))) return send(res, 404, "Tidak ada", "text/plain");
    const full = outPath(k);
    const size = fs.statSync(full).size;
    const range = req.headers.range;
    if (range) {
      const [s, e] = range.replace("bytes=", "").split("-");
      const start = Number(s) || 0;
      const end = e ? Number(e) : size - 1;
      res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Content-Type": "video/mp4" });
      fs.createReadStream(full, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "Content-Length": size, "Content-Type": "video/mp4", "Accept-Ranges": "bytes" });
      fs.createReadStream(full).pipe(res);
    }
  }

  return { startRender, cancelRender, reconcile, decorate, serveOut };
}
