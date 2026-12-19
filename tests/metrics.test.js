const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../ops-metrics');
const today = '2026-12-13';
const row = (age, attrs = {}) => ({
  tanggalInspeksi: M.date(M.day(today) - age),
  status: 'Belum Ditangani',
  tingkat: 'Berat',
  ...attrs,
});
const prepare = (data) =>
  M.prepare(
    data,
    today,
    (d) => d.tingkat,
    (d) => d.pic,
  );

test('calendar age ranges, simulated targets and completed exclusions', () => {
  const rows = prepare([
    row(3),
    row(4),
    row(7, { tingkat: 'Sedang' }),
    row(14, { tingkat: 'Ringan' }),
    row(15),
    row(30),
    row(31, { status: 'Selesai' }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.band),
    ['0–3', '4–7', '4–7', '8–14', '15–30', '15–30', '>30'],
  );
  assert.deepEqual(M.summarize(rows), { total: 7, open: 6, done: 1, heavy: 4, noPR: 6, late: 3, average: 73 / 6 });
  assert.equal(M.summarize([]).average, null);
});
test('same unit + damage within window, no double count across asset classes', () => {
  const unit = { engineType: 'A', engineCode: '001', irrType: 'B', irrCode: '001', damageType: 'X' };
  const rows = prepare([
    row(0, unit),
    row(7, unit),
    row(8, { ...unit, damageType: 'Y' }),
    row(1, { ...unit, engineType: 'C', irrCode: '-' }),
    row(1),
  ]);
  const a = M.assets(rows, 7);
  assert.equal(a.eligible, 4);
  assert.equal(a.repeated, 1);
  assert.equal(a.units.length, 3);
  assert.equal(M.assets(rows, 6).repeated, 0);
  assert.ok(a.units.every((u) => u.score >= 0 && u.score <= 100));
});
test('alias and per-report deduplication preserve specifications', () => {
  assert.deepEqual(
    M.splitParts('Accu; AKI;Vanbelt\nV-Belt;Aki 12V;Aki 24V;-').map((p) => p.key),
    ['aki', 'v belt', 'aki 12v', 'aki 24v'],
  );
});
test('Pareto counts crossing item and excludes older reports from interval delta', () => {
  const list = [
    { total: 4, records: [row(0), row(6), row(7), row(14)] },
    { total: 1, records: [row(13)] },
  ];
  const end = M.day(today),
    result = M.parts(list, end - 14, end, 7);
  assert.equal(result.top, 1);
  assert.equal(result.total, 5);
  assert.equal(result.ranked[0].delta, 1);
  assert.equal(M.parts(list, end - 12, end, 7).comparable, false);
});
test('CSV quotes text and escapes spreadsheet formulas', () => {
  assert.equal(M.csvCell(' =1+2'), `"' =1+2"`);
  assert.equal(M.csvCell('a"b'), '"a""b"');
});
test('snapshot reconciles by PIC and division, without depending on live totals', () => {
  const fixture = [
    row(1, { divisi: 'PG2', pic: 'Internal', status: 'Selesai', tingkat: 'Ringan', prNumber: null }),
    row(5, { divisi: 'PG2', pic: 'Sumur Bor', status: 'Belum Ditangani', tingkat: 'Berat', prNumber: '11095745' }),
    row(10, { divisi: 'FM4', pic: 'Maintenance', status: 'Belum Ditangani', tingkat: 'Sedang', prNumber: null }),
    row(18, { divisi: 'FM4', pic: 'Internal', status: 'Selesai', tingkat: 'Berat', prNumber: '11097122' }),
    row(32, { divisi: 'OP2', pic: 'Cogen', status: 'Belum Ditangani', tingkat: 'Berat', prNumber: null }),
    row(2, { divisi: 'OP2', pic: 'Engineering', status: 'Selesai', tingkat: 'Ringan', prNumber: null }),
  ];
  const rows = prepare(fixture);
  assert.ok(rows.every((r) => Number.isFinite(r.age)));
  for (const key of [(r) => r.pic, (r) => r.d.divisi]) {
    const groups = [...M.group(rows, key).values()].map(M.summarize);
    for (const field of ['total', 'done', 'open', 'late', 'heavy', 'noPR']) {
      assert.equal(
        groups.reduce((s, g) => s + g[field], 0),
        M.summarize(rows)[field],
      );
    }
  }
});
test('nonzero backlog cannot be rounded to zero or 100% completion', () => {
  assert.equal(M.formatShare(5, 1099), '0,45%');
  assert.equal(M.formatShare(1094, 1099), '99,55%');
  assert.equal(M.formatShare(1, 50000), '<0,01%');
  assert.equal(M.formatShare(49999, 50000), '>99,99%');
  assert.equal(M.formatShare(0, 0), '—');
  assert.equal(M.formatShare(3, 3), '100%');
});
