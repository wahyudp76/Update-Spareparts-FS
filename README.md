# PG2 Irrigation Damage & Spareparts Monitoring Dashboard

Dashboard web statis (GitHub Pages / PWA) untuk monitoring laporan kerusakan, unit terpasang, kinerja penanganan, dan kebutuhan spareparts irigasi PG2 (`PG2`, `FM4`, `OP2`) dengan backend **Supabase**.

## Arsitektur

- **Frontend:** HTML + Tailwind CSS statis (`assets/tailwind.css`), Chart.js, Font Awesome, Service Worker (`sw.js`), dan `data-adapter.js`.
- **Database (Supabase Postgres):**
  - `public.damage_reports` (soft delete `deleted_at`, optimistic locking `updated_at`, idempotensi `client_op_id`, audit trail `report_audit_log`).
  - `public.v_damage_reports` (read view aktif yang dikonsumsi dashboard dengan paginasi `limit=1000&offset=…`).
  - `public.installed_units` & `public.master_locations` (referensi unit terpasang dan wilayah blok).
  - `public.form_options` (opsi dropdown form).
  - `public.sync_runs` (riwayat sinkronisasi referensi).
- **Operasi tulis (RPC):** `create_damage_report`, `update_damage_report`, dan `delete_damage_report`. DML langsung pada tabel dicabut dari role publik (`anon`/`authenticated`).
- **Sinkronisasi referensi:** Edge Function `supabase/functions/sync-reference-data/index.ts` dijalankan dari:
  - Tombol **Sync** di header dashboard (dengan cooldown 30 detik).
  - GitHub Actions harian pukul `01:00 WIB` (`0 18 * * *` UTC) sekaligus menjaga proyek Supabase Free plan tetap aktif.

## Struktur File

```text
├── .github/workflows/deploy.yml   # Build/test/deploy GitHub Pages + cron sync_reference harian
├── assets/                        # Ikon PWA, favicon, logo, dan tailwind.css hasil build
├── config.js                      # Konfigurasi publik Supabase (URL, publishable key, sync URL)
├── data-adapter.js                # Klien PostgREST (paginasi >1.000 baris), RPC & sync referensi
├── index.html                     # Shell dashboard & modal Tambah/Edit/Hapus
├── app.js                         # Logika UI, filter, chart, validasi & CRUD via PG2Adapter
├── operations.js / operations.css # Ringkasan briefing, mode presentasi, navigasi responsif
├── ops-metrics.js                 # Modul metrik murni (browser + Node)
├── sw.js                          # Service worker network-first (bypass *.supabase.co)
├── manifest.webmanifest           # Metadata PWA
├── package.json                   # Script build:css & test
├── scripts/
│   ├── tailwind.config.js         # Konfigurasi Tailwind CSS statis
│   └── tailwind.input.css         # Entry point Tailwind CSS
├── supabase/
│   ├── migrations/
│   │   └── 20261219000001_initial_schema.sql
│   └── functions/
│       └── sync-reference-data/index.ts
└── tests/
    ├── adapter.test.js
    ├── metrics.test.js
    └── navigation.test.js
```

## Pengujian & Build CSS

```bash
npm test        # node --check + unit test Node (adapter, metrik, navigasi)
npm run build:css  # kompilasi ulang assets/tailwind.css dari Tailwind v3.4.17
```

## Keamanan

- `config.js` hanya menyimpan URL proyek dan **publishable key** (`sb_publishable_...`), dikirim melalui header `apikey` (tanpa `Authorization: Bearer` untuk non-JWT).
- Jangan pernah menyimpan `service_role` atau `sb_secret_*` key di repository maupun frontend.
- Semua perubahan data melalui RPC `SECURITY DEFINER` yang divalidasi di server dan dicatat di `public.report_audit_log`.
