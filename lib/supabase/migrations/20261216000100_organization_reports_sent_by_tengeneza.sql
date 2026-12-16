-- organization_reports holds the reports the Tengeneza team sends to an
-- institution (listed as "sent by Tengeneza" on its Reports page in the Core
-- Platform). Global Admin uploads reports prepared outside the system, in PDF
-- and/or Excel: monthly, annual or special (OTHER) reports.
-- The table (core-platform/supabase/organization_reports.sql) only allowed MONTHLY.

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.organization_reports'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%kind%'
  loop
    execute format('alter table public.organization_reports drop constraint %I', constraint_name);
  end loop;
end;
$$;

alter table public.organization_reports
  add constraint organization_reports_kind_check check (kind in ('MONTHLY', 'ANNUAL', 'OTHER'));

-- A report needs at least one file.
alter table public.organization_reports
  drop constraint if exists organization_reports_has_file;
alter table public.organization_reports
  add constraint organization_reports_has_file check (pdf_path is not null or xlsx_path is not null) not valid;

alter table public.organization_reports
  drop constraint if exists organization_reports_period_order;
alter table public.organization_reports
  add constraint organization_reports_period_order check (period_end >= period_start) not valid;

comment on table public.organization_reports is
  'Reports (PDF and/or Excel) sent by the Tengeneza team to each institution.';
