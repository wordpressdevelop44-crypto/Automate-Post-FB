// Pilih lagu untuk satu video dari katalog data/music.json (semua bebas royalti, lihat AGENTS.md).
// Aturan: acak, tidak sama dengan lagu terakhir akun itu, dan titik mulai acak
// (menyisakan minimal 30 dtk lagu agar video 12–17 dtk plus fade tidak kehabisan lagu).
export function pickMusic(catalog, lastFile, rng = Math.random) {
  const pool = catalog.filter((t) => t.file && t.file !== lastFile);
  const list = pool.length ? pool : catalog;
  if (!list.length) return null;
  const t = list[Math.floor(rng() * list.length)];
  const room = Math.max(0, Math.floor((t.duration || 0) - 30));
  return { file: t.file, startSec: room ? Math.floor(rng() * (room + 1)) : 0 };
}
