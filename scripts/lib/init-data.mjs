// Isi folder data/ pada clone baru. Data milik pemilik tidak ikut Git, jadi berkas yang belum ada dibuat kosong.
// Berkas yang sudah ada tidak pernah ditimpa.
import fs from "node:fs";
import path from "node:path";

const account = (n, extra) => ({ id: `a${n}`, ...extra, name: `Akun ${n}`, reference_url: "", reference_page: "", reference_status: "unavailable" });

const DEFAULTS = {
  "accounts.json": [
    account(1, { style: "white-box", bullet: true, music: "music/mystery-history.mp3", active: true }),
    account(2, { music: "music/singularity-astral-loop.mp3", active: false }),
    account(3, { music: "music/awaiting-signatures.mp3", active: false }),
    account(4, { style: "green-dark", bullet: false, music: "music/curious-background-loop.mp3", active: true }),
  ],
  "reels.json": [],
  "batches.json": [],
  "sources.json": [],
  "state.json": {},
};

export function ensureData(root) {
  const dir = path.join(root, "data");
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, value] of Object.entries(DEFAULTS)) {
    try {
      fs.writeFileSync(path.join(dir, file), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
}
