// Pengalokasi segmen: memilih potongan dari video mentah yang belum terpakai,
// dengan jarak aman (gap) antar potongan. Semua dalam detik bulat.

/** Rentang start yang masih boleh dipakai, mengingat rentang terpakai + gap. */
export function allowedStarts(src, extraUsed = []) {
  const { duration: D, segLen: L, gap: G } = src;
  let ivs = D >= L ? [[0, D - L]] : [];
  for (const u of [...src.used, ...extraUsed]) {
    const f0 = u.start - G - L;
    const f1 = u.end + G;
    const res = [];
    for (const [a, b] of ivs) {
      if (b <= f0 || a >= f1) {
        res.push([a, b]);
        continue;
      }
      if (a <= f0) res.push([a, f0]);
      if (b >= f1) res.push([f1, b]);
    }
    ivs = res;
  }
  return ivs.filter(([a, b]) => b >= a);
}

/** Perkiraan maksimum jumlah potongan dan batch (4 akun per batch). */
export function capacity(src, perBatch = 4) {
  const step = src.segLen + src.gap;
  const total = allowedStarts(src).reduce(
    (n, [a, b]) => n + Math.floor((b - a) / step) + 1,
    0
  );
  return { segments: total, batches: Math.floor(total / perBatch) };
}

function randomIn(ivs) {
  const total = ivs.reduce((n, [a, b]) => n + (b - a + 1), 0);
  let r = Math.floor(Math.random() * total);
  for (const [a, b] of ivs) {
    const len = b - a + 1;
    if (r < len) return a + r;
    r -= len;
  }
  return ivs[0][0];
}

function gridCandidates(src, ivs) {
  const step = src.segLen + src.gap;
  const out = [];
  for (let s = src.offset ?? 0; s + src.segLen <= src.duration; s += step) {
    if (ivs.some(([a, b]) => s >= a && s <= b)) out.push(s);
  }
  return out;
}

/**
 * Pilih `count` potongan untuk satu batch. Antar potongan dalam batch dipilih
 * berjauhan. Melempar error kalau stok tidak cukup.
 */
export function pickSegments(src, count = 4) {
  const chosen = [];
  for (let i = 0; i < count; i++) {
    const ivs = allowedStarts(src, chosen);
    if (ivs.length === 0) {
      throw new Error(
        `Stok potongan tidak cukup (butuh ${count}, hanya dapat ${chosen.length}). Perkecil jarak aman atau unggah video mentah lain.`
      );
    }
    // kandidat: slot grid yang valid, ditambah beberapa titik acak sebagai cadangan
    let cands = gridCandidates(src, ivs);
    for (let k = 0; k < 40; k++) cands.push(randomIn(ivs));
    let best = cands[0];
    if (chosen.length > 0) {
      let bestScore = -1;
      for (const c of cands) {
        const score = Math.min(...chosen.map((x) => Math.abs(x.start - c)));
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
    } else {
      best = cands[Math.floor(Math.random() * cands.length)];
    }
    chosen.push({ start: best, end: best + src.segLen });
  }
  return chosen;
}
