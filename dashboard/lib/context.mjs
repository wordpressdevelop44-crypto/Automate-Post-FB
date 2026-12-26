// Konteks bersama dashboard: path, baca/tulis data, dan layanan. Satu objek dipakai semua modul.
import fs from "node:fs";
import path from "node:path";
import { createExtractor } from "../extract.mjs";
import { createRenderer } from "../render.mjs";
import { createPublisher } from "../../scripts/lib/publisher.mjs";
import { ensureData } from "../../scripts/lib/init-data.mjs";

export function createContext(HERE) {
  // DASH_ROOT / DASH_PORT / FB_GRAPH_BASE hanya untuk tes otomatis (folder data sementara + server Graph tiruan di loopback).
  const ROOT = process.env.DASH_ROOT ? path.resolve(process.env.DASH_ROOT) : path.resolve(HERE, "..");
  const GRAPH_BASE = /^http:\/\/127\.0\.0\.1:\d+\//.test(process.env.FB_GRAPH_BASE || "") ? process.env.FB_GRAPH_BASE.replace(/\/+$/, "") : undefined;
  const DATA = path.join(ROOT, "data");
  const RAW = path.join(ROOT, "assets", "raw");
  fs.mkdirSync(RAW, { recursive: true });
  ensureData(ROOT);
  const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8").replace(/^\uFEFF/, ""));
  const writeJson = (f, v) => {
    const p = path.join(DATA, f);
    fs.writeFileSync(p + ".tmp", JSON.stringify(v, null, 2) + "\n");
    fs.renameSync(p + ".tmp", p);
  };
  return {
    ROOT, DATA, RAW, PUBLIC: path.join(HERE, "public"), PORT: Number(process.env.DASH_PORT) || 4173,
    readJson, writeJson,
    extractor: createExtractor({ ROOT, DATA, readJson, writeJson }),
    renderer: createRenderer({ ROOT, DATA, readJson, writeJson }),
    fb: createPublisher({ ROOT, graphBase: GRAPH_BASE }),
    activeAccounts: () => readJson("accounts.json").filter((a) => a.active !== false),
    // Status yang berubah saat berjalan (bukan data permanen).
    state: { sending: false, syncing: false, healthCache: {} },
  };
}
