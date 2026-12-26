# Progress & Rencana

Terakhir diperbarui: 2026-12-19 (seluruh alur kini bisa dari dashboard). Aturan proyek ada di `AGENTS.md` (sumber aturan tunggal); file ini hanya catatan kemajuan.

## Tujuan
Reels faceless "Did You Know" 12–17 dtk (1080x1920, 30 fps), 4 akun Facebook terpisah, dikelola penuh dari dashboard lokal. Teks harus **persis sama** dengan reel referensi (tidak diubah/diringkas). Jadwal posting per akun: 03:00–05:00 WIB dan 20:00–22:00 WIB. Hashtag maks 5.

## Sudah selesai
- **Dashboard** (`npm run dashboard`, http://localhost:4173, server Node tanpa framework): tab Antrean, Ekstrak Teks, Video Mentah, Akun.
- **Video mentah & batch**: unggah dengan dedupe hash; 1 video mentah = 1 batch = 4 video (1 per akun) dengan timestamp berbeda; alokator (`dashboard/allocator.mjs`) mencegah potongan tumpang tindih, jarak adaptif.
- **Ekstraksi teks** lewat agy (Gemini 4 Neon, effort medium) di latar belakang tanpa jendela, memakai Chrome khusus `chrome-fb` (profil `C:\Users\LENOVO\chrome-profile-fb`, login Facebook tersimpan). Hasil harus dicek & disimpan pemilik sebelum masuk `reels.json`.
- **Render** (Remotion 4.0.550) dari dashboard: potong segmen langsung dari video mentah (`trimBefore`), gaya per akun (`white-box` akun 1, `green-dark` akun 4), satu render pada satu waktu, progres, batalkan, pratinjau.
- **Bahan uji**: 3 klip latar Pexels (jalan aspal 3:11, jalan tol 1:49, jalan gunung 1:37) sudah di `assets/raw/`.
- **Hasil uji**: batch `bmxsw7oz9` (klip jalan tol): `out/bmxsw7oz9-a1.mp4` dan `out/bmxsw7oz9-a4.mp4`, H.264 1080x1920 30 fps tepat 15,0 dtk. Teks sama dengan sumber, animasi bertahap berfungsi.

## Status data (per 2026-12-19)
- Akun: a1 (halaman referensi A), a4 (halaman referensi B) punya referensi. a2 dan a3: pemilik mengisi sendiri link referensi dan Page Facebook-nya nanti lewat tab Akun di dashboard (bukan tugas agent).
- `data/reels.json`: 5 teks terverifikasi (a1 x4, a4 x1).
- Klip tersisa untuk batch baru: jalan aspal 2 batch, jalan gunung 1 batch (perkiraan batas atas).
- Folder `downloads-baru/` (±353 MB) hanya salinan klip asli, boleh dihapus.

## Belum dikerjakan / rencana (urutan usulan)
1. ~~**Musik**~~ SELESAI (2026-12-19): 4 lagu Pixabay diunduh ke `assets/music/` (a1 mystery-history, a2 singularity-astral-loop, a3 awaiting-signatures, a4 curious-background-loop; lagu astral dipilih dari 5 loop Grudzień berdurasi 0:59, bisa diganti). Dipetakan per akun lewat field `music` di `data/accounts.json`; volume dasar 0,25, fade in 0,5 dtk, fade out 1,5 dtk (`remotion/FactReel.tsx`). Uji render a1 + lagu: audio AAC ada, fade out terukur. Server dashboard perlu dinyalakan ulang agar memakai `render.mjs` baru. Risiko Content ID tetap ada.
2. **Sesuaikan tampilan** setelah pemilik menonton hasil render (posisi/ukuran teks, kecepatan muncul, gaya akun 4 vs latar hitam polos referensi). Pemilik baru diminta menonton `out/bmxsw7oz9-a1.mp4`; belum ada umpan balik.
3. ~~**Hubungkan Page Facebook**~~ SEBAGIAN SELESAI: a1 (Page akun 1) dan a4 (Page akun 4) lolos `npm run fb:check`; a2 dan a3 belum diisi. Izin `pages_manage_posts` belum teruji sampai posting pertama. Catatan lama:: Meta Developer App, 4 akun sebagai role aplikasi, Page Access Token tiap Page disimpan hanya di `.env` (gitignored). Belum dikonfirmasi pemilik punya app/token.
4. ~~**Jadwal**~~ SELESAI (kode): `scripts/schedule.mjs` (`npm run schedule`) membagi slot kosong berikutnya per akun, menghindari slot terpakai, menit berbeda antar akun; hanya rencana kecuali `--apply`. Diuji dengan data tiruan; `--apply` belum pernah dijalankan nyata.
5. ~~**Publish**~~ SELESAI & TERUJI (2026-12-19): posting langsung a1 ke Page akun 1 berhasil (status ready); jadwal a4 ke Page akun 4 untuk 20 Des 20:30 WIB diterima Facebook (publish_status scheduled, cek hak cipta bersih). Belum ada perintah pembatalan di skrip; batalkan lewat Meta Business Suite. Reel jadwal itu tayang sendiri 20 Des 20:30 WIB.

## Desain ulang dashboard (2026-12-19)
File: `dashboard/public/index.html` (+ `view()` di `dashboard/server.mjs` menambah `texts` dan `accounts[].fb`; token tidak pernah dikirim ke browser). Tab baru: Ringkasan (langkah berikutnya + alur per akun) dan Jadwal & Posting (riwayat, hanya baca). Prinsip dari referensi: status = ikon + warna + teks, kontras ≥4,5:1 (NN/g); empty state dengan langkah berikutnya (NN/g, Carbon); satu tombol utama per bagian, label kata kerja+objek, dialog konfirmasi berlabel spesifik (Carbon); aksi berbahaya dipisah (NN/g); ringkasan dulu, detail dilipat. Sengaja TIDAK ada tombol publish/jadwal di dashboard (posting tidak bisa ditarik); itu tetap lewat terminal.

## Alur penuh di dashboard (2026-12-19)
Tab Akun: edit link referensi, simpan Page ID + token ke `.env`, cek koneksi. Antrean: tombol "Jadwalkan / posting" -> dialog 2 langkah (isi waktu/caption/hashtag, lalu Tinjau dan konfirmasi). Tab Jadwal & Posting: susun jadwal otomatis lalu jadwalkan semua. Backend: `scripts/lib/publisher.mjs` + endpoint `/api/fb/*`, `/api/publish/*`, `/api/schedule/*` di `dashboard/server.mjs`. Diuji dengan server Graph tiruan (urutan start/upload/finish, hash salah ditolak, duplikat ditolak) dan pengaman server (Origin/Host asing, tanpa confirm, hash salah). Tombol kirim di UI SUDAH teruji (2026-12-19): video a1 batch bmxtwg87x dijadwalkan ke Page akun 1 untuk 19 Des 20:20 WIB lewat dashboard (Facebook: ready, publish_status scheduled, cek hak cipta bersih).
Batal jadwal (2026-12-19): tombol "Batalkan jadwal" di Antrean dan tab Jadwal & Posting; menghapus video terjadwal di Facebook (DELETE /{video_id}) lalu status kembali `rendered` (riwayat di `cancelled_schedule`). Menolak bila video sudah tayang. Diuji dengan server Graph tiruan; DELETE asli ke Facebook BELUM pernah dijalankan.
Belum ada: edit teks setelah disimpan.

## Kalender mingguan (2026-12-19)
Tab Kalender: grid 7 hari x akun aktif x 2 slot dengan tahap per slot, daftar kerja yang kurang (ekstrak, cek, batch, render, jadwal), peringatan stok video mentah/referensi/Page. Backend `calendarPlan` di `scripts/lib/publisher.mjs`, endpoint `GET /api/calendar`, `POST /api/accounts/active`. Mode uji: a1 dan a4 aktif, a2/a3 `active:false`; centang di tab Akun untuk menyalakan. Diuji simulasi 4 akun (56 slot, menit malam berbeda per akun). Tombol "Siapkan minggu ini" (Kalender): isi teks ke batch menunggu, buat batch (kini hanya untuk akun aktif, jadi stok video mentah 2x lebih awet saat uji 2 akun), antrean render berurutan (`/api/prepare/*`). Diuji di salinan data; BELUM dijalankan pada data asli. Ekstrak teks dan penjadwalan tetap manual.

## Tes otomatis (2026-12-19)
`npm test`: 40 tes lolos (publisher 16, kalender/penjadwal 11, alokator 5, server e2e 8). Folder sementara + Graph tiruan; data asli tidak disentuh. Diverifikasi dengan merusak 3 pengaman sengaja (semua terdeteksi). Tes menemukan bug nyata: rute `/api/accounts/active` tertangkap rute `/api/accounts/:id`, jadi centang "Ikut jadwal" tidak berfungsi; sudah diperbaiki.

## Sinkron status (2026-12-19)
`syncStatuses` di publisher + `POST /api/sync`, otomatis tiap 10 menit, tombol di Jadwal & Posting. 46 tes lolos. Diuji ke Facebook asli (baca saja): 2 video terjadwal terbaca `scheduled`, status lokal tidak berubah.

## Kesehatan token (2026-12-19)
`tokenHealth` di publisher, `POST /api/fb/health`, cek tiap jam, lencana di tab Akun + peringatan di Ringkasan. 53 tes lolos. Hasil asli: a1 valid, tidak kedaluwarsa (akses data 89 hari); a4 valid, token habis 2027-02-17 (sisa 59 hari), izin posting ada di keduanya.

## Ketahanan dan pembersihan kode (2026-12-19)
- Log kejadian `data/events.jsonl` (kirim, batal, sinkron, kredensial, antrean, siapkan minggu ini; tanpa token; dirotasi 2 MB). Deteksi pengiriman terputus (server mati saat unggah) -> peringatan di Ringkasan + tombol "Sudah saya cek". Kartu "Log kejadian" di tab Jadwal & Posting.
- Antrean render disimpan di `data/runtime.json`, pulih setelah restart.
- `server.mjs` 439 -> 49 baris (+ lib/, services/, routes/); `index.html` 794 -> 47 baris (+ app.css, js/*.js). Isi kode terverifikasi identik (hanya dipindah).
- `npm test`: 62 tes lolos.

## Tampilan BankDash (2026-12-19)
Restyle dari Figma BankDash, lalu skema warna D (sidebar navy, konten terang, aksen biru #3361F5) dipilih pemilik; grafik SVG di Ringkasan (charts.js): sidebar kiri dengan ikon, header atas (judul halaman + status Facebook/token/render), kartu radius 25px, tombol pil, font Inter lokal. Mobile: sidebar jadi bar atas yang bisa digeser. Logika JS tidak berubah (hanya `renderTop`, judul header, dan penghitung antrean). 62 tes lolos. Belum diterapkan: grafik/kartu bergaya BankDash khusus (mis. kartu dengan gradient, donut) karena data dashboard ini berbeda.

## Animasi UI (2026-12-19)
20 animasi ditambahkan: angka naik, batang tumbuh, donat tergambar, kartu dan baris bertahap, penanda menu meluncur, transisi tab, hover menu, denyut dan spinner status render, kilau progres, lencana membal saat status berubah, slot kalender berkedip, tombol (hover, tekan, spinner), dialog dan toast masuk-keluar, panel batch membuka halus, hapus memudar, input getar, kerangka memuat, area unggah berdenyut. Menghormati "kurangi gerakan". Pengujian: 62 tes lolos, dicek manual di desktop dan 375 px. Belum diuji manual: efek hapus batch dan batalkan jadwal asli (butuh aksi nyata), unggah dengan seret file.

## Perbaikan tampilan ponsel (2026-12-19)
Masalah: Akun dan Jadwal & Posting melebar sampai 512 dan 628 px di layar 375 px, header menumpuk, tombol dan isian kecil, grafik batang terlalu kecil. Perbaikan: menu dua baris, tabel jadi kartu, grid Akun satu kolom, tombol 40 px, isian 16 px (mencegah zoom otomatis iOS), dialog dan toast selebar layar, grafik batang memakai ukuran sendiri di layar sempit. Semua tab terukur tanpa overflow di 320, 375, dan 768 px. Belum diuji di perangkat sungguhan (hanya emulasi pane browser).

## Profil Page di dashboard (2026-12-19)
Nama dan foto Page Facebook menggantikan "Akun 1/2/3" di semua tempat (antrean, kalender, jadwal, riwayat, ringkasan, Akun). Akun 1 dan 4 memakai nama Page; akun 2 dan 3 tetap "Akun N" sampai tersambung. Tombol "Ubah nama" jadi "Ubah label" dan mengisi nama kustom yang menimpa nama Page. 68 tes lolos (6 baru: nama+foto tersimpan tanpa token, host asing ditolak, foto lama dihapus, rute foto).

## Musik bervariasi (2026-12-19)
13 lagu Pixabay (4 lama + 9 populer/Trending) di `assets/music/`, katalog `data/music.json`. Render memilih acak per video (bukan lagu terakhir akun), titik mulai acak (`musicStartSec`), tersimpan di `item.music`. Volume dasar musik dinaikkan 0,25 → 0,5 (disetujui pemilik lewat render uji dengan satu lagu; RMS ±-23,6 dB, puncak -0,6 dB). Kekerasan antar lagu belum diukur satu per satu; kalau ada lagu yang terlalu keras/pelan, atur `musicVolume` per lagu. Server dashboard perlu dinyalakan ulang. 69 tes lolos.

## Sisa pekerjaan
- Uji batal jadwal ke Facebook sungguhan (perlu persetujuan pemilik), cek apakah Reel terlihat publik saat app masih mode Development, lalu app perlu live sebelum dipakai sungguhan.

## Belum teruji
- Render akun 2 dan 3 (teks belum ada), render 4 video satu batch berurutan, tombol Batalkan render, video latar 24 fps (jalan gunung) dan audio asli klip aspal (audio tidak ikut render).
- Apakah 3 reel a1 hasil ekstraksi benar-benar yang **paling awal** di halaman referensi.
- Ekstraksi lebih dari 3 video, tombol Batalkan ekstraksi.

## Catatan & risiko
- Jangan pernah memasukkan password Facebook ke prompt/kode/file; pemilik login sendiri di Chrome `chrome-fb`. Hanya satu Chrome yang boleh memakai profil itu; tutup jendelanya sebelum ekstraksi.
- Salin teks halaman lain: risiko hak cipta/konten duplikat. Halaman a4 berlabel "AI-generated" dan faktanya meragukan, perlu cek fakta sebelum posting.
- Posting terkoordinasi 4 akun: variasikan waktu, caption, dan latar agar tidak terbaca pola otomatis.
- Server dashboard sengaja dibiarkan menyala (latar belakang, tanpa jendela). Bila mati, nyalakan lagi dengan `npm run dashboard`. Tulis file JSON tanpa BOM (server sudah mengabaikan BOM).
- Jangan jalankan `publish` tanpa perintah eksplisit pemilik.
