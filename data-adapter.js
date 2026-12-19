// ============================================================
// PG2 Irrigation Dashboard — Supabase Data Adapter (Browser + Node)
// PostgREST reads (with >1000-row pagination), RPC writes (idempotent,
// optimistic lock via updated_at), and Edge Function reference sync.
// Uses `apikey` header for all keys; sends `Authorization: Bearer` ONLY
// for legacy 3-segment JWT keys (never for `sb_publishable_*` keys).
// ============================================================
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.PG2Adapter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const DEFAULT_PAGE_SIZE = 1000;
    const MAX_PAGES = 50;
    const JWT_RE = /^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

    function getConfig(override) {
        if (override && typeof override === 'object') return override;
        return (typeof window !== 'undefined' && window.PG2_CONFIG) ? window.PG2_CONFIG : {};
    }

    function trimUrl(u) {
        return String(u || '').trim().replace(/\/+$/, '');
    }

    function getSupabaseUrl(cfg) {
        return trimUrl(getConfig(cfg).SUPABASE_URL);
    }

    function getApiKey(cfg) {
        const c = getConfig(cfg);
        return String(c.SUPABASE_PUBLISHABLE_KEY || c.SUPABASE_ANON_KEY || '').trim();
    }

    function getSyncUrl(cfg) {
        const c = getConfig(cfg);
        const explicit = trimUrl(c.SYNC_FUNCTION_URL);
        if (explicit) return explicit;
        const base = getSupabaseUrl(c);
        return base ? base + '/functions/v1/sync-reference-data' : '';
    }

    function isSupabaseEnabled(cfg) {
        const c = getConfig(cfg);
        const backend = String(c.DATA_BACKEND || 'sheets').trim().toLowerCase();
        return backend === 'supabase' && !!getSupabaseUrl(c) && !!getApiKey(c);
    }

    function buildHeaders(key, extra) {
        const k = String(key || '').trim();
        const headers = {};
        if (k) {
            headers['apikey'] = k;
            if (JWT_RE.test(k)) headers['Authorization'] = 'Bearer ' + k;
        }
        if (extra && typeof extra === 'object') {
            Object.keys(extra).forEach(function (name) {
                if (extra[name] !== undefined && extra[name] !== null) headers[name] = extra[name];
            });
        }
        return headers;
    }

    function newOpId() {
        return 'op-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }

    function cleanStr(v, fallback) {
        if (v === null || v === undefined) return fallback;
        const s = String(v).trim();
        return s ? s : fallback;
    }

    function mapReportRow(row) {
        if (!row || typeof row !== 'object') return null;
        return {
            id: row.id || null,
            updatedAt: row.updated_at || null,
            createdAt: row.created_at || null,
            resolvedAt: row.resolved_at || null,
            clientOpId: row.client_op_id || null,
            source: row.source || 'web',
            __row: typeof row.legacy_sheet_row === 'number' ? row.legacy_sheet_row : null,
            __rawTs: row.reported_at || '',
            __rawDamage: row.damage_type || '',
            timestamp: row.reported_at || row.tanggal_inspeksi || null,
            tanggalInspeksi: row.tanggal_inspeksi || null,
            lokasi: cleanStr(row.lokasi, '-'),
            divisi: cleanStr(row.divisi, '-'),
            engineType: cleanStr(row.engine_type, '-'),
            engineCode: cleanStr(row.engine_code, '-'),
            irrType: cleanStr(row.irr_type, '-'),
            irrCode: cleanStr(row.irr_code, '-'),
            damageType: cleanStr(row.damage_type, '-'),
            keterangan: cleanStr(row.keterangan, ''),
            sparepart: cleanStr(row.sparepart, '-'),
            prNumber: cleanStr(row.pr_number, null),
            pic: cleanStr(row.pic, '-'),
            repairStatus: cleanStr(row.repair_status, 'Belum'),
            tingkat: cleanStr(row.tingkat, '')
        };
    }

    async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
        const ms = timeoutMs || 15000;
        if (typeof AbortController === 'function') {
            const ctrl = new AbortController();
            const tid = setTimeout(function () { ctrl.abort(); }, ms);
            try {
                return await fetchImpl(url, Object.assign({}, init, { signal: ctrl.signal }));
            } finally {
                clearTimeout(tid);
            }
        }
        return fetchImpl(url, init);
    }

    function getFetch(opts) {
        if (opts && typeof opts.fetch === 'function') return opts.fetch;
        if (typeof fetch === 'function') return fetch;
        throw new Error('fetch API tidak tersedia.');
    }

    async function readJsonSafe(res) {
        const text = await res.text();
        if (!text || !text.trim()) return null;
        try { return JSON.parse(text); } catch (_e) { return { message: text.slice(0, 300) }; }
    }

    async function fetchPaginated(baseUrl, pathAndQuery, key, opts) {
        opts = opts || {};
        const fetchImpl = getFetch(opts);
        const pageSize = opts.pageSize || DEFAULT_PAGE_SIZE;
        const timeoutMs = opts.timeoutMs || 15000;
        const headers = buildHeaders(key, { 'Accept': 'application/json' });
        const sep = pathAndQuery.indexOf('?') >= 0 ? '&' : '?';
        const out = [];

        for (let page = 0; page < MAX_PAGES; page++) {
            const offset = page * pageSize;
            const url = baseUrl + pathAndQuery + sep + 'limit=' + pageSize + '&offset=' + offset;
            const res = await fetchWithTimeout(fetchImpl, url, { method: 'GET', headers: headers, cache: 'no-store' }, timeoutMs);
            if (!res.ok) {
                const body = await readJsonSafe(res);
                const msg = (body && body.message) ? body.message : ('HTTP ' + res.status);
                const err = new Error('Supabase GET gagal: ' + msg);
                err.status = res.status;
                throw err;
            }
            const chunk = await res.json();
            if (!Array.isArray(chunk)) throw new Error('Respons Supabase bukan array JSON.');
            for (let i = 0; i < chunk.length; i++) out.push(chunk[i]);
            if (chunk.length < pageSize) break;
        }
        return out;
    }

    async function fetchReports(cfg, opts) {
        const c = getConfig(cfg);
        const base = getSupabaseUrl(c);
        const key = getApiKey(c);
        if (!base || !key) throw new Error('Konfigurasi Supabase belum lengkap.');
        const rows = await fetchPaginated(
            base,
            '/rest/v1/v_damage_reports?select=*&order=reported_at.desc,id.desc',
            key,
            opts
        );
        return rows.map(mapReportRow).filter(Boolean);
    }

    async function fetchInstalledUnits(cfg, opts) {
        const c = getConfig(cfg);
        const base = getSupabaseUrl(c);
        const key = getApiKey(c);
        if (!base || !key) throw new Error('Konfigurasi Supabase belum lengkap.');
        const rows = await fetchPaginated(
            base,
            '/rest/v1/installed_units?select=*&order=lokasi_key.asc',
            key,
            opts
        );
        const map = {};
        rows.forEach(function (r) {
            if (!r || !r.lokasi_key) return;
            map[r.lokasi_key] = {
                lokasi: cleanStr(r.lokasi, r.lokasi_key),
                divisi: cleanStr(r.bengkel, '').toUpperCase(),
                engineType: cleanStr(r.engine_type, '').toUpperCase(),
                engineCode: cleanStr(r.engine_code, ''),
                irrType: cleanStr(r.irr_type, '').toUpperCase(),
                irrCode: cleanStr(r.irr_code, ''),
                wil: cleanStr(r.wil, ''),
                power: r.power !== null && r.power !== undefined ? String(r.power) : '',
                sumberAir: cleanStr(r.sumber_air, ''),
                kodeAir: cleanStr(r.kode_air, ''),
                keterangan: cleanStr(r.keterangan, ''),
                tanggal: r.tanggal || null,
                no: typeof r.legacy_no === 'number' ? r.legacy_no : 0,
                syncedAt: r.synced_at || null
            };
        });
        return map;
    }

    async function fetchMasterLocations(cfg, opts) {
        const c = getConfig(cfg);
        const base = getSupabaseUrl(c);
        const key = getApiKey(c);
        if (!base || !key) throw new Error('Konfigurasi Supabase belum lengkap.');
        const rows = await fetchPaginated(
            base,
            '/rest/v1/master_locations?select=lokasi_key,plantation_code&order=lokasi_key.asc',
            key,
            opts
        );
        const map = {};
        rows.forEach(function (r) {
            if (r && r.lokasi_key && r.plantation_code) {
                map[r.lokasi_key] = String(r.plantation_code).trim().toUpperCase();
            }
        });
        return map;
    }

    async function fetchFormOptions(cfg, opts) {
        const c = getConfig(cfg);
        const base = getSupabaseUrl(c);
        const key = getApiKey(c);
        if (!base || !key) throw new Error('Konfigurasi Supabase belum lengkap.');
        const rows = await fetchPaginated(
            base,
            '/rest/v1/form_options?select=category,value,sort_order,updated_at&is_active=eq.true&order=sort_order.asc,id.asc',
            key,
            opts
        );
        const options = {};
        let latestAt = null;
        rows.forEach(function (r) {
            if (!r || !r.category || !r.value) return;
            if (!options[r.category]) options[r.category] = [];
            options[r.category].push(r.value);
            if (r.updated_at && (!latestAt || r.updated_at > latestAt)) latestAt = r.updated_at;
        });
        return { fetchedAt: latestAt || new Date().toISOString(), options: options };
    }

    async function callRpc(cfg, fnName, args, opts) {
        opts = opts || {};
        const c = getConfig(cfg);
        const base = getSupabaseUrl(c);
        const key = getApiKey(c);
        if (!base || !key) throw new Error('Konfigurasi Supabase belum lengkap.');
        const fetchImpl = getFetch(opts);
        const url = base + '/rest/v1/rpc/' + encodeURIComponent(fnName);
        const headers = buildHeaders(key, {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        });

        let res;
        try {
            res = await fetchWithTimeout(
                fetchImpl,
                url,
                { method: 'POST', headers: headers, body: JSON.stringify(args || {}) },
                opts.timeoutMs || 20000
            );
        } catch (e) {
            const msg = e && e.name === 'AbortError'
                ? 'Server Supabase tidak merespons tepat waktu.'
                : ('Tidak bisa menghubungi Supabase (' + (e && e.message ? e.message : String(e)) + ').');
            const err = new Error(msg);
            err.transient = true;
            err.uncertain = true;
            throw err;
        }

        const body = await readJsonSafe(res);
        if (!res.ok) {
            const msg = (body && (body.message || body.hint)) || ('HTTP ' + res.status);
            const err = new Error(msg);
            err.status = res.status;
            if (res.status >= 500 || res.status === 429) {
                err.transient = true;
                err.uncertain = true;
            }
            throw err;
        }
        return body;
    }

    async function createReport(cfg, payload, opts) {
        const clean = Object.assign({}, payload || {});
        if (!clean.opId && !clean.client_op_id) clean.opId = newOpId();
        return callRpc(cfg, 'create_damage_report', { p_payload: clean }, opts);
    }

    async function updateReport(cfg, id, expectedUpdatedAt, payload, opts) {
        return callRpc(cfg, 'update_damage_report', {
            p_id: id,
            p_expected_updated_at: expectedUpdatedAt || null,
            p_payload: payload || {}
        }, opts);
    }

    async function deleteReport(cfg, id, expectedUpdatedAt, opts) {
        return callRpc(cfg, 'delete_damage_report', {
            p_id: id,
            p_expected_updated_at: expectedUpdatedAt || null
        }, opts);
    }

    async function syncReferenceData(cfg, opts) {
        opts = opts || {};
        const c = getConfig(cfg);
        const url = getSyncUrl(c);
        const key = getApiKey(c);
        if (!url) return { ok: false, message: 'URL sync-reference-data belum dikonfigurasi.' };
        const fetchImpl = getFetch(opts);
        const headers = buildHeaders(key, {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        });
        try {
            const res = await fetchWithTimeout(
                fetchImpl,
                url,
                {
                    method: 'POST',
                    headers: headers,
                    body: JSON.stringify({
                        source: opts.source || 'all',
                        trigger: opts.trigger || 'manual'
                    })
                },
                opts.timeoutMs || 30000
            );
            const body = await readJsonSafe(res);
            if (body && typeof body === 'object') {
                return Object.assign({ status: res.status }, body);
            }
            return { ok: res.ok, status: res.status, message: 'HTTP ' + res.status };
        } catch (e) {
            return {
                ok: false,
                networkError: true,
                message: e && e.name === 'AbortError'
                    ? 'Sinkronisasi referensi timeout.'
                    : (e && e.message ? e.message : String(e))
            };
        }
    }

    return {
        DEFAULT_PAGE_SIZE: DEFAULT_PAGE_SIZE,
        getSupabaseUrl: getSupabaseUrl,
        getApiKey: getApiKey,
        getSyncUrl: getSyncUrl,
        isSupabaseEnabled: isSupabaseEnabled,
        buildHeaders: buildHeaders,
        newOpId: newOpId,
        mapReportRow: mapReportRow,
        fetchPaginated: fetchPaginated,
        fetchReports: fetchReports,
        fetchInstalledUnits: fetchInstalledUnits,
        fetchMasterLocations: fetchMasterLocations,
        fetchFormOptions: fetchFormOptions,
        createReport: createReport,
        updateReport: updateReport,
        deleteReport: deleteReport,
        syncReferenceData: syncReferenceData
    };
});
