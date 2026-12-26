// Publish / jadwalkan satu Reel (pembungkus CLI atas scripts/lib/publisher.mjs; dashboard memakai modul yang sama).
//   npm run publish -- <batchId> <akun>                       # MODE KERING (default)
//   npm run publish -- <batchId> <akun> --confirm             # posting SUNGGUHAN sekarang
//   npm run publish -- <batchId> <akun> --at 2026-12-20T20:30+07:00 --confirm
//   opsi: --caption "teks"  --tags "#DidYouKnow,#history"
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublisher } from "./lib/publisher.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = createPublisher({ ROOT });
const die = (m) => { console.error(`GAGAL: ${m}`); process.exit(1); };

const argv = process.argv.slice(2), pos = [], opt = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--confirm") opt.confirm = true;
  else if (["--caption", "--tags", "--at"].includes(a)) opt[a.slice(2)] = argv[++i];
  else if (a.startsWith("--")) die(`opsi tidak dikenal: ${a}`);
  else pos.push(a);
}
const [batchId, accountId] = pos;
if (!batchId || !accountId) die("Pakai: npm run publish -- <batchId> <akun> [--at ISO] [--caption ..] [--tags ..] [--confirm]");

let plan;
try { plan = P.planPublish(batchId, accountId, { at: opt.at, caption: opt.caption, tags: opt.tags }); } catch (e) { die(e.message); }
console.log("Rencana publish");
console.log(`  batch/akun : ${batchId} / ${accountId}`);
console.log(`  Page ID    : ${plan.pageId || "(BELUM diisi di .env)"}`);
console.log(`  file       : ${plan.outFile} (${plan.sizeMB} MB)`);
console.log(`  waktu      : ${plan.at ? `${plan.atLabel}, dijadwalkan di Facebook` : "SEKARANG"}`);
for (const w of plan.warnings) console.log(`  PERINGATAN : ${w}`);
console.log(`  caption    :\n${plan.description.split("\n").map((l) => "      " + l).join("\n")}`);
if (!opt.confirm) { console.log("\nMODE KERING: tidak ada yang dikirim. Tambahkan --confirm untuk benar-benar memposting (tidak bisa ditarik otomatis)."); process.exit(0); }
if (!plan.canSend) die("ID/token Page belum diisi di .env.");
try {
  const r = await P.executePublish(plan, (s) => console.log(s));
  console.log(`\nSELESAI: ${r.scheduled ? "dijadwalkan" : "diposting"}. video_id=${r.videoId}`);
} catch (e) { die(`${e.message}\n(Status video tidak diubah. Cek Page di Facebook sebelum mengulang, supaya tidak dobel.)`); }
