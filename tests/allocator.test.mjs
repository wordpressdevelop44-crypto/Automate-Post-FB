import { test } from "node:test";
import assert from "node:assert/strict";
import { capacity, pickSegments, planSegments } from "../dashboard/allocator.mjs";

const src = (duration, used = []) => ({ duration, used });
const lengths = (s) => planSegments(s).map((x) => x.end - x.start);

test("panjang potongan: 15 detik, sisa ditambahkan dari belakang sampai 17", () => {
  const cases = [[14, []], [15, [15]], [20, [17]], [30, [15, 15]], [47, [15, 15, 17]], [50, [16, 17, 17]], [62, [15, 15, 15, 17]]];
  for (const [duration, want] of cases) assert.deepEqual(lengths(src(duration)), want, `durasi ${duration}`);
});

test("potongan berurutan dari awal, tanpa jarak dan tanpa tumpang tindih", () => {
  for (let duration = 15; duration <= 700; duration++) {
    let at = 0;
    for (const s of planSegments(src(duration))) {
      assert.equal(s.start, at);
      assert.ok(s.end - s.start >= 15 && s.end - s.start <= 17);
      at = s.end;
    }
    assert.ok(at <= duration);
  }
});

test("mengambil potongan depan tidak mengubah rencana sisanya", () => {
  const all = planSegments(src(97));
  const first = pickSegments(src(97), 2);
  assert.deepEqual(first, all.slice(0, 2));
  assert.deepEqual(planSegments(src(97, first)), all.slice(2));
});

test("rentang terpakai tidak dipakai ulang; celah di bawah 15 detik dilewati", () => {
  const used = [{ start: 40, end: 55 }, { start: 10, end: 25 }];
  assert.deepEqual(planSegments(src(90, used)), [{ start: 25, end: 40 }, { start: 55, end: 72 }, { start: 72, end: 89 }]);
});

test("pickSegments melempar galat jelas bila stok tidak cukup", () => {
  assert.throws(() => pickSegments(src(40), 4), /Stok potongan tidak cukup/);
});

test("capacity: batch mengikuti jumlah akun aktif", () => {
  assert.deepEqual(capacity(src(120), 4), { segments: 8, batches: 2 });
  assert.deepEqual(capacity(src(120), 2), { segments: 8, batches: 4 });
});
