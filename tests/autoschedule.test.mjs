import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createContext } from "../dashboard/lib/context.mjs";
import { createAutoSchedule, AUTO_LEAD_MIN } from "../dashboard/services/autoschedule.mjs";
import { makeSandbox, startGraph, REPO } from "./helpers.mjs";

async function setup(t, on) {
  const box = makeSandbox(), g = await startGraph();
  t.after(async () => { await g.stop(); box.clean(); });
  box.write("settings.json", { autoSchedule: on });
  process.env.DASH_ROOT = box.root;
  process.env.FB_GRAPH_BASE = `${g.base}/`;
  const ctx = createContext(path.join(REPO, "dashboard"));
  delete process.env.DASH_ROOT;
  delete process.env.FB_GRAPH_BASE;
  return { box, g, auto: createAutoSchedule(ctx), sends: () => g.calls.filter((c) => c.method === "POST") };
}

test("saklar mati: tidak ada yang dikirim", async (t) => {
  const { auto, sends } = await setup(t, false);
  await auto.tick();
  assert.equal(sends().length, 0);
});

test("saklar nyala: video dirender dijadwalkan sekali, minimal 3 jam ke depan", async (t) => {
  const { box, auto, sends } = await setup(t, true);
  await auto.tick();
  const st = box.read("state.json").r1;
  assert.equal(st.status, "scheduled");
  assert.ok(new Date(st.scheduled_for).getTime() - Date.now() >= (AUTO_LEAD_MIN - 1) * 60000);
  const n = sends().length;
  assert.equal(n, 3, "start, unggah, finish");
  await auto.tick();
  assert.equal(sends().length, n, "tidak dikirim dua kali");
});

test("yang pernah dibatalkan atau dihapus pemilik tidak dikirim lagi", async (t) => {
  const { box, auto, sends } = await setup(t, true);
  for (const mark of [{ cancelled_schedule: [{}] }, { removed_on_facebook: {} }]) {
    box.write("state.json", { ...box.read("state.json"), r1: { status: "rendered", ...mark } });
    await auto.tick();
  }
  assert.equal(sends().length, 0);
});

test("ditolak di tahap penerbitan: video dilewati, tidak diulang, saklar tetap menyala", async (t) => {
  const { box, g, auto, sends } = await setup(t, true);
  g.failFinish = true;
  await auto.tick();
  assert.equal(box.read("settings.json").autoSchedule, true);
  assert.equal(box.read("state.json").r1.send_failed.uploaded, true);
  const n = sends().length;
  await auto.tick();
  assert.equal(sends().length, n);
});

test("masalah token: saklar mati dan videonya tidak ditandai gagal", async (t) => {
  const { box, g, auto } = await setup(t, true);
  g.failStart = "Error validating access token";
  await auto.tick();
  assert.equal(box.read("settings.json").autoSchedule, false);
  assert.equal(box.read("state.json").r1.send_failed, undefined);
});

test("jaringan putus sebelum terbit: saklar tetap menyala dan tidak langsung diulang", async (t) => {
  const { box, g, auto } = await setup(t, true);
  await g.stop(); // server Facebook tiruan mati = fetch gagal
  await auto.tick();
  assert.equal(box.read("settings.json").autoSchedule, true);
  assert.equal(box.read("state.json").r1.status, "rendered");
  await auto.tick();
  assert.equal(box.read("settings.json").autoSchedule, true, "menunggu, bukan mati");
});
