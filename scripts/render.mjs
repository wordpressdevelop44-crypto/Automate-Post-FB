// Pemakaian: npm run render -- <id> [--background backgrounds/x.mp4] [--music music/y.mp3] [--duration 15]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureData } from "./lib/init-data.mjs";

const args = process.argv.slice(2);
const id = args[0];
if (!id) {
  console.error("Pakai: npm run render -- <id> [--background ...] [--music ...] [--duration 15]");
  process.exit(1);
}
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

ensureData(".");
const reels = JSON.parse(readFileSync("data/reels.json", "utf8"));
const reel = reels.find((r) => r.id === id);
if (!reel) {
  console.error(`ID ${id} tidak ada di data/reels.json`);
  process.exit(1);
}

const duration = Number(opt("duration", 15));
if (duration < 12 || duration > 17) {
  console.error("Durasi harus 12-17 detik.");
  process.exit(1);
}

const props = {
  title: reel.title,
  lines: reel.lines,
  outro: reel.outro,
  background: opt("background", undefined),
  music: opt("music", undefined),
  durationSec: duration,
  lineIntervalSec: Number(opt("interval", 1)),
};

mkdirSync("out", { recursive: true });
const propsFile = join(tmpdir(), `reel-${id}.json`);
writeFileSync(propsFile, JSON.stringify(props));

const outFile = `out/${id}.mp4`;
const r = spawnSync(
  "npx",
  ["remotion", "render", "remotion/index.ts", "FactReel", outFile,
   `--props=${propsFile}`, "--public-dir=assets"],
  { stdio: "inherit", shell: true }
);
if (r.status !== 0) process.exit(r.status ?? 1);

const statePath = "data/state.json";
const state = JSON.parse(readFileSync(statePath, "utf8"));
state[id] = { status: reel.verified ? "rendered" : "extracted", rendered_file: outFile, updated: new Date().toISOString().slice(0, 10) };
writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
console.log(`Selesai: ${outFile}`);
