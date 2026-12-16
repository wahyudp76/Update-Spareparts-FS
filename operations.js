// Views share a single snapshot of the active global filter. No writes or background sync.
const Operations = (() => {
  const $ = (id) => document.getElementById(id);
  const h = escapeHtml;
  const num = (n) => n.toLocaleString('id-ID', { maximumFractionDigits: 1 });
  const sign = (n) => (n > 0 ? '+' + n : String(n));
  const dateLabel = (day) => fmtDateShort(Metrics.date(day) + 'T00:00:00');
  const blank = '<p class="op-empty">Tidak ada laporan yang sesuai.</p>';
  const controls = (label, options, current, action) =>
    `<label>${label} <select onchange="${action}">${options.map(([key, text]) => `<option value="${h(key)}" ${String(key) === String(current) ? 'selected' : ''}>${h(text)}</option>`).join('')}</select></label>`;
  const tile = (label, value, sub = '', tone = '') =>
    `<div class="op-tile ${tone}"><small>${label}</small><strong>${value}</strong>${sub}</div>`;
  const table = (headers, body) =>
    body
      ? `<div class="op-scroll"><table><thead><tr>${headers.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
      : blank;
  const section = (title, body) => `<section class="card op-box"><h3>${title}</h3>${body}</section>`;
  let rows = [],
    queue = [],
    units = [],
    repeatDays = 30,
    kind = '',
    span = 7,
    mode = '',
    band = '',
    partKeys = [];
  let compare = '',
    today = '';
  function reset(data, from, to, match) {
    today = localIsoDate(new Date());
    rows = Metrics.prepare(data, today, effectiveTingkat, picOf);
    const count = rows.filter((r) => r.open).length;
    document.querySelectorAll('[data-nav-badge="open"]').forEach(badge => {
      badge.textContent = count;
    });
    mode = '';
    band = '';
    compare = '';
    // Compare equal calendar intervals with the same non-date filters.
    let end = Metrics.day(localIsoDate(to));
    let length = end - Metrics.day(localIsoDate(from)) + 1;
    if (state.period === 'all' && !state.selectedDate) {
      if (!rows.length) return;
      end = rows.reduce((m, r) => Math.max(m, r.at), -Infinity);
      length = 7;
    }
    const start = end - length + 1,
      prev = start - length;
    const current = rows.filter((r) => r.at >= start && r.at <= end);
    const previous = rawData.filter((d) => {
      const n = Metrics.day(d.tanggalInspeksi);
      return n >= prev && n < start && match(d);
    });
    const before = previous.filter(isOpen).length,
      open = current.filter((r) => r.open).length;
    compare =
      `${dateLabel(start)} – ${dateLabel(end)} · ${current.length} laporan, ${open} masih terbuka. ` +
      (previous.length
        ? `Dibanding ${dateLabel(prev)} – ${dateLabel(start - 1)}: <b>${sign(current.length - previous.length)} laporan · ${sign(open - before)} terbuka</b> (status saat ini).`
        : 'Belum ada laporan pembanding pada periode sebelumnya.');
  }
  function overview() {
    const s = Metrics.summarize(rows);
    const focus = rows
      .filter((r) => r.open)
      .sort(priority)
      .slice(0, 3);
    $('opSummary').innerHTML =
      `<section class="op-hero"><div class="op-line"><div><small>BRIEFING OPERASIONAL · ${fmtDateShort(today + 'T00:00:00')}</small>
            <h2>${!s.total ? 'Tidak ada laporan pada filter ini' : !s.open ? 'Seluruh laporan pada filter ini selesai' : `${s.heavy} berat terbuka · ${s.late} melewati target simulasi`}</h2></div>
            <div class="op-line"><button onclick="Operations.present()">Mode presentasi</button><button class="primary" onclick="Operations.showOpen()">Tindak lanjut (${s.open}) →</button></div></div>
            ${focus.length ? `<div class="op-focus">${focus.map(({ d, age, pic }) => `<button onclick="Operations.focus(${rows.findIndex((r) => r.d === d)})"><b>${h(d.lokasi)} · ${h(d.damageType)}</b><span>${h(pic)} · ${age} hari</span></button>`).join('')}</div>` : ''}
            <p>${compare}</p></section>`;
  }
  function present() {
    const active = document.body.classList.toggle('op-present');
    $('exitPresentation').hidden = !active;
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event('resize'));
  }
  function priority(a, b) {
    return Number(b.severity === 'Berat') - Number(a.severity === 'Berat') || b.age - a.age;
  }
  function showOpen() {
    mode = '';
    band = '';
    __dirtyTabs.add('outstanding');
    switchTab('outstanding');
  }
  function breakdown(input, key) {
    const groups = [...Metrics.group(input, key)].sort((a, b) => b[1].length - a[1].length);
    return table(
      ['Kelompok', 'Terbuka', 'Lewat target', 'Tertua'],
      groups
        .map(
          ([name, list]) =>
            `<tr><td>${h(name)}</td><td>${list.length}</td><td>${list.filter((r) => r.late).length}</td><td>${list.reduce((m, r) => Math.max(m, r.age), 0)} hari</td></tr>`,
        )
        .join(''),
    );
  }
  function outstanding() {
    const pending = rows.filter((r) => r.open);
    const base = pending.filter(
      (r) => !mode || (mode === 'pr' ? !r.d.prNumber : mode === 'late' ? r.late : r.severity === 'Berat'),
    );
    queue = base.filter((r) => !band || r.band === band).sort((a, b) => b.age - a.age);
    const s = Metrics.summarize(queue);
    const bars = Metrics.bands
      .map((b) => {
        const n = base.filter((r) => r.band === b).length;
        return `<button class="op-band ${band === b ? 'chosen' : ''}" onclick="Operations.filter('band','${b}')"><span>${b} hari</span><i><em style="width:${base.length ? (n / base.length) * 100 : 0}%"></em></i><b>${n}</b></button>`;
      })
      .join('');
    $('tab-outstanding').innerHTML = `<div class="ops"><div class="op-line"><h2>Outstanding & umur pekerjaan</h2>
            <div class="op-line">${controls(
              'Fokus',
              [
                ['', 'Semua terbuka'],
                ['late', 'Lewat target'],
                ['pr', 'Tanpa PR'],
                ['heavy', 'Berat'],
              ],
              mode,
              "Operations.filter('mode',this.value)",
            )}
            <button class="primary" onclick="Operations.download()" ${queue.length ? '' : 'disabled'}>Unduh CSV</button></div></div>
            <p>Umur sejak inspeksi hingga ${fmtDateShort(today + 'T00:00:00')}. Simulasi target: Berat 3 hari · Sedang 7 · Ringan 14. Bukan SLA resmi.</p>
            <div class="op-grid">${tile('Terbuka', s.open, `dari ${pending.length} laporan terbuka`)}${tile('Berat', s.heavy, 'perlu perhatian', 'danger')}${tile('Lewat target', s.late, 'simulasi', 'warn')}${tile('Tanpa PR', s.noPR, 'belum tercatat')}${tile('Rata-rata umur', s.average === null ? '—' : num(s.average), 'hari')}</div>
            <div class="op-columns">${section('Umur · pilih rentang', bars + `<button onclick="Operations.filter('band','')">Semua umur</button>`)}${section(
              'Per PIC',
              breakdown(queue, (r) => r.pic),
            )}${section(
              'Per divisi',
              breakdown(queue, (r) => r.d.divisi),
            )}</div>
            ${section(`Tindak lanjut · terlama dahulu ${band ? ' / ' + band + ' hari' : ''}`, table(['Umur', 'Inspeksi', 'Lokasi', 'Kerusakan', 'Tingkat', 'PIC', 'Sparepart', 'PR', 'Target'], queue.map(({ d, age, severity, pic, late }, i) => `<tr><td><b>${age} hari</b></td><td>${h(d.tanggalInspeksi)}</td><td><button onclick="Operations.detail(${i})">${h(d.lokasi)}</button></td><td>${h(d.damageType)}<small>${h(d.keterangan)}</small></td><td>${tingkatBadge(severity)}</td><td>${h(pic)}</td><td>${h(d.sparepart)}</td><td>${h(d.prNumber || '—')}</td><td>${late ? `<b class="danger">Lewat ${age - Metrics.targets[severity]} hari</b>` : 'Dalam target'}</td></tr>`).join('')))}</div>`;
  }
  function report(d) {
    if (getWriteUrl()) openEditModalRaw(rawIndexOf(d));
    else openDamageDetail(d.damageType);
  }
  function download() {
    const fields = [
      'Inspeksi',
      'Divisi',
      'Lokasi',
      'Jenis',
      'Keterangan',
      'Tingkat',
      'PIC',
      'PR',
      'Sparepart',
      'Umur (hari)',
      'Target simulasi (hari)',
      'Lewat target',
    ];
    const data = queue.map(({ d, severity, pic, age, late }) => [
      d.tanggalInspeksi,
      d.divisi,
      d.lokasi,
      d.damageType,
      d.keterangan,
      severity,
      pic,
      d.prNumber,
      d.sparepart,
      age,
      Metrics.targets[severity],
      late ? 'Ya' : 'Tidak',
    ]);
    const csv = [fields, ...data].map((row) => row.map(Metrics.csvCell).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `Outstanding-${today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function performanceView() {
    const s = Metrics.summarize(rows),
      a = Metrics.assets(rows, repeatDays);
    units = a.units.filter((u) => !kind || u.kind === kind);
    const groups = [...Metrics.group(rows, (r) => r.pic)].sort((a, b) => b[1].length - a[1].length);
    const picTable = table(
      ['PIC', 'Laporan', 'Selesai', 'Penyelesaian', 'Terbuka', 'Umur rata-rata', 'Lewat target simulasi'],
      groups
        .map(([name, list]) => {
          const p = Metrics.summarize(list);
          return `<tr><td>${h(name)}</td><td>${p.total}</td><td>${p.done}</td><td>${formatShare(p.done, p.total)}</td><td>${p.open}</td><td>${p.average === null ? '—' : num(p.average) + ' hari'}</td><td>${p.late}</td></tr>`;
        })
        .join(''),
    );
    $('tab-performance').innerHTML =
      `<div class="ops"><div class="op-line"><h2>Kinerja maintenance & risiko aset</h2>${controls(
        'Jarak pengulangan',
        [7, 14, 30].map((n) => [n, n + ' hari']),
        repeatDays,
        "Operations.filter('days',this.value)",
      )}</div>
            <p>Persentase berdasarkan laporan pada filter aktif, bukan waktu operasi.</p>
            <div class="op-grid">${tile('Penyelesaian', formatShare(s.done, s.total), `${s.done} selesai`)}${tile('Terbuka', formatShare(s.open, s.total), `${s.open} laporan`)}${tile('Umur rata-rata', s.average === null ? '—' : num(s.average) + ' hari', 'laporan terbuka')}${tile('Lewat target', formatShare(s.late, s.open), `${s.late} terbuka · simulasi`, 'warn')}${tile('Berulang', formatShare(a.repeated, a.eligible), `${a.repeated} dari ${a.eligible} dengan identitas unit`)}</div>
            ${section('Penyelesaian per PIC', picTable + '<p>Target simulasi: Berat 3 hari, Sedang 7, Ringan 14. Kepatuhan SLA dan MTTR memerlukan waktu selesai, MTBF memerlukan jam operasi dan riwayat kegagalan.</p>')}
            ${section(
              'Prioritas inspeksi aset',
              `<div class="op-line"><p>${units.length} unit · skor terendah dahulu. Pilih unit untuk riwayat lokasi dan laporan.</p>${controls(
                'Aset',
                [
                  ['', 'Semua'],
                  ['engine', 'Mesin'],
                  ['irrigator', 'Irigator'],
                ],
                kind,
                "Operations.filter('kind',this.value)",
              )}</div>
                <details><summary>Metode skor dan pengulangan</summary><p>Skor indikatif 100 dikurangi 2 per laporan (maks. 25), 5 per berat (25), 6 per pengulangan (30), 10 per terbuka (20). Pengulangan = jenis kerusakan sama pada tipe dan kode unit yang sama dalam ≤ ${repeatDays} hari dari laporan sebelumnya. Satu laporan dapat terkait dua unit, tetapi hanya dihitung sekali pada KPI berulang. Keterkaitan bukan bukti unit penyebab kerusakan.</p></details>
                ${table(['Unit', 'Skor / 100', 'Laporan', 'Berat', 'Terbuka', 'Berulang', 'Dominan', 'Saran'], units.map((u, i) => `<tr><td><button onclick="Operations.unit(${i})">${u.kind === 'engine' ? 'Mesin' : 'Irigator'} · ${h(u.type)} ${h(u.code)}</button></td><td><b class="${u.score < 60 ? 'danger' : u.score < 80 ? 'warn' : ''}">${u.score}</b></td><td>${u.history.length}</td><td>${u.heavy}</td><td>${u.open}</td><td>${u.repeat}</td><td>${u.dominant ? h(u.dominant[0]) + ' × ' + u.dominant[1] : '—'}</td><td>${u.open ? 'Tinjau laporan terbuka' : u.repeat ? 'Periksa penyebab berulang' : u.score < 80 ? 'Jadwalkan inspeksi' : 'Pantau rutin'}</td></tr>`).join(''))}`,
            )}</div>`;
  }
  function unit(i) {
    const u = units[i];
    openDamageDetail._scope = 'filter';
    openUnitDetail(u.kind, u.type, u.code);
  }
  function partsView(list) {
    const el = $('partTrends');
    if (!list.length) {
      el.innerHTML = blank;
      return;
    }
    const first = rows.reduce((n, r) => Math.min(n, r.at), Infinity),
      end = rows.reduce((n, r) => Math.max(n, r.at), -Infinity);
    const { ranked, total, top, comparable } = Metrics.parts(list, first, end, span);
    partKeys = ranked.map((r) => r.item.key);
    const rising = ranked.slice().sort((a, b) => b.delta - a.delta)[0];
    const periods = [];
    for (let i = Math.min(5, Math.floor((end - first) / span)); i >= 0; i--) {
      const stop = end - i * span,
        start = Math.max(first, stop - span + 1);
      let count = 0;
      for (const item of list)
        for (const d of item.records) {
          const at = Metrics.day(d.tanggalInspeksi);
          if (at >= start && at <= stop) count++;
        }
      periods.push({ start, stop, count });
    }
    const max = Math.max(1, ...periods.map((p) => p.count));
    el.innerHTML = `<div class="ops">${section(
      'Tren kebutuhan & Pareto',
      `<div class="op-line"><p><b>${top} dari ${list.length} jenis</b> mencakup ≥80% dari ${total} permintaan. Satuan: laporan per item, bukan jumlah barang.</p>${controls(
        'Interval',
        [
          [7, '7 hari'],
          [30, '30 hari'],
        ],
        span,
        "Operations.filter('span',this.value)",
      )}</div>
            <div class="op-columns"><div>${periods.map((p) => `<div class="op-band trend"><span>${dateLabel(p.start)} – ${dateLabel(p.stop)}</span><i><em style="width:${(100 * p.count) / max}%"></em></i><b>${p.count}</b></div>`).join('')}</div>
            <div><h3>${comparable ? 'Kenaikan terbesar' : 'Riwayat terbatas'}</h3><p>${!comparable ? `Perlu rentang minimal ${2 * span} hari untuk membandingkan dua interval.` : rising.delta > 0 ? `${h(rising.item.name)} · <b>+${rising.delta}</b> (${rising.previous} → ${rising.current})` : 'Tidak ada kenaikan.'}</p><p>Interval berakhir pada inspeksi terakhir dalam filter, bukan hari ini. Interval awal bisa parsial. Estimasi berikutnya = rata-rata dua interval terakhir, bukan rekomendasi stok.</p></div></div>
            <details><summary>Lihat peringkat, frekuensi dan estimasi · ${ranked.length} jenis</summary>${table(['Sparepart', 'Total', 'Kumulatif', 'Kelas', 'Sebelumnya', 'Terakhir', 'Selisih', 'Estimasi', 'Tanpa PR terbuka'], ranked.map(({ item, current, previous, delta, cumulative }, i) => `<tr><td><button onclick="Operations.part(${i})">${h(item.name)}</button></td><td>${item.total}</td><td>${formatShare(cumulative, total)}</td><td>${i < top ? 'Utama' : 'Lainnya'}</td><td>${comparable ? previous : '—'}</td><td>${current}</td><td>${comparable ? sign(delta) : '—'}</td><td>${comparable ? num((current + previous) / 2) : '—'}</td><td>${item.noPr}</td></tr>`).join(''))}</details>`,
    )} </div>`;
  }
  function filter(key, value) {
    if (key === 'span') {
      span = Number(value);
      renderSparepartsTab(false);
      return;
    }
    if (key === 'days') {
      repeatDays = Number(value);
      performanceView();
      return;
    }
    if (key === 'kind') {
      kind = value;
      performanceView();
      return;
    }
    if (key === 'mode') {
      mode = value;
      band = '';
    } else band = band === value ? '' : value;
    outstanding();
  }
  // Recompute calendar ages at day change, without fetching or interrupting a form.
  setInterval(() => {
    if (today && today !== localIsoDate(new Date()) && !document.hidden && !isFormModalOpen()) applyFilters();
  }, 60000);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('op-present')) present();
  });
  return {
    reset,
    overview,
    outstanding,
    performanceView,
    partsView,
    filter,
    showOpen,
    present,
    detail: (i) => report(queue[i].d),
    focus: (i) => report(rows[i].d),
    download,
    unit,
    part: (i) => openSparepartDetail(partKeys[i]),
  };
})();
