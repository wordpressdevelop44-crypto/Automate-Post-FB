// Pengalokasi potongan: video mentah dipotong berurutan dari awal, tanpa jarak, 15–17 detik per potongan.
// Semua dalam detik bulat. Bagian yang sudah terpakai tidak dipakai lagi.

export const MIN_LEN = 15;
export const MAX_LEN = 17;

/** Rentang [awal, akhir] yang belum terpakai, urut dari awal video. */
export function freeRanges({ duration, used }) {
  const out = [];
  let at = 0;
  for (const u of [...used].sort((a, b) => a.start - b.start)) {
    if (u.start > at) out.push([at, Math.min(u.start, duration)]);
    at = Math.max(at, u.end);
  }
  if (duration > at) out.push([at, duration]);
  return out;
}

/**
 * Semua potongan yang masih bisa dibuat. Tiap rentang dibagi floor(panjang / 15) potongan,
 * lalu sisa detiknya ditambahkan mulai dari potongan terakhir (maks. 17 detik per potongan).
 * Karena tambahan ada di belakang, sisa rencana tidak berubah setelah potongan depan dipakai.
 */
export function planSegments(src) {
  return freeRanges(src).flatMap(([from, to]) => {
    const n = Math.floor((to - from) / MIN_LEN);
    const lens = Array(n).fill(MIN_LEN);
    let rest = to - from - n * MIN_LEN;
    for (let i = n - 1; i >= 0 && rest > 0; i--) {
      const add = Math.min(rest, MAX_LEN - MIN_LEN);
      lens[i] += add;
      rest -= add;
    }
    let start = from;
    return lens.map((len) => ({ start, end: (start += len) }));
  });
}

/** Jumlah potongan dan batch yang masih tersedia (satu potongan per akun dalam satu batch). */
export function capacity(src, perBatch = 4) {
  const total = planSegments(src).length;
  return { segments: total, batches: Math.floor(total / perBatch) };
}

/** Ambil `count` potongan berikutnya untuk satu batch. Melempar error kalau stok tidak cukup. */
export function pickSegments(src, count = 4) {
  const plan = planSegments(src);
  if (plan.length < count) {
    throw new Error(`Stok potongan tidak cukup (butuh ${count}, hanya ada ${plan.length}). Unggah video mentah lain.`);
  }
  return plan.slice(0, count);
}
