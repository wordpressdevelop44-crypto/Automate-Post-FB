// Model agy berbeda tiap akun/komputer: yang tidak terdaftar di `agy models` diganti hydrogen.
import { spawnSync } from "node:child_process";

export const FALLBACK_MODEL = "gemini-4-hydrogen-medium";

let known = null; // hanya daftar yang berhasil dibaca yang disimpan

function listModels() {
  if (known) return known;
  const r = spawnSync("agy", ["models"], { encoding: "utf8", timeout: 30000, windowsHide: true });
  const ids = String(r.stdout || "").split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]);
  if (ids.includes(FALLBACK_MODEL)) known = ids;
  return ids;
}

/** Model yang diminta bila tersedia, selain itu hydrogen. Daftar tidak terbaca: model tidak diubah. */
export function pickModel(model, list = listModels()) {
  return list.includes(model) || !list.includes(FALLBACK_MODEL) ? model : FALLBACK_MODEL;
}
