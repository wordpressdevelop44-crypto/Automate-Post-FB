// Review otomatis teks reel: ambil gambar, dua pembacaan terpisah oleh model berbeda, dibandingkan oleh kode.
// agy bekerja di folder sementara di luar proyek, jadi pembaca tidak bisa melihat teks yang sudah tersimpan
// maupun hasil pembaca lain.
import fs from "node:fs";
import path from "node:path";

export const READERS = ["gemini-4-neon-medium", "claude-sonnet-5-5-medium"];
export const TIEBREAKER = "gemini-4-carbon-medium";
const CAPTURE_MODEL = "gemini-4-neon-medium";
export const MAX_CAPTURES = 3; // satu pengambilan + 2 ulangan

/** Bentuk untuk membandingkan: jenis tanda kutip dan spasi di sekitar tanda pisah diabaikan, sisanya harus sama. */
export function normalizeText(s) {
  return String(s ?? "")
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/\s*([\u2013\u2014])\s*/g, "$1")
    .replace(/\uFE0F/g, "")
    .replace(/\s+/g, " ").trim();
}

const usable = (r) => r && r.confident === true && Array.isArray(r.lines) && r.lines.length > 0 && String(r.title || "").trim();
const fingerprint = (r) => JSON.stringify([r.title, r.lines, r.outro || []].map((v) => (Array.isArray(v) ? v.map(normalizeText) : normalizeText(v))));

/** Pembacaan pertama yang didukung pembacaan lain yang sama, atau null. */
export function agreed(reads) {
  const ok = reads.filter(usable);
  return ok.find((a, i) => ok.some((b, j) => i !== j && fingerprint(a) === fingerprint(b))) || null;
}

const DENY_BROWSERS = ["mcp(chrome-fb/*)", "mcp(chrome-devtools/*)"];
const FB_HOSTS = ["www.facebook.com", "m.facebook.com", "web.facebook.com", "facebook.com"];
const captureSettings = {
  permissions: { allow: ["mcp(chrome-anon/*)", ...FB_HOSTS.flatMap((h) => [`execute_url(${h})`, `read_url(${h})`])], deny: DENY_BROWSERS },
};
const readSettings = { permissions: { deny: ["mcp(*)"] } };

const capturePrompt = (list) => `Tugas: simpan tangkapan layar teks overlay dari reel Facebook publik. JANGAN menyalin atau menulis teksnya.
Pakai HANYA tool browser dari server MCP "chrome-anon". Jangan memakai "chrome-fb" atau "chrome-devtools".
Buka link SATU PER SATU, langsung lewat link-nya:
${list.map((x) => `${x.n}. https://www.facebook.com/reel/${x.reel}`).join("\n")}
Jika muncul pop-up login, tutup dengan tombol X. JANGAN mengisi email, password, atau kode apa pun.
Jika muncul CAPTCHA/checkpoint, atau pop-up login tidak bisa ditutup: BERHENTI, jangan coba melewatinya, dan isi blocked true.
Untuk tiap reel: putar video, tunggu sampai SELURUH baris teks overlay tampil, jeda video, lalu simpan screenshot PNG ke <nomor>.png di folder ini (parameter filePath pada take_screenshot). Buka gambarnya dan pastikan semua baris terlihat utuh dan tidak tertutup; bila belum, ambil ulang. Beri jeda 5-10 detik antar reel.
Terakhir tulis capture.json: {"blocked": false, "reels": [{"n": ${list[0].n}, "ok": true, "notes": ""}]}
Isi ok false dengan alasan di notes bila reel tidak bisa dibuka atau tidak punya teks overlay.`;

const readPrompt = (list) => `Tugas: salin teks overlay dari gambar ${list.map((x) => `${x.n}.png`).join(", ")} di folder ini. Buka tiap gambar dan baca langsung. Jangan membaca file di luar folder ini, jangan memakai browser.
Salin PERSIS karakter demi karakter: ejaan, angka, tanda baca, emoji. Jangan memperbaiki apa pun. Hanya teks overlay video (judul, isi, penutup), bukan teks antarmuka Facebook atau caption.
Tiap butir fakta menjadi satu elemen lines; baris yang hanya terbungkus karena lebar layar digabung dengan satu spasi.
Emoji adalah bagian dari teks, termasuk emoji di awal baris seperti 📍: WAJIB disalin. Hanya titik bullet polos (•) yang tidak ikut disalin.
Penutup (ajakan di akhir) masuk outro. Bila penutup tampil di baris terpisah dengan kalimat berbeda (mis. sebuah pertanyaan lalu sebuah ajakan), tiap kalimat menjadi elemen outro sendiri.
Bila ada karakter yang tidak yakin atau tertutup, isi confident false.
Tulis result.json: [{"n": ${list[0].n}, "title": "", "lines": [], "outro": [], "confident": true, "notes": ""}]`;

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));

/**
 * Jalankan review untuk daftar ID reel.
 * run({ cwd, model, prompt, settings }) menjalankan satu sesi agy sampai selesai.
 * Mengembalikan { error, items } dengan status per reel: passed | failed | unprocessed.
 * unprocessed = tidak sempat diperiksa (dinding login, agy gagal, dibatalkan), jadi tidak boleh dilewati selamanya.
 */
export async function reviewReels({ targets, workDir, run, cancelled = () => false }) {
  const items = targets.map((reel, i) => ({ n: i + 1, reel, status: "unprocessed", reason: "", data: null }));

  async function session(name, model, settings, prompt, images = []) {
    const cwd = path.join(workDir, name);
    fs.mkdirSync(cwd, { recursive: true });
    for (const img of images) fs.copyFileSync(img, path.join(cwd, path.basename(img)));
    fs.writeFileSync(path.join(cwd, "settings.json"), JSON.stringify(settings, null, 2));
    fs.writeFileSync(path.join(cwd, "tugas.txt"), prompt);
    await run({ cwd, model, settings: "settings.json", prompt: "Baca file tugas.txt lalu kerjakan persis instruksi di dalamnya." });
    if (cancelled()) throw new Error("Dibatalkan.");
    return cwd;
  }

  async function read(name, model, list) {
    const cwd = await session(name, model, readSettings, readPrompt(list), list.map((x) => x.image));
    let out;
    try { out = readJson(path.join(cwd, "result.json")); } catch { /* ditangani di bawah */ }
    if (!Array.isArray(out)) throw new Error(`Pembaca ${model} tidak menulis hasil.`);
    return new Map(out.map((r) => [Number(r?.n), r]));
  }

  try {
    let todo = items;
    for (let attempt = 1; attempt <= MAX_CAPTURES && todo.length; attempt++) {
      const dir = await session(`ambil-${attempt}`, CAPTURE_MODEL, captureSettings, capturePrompt(todo));
      let cap;
      try { cap = readJson(path.join(dir, "capture.json")); } catch { throw new Error("Pengambilan gambar tidak menulis hasil."); }
      const info = new Map((cap.reels || []).map((r) => [Number(r.n), r]));
      const shot = [];
      for (const x of todo) {
        const image = path.join(dir, `${x.n}.png`);
        if (info.get(x.n)?.ok === true && fs.existsSync(image)) shot.push(Object.assign(x, { image }));
        else x.reason = String(info.get(x.n)?.notes || "Gambar teks tidak bisa diambil.").slice(0, 200);
      }
      if (shot.length) {
        const reads = [await read(`baca1-${attempt}`, READERS[0], shot), await read(`baca2-${attempt}`, READERS[1], shot)];
        const unsure = shot.filter((x) => !agreed(reads.map((m) => m.get(x.n))));
        if (unsure.length) reads.push(await read(`baca3-${attempt}`, TIEBREAKER, unsure));
        for (const x of shot) {
          const data = agreed(reads.map((m) => m.get(x.n)));
          if (data) Object.assign(x, { status: "passed", data, reason: "" });
          else x.reason = "Hasil pembacaan tidak cocok atau pembaca ragu.";
        }
      }
      todo = todo.filter((x) => x.status !== "passed");
      if (cap.blocked === true) {
        return { error: "Facebook meminta login atau CAPTCHA. Proses dihentikan.", items };
      }
    }
    for (const x of todo) x.status = "failed";
    return { error: "", items };
  } catch (e) {
    return { error: e.message, items };
  }
}
