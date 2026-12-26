import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createPublisher } from "../scripts/lib/publisher.mjs";
import { makeSandbox } from "./helpers.mjs";

let sb, P;
beforeEach(() => { sb = makeSandbox(); P = createPublisher({ ROOT: sb.root, graphBase: "http://127.0.0.1:1/v1" }); });
afterEach(() => sb.clean());

const wibHM = (iso) => { const d = new Date(new Date(iso).getTime() + 7 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

test("kalender: hanya akun aktif, 2 slot per hari, 7 hari", () => {
  const c = P.calendarPlan(7);
  assert.deepEqual(c.accounts.map((a) => a.accountId), ["a1", "a4"]);
  assert.equal(c.days.length, 7);
  for (const a of c.accounts) assert.equal(a.cells.length, 14);
});

test("kalender: slot jatuh di jendela 03-05 dan 20-22 WIB", () => {
  for (const a of P.calendarPlan(7).accounts) for (const cell of a.cells) {
    if (cell.stage === "scheduled") continue;
    const m = wibHM(cell.at);
    assert.ok((m >= 180 && m < 300) || (m >= 1200 && m < 1320), `${cell.at} di luar jendela`);
  }
});

test("kalender: menit slot deterministik dan tidak bergeser saat akun lain dinyalakan", () => {
  const before = P.calendarPlan(3).accounts.find((a) => a.accountId === "a1").cells.map((c) => c.at);
  assert.deepEqual(P.calendarPlan(3).accounts.find((a) => a.accountId === "a1").cells.map((c) => c.at), before);
  P.setActive("a2", true);
  const after = P.calendarPlan(3).accounts.find((a) => a.accountId === "a1").cells.map((c) => c.at);
  assert.deepEqual(after, before);
});

test("kalender: tahap slot sesuai isi data (terjadwal, siap, perlu batch, butuh teks)", () => {
  const c = P.calendarPlan(7), a1 = c.accounts[0], a4 = c.accounts[1];
  assert.equal(a1.count.scheduled, 1);          // r2
  assert.equal(a1.count.ready, 1);              // r1 sudah dirender
  assert.equal(a1.count.verify, 1);             // r4 belum dicek
  assert.equal(a4.count.batch, 1);              // r3 terverifikasi, belum di batch
  assert.ok(a1.count.need > 0 && a4.count.need > 0);
  const totalA1 = Object.entries(a1.count).reduce((n, [, v]) => n + v, 0);
  const past = a1.cells.filter((x) => x.stage === "past").length; // slot lewat tidak dihitung sebagai kebutuhan
  assert.equal(totalA1 + past, 14);
});

test("kalender: urutan pengisian slot kosong, yang paling dekat siap tayang lebih dulu", () => {
  const cells = P.calendarPlan(7).accounts[0].cells.filter((c) => ["ready", "verify"].includes(c.stage));
  assert.equal(cells[0].stage, "ready");
  assert.equal(cells[1].stage, "verify");
});

test("kalender: posting yang terjadwal tampil di hari/jendela yang benar dengan jam asli", () => {
  const cell = P.calendarPlan(7).accounts[0].cells.find((c) => c.stage === "scheduled");
  assert.equal(cell.reelId, "r2");
  assert.equal(cell.at, sb.read("state.json").r2.scheduled_for);
});

test("kalender: posting dan video terposting tidak mengisi slot lagi", () => {
  const ids = P.calendarPlan(7).accounts.flatMap((a) => a.cells.map((c) => c.reelId));
  assert.ok(!ids.includes("r5"));            // posted
  assert.ok(!ids.includes("r6"));            // akun nonaktif
});

test("kalender: kebutuhan memberi peringatan referensi dan koneksi", () => {
  const e = JSON.parse(JSON.stringify(P.calendarPlan(7).needs));
  assert.equal(e.find((n) => n.accountId === "a1").connected, true);
  P.setActive("a2", true);
  const a2 = P.calendarPlan(7).needs.find((n) => n.accountId === "a2");
  assert.equal(a2.hasReference, false);
  assert.equal(a2.connected, false);
});

test("kalender: hari dibatasi 1..14 dan akun tidak dikenal ditolak saat set aktif", () => {
  assert.equal(P.calendarPlan(99).days.length, 14);
  assert.equal(P.calendarPlan(0).days.length, 7);
  assert.throws(() => P.setActive("zz", true), /tidak ditemukan/);
});

test("penjadwal otomatis: memilih slot kosong dan melewati slot terpakai", () => {
  const plan = P.planSchedule();
  assert.equal(plan.items.length, 1);
  const used = new Date(sb.read("state.json").r2.scheduled_for).getTime();
  assert.notEqual(new Date(plan.items[0].at * 1000).getTime(), used);
  assert.ok(plan.items[0].at * 1000 > Date.now() + 14 * 60000);
  assert.match(plan.hash, /^[0-9a-f]{16}$/);
});

test("saran slot per akun berada di jendela posting", () => {
  const s = P.suggestSlot("a1");
  const m = wibHM(s.at);
  assert.ok((m >= 180 && m < 300) || (m >= 1200 && m < 1320));
});
