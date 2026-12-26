import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedStarts, capacity, pickSegments } from "../dashboard/allocator.mjs";

const src = (over = {}) => ({ duration: 190, segLen: 15, gap: 10, offset: 0, used: [], ...over });

test("allowedStarts menghormati jarak aman di kedua sisi potongan terpakai", () => {
  const ivs = allowedStarts(src({ used: [{ start: 100, end: 115 }] }));
  const ok = (s) => ivs.some(([a, b]) => s >= a && s <= b);
  assert.ok(!ok(100) && !ok(76) && !ok(124));
  assert.ok(ok(75) && ok(125));
});

test("pickSegments: 4 potongan 15 dtk, tidak tumpang tindih, jarak >= gap, dalam durasi", () => {
  for (let k = 0; k < 30; k++) {
    const segs = pickSegments(src(), 4);
    assert.equal(segs.length, 4);
    const sorted = [...segs].sort((a, b) => a.start - b.start);
    for (let i = 0; i < sorted.length; i++) {
      assert.equal(sorted[i].end - sorted[i].start, 15);
      assert.ok(sorted[i].start >= 0 && sorted[i].end <= 190);
      if (i) assert.ok(sorted[i].start - sorted[i - 1].end >= 10, "jarak aman dilanggar");
    }
  }
});

test("pickSegments tidak memakai ulang rentang yang sudah terpakai", () => {
  const used = [{ start: 0, end: 15 }, { start: 50, end: 65 }];
  for (let k = 0; k < 30; k++) for (const s of pickSegments(src({ used }), 4))
    for (const u of used) assert.ok(s.start - u.end >= 10 || u.start - s.end >= 10);
});

test("pickSegments melempar galat jelas bila stok tidak cukup", () => {
  assert.throws(() => pickSegments(src({ duration: 40 }), 4), /Stok potongan tidak cukup/);
});

test("capacity: perBatch mengikuti jumlah akun aktif (2 akun = stok lebih awet)", () => {
  const s = src({ duration: 200 });
  const c4 = capacity(s, 4), c2 = capacity(s, 2);
  assert.equal(c2.segments, c4.segments);
  assert.equal(c2.batches, c4.batches * 2);
});
