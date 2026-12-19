// Supabase Edge Function: sync-reference-data
// Mirrors "Detail Terpasang" and "Master lokasi" from Draft Dashboard Google Sheet
// into PostgreSQL (installed_units, master_locations) using atomic SECURITY DEFINER RPCs.
// Invoked daily by GitHub Actions AND on-demand by the dashboard's main Sync button.

const UNITS_SHEET_ID = "1WbGTDqC0Anh6O54twsJfiBiWcTri7FHyQjXIFrOoLz4";
const UNITS_GID = "1884963951";
const MASTER_LOKASI_GID = "1045019295";
const COOLDOWN_SECONDS = 30;
const FETCH_TIMEOUT_MS = 15000;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const MONTH_MAP: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nop: 11, nov: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { cur.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        cur.push(field);
        if (cur.some((x) => x && x.trim() !== "")) rows.push(cur);
        cur = [];
        field = "";
      } else {
        field += c;
      }
    }
  }
  if (field.length || cur.length) {
    cur.push(field);
    if (cur.some((x) => x && x.trim() !== "")) rows.push(cur);
  }
  return rows;
}

function lokKey(v: string): string {
  return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseFlexibleDate(raw: string): string | null {
  const s = String(raw || "").trim();
  if (!s || s === "-") return null;

  // ISO YYYY-MM-DD
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const y = +m[1], mo = +m[2], d = +m[3];
    return isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // Named month: "3-Des-2026", "22 Okt 2026", "8-Nov-26"
  m = s.match(/^(\d{1,2})[\s\-/]+([A-Za-z]+)[\s\-/]+(\d{2,4})$/);
  if (m) {
    const d = +m[1];
    const mo = MONTH_MAP[m[2].toLowerCase()];
    let y = +m[3];
    if (y < 100) y += 2000;
    if (mo && isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // Numeric DD/MM/YYYY or DD-MM-YYYY (Indonesian locale)
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    let a = +m[1], b = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    else if (y >= 1000 && y < 1900) y = (y % 100) + 2000;
    if (a > 12 && isValidYmd(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
    if (b > 12 && isValidYmd(y, a, b)) return `${y}-${pad2(a)}-${pad2(b)}`;
    if (isValidYmd(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
  }
  return null;
}

function parseIdNumber(raw: string, integerOnly = false): number | null {
  const s = String(raw || "").trim().replace(/\s+/g, "");
  if (!s || s === "-") return null;
  let normalized = s;
  if (s.includes(".") && s.includes(",")) {
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    normalized = s.replace(",", ".");
  } else if (integerOnly) {
    normalized = s.replace(/\./g, "");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, "");
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return integerOnly ? Math.round(n) : n;
}

function splitUnitCode(raw: string): { type: string | null; code: string | null } {
  const s = String(raw || "").trim().toUpperCase();
  if (!s || s === "-") return { type: null, code: null };
  const m = s.match(/^([A-Z]*)\s*-?\s*(\d+)$/);
  if (!m) return { type: null, code: null };
  const code = m[2].padStart(4, "0");
  return {
    type: m[1] || null,
    code: /^\d{4}$/.test(code) ? code : null,
  };
}

function colIndex(headers: string[], ...candidates: string[]): number {
  for (const name of candidates) {
    const exact = headers.findIndex((h) => h === name);
    if (exact >= 0) return exact;
  }
  for (const name of candidates) {
    const pref = headers.findIndex((h) => h.startsWith(name));
    if (pref >= 0) return pref;
  }
  for (const name of candidates) {
    const inc = headers.findIndex((h) => h.includes(name));
    if (inc >= 0) return inc;
  }
  return -1;
}

function parseInstalledUnits(csvText: string): Record<string, unknown>[] {
  const rows = parseCSV(csvText);
  if (rows.length < 2) throw new Error("CSV Detail Terpasang kosong atau tanpa baris data.");
  const head = rows[0].map((h) => String(h || "").trim().toLowerCase());
  const iLok = colIndex(head, "lokasi");
  const iBkl = colIndex(head, "bengkel");
  if (iLok < 0 || iBkl < 0) throw new Error("Header Detail Terpasang tidak dikenali (kolom Lokasi/Bengkel hilang).");
  const iNo = colIndex(head, "no");
  const iTgl = colIndex(head, "tanggal");
  const iWil = colIndex(head, "wil");
  const iJE = colIndex(head, "jenis engine");
  const iKE = colIndex(head, "kode engine");
  const iKI = colIndex(head, "kode irigator", "kode irrigator");
  const iKet = colIndex(head, "keterangan");
  const iTerp = colIndex(head, "terpasang");
  const iPow = colIndex(head, "power");
  const iAir = colIndex(head, "sumber air");
  const iKA = colIndex(head, "kode air");

  const out: Record<string, unknown>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (idx: number) => (idx >= 0 ? String(r[idx] || "").trim() : "");
    const lokasi = get(iLok);
    if (!lokasi) continue;
    const statusTerp = get(iTerp);
    if (iTerp >= 0 && statusTerp && !/terpasang/i.test(statusTerp)) continue;

    const eng = splitUnitCode(get(iKE));
    const irr = splitUnitCode(get(iKI));
    const noVal = parseIdNumber(get(iNo), true);
    const powVal = parseIdNumber(get(iPow), false);

    out.push({
      lokasi_key: lokKey(lokasi),
      lokasi,
      legacy_no: noVal,
      sheet_row: i + 1,
      tanggal: parseFlexibleDate(get(iTgl)),
      bengkel: get(iBkl).toUpperCase() || null,
      wil: get(iWil).toUpperCase() || null,
      engine_type: get(iJE).toUpperCase() || eng.type || null,
      engine_code: eng.code,
      irr_type: irr.type,
      irr_code: irr.code,
      keterangan: get(iKet) || null,
      status_terpasang: statusTerp || "Terpasang",
      power: powVal,
      sumber_air: get(iAir) || null,
      kode_air: get(iKA) || null,
    });
  }
  return out;
}

function parseMasterLocations(csvText: string): Record<string, unknown>[] {
  const rows = parseCSV(csvText);
  if (rows.length < 2) throw new Error("CSV Master lokasi kosong atau tanpa baris data.");
  const head = rows[0].map((h) => String(h || "").trim().toLowerCase());
  const iLok = colIndex(head, "lokasi");
  const iWil = colIndex(head, "plantation code", "plantation", "wil");
  if (iLok < 0 || iWil < 0) throw new Error("Header Master lokasi tidak dikenali (kolom Plantation code/Lokasi hilang).");
  const iStatus = colIndex(head, "status");
  const iBibit = colIndex(head, "kode bibit lokasi", "kode bibit");
  const iLAktif = colIndex(head, "luas aktif tanaman", "luas aktif");
  const iLBruto = colIndex(head, "luas bruto");
  const iLNetto = colIndex(head, "luas netto");
  const iTglUbah = colIndex(head, "tanggal perubahan status");
  const iTglRawat = colIndex(head, "tanggal mulai perawatan");
  const iPopAwal = colIndex(head, "populasi awal");
  const iPopAkhir = colIndex(head, "populasi akhir");
  const iTglPanen = colIndex(head, "tanggal panen realisasi", "tanggal panen");

  const out: Record<string, unknown>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (idx: number) => (idx >= 0 ? String(r[idx] || "").trim() : "");
    const lokasi = get(iLok);
    const plantation = get(iWil).toUpperCase();
    if (!lokasi || !plantation) continue;

    out.push({
      lokasi_key: lokKey(lokasi),
      lokasi,
      plantation_code: plantation,
      status: get(iStatus) || null,
      kode_bibit: get(iBibit) || null,
      luas_aktif: parseIdNumber(get(iLAktif), false),
      luas_bruto: parseIdNumber(get(iLBruto), false),
      luas_netto: parseIdNumber(get(iLNetto), false),
      tgl_ubah_status: parseFlexibleDate(get(iTglUbah)),
      tgl_mulai_rawat: parseFlexibleDate(get(iTglRawat)),
      populasi_awal: parseIdNumber(get(iPopAwal), true),
      populasi_akhir: parseIdNumber(get(iPopAkhir), true),
      tgl_panen: parseFlexibleDate(get(iTglPanen)),
    });
  }
  return out;
}

async function fetchSheetCsv(gid: string): Promise<string> {
  const url = `https://docs.google.com/spreadsheets/d/${UNITS_SHEET_ID}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}&t=${Date.now()}`;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "Accept": "text/csv,text/plain,*/*" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} dari Google Sheets`);
    const txt = await res.text();
    if (txt.length < 30) throw new Error("Respons Google Sheets terlalu pendek.");
    if (/^\s*<!doctype|^\s*<html/i.test(txt)) {
      throw new Error("Google Sheets mengembalikan HTML (pastikan akses 'Anyone with the link - Viewer').");
    }
    return txt;
  } finally {
    clearTimeout(tid);
  }
}

async function supaFetch(path: string, serviceKey: string, init: RequestInit = {}): Promise<Response> {
  const baseUrl = Deno.env.get("SUPABASE_URL") || "";
  if (!baseUrl || !serviceKey) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum tersedia.");
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "apikey": serviceKey,
      "Authorization": `Bearer ${serviceKey}`,
      ...(init.headers || {}),
    },
  });
}

async function recordSyncError(serviceKey: string, source: string, triggerType: string, message: string): Promise<void> {
  try {
    await supaFetch("/rest/v1/sync_runs", serviceKey, {
      method: "POST",
      body: JSON.stringify({
        source,
        trigger_type: triggerType,
        status: "error",
        row_count: 0,
        error_message: message.slice(0, 500),
      }),
    });
  } catch (_e) { /* best effort */ }
}

async function getLatestSyncTimes(serviceKey: string): Promise<Record<string, { synced_at: string; status: string; row_count: number; error_message: string | null }>> {
  const out: Record<string, { synced_at: string; status: string; row_count: number; error_message: string | null }> = {};
  for (const src of ["installed_units", "master_locations"]) {
    const r = await supaFetch(`/rest/v1/sync_runs?source=eq.${src}&status=eq.success&order=synced_at.desc&limit=1`, serviceKey);
    if (r.ok) {
      const arr = await r.json();
      if (Array.isArray(arr) && arr[0]) out[src] = arr[0];
    }
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!serviceKey) return jsonResp({ ok: false, message: "Konfigurasi server belum lengkap." }, 500);

  if (req.method === "GET") {
    try {
      const latest = await getLatestSyncTimes(serviceKey);
      return jsonResp({ ok: true, latest });
    } catch (e) {
      return jsonResp({ ok: false, message: e instanceof Error ? e.message : String(e) }, 500);
    }
  }

  if (req.method !== "POST") return jsonResp({ ok: false, message: "Method not allowed" }, 405);

  let body: { source?: string; trigger?: string; force?: boolean } = {};
  try {
    const text = await req.text();
    if (text.trim()) body = JSON.parse(text);
  } catch (_e) {
    return jsonResp({ ok: false, message: "Body JSON tidak valid." }, 400);
  }

  // Only privileged callers (carrying the service_role JWT) may mark trigger='cron' or pass force=true
  const authHeader = req.headers.get("authorization") || "";
  const isPrivileged = authHeader === `Bearer ${serviceKey}`;
  const triggerType = isPrivileged && body.trigger === "cron" ? "cron" : "manual";
  const force = isPrivileged && body.force === true;

  const requested = body.source || "all";
  const targets = requested === "installed_units"
    ? ["installed_units"]
    : requested === "master_locations"
    ? ["master_locations"]
    : ["installed_units", "master_locations"];

  try {
    const latest = await getLatestSyncTimes(serviceKey);
    const nowMs = Date.now();

    if (!force && triggerType === "manual") {
      const allFresh = targets.every((t) => {
        const last = latest[t];
        return last && (nowMs - Date.parse(last.synced_at)) < COOLDOWN_SECONDS * 1000;
      });
      if (allFresh) {
        const oldestMs = Math.min(...targets.map((t) => Date.parse(latest[t].synced_at)));
        const rem = Math.max(1, Math.ceil((COOLDOWN_SECONDS * 1000 - (nowMs - oldestMs)) / 1000));
        return jsonResp({ ok: true, skipped: true, reason: "cooldown", cooldown_remaining_s: rem, latest });
      }
    }

    const results: Record<string, unknown> = {};
    for (const target of targets) {
      const last = latest[target];
      if (!force && triggerType === "manual" && last && (nowMs - Date.parse(last.synced_at)) < COOLDOWN_SECONDS * 1000) {
        results[target] = { ok: true, skipped: true, reason: "cooldown", count: last.row_count, synced_at: last.synced_at };
        continue;
      }
      try {
        const gid = target === "installed_units" ? UNITS_GID : MASTER_LOKASI_GID;
        const rpc = target === "installed_units" ? "sync_installed_units" : "sync_master_locations";
        const csv = await fetchSheetCsv(gid);
        const rows = target === "installed_units" ? parseInstalledUnits(csv) : parseMasterLocations(csv);
        const rpcRes = await supaFetch(`/rest/v1/rpc/${rpc}`, serviceKey, {
          method: "POST",
          body: JSON.stringify({ p_rows: rows, p_trigger_type: triggerType, p_force: force }),
        });
        const data = await rpcRes.json();
        if (!rpcRes.ok) throw new Error(data?.message || `RPC HTTP ${rpcRes.status}`);
        results[target] = data;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await recordSyncError(serviceKey, target, triggerType, msg);
        results[target] = { ok: false, code: "error", message: msg };
      }
    }

    const anyOk = targets.some((t) => Boolean((results[t] as { ok?: boolean })?.ok));
    const allOk = targets.every((t) => Boolean((results[t] as { ok?: boolean })?.ok));
    const latestAfter = await getLatestSyncTimes(serviceKey);
    return jsonResp({ ok: allOk, partial: anyOk && !allOk, results, latest: latestAfter }, anyOk ? 200 : 502);
  } catch (e) {
    return jsonResp({ ok: false, message: e instanceof Error ? e.message : String(e) }, 500);
  }
});
