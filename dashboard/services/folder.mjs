// Folder assets/video-mentah/: file video yang ditaruh di sana diproses seperti habis diunggah lewat browser.
// File diambil setelah ukurannya sama pada dua pemeriksaan dan bisa dipindahkan (penyalinan sudah selesai).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const VIDEO_RE = /\.(mp4|mov|webm|mkv)$/i;
const CLI = path.resolve(fileURLToPath(import.meta.url), "../../../node_modules/@remotion/cli/remotion-cli.js");

function probeDuration(file) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { windowsHide: true }, (err, out) => resolve(err ? 0 : Math.floor(Number(String(out).trim())) || 0));
  });
}

export function createFolderWatch(ctx, { probe = probeDuration } = {}) {
  const { ROOT, RAW, readJson, writeJson, fb, extractor } = ctx;
  const DIR = path.join(ROOT, "assets", "video-mentah");
  const BAD = path.join(DIR, "gagal");
  fs.mkdirSync(DIR, { recursive: true });
  const sizes = new Map();
  let busy = false;

  const hashFile = (file) => new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file).on("data", (c) => h.update(c)).on("error", reject).on("end", () => resolve(h.digest("hex")));
  });

  async function take(name) {
    const safe = name.replace(/[^\w.\- ]+/g, "_");
    const tmp = path.join(RAW, `.folder-${Date.now()}-${safe}`);
    try { fs.renameSync(path.join(DIR, name), tmp); } catch { return false; } // masih disalin
    const sha = await hashFile(tmp);
    if (readJson("sources.json").some((s) => s.sha256 === sha)) {
      fs.rmSync(tmp, { force: true }); // isinya sama persis dengan yang sudah tersimpan
      fb.audit("folder_video", { why: `${name}: sudah pernah diunggah` });
      return false;
    }
    const duration = await probe(tmp);
    if (!(duration > 0)) {
      fs.mkdirSync(BAD, { recursive: true });
      fs.renameSync(tmp, path.join(BAD, name));
      fb.audit("folder_video", { ok: false, error: `${name}: tidak terbaca sebagai video, dipindahkan ke assets/video-mentah/gagal` });
      return false;
    }
    const file = `${sha.slice(0, 8)}-${safe}`;
    fs.renameSync(tmp, path.join(RAW, file));
    // Dibaca ulang: unggahan lain bisa menulis selama pemeriksaan di atas.
    const sources = readJson("sources.json");
    sources.push({ id: "s" + sha.slice(0, 8), sha256: sha, name: safe, file: `raw/${file}`, duration, created: new Date().toISOString(), used: [] });
    writeJson("sources.json", sources);
    fb.audit("folder_video", { why: safe });
    return true;
  }

  async function scan() {
    if (busy) return 0;
    busy = true;
    let added = 0;
    try {
      const names = fs.readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isFile() && VIDEO_RE.test(e.name)).map((e) => e.name);
      for (const name of sizes.keys()) if (!names.includes(name)) sizes.delete(name);
      for (const name of names) {
        const size = fs.statSync(path.join(DIR, name)).size;
        if (!size || sizes.get(name) !== size) { sizes.set(name, size); continue; }
        if (await take(name)) added++;
      }
      // Sama seperti sesudah unggah lewat browser: teks yang kurang langsung diekstrak.
      if (added) { try { extractor.startNeeded(); } catch { /* stok cukup, daftar kosong, atau sedang berjalan */ } }
    } finally { busy = false; }
    return added;
  }

  return { DIR, scan, start: () => setInterval(() => scan().catch((e) => console.error("folder video-mentah:", e.message)), 10000) };
}
