#!/usr/bin/env node
/**
 * Idempotent one-shot backfill & reconciliation script: data.json -> Supabase.
 *
 * Usage:
 *   SUPABASE_URL=https://<ref>.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=<service-role-or-secret-key> \
 *   node scripts/migrate-to-supabase.js [--dry-run] [--reports-only] [--refs-only]
 *
 * Never hardcode credentials in this file or commit .env files.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'data.json');
const BATCH_SIZE = 200;

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const REPORTS_ONLY = args.has('--reports-only');
const REFS_ONLY = args.has('--refs-only');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function nullIfDash(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return !s || s === '-' ? null : s;
}

function isJwt(k) {
  return k.split('.').length === 3;
}

function buildHeaders(key, extra = {}) {
  const h = {
    'Content-Type': 'application/json',
    apikey: key,
    ...extra,
  };
  if (isJwt(key)) h.Authorization = `Bearer ${key}`;
  return h;
}

function mapReport(r) {
  return {
    legacy_sheet_row: Number(r.__row),
    reported_at: r.timestamp || `${r.tanggalInspeksi}T00:00:00+07:00`,
    tanggal_inspeksi: r.tanggalInspeksi,
    lokasi: String(r.lokasi || '').trim(),
    divisi: String(r.divisi || '').trim().toUpperCase(),
    engine_type: nullIfDash(r.engineType),
    engine_code: nullIfDash(r.engineCode),
    irr_type: nullIfDash(r.irrType),
    irr_code: nullIfDash(r.irrCode),
    damage_type: String(r.damageType || '').trim(),
    keterangan: String(r.keterangan || '').trim(),
    sparepart: nullIfDash(r.sparepart),
    pr_number: nullIfDash(r.prNumber),
    tingkat: String(r.tingkat || '').trim(),
    repair_status: String(r.repairStatus || 'Belum').trim(),
    pic: nullIfDash(r.pic),
    resolved_at: null,
    source: 'sheet_migration',
  };
}

function summarize(rows, fieldMap) {
  const count = (fn) => {
    const m = {};
    for (const r of rows) {
      const k = fn(r) || '(kosong)';
      m[k] = (m[k] || 0) + 1;
    }
    return Object.fromEntries(Object.entries(m).sort());
  };
  const dates = rows.map(fieldMap.date).filter(Boolean).sort();
  return {
    total: rows.length,
    divisi: count(fieldMap.divisi),
    repairStatus: count(fieldMap.repairStatus),
    tingkat: count(fieldMap.tingkat),
    pic: count(fieldMap.pic),
    prFilled: rows.filter((r) => !!nullIfDash(fieldMap.prNumber(r))).length,
    sparepartFilled: rows.filter((r) => !!nullIfDash(fieldMap.sparepart(r))).length,
    minDate: dates[0] || null,
    maxDate: dates[dates.length - 1] || null,
  };
}

async function fetchAllReports() {
  const all = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const url = `${SUPABASE_URL}/rest/v1/v_damage_reports?select=legacy_sheet_row,tanggal_inspeksi,divisi,repair_status,tingkat,pic,pr_number,sparepart&order=legacy_sheet_row.asc.nullslast,id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, { headers: buildHeaders(SERVICE_KEY) });
    if (!res.ok) throw new Error(`Gagal membaca v_damage_reports: HTTP ${res.status} ${await res.text()}`);
    const page = await res.json();
    all.push(...page);
    if (page.length < pageSize) break;
  }
  return all;
}

async function main() {
  const localRaw = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const mapped = localRaw.map(mapReport);

  const localSummary = summarize(localRaw, {
    date: (r) => r.tanggalInspeksi,
    divisi: (r) => r.divisi,
    repairStatus: (r) => r.repairStatus,
    tingkat: (r) => r.tingkat,
    pic: (r) => nullIfDash(r.pic),
    prNumber: (r) => r.prNumber,
    sparepart: (r) => r.sparepart,
  });

  if (DRY_RUN) {
    console.log('[DRY RUN] Mapped rows:', mapped.length);
    console.log('[DRY RUN] Sample:', JSON.stringify(mapped[0], null, 2));
    console.log('[DRY RUN] Baseline summary:', JSON.stringify(localSummary, null, 2));
    return;
  }

  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error('Set env SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY terlebih dahulu.');
  }

  if (!REFS_ONLY) {
    console.log(`Uploading ${mapped.length} damage_reports in batches of ${BATCH_SIZE}...`);
    for (let i = 0; i < mapped.length; i += BATCH_SIZE) {
      const batch = mapped.slice(i, i + BATCH_SIZE);
      const url = `${SUPABASE_URL}/rest/v1/damage_reports?on_conflict=legacy_sheet_row`;
      const res = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(SERVICE_KEY, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        throw new Error(`Batch ${i}-${i + batch.length} gagal: HTTP ${res.status} ${await res.text()}`);
      }
      console.log(`  batch ${i + 1}..${i + batch.length} OK`);
    }
  }

  if (!REPORTS_ONLY) {
    console.log('Triggering sync-reference-data Edge Function...');
    const res = await fetch(`${SUPABASE_URL}/functions/v1/sync-reference-data`, {
      method: 'POST',
      headers: buildHeaders(SERVICE_KEY),
      body: JSON.stringify({ source: 'all', trigger: 'migration', force: true }),
    });
    const out = await res.json();
    console.log('sync-reference-data result:', JSON.stringify(out, null, 2));
    if (!res.ok || !out.ok) {
      throw new Error(`sync-reference-data gagal: HTTP ${res.status}`);
    }
  }

  if (!REFS_ONLY) {
    const remoteRows = await fetchAllReports();
    const remoteSummary = summarize(remoteRows, {
      date: (r) => r.tanggal_inspeksi,
      divisi: (r) => r.divisi,
      repairStatus: (r) => r.repair_status,
      tingkat: (r) => r.tingkat,
      pic: (r) => nullIfDash(r.pic),
      prNumber: (r) => r.pr_number,
      sparepart: (r) => r.sparepart,
    });
    const match = JSON.stringify(localSummary) === JSON.stringify(remoteSummary);
    console.log('Local baseline:', JSON.stringify(localSummary));
    console.log('Remote Supabase:', JSON.stringify(remoteSummary));
    console.log('Reconciliation:', match ? 'DIFF = 0 (MATCH)' : 'MISMATCH!');
    if (!match) process.exit(1);
  }
}

main().catch((err) => {
  console.error('[migrate-to-supabase]', err.message || err);
  process.exit(1);
});
