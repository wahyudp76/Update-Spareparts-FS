-- =============================================================================
-- PG2 Irrigation Monitor — Initial Supabase Schema (v73)
-- Project: Update-Spareparts-FS (ap-southeast-1, PostgreSQL 17)
-- =============================================================================

-- 1. Helper: update updated_at automatically
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 2. Helper: normalize numeric code fields (4-digit engine/irrigator, 8-digit PR)
create or replace function public.validate_code_field(
  p_raw text,
  p_digits integer,
  p_label text
)
returns text
language plpgsql
immutable
as $$
declare
  v text;
begin
  v := btrim(coalesce(p_raw, ''));
  if v = '' or v = '-' then
    return null;
  end if;
  if v ~ '[.,]' then
    raise exception '% "%" memakai titik/koma — tulis angka tanpa pemisah', p_label, v
      using errcode = '22023';
  end if;
  if v !~ '^\d+$' then
    raise exception '% "%" harus berupa angka saja', p_label, v
      using errcode = '22023';
  end if;
  if char_length(v) <> p_digits then
    raise exception '% "%" harus % digit', p_label, v, p_digits
      using errcode = '22023';
  end if;
  return v;
end;
$$;

-- 3. Helper: normalize damage type alias
create or replace function public.normalize_damage_type(p_raw text)
returns text
language sql
immutable
as $$
  select case
    when lower(regexp_replace(btrim(coalesce(p_raw, '')), '\s+', ' ', 'g')) = 'panel'
      then 'Panel Listrik'
    else nullif(regexp_replace(btrim(coalesce(p_raw, '')), '\s+', ' ', 'g'), '')
  end;
$$;

-- 4. Helper: canonical location display format (matches app.js lokCanon)
create or replace function public.canonical_lokasi(p_raw text)
returns text
language plpgsql
immutable
as $$
declare
  v text;
  words text[];
  w text;
  out_words text[] := '{}';
begin
  v := regexp_replace(btrim(coalesce(p_raw, '')), '\s+', ' ', 'g');
  if v = '' or v = '-' then
    return null;
  end if;
  if v ~ '^\d' then
    return upper(regexp_replace(v, '[^A-Za-z0-9]', '', 'g'));
  end if;
  words := string_to_array(v, ' ');
  foreach w in array words loop
    if w ~ '\d' then
      out_words := array_append(out_words, upper(w));
    else
      out_words := array_append(out_words, upper(left(w, 1)) || lower(substring(w from 2)));
    end if;
  end loop;
  return array_to_string(out_words, ' ');
end;
$$;

-- =============================================================================
-- TABLES
-- =============================================================================

-- 5. Main operational table: damage_reports (replaces sheet "Response")
create table if not exists public.damage_reports (
  id uuid primary key default gen_random_uuid(),
  legacy_sheet_row integer unique,
  client_op_id text unique check (client_op_id is null or char_length(client_op_id) between 4 and 120),
  reported_at timestamptz not null default now(),
  tanggal_inspeksi date not null check (tanggal_inspeksi >= date '2020-01-01' and tanggal_inspeksi <= current_date + 7),
  resolved_at timestamptz,
  lokasi text not null check (char_length(btrim(lokasi)) > 0 and char_length(lokasi) <= 120),
  lokasi_key text generated always as (upper(regexp_replace(lokasi, '[^A-Za-z0-9]', '', 'g'))) stored,
  divisi text not null check (divisi in ('PG2', 'FM4', 'OP2')),
  engine_type text check (engine_type is null or char_length(engine_type) <= 20),
  engine_code char(4) check (engine_code is null or engine_code ~ '^\d{4}$'),
  irr_type text check (irr_type is null or char_length(irr_type) <= 20),
  irr_code char(4) check (irr_code is null or irr_code ~ '^\d{4}$'),
  damage_type text not null check (char_length(btrim(damage_type)) > 0 and char_length(damage_type) <= 80),
  keterangan text not null default '' check (char_length(keterangan) <= 2000),
  sparepart text check (sparepart is null or char_length(sparepart) <= 2000),
  pr_number char(8) check (pr_number is null or pr_number ~ '^\d{8}$'),
  tingkat text not null check (tingkat in ('Ringan', 'Sedang', 'Berat')),
  repair_status text not null default 'Belum' check (repair_status in ('Belum', 'Sudah')),
  pic text check (pic is null or char_length(pic) <= 60),
  source text not null default 'web' check (source in ('sheet_migration', 'web', 'import')),
  raw_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_damage_reports_tgl
  on public.damage_reports (tanggal_inspeksi desc, reported_at desc)
  where deleted_at is null;

create index if not exists idx_damage_reports_status_tingkat
  on public.damage_reports (repair_status, tingkat)
  where deleted_at is null;

create index if not exists idx_damage_reports_divisi
  on public.damage_reports (divisi)
  where deleted_at is null;

create index if not exists idx_damage_reports_lokasi_key
  on public.damage_reports (lokasi_key)
  where deleted_at is null;

create index if not exists idx_damage_reports_engine
  on public.damage_reports (engine_type, engine_code)
  where deleted_at is null and engine_type is not null;

create index if not exists idx_damage_reports_irr
  on public.damage_reports (irr_type, irr_code)
  where deleted_at is null and irr_type is not null;

create index if not exists idx_damage_reports_pic
  on public.damage_reports (pic)
  where deleted_at is null;

-- Trigger: maintain resolved_at automatically for future MTTR tracking
create or replace function public.handle_damage_report_lifecycle()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.repair_status = 'Sudah' and new.source <> 'sheet_migration' and new.resolved_at is null then
      new.resolved_at := now();
    end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.repair_status is distinct from new.repair_status then
      if new.repair_status = 'Sudah' then
        new.resolved_at := coalesce(new.resolved_at, now());
      else
        new.resolved_at := null;
      end if;
    end if;
    new.updated_at := now();
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_damage_reports_lifecycle on public.damage_reports;
create trigger trg_damage_reports_lifecycle
  before insert or update on public.damage_reports
  for each row execute function public.handle_damage_report_lifecycle();

-- 6. Audit log table (internal only — never readable/writable by anon)
create table if not exists public.report_audit_log (
  id bigserial primary key,
  table_name text not null,
  record_id uuid not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'SOFT_DELETE', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  actor text not null default current_user,
  changed_at timestamptz not null default now()
);

create index if not exists idx_report_audit_record
  on public.report_audit_log (record_id, changed_at desc);

create or replace function public.audit_damage_reports()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    insert into public.report_audit_log (table_name, record_id, action, new_data)
    values ('damage_reports', new.id, 'INSERT', to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    if old.deleted_at is null and new.deleted_at is not null then
      v_action := 'SOFT_DELETE';
    else
      v_action := 'UPDATE';
    end if;
    insert into public.report_audit_log (table_name, record_id, action, old_data, new_data)
    values ('damage_reports', new.id, v_action, to_jsonb(old), to_jsonb(new));
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.report_audit_log (table_name, record_id, action, old_data)
    values ('damage_reports', old.id, 'DELETE', to_jsonb(old));
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_damage_reports_audit on public.damage_reports;
create trigger trg_damage_reports_audit
  after insert or update or delete on public.damage_reports
  for each row execute function public.audit_damage_reports();

-- 7. Reference table: installed_units (mirrored from Draft Dashboard / Detail Terpasang)
create table if not exists public.installed_units (
  lokasi_key text primary key,
  lokasi text not null,
  legacy_no integer,
  sheet_row integer,
  tanggal date,
  bengkel text,
  wil text,
  engine_type text,
  engine_code char(4) check (engine_code is null or engine_code ~ '^\d{4}$'),
  irr_type text,
  irr_code char(4) check (irr_code is null or irr_code ~ '^\d{4}$'),
  keterangan text,
  status_terpasang text default 'Terpasang',
  power numeric,
  sumber_air text,
  kode_air text,
  synced_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_installed_units_updated on public.installed_units;
create trigger trg_installed_units_updated
  before update on public.installed_units
  for each row execute function public.set_updated_at();

-- 8. Reference table: master_locations (mirrored from Draft Dashboard / Master lokasi)
create table if not exists public.master_locations (
  lokasi_key text primary key,
  lokasi text not null,
  plantation_code text not null,
  status text,
  kode_bibit text,
  luas_aktif numeric,
  luas_bruto numeric,
  luas_netto numeric,
  tgl_ubah_status date,
  tgl_mulai_rawat date,
  populasi_awal integer,
  populasi_akhir integer,
  tgl_panen date,
  synced_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_master_locations_plantation
  on public.master_locations (plantation_code);

drop trigger if exists trg_master_locations_updated on public.master_locations;
create trigger trg_master_locations_updated
  before update on public.master_locations
  for each row execute function public.set_updated_at();

-- 9. Lookup table: form_options (replaces form-options.json & static lists)
create table if not exists public.form_options (
  id serial primary key,
  category text not null check (category in ('divisi', 'engineType', 'irrType', 'damageType', 'tingkat', 'repair', 'pic')),
  value text not null,
  asset_group text check (asset_group is null or asset_group in ('engine', 'irrigator', 'sumur')),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (category, value)
);

drop trigger if exists trg_form_options_updated on public.form_options;
create trigger trg_form_options_updated
  before update on public.form_options
  for each row execute function public.set_updated_at();

-- 10. Sync log table: sync_runs (tracks automated & manual sync of reference tables)
create table if not exists public.sync_runs (
  id bigserial primary key,
  source text not null check (source in ('installed_units', 'master_locations')),
  trigger_type text not null default 'manual' check (trigger_type in ('manual', 'cron', 'migration')),
  status text not null check (status in ('success', 'rejected', 'error')),
  row_count integer not null default 0,
  prev_row_count integer,
  error_message text,
  synced_at timestamptz not null default now()
);

create index if not exists idx_sync_runs_source_time
  on public.sync_runs (source, synced_at desc);

-- =============================================================================
-- VIEW (read contract aligned with dashboard frontend)
-- =============================================================================

create or replace view public.v_damage_reports
with (security_invoker = true)
as
select
  id,
  legacy_sheet_row,
  client_op_id,
  reported_at,
  tanggal_inspeksi,
  resolved_at,
  lokasi,
  lokasi_key,
  divisi,
  engine_type,
  btrim(engine_code)::text as engine_code,
  irr_type,
  btrim(irr_code)::text as irr_code,
  damage_type,
  keterangan,
  sparepart,
  btrim(pr_number)::text as pr_number,
  tingkat,
  repair_status,
  case when repair_status = 'Sudah' then 'Selesai' else 'Belum Ditangani' end as status,
  pic,
  source,
  raw_metadata,
  created_at,
  updated_at
from public.damage_reports
where deleted_at is null;

-- Helper returning one report JSON in v_damage_reports shape
create or replace function public._damage_report_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', r.id,
    'legacy_sheet_row', r.legacy_sheet_row,
    'client_op_id', r.client_op_id,
    'reported_at', r.reported_at,
    'tanggal_inspeksi', r.tanggal_inspeksi,
    'resolved_at', r.resolved_at,
    'lokasi', r.lokasi,
    'lokasi_key', r.lokasi_key,
    'divisi', r.divisi,
    'engine_type', r.engine_type,
    'engine_code', btrim(r.engine_code),
    'irr_type', r.irr_type,
    'irr_code', btrim(r.irr_code),
    'damage_type', r.damage_type,
    'keterangan', r.keterangan,
    'sparepart', r.sparepart,
    'pr_number', btrim(r.pr_number),
    'tingkat', r.tingkat,
    'repair_status', r.repair_status,
    'status', case when r.repair_status = 'Sudah' then 'Selesai' else 'Belum Ditangani' end,
    'pic', r.pic,
    'source', r.source,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  )
  from public.damage_reports r
  where r.id = p_id;
$$;

-- =============================================================================
-- PUBLIC WRITE RPCs (no login required, validated & audited; no direct table DML)
-- =============================================================================

create or replace function public.create_damage_report(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_op_id text;
  v_existing public.damage_reports%rowtype;
  v_tgl date;
  v_lokasi text;
  v_lokasi_key text;
  v_divisi text;
  v_et text;
  v_ec text;
  v_it text;
  v_ic text;
  v_dmg text;
  v_ket text;
  v_sp text;
  v_pr text;
  v_tk text;
  v_rep text;
  v_pic text;
  v_allow_dup boolean;
  v_new_id uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Payload tidak valid.');
  end if;

  v_op_id := nullif(btrim(coalesce(p_payload->>'opId', p_payload->>'client_op_id', '')), '');
  if v_op_id is not null then
    v_op_id := left(v_op_id, 120);
    select * into v_existing from public.damage_reports where client_op_id = v_op_id limit 1;
    if found then
      return jsonb_build_object('ok', true, 'idempotent', true, 'row', public._damage_report_json(v_existing.id));
    end if;
  end if;

  v_lokasi := public.canonical_lokasi(p_payload->>'lokasi');
  if v_lokasi is null then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Lokasi wajib diisi.');
  end if;
  v_lokasi_key := upper(regexp_replace(v_lokasi, '[^A-Za-z0-9]', '', 'g'));

  v_dmg := public.normalize_damage_type(coalesce(p_payload->>'damageType', p_payload->>'damage_type'));
  if v_dmg is null then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Jenis Kerusakan wajib diisi.');
  end if;

  begin
    v_tgl := (nullif(btrim(coalesce(p_payload->>'tanggalInspeksi', p_payload->>'tanggal_inspeksi', '')), ''))::date;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Format Tanggal Inspeksi tidak valid (YYYY-MM-DD).');
  end;
  if v_tgl is null then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Tanggal Inspeksi wajib diisi.');
  end if;

  v_divisi := upper(btrim(coalesce(p_payload->>'divisi', '')));
  if v_divisi not in ('PG2', 'FM4', 'OP2') then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Divisi tidak valid (PG2 / FM4 / OP2).');
  end if;

  v_tk := initcap(btrim(coalesce(p_payload->>'tingkat', '')));
  if v_tk not in ('Ringan', 'Sedang', 'Berat') then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Tingkat Kerusakan wajib diisi (Ringan / Sedang / Berat).');
  end if;

  v_rep := initcap(btrim(coalesce(p_payload->>'repairStatus', p_payload->>'repair_status', 'Belum')));
  if v_rep not in ('Belum', 'Sudah') then
    v_rep := 'Belum';
  end if;

  v_et := nullif(nullif(btrim(coalesce(p_payload->>'engineType', p_payload->>'engine_type', '')), ''), '-');
  v_it := nullif(nullif(btrim(coalesce(p_payload->>'irrType', p_payload->>'irr_type', '')), ''), '-');
  v_ket := btrim(coalesce(p_payload->>'keterangan', ''));
  v_sp := nullif(nullif(regexp_replace(btrim(coalesce(p_payload->>'sparepart', '')), '[\r\n]+', '; ', 'g'), ''), '-');
  v_pic := nullif(nullif(btrim(coalesce(p_payload->>'pic', '')), ''), '-');

  begin
    v_ec := public.validate_code_field(coalesce(p_payload->>'engineCode', p_payload->>'engine_code'), 4, 'Kode Engine');
    v_ic := public.validate_code_field(coalesce(p_payload->>'irrCode', p_payload->>'irr_code'), 4, 'Kode Irrigator');
    v_pr := public.validate_code_field(coalesce(p_payload->>'prNumber', p_payload->>'pr_number'), 8, 'Nomor PR / Notifikasi');
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', sqlerrm);
  end;

  v_allow_dup := coalesce((p_payload->>'allowDuplicate')::boolean, false);
  if not v_allow_dup then
    select * into v_existing
    from public.damage_reports
    where deleted_at is null
      and lokasi_key = v_lokasi_key
      and lower(damage_type) = lower(v_dmg)
      and abs(tanggal_inspeksi - v_tgl) <= 1
      and lower(regexp_replace(btrim(keterangan), '\s+', ' ', 'g')) = lower(regexp_replace(v_ket, '\s+', ' ', 'g'))
    order by reported_at desc
    limit 1;
    if found then
      return jsonb_build_object(
        'ok', false,
        'code', 'duplicate',
        'message', 'Laporan serupa sudah ada di database.',
        'existing', public._damage_report_json(v_existing.id)
      );
    end if;
  end if;

  begin
    insert into public.damage_reports (
      client_op_id, reported_at, tanggal_inspeksi, lokasi, divisi,
      engine_type, engine_code, irr_type, irr_code,
      damage_type, keterangan, sparepart, pr_number,
      tingkat, repair_status, pic, source
    ) values (
      v_op_id, now(), v_tgl, v_lokasi, v_divisi,
      v_et, v_ec, v_it, v_ic,
      v_dmg, v_ket, v_sp, v_pr,
      v_tk, v_rep, v_pic, 'web'
    )
    returning id into v_new_id;
  exception when unique_violation then
    if v_op_id is not null then
      select * into v_existing from public.damage_reports where client_op_id = v_op_id limit 1;
      if found then
        return jsonb_build_object('ok', true, 'idempotent', true, 'row', public._damage_report_json(v_existing.id));
      end if;
    end if;
    return jsonb_build_object('ok', false, 'code', 'conflict', 'message', sqlerrm);
  when others then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', sqlerrm);
  end;

  return jsonb_build_object('ok', true, 'row', public._damage_report_json(v_new_id));
end;
$$;

create or replace function public.update_damage_report(
  p_id uuid,
  p_expected_updated_at timestamptz default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cur public.damage_reports%rowtype;
  v_tgl date;
  v_lokasi text;
  v_divisi text;
  v_et text;
  v_ec text;
  v_it text;
  v_ic text;
  v_dmg text;
  v_ket text;
  v_sp text;
  v_pr text;
  v_tk text;
  v_rep text;
  v_pic text;
begin
  if p_id is null then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'ID laporan tidak valid.');
  end if;

  select * into v_cur from public.damage_reports where id = p_id for update;
  if not found or v_cur.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Laporan tidak ditemukan (mungkin sudah dihapus).');
  end if;

  if p_expected_updated_at is not null
     and date_trunc('milliseconds', v_cur.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'message', 'Laporan ini sudah diubah dari perangkat lain.',
      'current', public._damage_report_json(v_cur.id)
    );
  end if;

  v_tgl := v_cur.tanggal_inspeksi;
  if p_payload ? 'tanggalInspeksi' or p_payload ? 'tanggal_inspeksi' then
    begin
      v_tgl := (nullif(btrim(coalesce(p_payload->>'tanggalInspeksi', p_payload->>'tanggal_inspeksi', '')), ''))::date;
    exception when others then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Format Tanggal Inspeksi tidak valid.');
    end;
    if v_tgl is null then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Tanggal Inspeksi wajib diisi.');
    end if;
  end if;

  v_lokasi := v_cur.lokasi;
  if p_payload ? 'lokasi' then
    v_lokasi := public.canonical_lokasi(p_payload->>'lokasi');
    if v_lokasi is null then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Lokasi wajib diisi.');
    end if;
  end if;

  v_divisi := v_cur.divisi;
  if p_payload ? 'divisi' then
    v_divisi := upper(btrim(coalesce(p_payload->>'divisi', '')));
    if v_divisi not in ('PG2', 'FM4', 'OP2') then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Divisi tidak valid (PG2 / FM4 / OP2).');
    end if;
  end if;

  v_dmg := v_cur.damage_type;
  if p_payload ? 'damageType' or p_payload ? 'damage_type' then
    v_dmg := public.normalize_damage_type(coalesce(p_payload->>'damageType', p_payload->>'damage_type'));
    if v_dmg is null then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Jenis Kerusakan wajib diisi.');
    end if;
  end if;

  v_tk := v_cur.tingkat;
  if p_payload ? 'tingkat' then
    v_tk := initcap(btrim(coalesce(p_payload->>'tingkat', '')));
    if v_tk not in ('Ringan', 'Sedang', 'Berat') then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Tingkat Kerusakan tidak valid (Ringan / Sedang / Berat).');
    end if;
  end if;

  v_rep := v_cur.repair_status;
  if p_payload ? 'repairStatus' or p_payload ? 'repair_status' then
    v_rep := initcap(btrim(coalesce(p_payload->>'repairStatus', p_payload->>'repair_status', 'Belum')));
    if v_rep not in ('Belum', 'Sudah') then
      return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'Status Perbaikan tidak valid (Belum / Sudah).');
    end if;
  end if;

  v_et := v_cur.engine_type;
  if p_payload ? 'engineType' or p_payload ? 'engine_type' then
    v_et := nullif(nullif(btrim(coalesce(p_payload->>'engineType', p_payload->>'engine_type', '')), ''), '-');
  end if;

  v_it := v_cur.irr_type;
  if p_payload ? 'irrType' or p_payload ? 'irr_type' then
    v_it := nullif(nullif(btrim(coalesce(p_payload->>'irrType', p_payload->>'irr_type', '')), ''), '-');
  end if;

  v_ket := v_cur.keterangan;
  if p_payload ? 'keterangan' then
    v_ket := btrim(coalesce(p_payload->>'keterangan', ''));
  end if;

  v_sp := v_cur.sparepart;
  if p_payload ? 'sparepart' then
    v_sp := nullif(nullif(regexp_replace(btrim(coalesce(p_payload->>'sparepart', '')), '[\r\n]+', '; ', 'g'), ''), '-');
  end if;

  v_pic := v_cur.pic;
  if p_payload ? 'pic' then
    v_pic := nullif(nullif(btrim(coalesce(p_payload->>'pic', '')), ''), '-');
  end if;

  begin
    v_ec := case when p_payload ? 'engineCode' or p_payload ? 'engine_code'
      then public.validate_code_field(coalesce(p_payload->>'engineCode', p_payload->>'engine_code'), 4, 'Kode Engine')
      else btrim(v_cur.engine_code) end;
    v_ic := case when p_payload ? 'irrCode' or p_payload ? 'irr_code'
      then public.validate_code_field(coalesce(p_payload->>'irrCode', p_payload->>'irr_code'), 4, 'Kode Irrigator')
      else btrim(v_cur.irr_code) end;
    v_pr := case when p_payload ? 'prNumber' or p_payload ? 'pr_number'
      then public.validate_code_field(coalesce(p_payload->>'prNumber', p_payload->>'pr_number'), 8, 'Nomor PR / Notifikasi')
      else btrim(v_cur.pr_number) end;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', sqlerrm);
  end;

  begin
    update public.damage_reports set
      tanggal_inspeksi = v_tgl,
      lokasi = v_lokasi,
      divisi = v_divisi,
      engine_type = v_et,
      engine_code = v_ec,
      irr_type = v_it,
      irr_code = v_ic,
      damage_type = v_dmg,
      keterangan = v_ket,
      sparepart = v_sp,
      pr_number = v_pr,
      tingkat = v_tk,
      repair_status = v_rep,
      pic = v_pic
    where id = p_id;
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', sqlerrm);
  end;

  return jsonb_build_object('ok', true, 'row', public._damage_report_json(p_id));
end;
$$;

create or replace function public.delete_damage_report(
  p_id uuid,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cur public.damage_reports%rowtype;
begin
  if p_id is null then
    return jsonb_build_object('ok', false, 'code', 'validation', 'message', 'ID laporan tidak valid.');
  end if;

  select * into v_cur from public.damage_reports where id = p_id for update;
  if not found or v_cur.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Laporan tidak ditemukan (mungkin sudah dihapus).');
  end if;

  if p_expected_updated_at is not null
     and date_trunc('milliseconds', v_cur.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'message', 'Laporan ini sudah diubah dari perangkat lain. Muat ulang sebelum menghapus.',
      'current', public._damage_report_json(v_cur.id)
    );
  end if;

  update public.damage_reports set deleted_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

-- =============================================================================
-- SERVICE-ROLE-ONLY ATOMIC SYNC RPCs (called by Edge Function / migration scripts)
-- =============================================================================

create or replace function public.sync_installed_units(
  p_rows jsonb,
  p_trigger_type text default 'manual',
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prev integer;
  v_new integer;
  v_trig text := case when p_trigger_type in ('manual', 'cron', 'migration') then p_trigger_type else 'manual' end;
  v_now timestamptz := now();
begin
  select count(*) into v_prev from public.installed_units;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('installed_units', v_trig, 'rejected', 0, v_prev, 'Payload bukan array JSON', v_now);
    return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'Payload bukan array JSON');
  end if;

  select count(distinct nullif(btrim(r->>'lokasi_key'), '')) into v_new
  from jsonb_array_elements(p_rows) r;

  if v_new = 0 then
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('installed_units', v_trig, 'rejected', 0, v_prev, 'Data hasil parsing kosong', v_now);
    return jsonb_build_object('ok', false, 'code', 'empty', 'message', 'Data Detail Terpasang kosong — data lama dipertahankan.');
  end if;

  if not p_force and v_prev >= 10 and v_new < (v_prev * 0.5) then
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('installed_units', v_trig, 'rejected', v_new, v_prev,
            format('Respons terpotong: %s baris < 50%% dari %s baris sebelumnya', v_new, v_prev), v_now);
    return jsonb_build_object('ok', false, 'code', 'truncated',
      'message', format('Jumlah baris turun drastis (%s → %s), data lama dipertahankan.', v_prev, v_new));
  end if;

  insert into public.installed_units (
    lokasi_key, lokasi, legacy_no, sheet_row, tanggal, bengkel, wil,
    engine_type, engine_code, irr_type, irr_code, keterangan,
    status_terpasang, power, sumber_air, kode_air, synced_at
  )
  select distinct on (nullif(btrim(r->>'lokasi_key'), ''))
    nullif(btrim(r->>'lokasi_key'), ''),
    btrim(coalesce(r->>'lokasi', '')),
    nullif(btrim(coalesce(r->>'legacy_no', '')), '')::integer,
    nullif(btrim(coalesce(r->>'sheet_row', '')), '')::integer,
    nullif(btrim(coalesce(r->>'tanggal', '')), '')::date,
    nullif(btrim(coalesce(r->>'bengkel', '')), ''),
    nullif(btrim(coalesce(r->>'wil', '')), ''),
    nullif(btrim(coalesce(r->>'engine_type', '')), ''),
    nullif(btrim(coalesce(r->>'engine_code', '')), ''),
    nullif(btrim(coalesce(r->>'irr_type', '')), ''),
    nullif(btrim(coalesce(r->>'irr_code', '')), ''),
    nullif(btrim(coalesce(r->>'keterangan', '')), ''),
    coalesce(nullif(btrim(coalesce(r->>'status_terpasang', '')), ''), 'Terpasang'),
    nullif(btrim(coalesce(r->>'power', '')), '')::numeric,
    nullif(btrim(coalesce(r->>'sumber_air', '')), ''),
    nullif(btrim(coalesce(r->>'kode_air', '')), ''),
    v_now
  from jsonb_array_elements(p_rows) r
  where nullif(btrim(r->>'lokasi_key'), '') is not null
  order by nullif(btrim(r->>'lokasi_key'), ''),
           nullif(btrim(coalesce(r->>'tanggal', '')), '')::date desc nulls last,
           coalesce(nullif(btrim(coalesce(r->>'legacy_no', '')), '')::integer, 1000000000) asc
  on conflict (lokasi_key) do update set
    lokasi = excluded.lokasi,
    legacy_no = excluded.legacy_no,
    sheet_row = excluded.sheet_row,
    tanggal = excluded.tanggal,
    bengkel = excluded.bengkel,
    wil = excluded.wil,
    engine_type = excluded.engine_type,
    engine_code = excluded.engine_code,
    irr_type = excluded.irr_type,
    irr_code = excluded.irr_code,
    keterangan = excluded.keterangan,
    status_terpasang = excluded.status_terpasang,
    power = excluded.power,
    sumber_air = excluded.sumber_air,
    kode_air = excluded.kode_air,
    synced_at = excluded.synced_at;

  delete from public.installed_units where synced_at < v_now;

  insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, synced_at)
  values ('installed_units', v_trig, 'success', v_new, v_prev, v_now);

  return jsonb_build_object('ok', true, 'source', 'installed_units', 'count', v_new, 'prev_count', v_prev, 'synced_at', v_now);
end;
$$;

create or replace function public.sync_master_locations(
  p_rows jsonb,
  p_trigger_type text default 'manual',
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prev integer;
  v_new integer;
  v_trig text := case when p_trigger_type in ('manual', 'cron', 'migration') then p_trigger_type else 'manual' end;
  v_now timestamptz := now();
begin
  select count(*) into v_prev from public.master_locations;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('master_locations', v_trig, 'rejected', 0, v_prev, 'Payload bukan array JSON', v_now);
    return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'Payload bukan array JSON');
  end if;

  select count(distinct nullif(btrim(r->>'lokasi_key'), '')) into v_new
  from jsonb_array_elements(p_rows) r
  where nullif(btrim(r->>'plantation_code'), '') is not null;

  if v_new = 0 then
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('master_locations', v_trig, 'rejected', 0, v_prev, 'Data hasil parsing kosong', v_now);
    return jsonb_build_object('ok', false, 'code', 'empty', 'message', 'Data Master lokasi kosong — data lama dipertahankan.');
  end if;

  if not p_force and v_prev >= 100 and v_new < (v_prev * 0.5) then
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('master_locations', v_trig, 'rejected', v_new, v_prev,
            format('Respons terpotong: %s baris < 50%% dari %s baris sebelumnya', v_new, v_prev), v_now);
    return jsonb_build_object('ok', false, 'code', 'truncated',
      'message', format('Jumlah baris turun drastis (%s → %s), data lama dipertahankan.', v_prev, v_new));
  end if;

  insert into public.master_locations (
    lokasi_key, lokasi, plantation_code, status, kode_bibit,
    luas_aktif, luas_bruto, luas_netto,
    tgl_ubah_status, tgl_mulai_rawat, populasi_awal, populasi_akhir, tgl_panen, synced_at
  )
  select distinct on (nullif(btrim(r->>'lokasi_key'), ''))
    nullif(btrim(r->>'lokasi_key'), ''),
    btrim(coalesce(r->>'lokasi', '')),
    upper(btrim(r->>'plantation_code')),
    nullif(btrim(coalesce(r->>'status', '')), ''),
    nullif(btrim(coalesce(r->>'kode_bibit', '')), ''),
    nullif(btrim(coalesce(r->>'luas_aktif', '')), '')::numeric,
    nullif(btrim(coalesce(r->>'luas_bruto', '')), '')::numeric,
    nullif(btrim(coalesce(r->>'luas_netto', '')), '')::numeric,
    nullif(btrim(coalesce(r->>'tgl_ubah_status', '')), '')::date,
    nullif(btrim(coalesce(r->>'tgl_mulai_rawat', '')), '')::date,
    nullif(btrim(coalesce(r->>'populasi_awal', '')), '')::integer,
    nullif(btrim(coalesce(r->>'populasi_akhir', '')), '')::integer,
    nullif(btrim(coalesce(r->>'tgl_panen', '')), '')::date,
    v_now
  from jsonb_array_elements(p_rows) r
  where nullif(btrim(r->>'lokasi_key'), '') is not null
    and nullif(btrim(r->>'plantation_code'), '') is not null
  order by nullif(btrim(r->>'lokasi_key'), '')
  on conflict (lokasi_key) do update set
    lokasi = excluded.lokasi,
    plantation_code = excluded.plantation_code,
    status = excluded.status,
    kode_bibit = excluded.kode_bibit,
    luas_aktif = excluded.luas_aktif,
    luas_bruto = excluded.luas_bruto,
    luas_netto = excluded.luas_netto,
    tgl_ubah_status = excluded.tgl_ubah_status,
    tgl_mulai_rawat = excluded.tgl_mulai_rawat,
    populasi_awal = excluded.populasi_awal,
    populasi_akhir = excluded.populasi_akhir,
    tgl_panen = excluded.tgl_panen,
    synced_at = excluded.synced_at;

  delete from public.master_locations where synced_at < v_now;

  insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, synced_at)
  values ('master_locations', v_trig, 'success', v_new, v_prev, v_now);

  return jsonb_build_object('ok', true, 'source', 'master_locations', 'count', v_new, 'prev_count', v_prev, 'synced_at', v_now);
end;
$$;

-- =============================================================================
-- ROW LEVEL SECURITY & GRANTS
-- =============================================================================

alter table public.damage_reports enable row level security;
alter table public.report_audit_log enable row level security;
alter table public.installed_units enable row level security;
alter table public.master_locations enable row level security;
alter table public.form_options enable row level security;
alter table public.sync_runs enable row level security;

-- Lock down direct DML on all tables for public/anon/authenticated
revoke all on public.damage_reports from public, anon, authenticated;
revoke all on public.report_audit_log from public, anon, authenticated;
revoke all on public.installed_units from public, anon, authenticated;
revoke all on public.master_locations from public, anon, authenticated;
revoke all on public.form_options from public, anon, authenticated;
revoke all on public.sync_runs from public, anon, authenticated;

-- Public read grants (SELECT only)
grant select on public.damage_reports to anon, authenticated;
grant select on public.v_damage_reports to anon, authenticated;
grant select on public.installed_units to anon, authenticated;
grant select on public.master_locations to anon, authenticated;
grant select on public.form_options to anon, authenticated;
grant select on public.sync_runs to anon, authenticated;

-- RLS Policies (read-only)
drop policy if exists damage_reports_read_active on public.damage_reports;
create policy damage_reports_read_active
  on public.damage_reports for select
  to anon, authenticated
  using (deleted_at is null);

drop policy if exists installed_units_read_all on public.installed_units;
create policy installed_units_read_all
  on public.installed_units for select
  to anon, authenticated
  using (true);

drop policy if exists master_locations_read_all on public.master_locations;
create policy master_locations_read_all
  on public.master_locations for select
  to anon, authenticated
  using (true);

drop policy if exists form_options_read_active on public.form_options;
create policy form_options_read_active
  on public.form_options for select
  to anon, authenticated
  using (is_active = true);

drop policy if exists sync_runs_read_all on public.sync_runs;
create policy sync_runs_read_all
  on public.sync_runs for select
  to anon, authenticated
  using (true);

-- Function EXECUTE permissions
revoke all on function public._damage_report_json(uuid) from public, anon, authenticated;
revoke all on function public.audit_damage_reports() from public, anon, authenticated;
revoke all on function public.sync_installed_units(jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.sync_master_locations(jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.sync_installed_units(jsonb, text, boolean) to service_role;
grant execute on function public.sync_master_locations(jsonb, text, boolean) to service_role;

revoke all on function public.create_damage_report(jsonb) from public;
revoke all on function public.update_damage_report(uuid, timestamptz, jsonb) from public;
revoke all on function public.delete_damage_report(uuid, timestamptz) from public;
grant execute on function public.create_damage_report(jsonb) to anon, authenticated;
grant execute on function public.update_damage_report(uuid, timestamptz, jsonb) to anon, authenticated;
grant execute on function public.delete_damage_report(uuid, timestamptz) to anon, authenticated;

-- =============================================================================
-- SEED: form_options (union of form-options.json + live Response + app.js extras)
-- =============================================================================

insert into public.form_options (category, value, asset_group, sort_order) values
  -- divisi
  ('divisi', 'PG2', null, 1),
  ('divisi', 'FM4', null, 2),
  ('divisi', 'OP2', null, 3),
  -- engineType
  ('engineType', 'SPC', 'engine', 1),
  ('engineType', 'DEC', 'engine', 2),
  ('engineType', 'DED', 'engine', 3),
  ('engineType', 'DEM', 'engine', 4),
  ('engineType', 'SPE', 'engine', 5),
  ('engineType', 'SPM', 'engine', 6),
  -- irrType
  ('irrType', 'BTI', 'irrigator', 1),
  ('irrType', 'ITI', 'irrigator', 2),
  -- tingkat
  ('tingkat', 'Ringan', null, 1),
  ('tingkat', 'Sedang', null, 2),
  ('tingkat', 'Berat', null, 3),
  -- repair
  ('repair', 'Sudah', null, 1),
  ('repair', 'Belum', null, 2),
  -- pic
  ('pic', 'Internal', null, 1),
  ('pic', 'Maintenance', null, 2),
  ('pic', 'Cogen', null, 3),
  ('pic', 'Engineering', null, 4),
  ('pic', 'Sumur Bor', null, 5),
  -- damageType (from form-options.json)
  ('damageType', 'Blok Mesin', null, 1),
  ('damageType', 'Pompa Ebara', null, 2),
  ('damageType', 'Gearbox', null, 3),
  ('damageType', 'Turbin', null, 4),
  ('damageType', 'Pompa Sumur Bor', 'sumur', 5),
  ('damageType', 'Transmisi', null, 6),
  ('damageType', 'Dinamo', null, 7),
  ('damageType', 'Prodo', null, 8),
  ('damageType', 'Gun', null, 9),
  ('damageType', 'HM', null, 10),
  ('damageType', 'RPM', null, 11),
  ('damageType', 'Flowmeter', null, 12),
  ('damageType', 'Hidrolik', null, 13),
  ('damageType', 'Pipa PE', null, 14),
  ('damageType', 'Filter', null, 15),
  ('damageType', 'Selang', null, 16),
  ('damageType', 'Rantai', null, 17),
  ('damageType', 'Impeler', null, 18),
  ('damageType', 'Radiator', null, 19),
  ('damageType', 'Panel Listrik', null, 20),
  ('damageType', 'Electromotor', null, 21),
  ('damageType', 'Tangki Solar', null, 22),
  ('damageType', 'Sproket', null, 23),
  ('damageType', 'Knalpot', null, 24),
  ('damageType', 'Aki', null, 25),
  ('damageType', 'Box Panel', null, 26),
  ('damageType', 'Ban', null, 27),
  -- damageType extras from live Response & app.js
  ('damageType', 'Chasis', 'engine', 28),
  ('damageType', 'Drawbar', 'irrigator', 29),
  ('damageType', 'Gearbox Sumur', 'sumur', 30),
  ('damageType', 'Gland Packing', 'sumur', 31),
  ('damageType', 'Pipa Kolom', 'sumur', 32),
  ('damageType', 'Baut Kolom', 'sumur', 33),
  ('damageType', 'As Kolom', 'sumur', 34)
on conflict (category, value) do update set
  asset_group = excluded.asset_group,
  sort_order = excluded.sort_order;
