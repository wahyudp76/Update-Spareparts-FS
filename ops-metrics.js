// Calculations are pure: one row is one report, not a physical quantity or downtime.
const Metrics = (() => {
  const percentFormat = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 2 });
  function formatShare(count, total) {
    if (!total) return '—';
    const ratio = count / total;
    if (count > 0 && ratio < 0.0001) return '<0,01%';
    if (count < total && ratio > 0.9999) return '>99,99%';
    return percentFormat.format(ratio);
  }
  const DAY = 86400000;
  const day = (iso) => Date.parse(iso + 'T00:00:00Z') / DAY;
  const date = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const targets = { Berat: 3, Sedang: 7, Ringan: 14 };
  const bands = ['0–3', '4–7', '8–14', '15–30', '>30'];
  const valid = (s) => s && s !== '-';
  function group(rows, key) {
    const map = new Map();
    for (const row of rows) {
      const k = key(row);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(row);
    }
    return map;
  }
  function prepare(data, today, level, pic) {
    const now = day(today);
    return data.map((d) => {
      const at = day(d.tanggalInspeksi),
        age = Math.max(0, now - at);
      const severity = level(d),
        open = d.status !== 'Selesai';
      return {
        d,
        at,
        age,
        severity,
        open,
        pic: pic(d),
        late: open && age > targets[severity],
        band: bands[[3, 7, 14, 30, Infinity].findIndex((limit) => age <= limit)],
      };
    });
  }
  function summarize(rows) {
    const pending = rows.filter((r) => r.open);
    return {
      total: rows.length,
      open: pending.length,
      done: rows.length - pending.length,
      heavy: pending.filter((r) => r.severity === 'Berat').length,
      late: pending.filter((r) => r.late).length,
      noPR: pending.filter((r) => !r.d.prNumber).length,
      average: pending.length ? pending.reduce((s, r) => s + r.age, 0) / pending.length : null,
    };
  }
  function assets(rows, windowDays) {
    const units = [],
      eligible = new Set(),
      repeated = new Set();
    for (const [kind, tf, cf] of [
      ['engine', 'engineType', 'engineCode'],
      ['irrigator', 'irrType', 'irrCode'],
    ]) {
      const known = rows.filter(({ d }) => valid(d[tf]) && valid(d[cf]));
      for (const history of group(known, (r) => JSON.stringify([r.d[tf], r.d[cf]])).values()) {
        history.sort((a, b) => a.at - b.at);
        const last = new Map(),
          counts = new Map();
        let repeat = 0,
          heavy = 0,
          open = 0;
        for (const r of history) {
          if (r.open) open++;
          if (r.severity === 'Berat') heavy++;
          const damage = r.d.damageType;
          if (!valid(damage)) continue;
          eligible.add(r);
          counts.set(damage, (counts.get(damage) || 0) + 1);
          if (last.has(damage) && r.at - last.get(damage) <= windowDays) {
            repeat++;
            repeated.add(r);
          }
          last.set(damage, r.at);
        }
        const d = history[0].d;
        const dominant = [...counts].sort((a, b) => b[1] - a[1])[0];
        const score = Math.max(
          0,
          100 -
            Math.min(25, history.length * 2) -
            Math.min(25, heavy * 5) -
            Math.min(30, repeat * 6) -
            Math.min(20, open * 10),
        );
        units.push({ kind, type: d[tf], code: d[cf], history, open, heavy, repeat, score, dominant });
      }
    }
    return {
      units: units.sort((a, b) => a.score - b.score || b.open - a.open || b.repeat - a.repeat),
      eligible: eligible.size,
      repeated: repeated.size,
    };
  }
  // Equal-length windows ending on the latest selected inspection, never extrapolate partial history.
  function parts(list, first, end, span) {
    const comparable = end - first + 1 >= span * 2;
    const ranked = list
      .map((item) => {
        let current = 0,
          previous = 0;
        for (const d of item.records) {
          const offset = end - day(d.tanggalInspeksi);
          if (offset < span) current++;
          else if (offset < span * 2) previous++;
        }
        return { item, current, previous, delta: current - previous };
      })
      .sort((a, b) => b.item.total - a.item.total);
    const total = ranked.reduce((n, r) => n + r.item.total, 0);
    let sum = 0,
      top = 0;
    for (const r of ranked) {
      if (sum < total * 0.8) top++;
      sum += r.item.total;
      r.cumulative = sum;
    }
    return { ranked, top, total, comparable };
  }
  function csvCell(value) {
    const text = String(value ?? '');
    return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
  }
  // Exact aliases only: do not merge different sizes, models or specifications.
  const aliases = new Map([
    ['accu', 'aki'],
    ['vanbelt', 'v belt'],
  ]);
  const names = new Map([
    ['aki', 'Aki'],
    ['v belt', 'V-Belt'],
  ]);
  function splitParts(value) {
    const result = new Map();
    for (const token of String(value || '').split(/[;\n]+/)) {
      const name = token
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^[-•*]\s*/, '')
        .replace(/[.,;]+$/, '');
      const raw = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      const key = aliases.get(raw) || raw;
      if (key && !result.has(key)) result.set(key, { key, name });
    }
    return [...result.values()];
  }
  return {
    formatShare,
    percentFormat,
    day,
    date,
    targets,
    bands,
    group,
    prepare,
    summarize,
    assets,
    parts,
    csvCell,
    splitParts,
    names,
  };
})();
if (typeof module !== 'undefined') module.exports = Metrics;
