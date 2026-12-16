# PG2 - Dashboard Monitoring Kerusakan & Spareparts Irigasi

Dashboard interaktif untuk memonitor kerusakan unit irigasi dan kebutuhan spareparts di PG2. Data **otomatis tersinkronisasi** dari Google Spreadsheet (`Form_Responses`, sheet **Response**) melalui **GitHub Actions** dan di-deploy ke **GitHub Pages**.

> 🚫 **Tidak menggunakan Google Apps Script** — semua sinkronisasi berjalan di GitHub Actions.

---

## ✨ Fitur Utama

- 📊 **7 Visualisasi Interaktif** — Tren kerusakan, distribusi status (doughnut), top unit (horizontal bar), sparepart needs, top irrigator, dan kategori kerusakan (polar area).
- 🗓️ **Filter Periode** — **Harian**, **Mingguan**, **Bulanan**, **Semua data**, plus custom date range.
- 📈 **Tren per Divisi** — tab Per Divisi menampilkan grafik garis jumlah laporan per periode, satu garis per divisi (granularitas mengikuti filter periode), dengan ringkasan total, arah tren, dan puncak per divisi.
- 🔍 **Filter Lanjutan** — Filter Unit, Status (Belum Ditangani / Selesai), dan pencarian keyword global.
- ⚠️ **Status Badge** — ⚪ Abu = Belum Ditangani, 🟢 Hijau = Selesai (Nomor PR ditampilkan sebagai info tambahan, bukan status).
- 📋 **Tabel Detail** — Sortable columns, pagination (15 data per halaman), pencarian real-time.
- 📥 **Export CSV** — Download laporan yang sudah difilter dalam 1 klik.
- 🔄 **Auto Sync** — GitHub Actions menarik data baru tiap **15 menit** dan auto-deploy ulang.
- 📱 **Responsive Design** — Optimal di desktop, tablet, dan mobile.
- 🎨 **Modern UI** — Tailwind CSS + Chart.js, tema glassmorphism, gradient, animasi smooth.

---

## 🚀 Akses Dashboard

Setelah GitHub Actions berjalan, dashboard bisa diakses di:

```
https://wahyudp76.github.io/Update-Spareparts-FS/
```

---

## 🔧 Setup Awal (hanya sekali)

Dashboard membutuhkan 2 hal agar data bisa tersinkronisasi:

### 1. Set Google Spreadsheet bisa diakses publik (Viewer)

Karena kita TIDAK memakai Apps Script, GitHub Actions perlu menarik data melalui endpoint CSV publik Google Sheets.

1. Buka spreadsheet: [`1TZiQfgiVXmXCLorD1BePuH2wEDnUcy_zWTivQSE3fUk`](https://docs.google.com/spreadsheets/d/1TZiQfgiVXmXCLorD1BePuH2wEDnUcy_zWTivQSE3fUk)
2. Klik tombol **Share** (kanan atas) → **General access**
3. Ubah dari **Restricted** menjadi **Anyone with the link**
4. Pastikan role adalah **Viewer**
5. Klik **Done**

> ℹ️ Keamanan: Spreadsheet hanya dibagikan sebagai **view-only** dan tidak bisa di-edit oleh publik. Data hanya diambil oleh GitHub Actions menggunakan Node.js.

### 2. Enable GitHub Pages via GitHub Actions

1. Buka repo: https://github.com/wahyudp76/Update-Spareparts-FS
2. Klik tab **Settings** → **Pages** (sidebar kiri, bagian "Code and automation")
3. Pada **Source**, pilih: **GitHub Actions** (bukan Deploy from a branch)
4. Tunggu run pertama Actions selesai (lihat tab **Actions**)
5. Dashboard akan live di URL Pages yang tertera di Settings → Pages

### (Opsional) 3. Custom Spreadsheet / Sheet

Jika nanti ingin mengganti spreadsheet/sheet target:

1. Buka repo **Settings** → **Secrets and variables** → **Actions** → tab **Variables**
2. Tambahkan **Repository variables**:
   - `SHEET_ID` → ID spreadsheet baru
   - `SHEET_NAME` → Nama sheet baru (default: `Response`)

---

## 🔄 Cara Kerja Sinkronisasi

```
┌──────────────────┐  (1) Trigger: tiap 15 menit  ┌─────────────────────┐
│ Google Sheet     │  ──────────────────────────► │  GitHub Actions     │
│ (Response sheet) │  CSV public endpoint         │  - fetch-data.js    │
│ "Anyone with     │  /gviz/tq?tqx=out:csv        │  - parse → data.json│
│  link - Viewer"  │                              │  - commit & push    │
└──────────────────┘                              └─────────┬───────────┘
                                                           │
                                                           ▼
                                                ┌─────────────────────┐
                                                │ GitHub Pages        │
                                                │ (Hosting statis)    │
                                                │ index.html + app.js │
                                                │ + data.json         │
                                                └─────────┬───────────┘
                                                          │
                                                          ▼
                                                ┌─────────────────────┐
                                                │ Browser User        │
                                                │ Dashboard membaca   │
                                                │ data.json           │
                                                └─────────────────────┘
```

- **Pemicu workflow** (`deploy.yml`):
  - Setiap ada push ke branch `main`
  - Setiap **15 menit** via cron `*/15 * * * *`
  - Manual via tombol **Run workflow** di tab Actions
- Script `scripts/fetch-data.js` akan:
  - Fetch CSV dari Google Sheets
  - Parse CSV (handle quoted fields, tanggal format ID/US/ISO)
  - Normalisasi field (mencari kolom Timestamp/Unit/Irrigator/Kerusakan/Sparepart/QTY/Status/Pelapor secara fleksibel)
  - Normalisasi nilai status (Selesai / Belum Ditangani)
  - Tulis hasil ke `data.json`
- Workflow kemudian:
  - Commit `data.json` yang baru jika ada perubahan
  - Deploy ulang ke GitHub Pages

---

## 📁 Struktur File

```
Update-Spareparts-FS/
├── index.html                 # Halaman utama dashboard
├── app.js                     # Logika client-side (filter, chart, table, export)
├── data.json                  # Data hasil fetch (dibuat/diupdate otomatis oleh Actions)
├── data.meta.json             # Metadata fetch terakhir (dibuat otomatis)
├── package.json               # Konfigurasi node (script `npm run fetch`)
├── scripts/
│   └── fetch-data.js          # Script Node.js untuk fetch + parse CSV dari Sheets
├── .github/
│   └── workflows/
│       └── deploy.yml         # GitHub Actions workflow (sync + deploy)
├── .nojekyll                  # Agar GitHub Pages tidak memproses Jekyll
└── README.md                  # Dokumentasi ini
```

---

## 📝 Format Kolom Spreadsheet yang Didukung

Mapping kolom **otomatis / fuzzy** — header row pertama tidak harus persis, cukup mengandung kata kunci:

| Field | Keyword yang dikenali (case-insensitive) |
|-------|------------------------------------------|
| Waktu/Timestamp | `timestamp`, `tanggal`, `waktu` |
| Unit | `unit`, `blok`, `area` |
| Irrigator | `irrigator`, `irigasi`, `penyiram` |
| Kerusakan | `kerusakan`, `damage`, `masalah`, `kondisi`, `rusak` |
| Sparepart | `sparepart`, `spare`, `part`, `suku cadang` |
| Quantity | `qty`, `jumlah`, `quantity`, `banyaknya` |
| Status | `status`, `penanganan`, `progres` |
| Pelapor | `pelapor`, `nama`, `reporter`, `petugas`, `teknisi` |
| Catatan | `catatan`, `note`, `keterangan`, `deskripsi` |

Status hanya ada **dua** dan diturunkan dari kolom *Status Perbaikan*:
- `Sudah` → **Selesai** (hijau)
- Selainnya → **Belum Ditangani** (abu). Nomor PR/Notifikasi tidak membuat status "Proses" — hanya ditampilkan sebagai informasi.

---

## 🖱️ Cara Manual Trigger Sinkronisasi

Jika data di spreadsheet sudah diupdate tapi belum muncul di dashboard:

1. Buka tab **Actions** di repo
2. Pilih workflow **Build & Deploy Dashboard** (sidebar kiri)
3. Klik dropdown **Run workflow** (kanan atas)
4. Klik tombol hijau **Run workflow**
5. Tunggu 30–60 detik sampai job selesai, lalu refresh dashboard

---

## 🛠️ Menjalankan Secara Lokal

Cukup buka `index.html` di browser (tidak butuh server). Atau jika ingin fetch data terbaru di lokal:

```bash
node scripts/fetch-data.js   # hasilnya di data.json
python3 -m http.server 8080  # buka http://localhost:8080
```

---

## ❓ Troubleshooting

| Masalah | Solusi |
|---|---|
| Data tidak muncul / masih kosong | Pastikan spreadsheet dishare **"Anyone with the link – Viewer"**. Cek log workflow di tab Actions untuk error detail. |
| Dashboard muncul "Data Demo" | Tombol Refresh akan coba fetch live ke Sheets. Jika gagal, gunakan GitHub Actions untuk sinkron (tunggu cron 15 menit atau trigger manual). |
| Kolom tidak terbaca | Pastikan header (baris 1) di sheet **Response** memuat salah satu keyword yang tercantum di tabel Format Kolom di atas. |
| Pages 404 | Pastikan Settings → Pages → Source diset ke **GitHub Actions** (bukan branch), dan workflow run terakhir statusnya ✅ success. |
| Cron Actions tidak berjalan | GitHub menonaktifkan cron setelah 60 hari repo tidak aktif; klik sekali pada tab Actions untuk mengaktifkan ulang, atau push commit kecil. |

---

## 📌 Info Teknis

- **Spreadsheet ID**: `1TZiQfgiVXmXCLorD1BePuH2wEDnUcy_zWTivQSE3fUk`
- **Sheet Name**: `Response` (dari Form_Responses)
- **Repository**: https://github.com/wahyudp76/Update-Spareparts-FS
- **Deploy**: GitHub Pages via GitHub Actions (auto-sync setiap 15 menit)
- **Frontend stack**: HTML + Tailwind CSS (CDN) + Chart.js 4 + Font Awesome
- **Backend sync**: Node.js (vanilla `https` module, tanpa dependency)

---

&copy; 2026 PG2 Irrigation Monitoring System


## Alur sinkronisasi data (diperbarui 2026-09-19)

Sinkronisasi dilakukan **hanya** saat halaman dibuka/di-reload dan saat tombol **Sync** ditekan
(auto-refresh berkala, sinkron saat tab aktif kembali, dan saat koneksi pulih sudah dinonaktifkan sejak v53).
Urutan sumber data SELALU sama:

1. **Google Sheets langsung** (CSV publik) → label hijau `Live (Sheets)`.
2. **`data.json`** hasil sync GitHub Actions → label biru `Sync GitHub (cadangan)`,
   hanya dipakai bila Sheets tidak bisa diakses.
3. Jika keduanya gagal → data terakhir yang berhasil dimuat **tetap ditampilkan**
   (label merah `Offline`), tidak dikosongkan.

Catatan: `data.json` sekarang menyimpan timestamp dengan offset `+07:00` (WIB), bukan
`Z`/UTC, sehingga jam & tanggal konsisten dengan jalur live di semua zona waktu.


## Validasi kualitas data (angka dengan titik/koma, dsb.)

Tiga lapis pengaman agar angka yang salah tulis di spreadsheet tidak muncul janggal di dashboard:

1. **Di spreadsheet (pencegahan)** — pasang `scripts/sheet-validator.gs` (Extensions → Apps Script → file baru → Run `installValidationTrigger`). Saat seseorang mengetik `11.095.745`, `1.1E7`, `32,0`, atau kode 2 digit, sel langsung **merah muda + catatan**, dan (opsional) dinormalkan otomatis. Kolom angka dipaksa ke format Teks.
2. **Saat sync GitHub Actions** — `fetch-data.js` mencatat peringatan (`::warning`) di log run dan menulis `data.quality.json`.
3. **Di dashboard** — banner kuning **"N baris spreadsheet perlu diperiksa"** + toast saat data dimuat, ikon ⚠ pada baris di tab Data Lengkap, dan modal detail (baris sheet, kolom, masalah, nilai yang ditampilkan, tombol perbaiki). Nilai dinormalkan untuk tampilan (`11.095.745` → `11095745`, `32` → `0032`) tetapi tetap ditandai sampai sumbernya diperbaiki.

Yang diperiksa: Nomor PR (8 digit), Kode Engine/Irrigator (4 digit) — pemisah titik/koma, notasi ilmiah, spasi, karakter non-angka, nol di depan hilang; Tingkat Kerusakan & Status Perbaikan di luar pilihan; tahun tanggal tidak wajar; tanggal masa depan; kode tanpa jenis; lokasi kosong; kemungkinan duplikat.


## Tambah laporan langsung dari web (write-proxy v4)

Tombol hijau **＋ Tambah Laporan** di header membuka form yang sama dengan Edit. Saat disimpan, dashboard mengirim `action:'create'` ke Apps Script write-proxy yang menambahkan **baris baru di sheet Response** (Timestamp diisi otomatis, kolom kode diformat Teks). Baris langsung tampil di dashboard dan disinkronkan ulang dari sheet 1,5 detik kemudian.

Pengaman: Lokasi, Jenis Kerusakan, dan Tanggal wajib; Nomor PR (8 digit) dan Kode Engine/Irrigator (4 digit) ditolak jika memakai titik/koma atau jumlah digit salah — divalidasi di web **dan** di Apps Script. Form menyediakan saran (autocomplete) lokasi, jenis engine/irrigator, dan jenis kerusakan dari data yang ada.

**Butuh write-proxy v4** — salin `scripts/write-proxy.gs` terbaru ke project Apps Script → Save → Deploy → *Manage deployments* → ✏️ Edit → Version: **New version** → Deploy (URL tidak berubah). Dashboard akan menampilkan peringatan jika proxy masih v3.

## Tab Spareparts (analisa kebutuhan sparepart)

Dibangun murni dari `filteredData` (mengikuti filter global) — tidak menyentuh alur sync/rekonsiliasi. Item dipecah dari kolom *Spareparts Yang Dibutuhkan* dengan pemisah `;`, disatukan tanpa membedakan huruf besar/kecil (variasi penulisan ditampilkan sebagai catatan). Isi tab:

- **KPI**: jenis sparepart, masih dibutuhkan (laporan belum selesai), belum ada PR, urgensi kritis, sudah terpenuhi.
- **Paling sering dibutuhkan** (top 12, terbuka vs terpenuhi) dan **kebutuhan per divisi** (top 8 × divisi).
- **Spareparts Urgent**: skor = Σ bobot tingkat kerusakan kebutuhan terbuka (Berat 3/Sedang 2/Ringan 1) + umur laporan tertua (maks +6) + 1,5 per kebutuhan tanpa PR + 1 per lokasi tambahan. Kritis ≥ 9, Tinggi ≥ 5.
- **Kebutuhan teratas per divisi**, **per jenis aset** (engine/irigator), **matriks sparepart × jenis kerusakan**, **kebutuhan berulang di lokasi yang sama**.
- **Katalog** (urut total/terbuka/skor/terbaru/nama, pencarian, "hanya yang terbuka"), klik baris → daftar laporan terkait + tombol edit.
- **Unduh ringkasan CSV** dan peringatan jumlah laporan terbuka yang belum mencantumkan sparepart.

## Auto-isi dari spreadsheet "Unit Terpasang" (Draft Dashboard)

`config.js` → `UNITS_SHEET_ID` / `UNITS_SHEET_GID` menunjuk sheet unit terpasang (kolom Lokasi, Bengkel, Jenis Engine, Kode Engine `SPC0195`, Kode Irigator `ITI0200`, Wil, Power, Sumber Air, Kode Air, Terpasang, Tanggal). Saat form **Tambah Laporan** dibuka, data dibaca (CSV publik, cache localStorage 6 jam). Mengetik **Lokasi** akan:
- mengisi otomatis Divisi, Jenis/Kode Engine, Jenis/Kode Irrigator yang masih kosong (mode tambah), dan menampilkan ringkasan unit (wilayah, sumber air, power, tanggal pencatatan);
- jika isian berbeda dari unit terpasang (atau pada mode edit), menampilkan perbedaan + tombol **Samakan dengan unit terpasang** — tidak pernah mengubah isian diam-diam;
- menyarankan lokasi mirip saat diketik sebagian, dan memberi tahu bila lokasi tidak ada di data unit.
Lokasi yang tercatat lebih dari sekali diambil catatan terbarunya; baris dengan status selain "Terpasang" diabaikan. Sheet unit harus dapat dibaca "Siapa saja yang memiliki link".

## Notifikasi anomali data (ikon lonceng)
Setiap record diperiksa setelah sync (dari spreadsheet maupun hasil edit web): angka dengan titik/koma/notasi ilmiah, kode tidak 4/8 digit, nilai di luar pilihan Google Form (Divisi/Jenis/PIC), lokasi salah format, laporan terkirim ganda, tanggal tidak wajar, kolom wajib kosong (Keterangan, Tingkat, PIC), dan hasil edit web yang belum sama dengan sheet. Ikon lonceng di header menampilkan jumlah & daftar (merah = salah/duplikat, kuning = perlu dicek, abu = belum lengkap) dengan tombol **Perbaiki** (buka form edit berisi nilai yang sudah dinormalkan) dan **Hapus** untuk duplikat. Notifikasi bisa diabaikan per item (tersimpan di browser) dan dipulihkan.

## Keandalan edit web ↔ spreadsheet
- Sebelum menyimpan edit, dashboard membaca ulang baris di sheet; bila berubah sejak dimuat (diedit di Sheets/orang lain) ditampilkan perbedaannya dengan pilihan **Muat nilai terbaru** atau **Tetap simpan**.
- Respons Apps Script yang tidak dikenal diperlakukan sebagai "belum pasti" lalu diverifikasi ke sheet (opId sama) — tidak lagi memicu baris ganda saat klik ulang.
- Verifikasi hasil tulis diulang hingga 4× (CSV publik Google bisa tertinggal 10–20 detik).
- Hasil tulis yang setelah 1 menit masih berbeda dengan sheet ditandai sebagai anomali "Sinkron".

## Anti-duplikasi saat Tambah/Edit (v9)
- **Pra-cek di web**: sebelum mengirim, Tambah Laporan membandingkan lokasi (dinormalkan, mis. `101 b` = `101B`), jenis kerusakan, tanggal, dan keterangan dengan data yang ada. Jika identik → muncul panel kuning dengan pilihan **Edit laporan yang ada** atau **Tetap tambah sebagai laporan baru**.
- **Cek di server (proxy v9)**: Apps Script memindai ±600 baris terakhir; jika baris identik sudah ada dan tidak ada konfirmasi `allowDuplicate`, ia menjawab `ok: exists row N` dan web tidak menambah baris lokal.
- **Kunci klik ganda**: `__writeBusy` memastikan hanya satu operasi tulis (tambah/edit/hapus) yang berjalan sekaligus; opId tetap sama untuk retry.
- **Rekonsiliasi**: pencocokan baris pending memakai kunci yang dinormalkan + nomor baris sheet, dan refresh tambahan di detik ke-20 agar web ↔ spreadsheet cepat konvergen.

> **Catatan (Okt 2026):** perbedaan kode engine/irrigator/divisi dengan data *unit terpasang* (Draft Dashboard) **tidak lagi dihitung sebagai anomali** — posisi engine sering berpindah dermaga, sehingga laporan di suatu lokasi wajar memakai unit yang tercatat di lokasi lain. Lokasi yang tidak ada di daftar unit terpasang juga **tidak** ditandai. Data unit terpasang tetap dipakai untuk isi otomatis form dan petunjuk "Berbeda dari isian saat ini" (informatif, tidak memblokir).

> **Hitungan anomali (Okt 2026):** PIC kosong ditandai untuk **seluruh data** (tanpa patokan tanggal) — jumlahnya turun setiap kali PIC dilengkapi. Lokasi bernama (Bengkel PG2, Guava, Banana) tidak dicek sebagai kode lokasi.

## Audit sinkronisasi & stabilitas (14 Okt 2026)
- Uji kebenaran data: 436/436 baris sheet = web, 0 baris ganda, 0 baris hilang; satu-satunya perbedaan adalah normalisasi yang disengaja (huruf kecil → kapital, alias `Panel` → `Panel Listrik`).
- Uji tulis langsung (lokasi uji `ZZTEST`): tambah → verifikasi sheet → coba tambah ganda (ditolak proxy v9, tetap 1 baris) → edit → hapus; semua konsisten web ↔ sheet dalam ≤3,5 dtk.
- Perbaikan: `lokCanon()` — lokasi bernama disimpan rapi (`Bengkel PG2`, bukan `BENGKELPG2`); penjaga respons gviz **terpotong** (jika baris live tiba-tiba < 50% dari yang tampil, data lama dipertahankan dan dicoba ulang maks. 3×); `fetch-data.js` tidak lagi menghasilkan status "Proses".
- Performa: data live tampil ±0,8 dtk; `applyFilters` ±40 ms; refresh penuh ±200 ms; tidak ada kebocoran DOM/Chart setelah 4 siklus semua tab + refresh.

## Audit lanjutan (21 Okt 2026)
- Uji kebenaran: 589/589 baris sheet = web, 0 ganda/hilang; prefill form Edit cocok 100% untuk sampel 16 baris; filter Status/Divisi/pencarian, kalender (432 laporan Okt = data), paginasi (40 hal × 15) semuanya konsisten.
- **Bug kritis diperbaiki:** batas atas filter periode adalah "jam sekarang" → laporan dengan jam lebih besar dari jam perangkat (beda jam antar HP, atau laporan web yang timestamp-nya 12:00) **tidak tampil** di "Semua data"/Harian (23 laporan hari ini tersembunyi saat diuji). Kini batasnya akhir hari.
- **Bug edit diperbaiki:** baris dengan jenis kerusakan lama `Panel` tidak bisa diedit ("Baris tidak ditemukan") karena web mengirim nama alias `Panel Listrik` untuk pencocokan. Web kini mengirim nilai asli sheet (`__rawDamage`); proxy v10 juga toleran alias. Dua baris `Panel` di sheet sudah dirapikan menjadi `Panel Listrik`.

## Tab Kalender (v35)
- Ambang kepadatan per hari: **< 15 laporan = aman** (putih), **15–25 = waspada** (kuning), **> 25 = bahaya** (merah). Angka di setiap tanggal = jumlah laporan.
- Ringkasan bulan: total & tren vs bulan lalu, rata-rata/hari, jumlah hari padat (bahaya/waspada), belum ditangani (+ tingkat Berat), hari tersibuk (klik → detail), kerusakan & lokasi terbanyak.
- Detail hari menampilkan label Aman/Waspada/Bahaya serta ringkasan Belum/Selesai/Berat sebelum daftar laporan.

## Detail per Jenis Kerusakan (v36)
Klik kartu jenis kerusakan (atau tombol **Detail lengkap**) di tab *Jenis Kerusakan* untuk membuka modal: ringkasan total/belum/selesai/lokasi, tren per bulan, tingkat kerusakan, per divisi, PIC, seluruh lokasi terdampak (merah ≥3×, kuning 2×), seluruh sparepart (dengan jumlah yang masih belum ditangani), engine & irrigator terdampak, 5 laporan terbuka terlama, dan daftar lengkap semua laporan (tombol ✎ membuka form Edit). Cakupan bisa "Sesuai filter" atau "Semua data"; tombol **Filter dashboard ke jenis ini** menerapkan filter ke seluruh tab.

## Detail per Divisi (v37)
Kartu divisi (PG2/FM4/OP2) dan tombol **Detail lengkap** di tab *Per Divisi* membuka modal detail yang sama informatifnya dengan jenis kerusakan: ringkasan, tren per bulan, tingkat, **jenis kerusakan** (klik → menyelam ke detail jenis tersebut), PIC, seluruh lokasi, sparepart (+ belum ditangani), engine & irrigator terdampak, terbuka terlama, dan semua laporan dengan tombol Edit. Tombol **Filter dashboard ke divisi ini** tersedia.

### Paging daftar laporan di modal detail (v39)
- Daftar "Semua laporan" di modal detail Jenis Kerusakan maupun Per Divisi kini dipaging maksimal 10 laporan per halaman (navigasi prev/next + nomor halaman, info "Menampilkan a–b dari N").
- Tombol filter cepat status (Semua / Belum / Selesai) di atas daftar; ganti filter otomatis kembali ke halaman 1.

### Detail per Unit Engine / Irigator (v40)
- Perbaikan: klik kartu unit di tab Engine/Irigator (mis. ITI 0183) sebelumnya tidak membuka data unit tersebut (handler salah memanggil detail jenis kerusakan dengan nama kosong).
- Kini membuka modal detail generik (`openUnitDetail`) berisi ringkasan, tren, lokasi, sparepart, laporan terbuka terlama, dan daftar laporan berpaging untuk unit itu; tombol "Filter dashboard ke unit ini" mengisi kolom pencarian dengan kode unit.

### Ikon & logo baru (v41)
- Set ikon PWA/favicon mengikuti pola aset web FS-evaluation (favicon 16/32/ico/svg, icon-72…512, maskable 192/512, apple-touch-icon, logo-white-192) dengan warna hijau yang sama (#10A05C).
- Motif tetes air dipertahankan; isi ikon diganti menjadi semburan irigator + roda gigi (spareparts) + kunci pas (perbaikan kerusakan) sesuai tema aplikasi. Sumber vektor: `assets/icon.svg`, `assets/icon-maskable.svg`.

### Tema biru langit (v42)
- Warna ikon/logo diganti dari hijau ke biru langit (`#0EA5E9`), desain motif tetap.
- Tema web ikut beraksen biru langit: palet `brand` → sky, garis gradien di atas header & kartu tab, latar belakang bertitik halus + gradasi sky, aksen gelombang pada kartu Total Laporan, tab aktif/filter/kalender/tombol edit/fokus input/warna grafik tren memakai sky.

### Audit kebenaran data, keamanan & performa (v43)
- **Uji kebenaran data** (27 Okt 2026, 712 baris): agregasi web (divisi, status, tingkat, PIC, jenis kerusakan, lokasi, jenis engine/irigator, tanggal inspeksi per hari, nomor baris sheet) dibandingkan dengan hitungan independen dari CSV spreadsheet — **100% identik**, baik jalur Live (gviz) maupun cadangan `data.json`.
- **Performa**: Tailwind kini dikompilasi statis (`assets/tailwind.css`, ~60 KB) menggantikan CDN runtime (~380 KB JS + JIT tiap buka halaman); font ikon *brands* (117 KB) tidak lagi dimuat (ikon GitHub di footer jadi SVG inline); `data.json` ditulis satu record per baris (501 KB → 391 KB).
- **Keamanan/stabilitas**: semua interpolasi nilai spreadsheet ke HTML (lokasi, divisi, PR, keterangan, jenis kerusakan, tingkat, dsb.) kini melalui `escapeHtml` — diuji dengan record berisi `<img onerror>` di 10 kolom: 0 eksekusi, 0 error JS. Refresh paralel 3× tidak menggandakan chart.
- Catatan untuk pengembang: `assets/tailwind.css` dibangun dengan `tailwindcss@3.4` (content: index.html + app.js, safelist warna dinamis). Jika menambah kelas Tailwind baru yang belum pernah dipakai, jalankan ulang build atau tambahkan ke safelist.

### Rapi di mobile (v44)
- Header: kotak logo tidak lagi terhimpit (`flex-shrink-0`), judul/subjudul satu baris (truncate), tinggi header lebih ringkas di layar ≤640px.
- Panel filter mobile: rentang tanggal selebar panel, dropdown filter grid 2 kolom berlebar sama, kolom pencarian selebar penuh; kartu KPI ke-5 melebar penuh agar tidak menyisakan ruang kosong.

### Tombol edit di daftar laporan Kalender (v45)
- Saat satu tanggal diklik di tab Kalender, tiap laporan pada daftar hari itu kini punya tombol edit (ikon pensil) seperti tab lain; setelah disimpan daftar langsung diperbarui dan tetap di tab Kalender.

### Form Tambah/Edit tidak diganggu sinkron otomatis (v46)
- Saat modal Tambah/Edit Laporan terbuka, sinkronisasi latar (auto-refresh 5 menit, tab aktif kembali, online kembali, sinkron ulang pasca-tulis) **ditunda** dan dijalankan otomatis setelah modal ditutup. Tombol Refresh manual tetap berfungsi dan tidak menyentuh isi form.
- Isi-otomatis dari data "Unit Terpasang" kini hanya terjadi **sekali per lokasi**; kolom yang sengaja dikosongkan user tidak terisi kembali saat data unit disinkron ulang atau input lokasi kehilangan fokus. Mengganti lokasi tetap mengisi otomatis untuk lokasi baru.

### Tombol edit di modal detail tidak hilang setelah sinkron (v47)
- Bug: setelah data disinkron ulang (misalnya sesudah menyimpan edit), daftar laporan di modal detail (Jenis Kerusakan / Divisi / Unit) masih memegang objek data lama sehingga `indexOf` ke data baru = -1 dan tombol edit tidak dirender.
- Perbaikan: `rawIndexOf()` mencocokkan ulang record lewat nomor baris sheet + lokasi (atau timestamp|lokasi|jenis); modal detail yang sedang terbuka otomatis dirender ulang dengan data baru (halaman, filter status, dan posisi scroll dipertahankan).

### Modal Detail Jenis Engine/Irigator dirombak (v48)
- Tabel "Kerusakan per lokasi" dan "Daftar laporan" dihapus dari modal. Sebagai gantinya, baris pada kartu **Lokasi kerusakan, Jenis kerusakan, Unit terdampak, Sparepart, Tingkat, PIC, Per divisi** bisa diklik → membuka modal detail generik (ringkasan + daftar laporan berpaging + tombol edit) yang sudah difilter ke jenis engine tsb., dengan tombol **Kembali** ke modal jenis.
- Resume baru: tingkat penyelesaian (%), rata-rata usia laporan tertunda & jumlah yang sudah ber-PR, 30 hari terakhir vs 30 hari sebelumnya (arah tren), unit paling bermasalah (klik → detail unit), distribusi tingkat kerusakan, PIC penanganan, tren per bulan, per divisi, lokasi rusak berulang (≥2×), daftar "belum ditangani paling lama" (usia hari + tombol edit), dan tombol "Lihat semua laporan".
- Workflow deploy: langkah commit data.json kini retry 3× dan `continue-on-error`, sehingga gangguan push di sisi GitHub tidak lagi membatalkan deploy Pages.
- **v68** — Audit sinkronisasi dan tampilan: cegah penumpukan cache request bertimestamp, batasi cache ke origin aplikasi, dan hapus hanya cache dashboard saat aktivasi.
- **v67** — Audit ke-3: validasi data unit sesuai "Yang Rusak" (engine/irrigator tanpa jenis+kode tidak bisa disimpan; panel isi manual otomatis terbuka & kolom ditandai), pesan error dengan penekanan tidak lagi tampil sebagai tag mentah.
- **v66** — Tombol **kembali ke atas** (kanan bawah) muncul setelah scroll > 320 px, tersembunyi saat modal terbuka, scroll halus ke atas; target sentuh 44 px di HP.
- **v65** — Form Tambah/Edit lebih ringkas: kolom Divisi, Jenis/Kode Engine, Jenis/Kode Irrigator tidak lagi tampil sebagai isian; setelah lokasi dipilih muncul **kartu ringkas unit** (divisi · engine · irrigator, yang tidak dipakai dicoret sesuai "Yang Rusak"). Tombol "Ubah manual" membuka kolom-kolom tersebut bila lokasi tidak ada di unit terpasang. Data yang dikirim ke sheet tidak berubah (engine saja / irrigator saja / sumur).
- **v64** — Form memakai sheet **Master lokasi** (Draft Dashboard, gid 1045019295) sebagai acuan Divisi bila lokasi belum ada di Unit Terpasang: blok seragam → divisi blok; wilayah AW08/09→PG2, AW11/12→FM4, AW14/15→OP2; AW10 (≤121 PG2) & AW13 (≤158 FM4) dibagi per blok. Ditampilkan alasannya + tombol "Pakai". Config `MASTER_LOKASI_GID`.
- **v63** — Audit ke-2: Divisi di form Tambah kini otomatis mengikuti bengkel unit terpasang (sebelumnya terkunci di PG2 → banyak laporan FM4/OP2 tercatat PG2); Esc saat daftar saran lokasi terbuka hanya menutup daftar (bukan form); Esc pada form berisi meminta konfirmasi; Esc menutup dropdown filter multi-pilih.
- **v62** — Audit menyeluruh: sw.js (service worker) yang kosong sejak v58 dipulihkan (cache offline/PWA aktif lagi); ekspor CSV tidak lagi menulis "null" pada Nomor PR kosong; tombol × chip filter & "Reset semua" diperbesar untuk sentuhan; peringatan bila write-proxy Apps Script yang terpasang masih < v11.
- **v61** — Jenis kerusakan baru: **Chasis** (Engine) dan **Drawbar** (Irrigator) di form Tambah/Edit, filter, dan validasi.
- **v60** — Tombol hapus isi (×) pada semua kolom pencarian: pencarian global di panel filter, pencarian sparepart, dan kolom Lokasi di form Tambah/Edit (muncul saat ada isi; satu klik mengosongkan, memperbarui hasil, dan fokus tetap di kolom).
- **v59** — Form: kolom pencarian unit digabung ke kolom **Lokasi** (satu kolom): ketik lokasi, kode engine, atau kode irrigator → daftar unit terpasang muncul; pilih → lokasi & kolom kosong terisi otomatis.
- **v58** — Audit tampilan mobile/Android: target sentuh ≥36–44px (tombol header, filter, tab, aksi edit/hapus, form), input form 16px (tanpa zoom otomatis), bilah tab dengan petunjuk geser & tab aktif otomatis terlihat, tab Data Lengkap tampil sebagai kartu di HP (tombol edit/hapus selalu terlihat), teks kalender lebih terbaca, peringatan beda unit mengabaikan kolom yang sengaja dikosongkan oleh pilihan Yang Rusak.
- **v57** — Audit ke-2 (939 laporan & 124 unit terpasang: 0 selisih sheet↔web). Form kini memberi tahu bila data unit terpasang gagal dimuat (offline/Sheets bermasalah) + tombol coba lagi.
- **v56** — Perbaikan: tanggal unit terpasang berformat `8-Nov-2026` tidak terbaca sehingga lokasi yang tercatat 2× (mis. 110C) memakai catatan lama (SPC0107, bukan SPC0193). Kini nama bulan (EN/ID) didukung dan, bila tanggal sama, baris teratas dianggap terbaru.
- **v54** — Form Tambah/Edit: kolom **Cari Unit Terpasang** — cari berdasarkan lokasi, kode engine, atau kode irrigator (mis. `0195`, `SPC0195`, `ITI 0032`, `104I`); pilih hasil → Lokasi + kolom kosong (divisi, jenis/kode engine & irrigator) terisi dari data unit terpasang terbaru. Kolom Lokasi juga menyarankan unit bila yang diketik adalah kode.
- **v53** — Auto-sync di web dihapus (tidak ada lagi refresh berkala 5 menit / saat tab aktif / saat online). Data disinkronkan hanya saat halaman dimuat/reload dan saat tombol **Sync** ditekan. Sinkron ulang singkat setelah Tambah/Edit/Hapus tetap ada untuk verifikasi hasil tulis.
- **v52** — Jenis kerusakan sumur baru: **Gearbox Sumur** (form Tambah/Edit kategori Sumur, filter, tab Sumur).
- **v51** — Audit data & stabilitas: verifikasi nomor baris sebelum Edit/Hapus (identitas lengkap tanggal+lokasi+jenis+keterangan+timestamp asli; aman walau baris di sheet bergeser), pencocokan baris di write-proxy lebih ketat (pemecah seri keterangan/Timestamp — **deploy ulang Apps Script**), data.json kini menyertakan Timestamp & jenis kerusakan asli, pemeriksaan kualitas baru: jenis kerusakan vs unit terisi (engine/irrigator/sumur), jenis tanpa kode.
- **v50** — Form Tambah/Edit: pilihan **Yang Rusak** (Engine / Irrigator / Sumur) di bawah Lokasi; kolom unit otomatis dikosongkan & dinonaktifkan sesuai pilihan, daftar Jenis Kerusakan menyesuaikan (sumur: Pompa Sumur Bor, Gland Packing, Pipa Kolom, Baut Kolom, As Kolom). Tab baru **Sumur** dengan KPI, tren, jenis kerusakan, lokasi rawan, sparepart, PIC/divisi, tingkat & usia, dan daftar belum ditangani.
- v49: pada modal Detail Jenis Engine/Irigator, "+N lainnya" di kartu Lokasi / Jenis kerusakan / Unit / Sparepart kini tombol buka-tutup yang menampilkan **semua** item sisanya (bisa di-scroll, tiap baris tetap bisa diklik ke detail); daftar PIC ditampilkan lengkap.

### v72 — Sidebar desktop & navigasi bawah mobile

- Desktop memakai sidebar tetap di sisi kiri dengan 12 halaman yang dikelompokkan (Ringkasan, Operasional, Analisis, Aset, Pengadaan, Laporan); area dashboard bergeser agar tidak tertutup sidebar.
- Pada layar kecil, navigasi mengikuti pola Field-Support-PG2: bottom bar untuk Ikhtisar, Terbuka, Kinerja, dan Spareparts; tombol **Lainnya** membuka lembar pilihan semua halaman. Badge kategori tetap sinkron, bersama status halaman aktif, dukungan Escape/scrim, fokus keyboard, dan safe-area perangkat.

### v71 — Navigasi ringkas berbasis menu

- Mengganti deretan 12 tab dengan satu bilah navigasi berkelompok: Ikhtisar, Operasional, Analisis, Aset, Spareparts, dan Laporan. Menu dropdown menjaga semua halaman tetap mudah ditemukan tanpa memenuhi layar.
- Pada ponsel, bilah navigasi diringkas menjadi tombol Menu dengan nama halaman aktif; menu dapat dibuka/tutup, dan submenu disusun vertikal. Navigasi mendukung keyboard dan atribut aksesibilitas, menutup dengan Esc atau klik di luar.
- Badge jumlah laporan tetap tersedia; angka outstanding juga terlihat pada tombol menu ponsel. Navigasi sticky tetap mudah dijangkau saat menggulir.

### v70 — Briefing, Outstanding, Kinerja & Aset, Pareto

- Semua analisis memakai filter global dan tanggal inspeksi. Pada pilihan Semua, briefing membandingkan 7 hari hingga inspeksi terakhir dengan 7 hari sebelumnya. Periode lain dibandingkan dengan jumlah hari yang sama sebelumnya. Ini perbandingan kelompok laporan dengan **status terkini**, bukan rekonstruksi backlog historis. Mode presentasi dapat ditutup dengan Esc.
- **Outstanding**: umur dalam hari kalender lokal, termasuk hari ini sebagai 0. Target simulasi 3/7/14 hari (Berat/Sedang/Ringan), terlambat jika umur melampaui target. Klik rentang umur untuk menyaring daftar, ringkasan dan CSV. Klik lokasi untuk buka laporan bila akses tulis tersedia.
- **Kinerja & Aset**: skor indikatif dan definisi pengulangan dijelaskan di panel metode. Identitas = kelompok aset + tipe + kode, bukan lokasi. Jejak lokasi hanya observasi pada laporan. Pengulangan pada dua aset dalam laporan yang sama dihitung sekali pada KPI. Belum ada pengukuran SLA resmi, MTTR atau MTBF. Tidak ada perubahan skema maupun progres perbaikan.
- **Spareparts**: alias persis Accu/Aki dan Vanbelt/V-Belt. Satu permintaan per item per laporan. Pareto berdasarkan frekuensi; interval 7/30 hari berakhir pada inspeksi terakhir dalam filter. Estimasi sederhana dua interval bukan stok atau kuantitas. Ketiadaan laporan belum membuktikan tidak ada kebutuhan.
- `ops-metrics.js` berisi fungsi analisis murni, `operations.js` dan `operations.css` berisi UI tambahan. Jalankan `npm test` (Node 24, tanpa instalasi dependensi). CI menguji snapshot sebelum deploy, lalu hanya menyiapkan berkas publik dalam `_site`. Tambahkan aset baru ke langkah staging dan precache bila diperlukan.
- **Batas keamanan:** sumber spreadsheet dan URL write-proxy dikonfigurasi di browser. URL publik bukan autentikasi. Skrip `scripts/write-proxy.gs` tidak memeriksa identitas/role operator. Pengaturan akses deployment Apps Script harus diverifikasi pemilik. Untuk membatasi akses tulis gunakan otorisasi di sisi server; jangan simpan rahasia di `config.js`. Versi ini tidak mengubah akses produksi.
