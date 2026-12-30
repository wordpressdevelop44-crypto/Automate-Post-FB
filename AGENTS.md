# Facebook Page Automation — aturan proyek

Dokumen ini adalah satu-satunya sumber aturan untuk semua agent (Antigravity sebagai agent utama, Claude sebagai cadangan).
`CLAUDE.md` dan `GEMINI.md` hanya menunjuk ke sini. Jika ada aturan baru, tulis di sini.

## Tujuan
Membuat Reels faceless bergaya "Did You Know" dengan Remotion, lalu menjadwalkan dan memposting ke satu Facebook Page.

## Alur
1. **Ekstrak teks** dari reel referensi, urut dari video paling awal, ke `data/reels.json`.
2. **Verifikasi** teks (ejaan dan angka harus persis sama dengan sumber) lalu set `verified: true`.
3. **Render** MP4 vertikal 1080x1920, 30 fps, durasi 15–17 detik dengan template Remotion.
4. **Jadwalkan** ke antrean sesuai jam posting.
5. **Publish** ke Facebook Page lewat Graph API.

## Aturan teks
- Teks hasil ekstraksi **tidak boleh direvisi, diringkas, atau diperbaiki**. Salin persis, termasuk tanda baca, angka, dan emoji.
- Jika ragu pada satu karakter (misalnya angka tertutup kursor), tulis di field `notes` dan biarkan `verified: false`.

## Ekstraksi lewat dashboard (agy)
- Menu "Ekstrak Teks" membuat tugas di `data/inbox/<id>.prompt.txt` dan membuka agy interaktif.
- Agent **hanya menulis** `data/inbox/<id>.result.json` (array JSON, lihat format di prompt tugas). Jangan mengubah `data/reels.json` atau `data/state.json` langsung.
- Jangan menulis `verified` di hasil. Pemilik mengecek di dashboard, dan baru dashboard yang menyimpan ke `reels.json` dengan `verified: true`.
- Jangan mengisi password Facebook. Jika diminta login, berhenti dan minta pemilik login sendiri.
- Ekstraksi dua tahap (diuji: reel publik bisa dibaca lewat link langsung `/reel/<id>` tanpa login, tetapi tab Reels hanya memuat sekitar 20 reel tanpa login dan berpindah reel di pemutar diminta login):
  - **Tahap A, kumpulkan daftar link** (jarang, butuh login): tombol "Kumpulkan daftar" di tab Ekstrak Teks. agy memakai HANYA server MCP `chrome-fb` (Chrome khusus, profil `C:\Users\LENOVO\chrome-profile-fb`, login Facebook tersimpan), scroll tab Reels pelan-pelan, dan hanya menulis ID reel ke `data/inbox/<id>.result.json` (`{reached_end, reel_ids, notes}`, terbaru dulu). Dashboard yang memvalidasi dan menggabungkannya ke `data/reel-index.json` begitu agy selesai, tanpa klik (hasil yang tidak valid tetap menunggu di Ekstrak Teks). Bila mode Otomatis menyala, ekstraksi teks yang kurang langsung menyusul, juga setelah tempel link manual. Jangan menulis `reel-index.json` langsung.
  - **Tahap B, baca teks** (rutin, tanpa login): tombol "Baca teks dari daftar". Dashboard mengambil N reel tertua dari `reel-index.json` yang belum ada di `reels.json` (dan tidak sedang menunggu tinjauan), lalu agy membuka link langsungnya SATU PER SATU lewat HANYA server MCP `chrome-anon` (browser bersih sementara tanpa login). Pop-up login hanya boleh ditutup dengan tombol X. Jika dinding login tidak bisa ditutup, atau muncul CAPTCHA/checkpoint, agy berhenti dan melapor di `notes`; dilarang mencoba melewatinya. Jeda 5–10 detik antar reel. Tanpa `reel-index.json` ekstraksi ditolak (tidak ada fallback scroll).
  - Daftar bisa juga ditempel manual (link `facebook.com/reel/<id>` atau ID angka) dan dipindahkan antar mesin lewat tombol "Salin daftar" lalu tempel (tertua di atas). Link `share/...` tidak diterima.
  - Setup sekali per mesin: `agy mcp add chrome-anon -- npx.cmd -y chrome-devtools-mcp@latest --isolated --headless`.
- Jangan memakai `chrome-devtools` (menyambung ke Chrome utama pemilik). Profil `chrome-fb` tidak boleh dibuka dua Chrome sekaligus; jika login kedaluwarsa, pemilik membuka Chrome dengan `--user-data-dir` itu dan login ulang sendiri. Di server RDP, tahap B cukup tanpa profil login.
  - "Ekstrak semua" menyambung tugas tahap B (10 reel per tugas) secara otomatis, dan berhenti bila satu tugas hasilnya tidak lengkap. Agent tidak boleh memanggil `/api/extract/all` atas inisiatif sendiri.
  - Setelah unggah video mentah (atau lewat kartu di tab Video Mentah), dashboard menghitung kekurangan teks per akun aktif dan langsung mengekstrak sejumlah itu dari reel tertua tanpa konfirmasi (keputusan pemilik; unggahan dianggap perintahnya). Endpointnya `/api/extract/needed`. Agent tidak boleh memanggilnya atas inisiatif sendiri.
  - **Review otomatis** (saklar di tab Ekstrak Teks, `data/settings.json`, awalnya mati; `dashboard/review.mjs`): agy menyimpan gambar teks, dua model membaca terpisah di folder sementara, kode membandingkan (jenis tanda kutip dan spasi di sekitar tanda pisah diabaikan), pembaca ketiga bila beda, maksimal 3 pengambilan, lalu dilewati. Saat saklar menyala, dashboard menyimpan teks yang lolos sebagai `verified: true` tanpa cek pemilik (keputusan pemilik). Agent tidak boleh menyalakan saklar itu atas inisiatif sendiri.
  - "Lewati selamanya" menyimpan ID ke `data/reel-skip.json`; reel itu tidak diambil lagi. Jangan menulis file itu langsung.
- Akun tanpa link referensi (`reference_status: unavailable`) dilewati.

## Render lewat dashboard
- Tombol Render per item batch menjalankan Remotion di latar belakang (`dashboard/render.mjs`), satu render pada satu waktu. Hasil: `out/<batch>-<akun>.mp4`, log di `data/renders/`.
- Potongan video diambil dari `assets/raw/` mulai detik `start` item batch (tanpa ffmpeg terpisah, Remotion `trimBefore`).
- Gaya overlay per akun ada di `data/accounts.json` (`style`: `white-box` atau `green-dark`, `bullet`). Gaya akun 4 (`green-dark`) hanya pendekatan dari satu referensi, belum dicocokkan detail.
- Render hanya untuk item dengan teks `verified: true`. Jangan ubah status render secara manual.

- **Buat video otomatis** (saklar di tab Antrean, `autoProduce` di `data/settings.json`, awalnya mati): dashboard sendiri mengisi teks ke batch, membuat batch, dan merender berurutan; render gagal langsung diulang sekali lalu tiap jam, dan dilewati bila render lain sudah berhasil; ekstraksi yang gagal dicoba lagi tiap 30 menit kecuali karena login/CAPTCHA atau dibatalkan. Menghentikan antrean atau menghapus batch mematikan saklar. Tidak pernah mengirim ke Facebook. Agent tidak boleh menyalakannya atas inisiatif sendiri.

## Posting lewat dashboard
- Semua tahap bisa dikerjakan dari dashboard: ekstrak, render, sambung Page (tab Akun), jadwalkan/posting (Antrean dan tab Jadwal & Posting). Logika Facebook ada di `scripts/lib/publisher.mjs`, dipakai bersama oleh dashboard dan CLI.
- Dashboard tidak punya tombol penjadwalan atau posting manual (keputusan pemilik: semuanya otomatis); yang tersisa hanya Batalkan jadwal, dan video yang dibatalkan tidak dikirim lagi. Agent tidak boleh memanggil `/api/publish/send` dan `/api/schedule/apply` atas inisiatif sendiri.
- Server menolak pengiriman bila hash rencana berbeda dari yang ditinjau, tanpa `confirm:true`, atau bila ada pengiriman lain berjalan. Token Page ditulis ke `.env` dan tidak pernah dikirim balik ke browser.

- **Jadwalkan otomatis** (saklar di tab Jadwal & Posting, `autoSchedule`, awalnya mati; `dashboard/services/autoschedule.mjs`): selama menyala, saklar itu adalah perintah posting dari pemilik. Video dijadwalkan paling cepat 3 jam ke depan; yang pernah dibatalkan/dihapus tidak dikirim lagi; jaringan putus sebelum tahap penerbitan dicoba lagi tiap 5 menit; masalah akun (token, izin, batas) mematikan saklar; penolakan lain melewati video itu dan tiga beruntun mematikan saklar. Yang gagal di tahap penerbitan tidak pernah dikirim ulang. Agent tidak boleh menyalakan saklar ini atau mengirim `autoSchedule` ke `/api/settings`.

- **Otomatis** (saklar utama di Ringkasan, `/api/auto`, `dashboard/services/auto.mjs`): menyalakan Review otomatis, Buat video otomatis, dan Jadwalkan otomatis sekaligus; tombol Berhenti mematikan ketiganya dan menghentikan ekstraksi serta render yang berjalan. Klik pemilik pada konfirmasi "Nyalakan" adalah perintah posting. Agent tidak boleh memanggil `/api/auto` dengan `on: true` atas inisiatif sendiri.

- **Ditinggal di server (RDP):** `scripts/jalankan-terus.cmd` menjalankan dashboard dan menghidupkannya lagi bila berhenti (log di `data/server.log`); `scripts/pasang-autostart.ps1` mendaftarkannya ke Task Scheduler (`-SaatBoot` agar jalan tanpa login, `-Hapus` untuk melepas). Hanya pemilik yang menjalankan pemasangan. Saat server hidup lagi dan review otomatis menyala, ekstraksi yang kurang dilanjutkan.

- **Pembersihan otomatis** (`cleanup()` di `dashboard/services/batches.mjs`, tiap 30 detik): hasil render yang sudah terjadwal/diposting dihapus dari `out/`; video mentah yang potongannya habis dan semua videonya sudah dirender dihapus dari daftar dan `assets/raw/`. Keputusan pemilik.

- **Folder `assets/video-mentah/`** (`dashboard/services/folder.mjs`, diperiksa tiap 10 detik): video yang disalin ke sana dipindahkan ke `assets/raw/` dan diproses seperti unggahan browser. File yang sama persis dibuang; yang tidak terbaca dipindahkan ke `assets/video-mentah/gagal/`.

## Kalender mingguan
- Tab Kalender memetakan 7 hari ke depan: 2 slot per akun per hari (pagi 03–05, malam 20–22 WIB), tiap slot diberi tahap (butuh teks, cek teks, perlu batch, perlu render, siap jadwal, terjadwal) dan daftar pekerjaan yang kurang.
- Akun yang ikut dihitung diatur lewat `active` di `data/accounts.json` (checkbox di tab Akun). Fase uji: hanya a1 dan a4 aktif. Menyalakan a2/a3 tidak mengubah menit slot akun lain.
- Kalender sendiri hanya membaca dan menghitung. Tombol "Siapkan minggu ini" (setelah dialog konfirmasi) hanya mengisi teks ke batch, membuat batch untuk akun aktif, dan merender berurutan. Ia tidak mengekstrak dan tidak pernah mengirim ke Facebook. Agent tidak boleh memanggil `/api/prepare/run` atas inisiatif sendiri.

## Tes otomatis
- `npm test` menjalankan semua tes (node:test, tanpa dependensi baru) di `tests/`: publisher, kalender/penjadwal, alokator, ekstraksi (daftar reel), dan dashboard end-to-end. Helper tes menyetel `DASH_NO_LAUNCH=1`, jadi agy tidak pernah dijalankan oleh tes.
- Tes memakai folder sementara berisi data buatan dan server Graph tiruan di 127.0.0.1. Tes TIDAK menyentuh `data/`, `.env`, atau Facebook asli.
- Hook tes di server: `DASH_ROOT`, `DASH_PORT`, `FB_GRAPH_BASE` (hanya diterima bila `http://127.0.0.1:<port>/`). Jangan dipakai di luar tes.
- Setiap mengubah publisher, server, atau kalender: jalankan `npm test` sebelum melapor selesai. Fitur baru yang mengirim ke Facebook wajib punya tes pengaman (hash, confirm, Origin).

## Sinkron status Facebook
- Dashboard memeriksa video berstatus `scheduled` ke Facebook (hanya baca) tiap 10 menit dan lewat tombol "Sinkronkan dengan Facebook". Tayang -> `posted`; dihapus di Facebook -> `rendered` (jejak di `removed_on_facebook`). Galat lain (token/jaringan) tidak mengubah status.

## Kesehatan token
- Dashboard memeriksa token Page lewat `debug_token` (hanya baca) tiap jam dan lewat tombol Cek koneksi: valid, izin `pages_manage_posts`, sisa hari. Peringatan bila <14 hari, bahaya bila <3 hari, tidak valid, atau tanpa izin posting. Muncul di tab Akun dan Ringkasan. Nilai token tidak pernah dikirim ke browser.

## Struktur kode dashboard
- `dashboard/server.mjs` hanya merangkai: konteks (`lib/context.mjs`), layanan (`services/`: batches, prepare, background, files), dan rute (`routes/`: library, facebook, pipeline). Rute baru masuk ke berkas rute yang sesuai; fungsi yang mengirim ke Facebook tetap lewat `scripts/lib/publisher.mjs`.
- Tampilan: `dashboard/public/index.html` (markup), `app.css`, dan modul `js/*.js` (skrip klasik berbagi lingkup global, urutan muat ada di index.html: core, overview, queue, posts, sources, calendar, accounts, extract, main).
- Gaya tampilan mengikuti kit BankDash (Figma file IHspV22Ny4RJs6EGcqnXF5, frame 78:351): sidebar navy `#1E2A4A` 250px (skema D: sidebar navy + konten terang, aksen biru `#3361F5`), header atas 100px berjudul halaman, kartu putih radius 25px, tombol pil, font Inter lokal di `public/fonts/` (diunduh dari Google Fonts, lisensi OFL). Abu-abu teks digelapkan ke #566485 agar kontras >= 4.5:1. Token ada di `:root` pada `app.css`. Foto dan logo dari Figma tidak dipakai.
- Animasi UI (20 jenis, CSS di akhir `app.css`, helper di `js/core.js`): gerakan masuk hanya diputar saat tab dibuka lewat kelas `.enter` (`playEnter`), bukan tiap data diperbarui, karena antrean menyegarkan diri tiap 3 detik. Perubahan status memakai `trackChanges` (atribut `data-sk`/`data-sv`). Spinner tombol otomatis dari `api()` untuk permintaan non-GET. Semua animasi mati bila OS memilih "kurangi gerakan". Jangan menambah animasi yang berulang terus selain status "sedang dirender".
- Responsif ponsel (<= 860 px, blok terakhir `app.css`): menu dua baris (logo lalu tab geser), tabel `.list` dan `.pipe` tampil sebagai kartu bertumpuk (label kolom diisi `labelTables()` di `core.js`, jadi tabel baru wajib punya baris `<th>` agar label muncul), tidak boleh ada elemen melebihi lebar layar. Uji dengan lebar 320, 375, dan 768 px: `document.documentElement.scrollWidth` harus sama dengan lebar layar di semua tab.
- Profil Page: nama dan foto diambil dari Graph API (`refreshProfile` di publisher.mjs, hanya membaca) dan disimpan di `data/profiles.json` + `data/profiles/<akun>.jpg`; foto hanya diunduh dari host Facebook (fbcdn/facebook/fbsbx) tanpa token. Diperbarui otomatis saat server mulai dan tiap 6 jam, setelah menyimpan token, atau lewat tombol "Segarkan nama dan foto". UI memakai `nameOf(a)` (nama kustom pemilik > nama Page > "Akun N") dan `avatar(id)` (foto, fallback nomor berwarna).
- Log kejadian audit: `data/events.jsonl` (tanpa token). Status antrean render: `data/runtime.json`. Keduanya tidak boleh ditulis manual.

## Aturan video
- Format 1080x1920, 30 fps, durasi 15–17 detik.
- **Pemotongan:** video mentah dipotong berurutan dari awal, tanpa jarak. Jumlah potongan = durasi dibagi 15 (dibulatkan ke bawah); sisa detik ditambahkan ke potongan terakhir lebih dulu, maksimal 17 detik per potongan. Sisa yang tidak tertampung dibuang; bagian di bawah 15 detik tidak dipakai.
- Latar: video mentah dari pemilik proyek, diunggah lewat dashboard ke `assets/raw/`. Jangan diedit manual.
- **Batch:** satu batch berisi satu potongan per akun aktif; satu video mentah bisa menjadi beberapa batch. Alokasi potongan dilakukan dashboard (`dashboard/allocator.mjs`), mencatat rentang terpakai di `data/sources.json` dan batch di `data/batches.json`. Jangan membuat potongan manual yang menimpa rentang terpakai.
- Tiap akun punya referensi dan antrean teks sendiri (`account` di `data/reels.json`, daftar akun di `data/accounts.json`). Satu teks hanya dipakai satu kali.
- Musik: hanya bebas royalti di `assets/music/`. Jangan unduh lagu berhak cipta. Katalog (sumber + lisensi tiap lagu) ada di `data/music.json`; lagu baru wajib dicatat di sana. Render memilih lagu acak dari katalog, tidak sama dengan lagu terakhir akun itu, dengan titik mulai acak; pilihan disimpan di `item.music` pada `batches.json` sehingga render ulang tidak berganti lagu.
- Gaya overlay: judul "DID YOU KNOW" (putih, outline hitam, bayangan merah, dalam kotak putih) dan isi teks hitam bold dengan latar putih per baris. Detail ada di `remotion/FactReel.tsx`.

## Aturan caption dan hashtag
- Caption bebas: judul "Did you know" atau emoji saja (🫣🫢).
- Hashtag **maksimal 5**, dipilih dari: #DidYouKnow #interestingfacts #historyfacts #nowayfacts #SuccessStory #inspiration #history #motivation

## Jadwal posting (WIB)
- 1 konten pada 03:00–05:00 pagi
- 1 konten pada 20:00–22:00 malam

## Status video (`data/state.json`)
`extracted` → `verified` → `rendered` → `scheduled` → `posted`
- Agent yang mengambil alih harus membaca `data/state.json` dulu, lalu melanjutkan dari status terakhir.
- Jangan memproses ulang video yang statusnya sudah lewat tahap tersebut.
- `publish` hanya boleh untuk video berstatus `rendered` dan `verified: true`.

## Data tidak ikut Git
- Semua isi `data/` kecuali `music.json` adalah milik pemilik dan diabaikan Git (akun, riwayat, teks, batch, profil Page). Jangan pernah `git add -f` file di sana.
- Pada clone baru, `scripts/lib/init-data.mjs` membuat data kosong (4 akun polos, a1 dan a4 aktif) tanpa menimpa berkas yang sudah ada.
- Pindah ke komputer lain dengan membawa data: salin folder `data/` dan `.env` secara manual.

## Keamanan
- Token (Page Access Token, dll.) hanya di `.env`, yang masuk `.gitignore`. Jangan menulisnya di prompt, kode, atau file lain.
- Posting ke Facebook tidak bisa ditarik otomatis. Jalankan `publish` hanya atas perintah pemilik proyek.
- Jangan memasukkan password Facebook ke mana pun. Login dilakukan sendiri oleh pemilik di browser.

## Perintah
- `npm run dashboard` — dashboard di http://localhost:4173 (unggah video mentah, buat batch)
- `npm run studio` — pratinjau Remotion
- `npm run render -- <id>` — render satu video dari `data/reels.json`
- `npm run fb:check` — cek koneksi Page (hanya membaca, token dari `.env`, tidak dicetak)
- `npm run publish -- <batchId> <akun>` — MODE KERING (default). `--confirm` memposting sungguhan, `--at <ISO>` menjadwalkan di Facebook. `--confirm` hanya atas perintah pemilik.
- `npm test` — tes otomatis (lihat bagian Tes otomatis)
- `npm run schedule` — rencana slot otomatis (03–05 dan 20–22 WIB per akun, menit berbeda antar akun); `--slots N` menampilkan slot; `--apply` menjadwalkan ke Facebook lewat publish (hanya atas perintah pemilik).
