// Penjadwal slot otomatis (WIB) — pembungkus CLI atas scripts/lib/publisher.mjs.
//   npm run schedule                 # rencana saja
//   npm run schedule -- --slots 3    # slot 3 hari ke depan per akun
//   npm run schedule -- --apply      # jadwalkan semuanya ke Facebook
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublisher } from "./lib/publisher.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = createPublisher({ ROOT });
const argv = process.argv.slice(2);

const si = argv.indexOf("--slots");
if (si >= 0) {
  console.log(`Slot per akun, ${Number(argv[si + 1])} hari ke depan`);
  for (const a of P.slotsPreview(Number(argv[si + 1]))) console.log(`  ${a.id}: ${a.slots.join("  |  ")}`);
  process.exit(0);
}
const plan = P.planSchedule();
if (!plan.items.length) {
  console.log("Tidak ada video siap jadwal (butuh status rendered, verified, file ada, belum diposting/dijadwalkan).");
  for (const p of plan.problems) console.log("  - " + p);
  console.log("Lihat slot dengan: npm run schedule -- --slots 3");
  process.exit(0);
}
console.log(`Rencana jadwal (${plan.items.length} video):`);
for (const p of plan.items) console.log(`  ${p.batchId} / ${p.accountId}  ->  ${p.atLabel}${p.canSend ? "" : "  (Page belum tersambung)"}`);
for (const p of plan.problems) console.log("  ! " + p);
if (!argv.includes("--apply")) { console.log("\nHANYA RENCANA: tidak ada yang dikirim. Tambahkan --apply untuk menjadwalkan ke Facebook."); process.exit(0); }

let fail = 0;
for (const p of plan.items) {
  console.log(`\n>>> ${p.batchId} / ${p.accountId} @ ${p.atLabel}`);
  try { const r = await P.executePublish(p, (s) => console.log("   " + s)); console.log(`   selesai, video_id=${r.videoId}`); }
  catch (e) { fail++; console.error(`   GAGAL: ${e.message}`); }
}
process.exit(fail ? 1 : 0);
