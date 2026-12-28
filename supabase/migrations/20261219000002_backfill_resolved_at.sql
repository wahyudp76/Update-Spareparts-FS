-- =============================================================================
-- Backfill resolved_at for migrated damage reports
-- -----------------------------------------------------------------------------
-- BUG: the lifecycle trigger `handle_damage_report_lifecycle` only sets
-- `resolved_at` for rows with source <> 'sheet_migration'. As a result, the
-- 1095 historical reports migrated from the Google Sheet that have
-- `repair_status = 'Sudah'` were left with `resolved_at IS NULL`. Every MTTR /
-- "time to resolve" metric computed off `resolved_at` was therefore broken.
--
-- FIX: backfill `resolved_at` for all active (non-deleted) migrated reports
-- that are already marked Sudah. We use `reported_at` as the resolution proxy
-- because the original resolution timestamp was not captured during migration.
-- New/edited reports going forward are handled correctly by the existing
-- trigger (source = 'web' / 'import').
--
-- Safe to re-run: the WHERE clause guards against already-resolved rows.
-- =============================================================================

create or replace function public.backfill_resolved_at_migrated()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_count int;
begin
    update public.damage_reports
       set resolved_at = reported_at
      where source = 'sheet_migration'
        and repair_status = 'Sudah'
        and resolved_at is null
        and deleted_at is null;

    get diagnostics v_count = row_count;
    return v_count;
end;
$$;

-- Run the backfill and log it in the audit log (no report rows touched, so no
-- per-row audit trigger fires; record it manually for traceability).
do $$
declare
    v_n int;
begin
    v_n := public.backfill_resolved_at_migrated();
    insert into public.sync_runs (source, trigger_type, status, row_count, prev_row_count, error_message, synced_at)
    values ('damage_reports', 'migration', 'success', v_n, null,
            format('Backfill resolved_at untuk %s laporan sheet_migration yang Sudah', v_n), now());
end;
$$;

-- Drop the helper (one-shot migration).
drop function public.backfill_resolved_at_migrated();
