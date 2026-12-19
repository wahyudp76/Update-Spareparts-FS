// ============================================================
// PG2 IRRIGATION DASHBOARD — KONFIGURASI SITUS
// ============================================================
// File ini berisi konfigurasi yang berlaku untuk SEMUA pengunjung
// dashboard (semua device / browser). Edit file ini lalu push ke
// GitHub untuk mengaktifkan fitur secara global.
//
// Cara mengaktifkan Edit/Hapus langsung dari web untuk semua user:
//   1. Deploy Apps Script Web App (lihat SETUP-EDIT.md)
//   2. Paste URL /exec ke bawah ini, simpan, commit, dan push.
//      Contoh: WRITE_URL: 'https://script.google.com/macros/s/AKfycb.../exec'
//
// Setelah diisi, fitur edit/hapus akan AKTIF OTOMATIS untuk SEMUA
// orang yang membuka dashboard di device manapun tanpa setup apapun.
// Biarkan kosong ('') untuk menonaktifkan (mode read-only).
// Backend aktif: 'supabase' (default) atau 'sheets' (fallback cepat ke alur lama).
// CATATAN: Jangan pernah menaruh service_role / secret key di file ini!
// Publishable key aman untuk browser karena akses dilindungi RLS & RPC.
// ============================================================
window.PG2_CONFIG = {
    DATA_BACKEND: 'supabase',
    SUPABASE_URL: 'https://vvbxvpbczxygcdqqpjgr.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_r74XT1VNOUhBYggwLqOhxQ_aXdABlMq',
    SYNC_FUNCTION_URL: 'https://vvbxvpbczxygcdqqpjgr.supabase.co/functions/v1/sync-reference-data',

    // Fallback Google Sheets / Apps Script (aktif bila DATA_BACKEND diubah ke 'sheets').
    WRITE_URL: 'https://script.google.com/macros/s/AKfycbwPvNK2MA5VzE3fiw-1mJpDPl8eVn0cGvpOQNER7sw1t98Co5xdwonTGHL244HI3Ut8yA/exec',

    // Spreadsheet "Unit Terpasang" (Draft Dashboard): dipakai untuk mengisi otomatis
    // Divisi / Jenis & Kode Engine / Jenis & Kode Irrigator saat Lokasi diketik di form
    // Tambah/Edit Laporan. Spreadsheet harus bisa dibaca "Siapa saja yang memiliki link".
    UNITS_SHEET_ID: '1WbGTDqC0Anh6O54twsJfiBiWcTri7FHyQjXIFrOoLz4',
    UNITS_SHEET_GID: '1884963951',

    // Sheet "Master lokasi" (spreadsheet yang sama): lokasi → wilayah (Plantation code).
    // Dipakai untuk menentukan Divisi bila lokasi belum ada di Unit Terpasang.
    MASTER_LOKASI_GID: '1045019295'
};
