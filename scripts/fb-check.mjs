// Cek koneksi Facebook (HANYA MEMBACA). Pemakaian: npm run fb:check. Token tidak pernah dicetak.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublisher } from "./lib/publisher.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = createPublisher({ ROOT });
if (!fs.existsSync(path.join(ROOT, ".env"))) { console.error("File .env belum ada. Salin .env.example menjadi .env lalu isi sendiri."); process.exit(1); }
const accounts = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "accounts.json"), "utf8").replace(/^\uFEFF/, ""));
let bad = 0;
for (const a of accounts) {
  const r = await P.checkConnection(a.id);
  if (!r.configured) console.log(`${a.id}: dilewati (ID atau token belum diisi)`);
  else if (r.ok) console.log(`${a.id}: OK, Page "${r.page_name}"`);
  else { bad++; console.log(`${a.id}: GAGAL, ${r.error}`); }
}
process.exit(bad ? 1 : 0);
