const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const A = require('../data-adapter');

const ROOT = join(__dirname, '..');
const BASE_CFG = {
  SUPABASE_URL: 'https://vvbxvpbczxygcdqqpjgr.supabase.co/',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKey123',
  SYNC_FUNCTION_URL: 'https://vvbxvpbczxygcdqqpjgr.supabase.co/functions/v1/sync-reference-data',
};

function mockJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return JSON.stringify(body); },
    async json() { return body; },
  };
}

test('buildHeaders sends apikey only for publishable keys and adds Bearer for JWTs', () => {
  const pub = A.buildHeaders('sb_publishable_abc123', { Accept: 'application/json' });
  assert.equal(pub.apikey, 'sb_publishable_abc123');
  assert.equal(pub.Authorization, undefined);
  assert.equal(pub.Accept, 'application/json');

  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.sigValue123';
  const legacy = A.buildHeaders(jwt);
  assert.equal(legacy.apikey, jwt);
  assert.equal(legacy.Authorization, `Bearer ${jwt}`);
});

test('isSupabaseEnabled requires Supabase URL and API key', () => {
  assert.equal(A.isSupabaseEnabled(BASE_CFG), true);
  assert.equal(A.isSupabaseEnabled({ ...BASE_CFG, SUPABASE_PUBLISHABLE_KEY: '' }), false);
  assert.equal(A.isSupabaseEnabled({ ...BASE_CFG, SUPABASE_URL: '' }), false);
  assert.equal(A.isSupabaseEnabled({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'legacy-key' }), true);
  assert.equal(A.getSupabaseUrl(BASE_CFG), 'https://vvbxvpbczxygcdqqpjgr.supabase.co');
});

test('mapReportRow transforms v_damage_reports row into dashboard shape', () => {
  const mapped = A.mapReportRow({
    id: '11111111-2222-3333-4444-555555555555',
    legacy_sheet_row: 1100,
    reported_at: '2026-12-02T08:55:04+07:00',
    tanggal_inspeksi: '2026-12-02',
    resolved_at: null,
    lokasi: 'Bengkel PG2',
    divisi: 'PG2',
    engine_type: 'SPC',
    engine_code: '0154 ',
    irr_type: null,
    irr_code: null,
    damage_type: 'Blok Mesin',
    keterangan: 'Ganti vanbelt',
    sparepart: 'Vanbelt radiator',
    pr_number: '11095745',
    tingkat: 'Sedang',
    repair_status: 'Sudah',
    pic: 'Internal',
    source: 'sheet_migration',
    updated_at: '2026-12-19T14:00:00.123Z',
  });
  assert.equal(mapped.id, '11111111-2222-3333-4444-555555555555');
  assert.equal(mapped.__row, 1100);
  assert.equal(mapped.engineCode, '0154');
  assert.equal(mapped.irrType, '-');
  assert.equal(mapped.irrCode, '-');
  assert.equal(mapped.prNumber, '11095745');
  assert.equal(mapped.updatedAt, '2026-12-19T14:00:00.123Z');
  assert.equal(mapped.source, 'sheet_migration');
});

test('fetchPaginated loops beyond 1000 rows deterministically', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const offset = Number(new URL(url).searchParams.get('offset'));
    const limit = Number(new URL(url).searchParams.get('limit'));
    assert.equal(limit, 1000);
    if (offset === 0) {
      return mockJsonResponse(Array.from({ length: 1000 }, (_, i) => ({
        id: `id-${i}`,
        lokasi_key: `L${i}`,
        plantation_code: 'AW08',
      })));
    }
    if (offset === 1000) {
      return mockJsonResponse(Array.from({ length: 141 }, (_, i) => ({
        id: `id-${1000 + i}`,
        lokasi_key: `L${1000 + i}`,
        plantation_code: 'AW15',
      })));
    }
    throw new Error(`Unexpected offset ${offset}`);
  };

  const map = await A.fetchMasterLocations(BASE_CFG, { fetch: fakeFetch });
  assert.equal(calls.length, 2);
  assert.equal(Object.keys(map).length, 1141);
  assert.equal(map.L0, 'AW08');
  assert.equal(map.L1140, 'AW15');
  assert.equal(calls[0].headers.apikey, BASE_CFG.SUPABASE_PUBLISHABLE_KEY);
  assert.equal(calls[0].headers.Authorization, undefined);
});

test('fetchInstalledUnits and fetchFormOptions return expected structures', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('/rest/v1/installed_units')) {
      return mockJsonResponse([{
        lokasi_key: '101A',
        lokasi: '101A',
        bengkel: 'PG2',
        engine_type: 'SPC',
        engine_code: '0107',
        irr_type: 'ITI',
        irr_code: '0011',
        wil: 'AW08',
        power: 185,
        sumber_air: 'Sumur',
        kode_air: 'SB01',
        keterangan: '',
        tanggal: '2026-12-03',
        legacy_no: 1,
        synced_at: '2026-12-19T14:08:16Z',
      }]);
    }
    if (url.includes('/rest/v1/form_options')) {
      return mockJsonResponse([
        { category: 'divisi', value: 'PG2', sort_order: 1, updated_at: '2026-12-19T10:00:00Z' },
        { category: 'divisi', value: 'FM4', sort_order: 2, updated_at: '2026-12-19T11:00:00Z' },
        { category: 'pic', value: 'Internal', sort_order: 1, updated_at: '2026-12-19T10:00:00Z' },
      ]);
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const units = await A.fetchInstalledUnits(BASE_CFG, { fetch: fakeFetch });
  assert.equal(units['101A'].divisi, 'PG2');
  assert.equal(units['101A'].power, '185');
  assert.equal(units['101A'].tanggal, '2026-12-03');

  const opts = await A.fetchFormOptions(BASE_CFG, { fetch: fakeFetch });
  assert.deepEqual(opts.options.divisi, ['PG2', 'FM4']);
  assert.deepEqual(opts.options.pic, ['Internal']);
  assert.equal(opts.fetchedAt, '2026-12-19T11:00:00Z');
});

test('create/update/delete RPCs send expected payloads and pass through conflict/duplicate responses', async () => {
  const seen = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, body, headers: init.headers });
    if (url.endsWith('/rpc/create_damage_report')) {
      return mockJsonResponse({ ok: false, code: 'duplicate', message: 'duplikat', existing: { id: 'e1' } });
    }
    if (url.endsWith('/rpc/update_damage_report')) {
      return mockJsonResponse({ ok: false, code: 'conflict', message: 'bentrok', current: { id: 'u1', updated_at: '2026-12-19T15:00:00Z' } });
    }
    if (url.endsWith('/rpc/delete_damage_report')) {
      return mockJsonResponse({ ok: true, id: 'u1' });
    }
    throw new Error(`Unexpected RPC ${url}`);
  };

  const c = await A.createReport(BASE_CFG, { lokasi: '101A' }, { fetch: fakeFetch });
  assert.equal(c.code, 'duplicate');
  assert.ok(seen[0].body.p_payload.opId.startsWith('op-'));

  const u = await A.updateReport(BASE_CFG, 'u1', '2026-12-19T14:00:00Z', { repairStatus: 'Sudah' }, { fetch: fakeFetch });
  assert.equal(u.code, 'conflict');
  assert.equal(seen[1].body.p_id, 'u1');
  assert.equal(seen[1].body.p_expected_updated_at, '2026-12-19T14:00:00Z');

  const d = await A.deleteReport(BASE_CFG, 'u1', '2026-12-19T15:00:00Z', { fetch: fakeFetch });
  assert.equal(d.ok, true);
  assert.equal(seen[2].body.p_id, 'u1');
  assert.equal(seen[2].body.p_expected_updated_at, '2026-12-19T15:00:00Z');
});

test('createReport flags network failures as uncertain and syncReferenceData handles cooldown', async () => {
  await assert.rejects(
    () => A.createReport(BASE_CFG, { lokasi: '101A' }, {
      fetch: async () => { throw new TypeError('Failed to fetch'); },
    }),
    (err) => err.uncertain === true && err.transient === true,
  );

  const cd = await A.syncReferenceData(BASE_CFG, {
    fetch: async () => mockJsonResponse({ ok: true, skipped: true, reason: 'cooldown', cooldown_remaining_s: 12 }),
  });
  assert.equal(cd.ok, true);
  assert.equal(cd.skipped, true);
  assert.equal(cd.reason, 'cooldown');
  assert.equal(cd.cooldown_remaining_s, 12);
});

test('frontend wiring uses Supabase only and legacy Google Sheets/Apps Script artifacts are removed', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const app = readFileSync(join(ROOT, 'app.js'), 'utf8');
  const ops = readFileSync(join(ROOT, 'operations.js'), 'utf8');
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const deploy = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');

  assert.match(html, /data-adapter\.js\?v=74/);
  assert.match(sw, /\.\/data-adapter\.js\?v=74/);
  assert.match(sw, /\.supabase\.co/);
  assert.doesNotMatch(sw, /script\.google\.com|docs\.google\.com/);
  assert.doesNotMatch(html, /writeSetupBanner|setupModal|settingsBtn|editSheetRow|delSheetRow/);
  assert.doesNotMatch(app, /getWriteUrl|callWriteProxy|fetchLiveCSV|fetchGithubCache|reconcilePendingWrites|script\.google\.com|docs\.google\.com/);
  assert.doesNotMatch(ops, /getWriteUrl/);
  assert.equal(manifest.theme_color, '#0EA5E9');
  assert.match(app, /\$\{escapeHtml\(c\.label\)\}/);
  assert.match(deploy, /data-adapter\.js/);
  assert.doesNotMatch(deploy, /data\*\.json|form-options\.json/);
  assert.match(deploy, /cron: '0 18 \* \* \*'/);
  assert.match(deploy, /sync-reference-data/);

  for (const legacy of [
    'SETUP-EDIT.md',
    'data.json',
    'data.meta.json',
    'data.quality.json',
    'form-options.json',
    'scripts/fetch-data.js',
    'scripts/fetch-form-options.js',
    'scripts/migrate-to-supabase.js',
    'scripts/sheet-validator.gs',
    'scripts/write-proxy.gs',
  ]) {
    assert.equal(existsSync(join(ROOT, legacy)), false, `${legacy} should be removed`);
  }
});
