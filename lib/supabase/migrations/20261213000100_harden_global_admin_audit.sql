-- Hardens the Global Admin audit trail:
--   1. append-only (no update/delete/truncate, even for the SQL editor),
--   2. SQL editor statements and auth.users changes can be recorded ('SQL' action),
--   3. service-role writes are attributed to the acting admin (x-admin-actor header),
--   4. sensitive keys are redacted from stored row snapshots,
--   5. the SQL editor refuses statements that tamper with the audit objects.

alter table public.global_admin_audit_logs
  drop constraint if exists global_admin_audit_logs_action_check;
alter table public.global_admin_audit_logs
  add constraint global_admin_audit_logs_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'SQL'));

create index if not exists global_admin_audit_logs_actor_idx
  on public.global_admin_audit_logs (actor_user_id, occurred_at desc);

-- 1. Append-only -----------------------------------------------------------
create or replace function public.global_admin_audit_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'Audit logs are append-only.' using errcode = '42501';
end;
$$;

drop trigger if exists global_admin_audit_immutable_row on public.global_admin_audit_logs;
create trigger global_admin_audit_immutable_row
  before update or delete on public.global_admin_audit_logs
  for each row execute function public.global_admin_audit_immutable();

drop trigger if exists global_admin_audit_immutable_truncate on public.global_admin_audit_logs;
create trigger global_admin_audit_immutable_truncate
  before truncate on public.global_admin_audit_logs
  for each statement execute function public.global_admin_audit_immutable();

revoke all on function public.global_admin_audit_immutable() from public, anon, authenticated;

-- 4. Redaction -------------------------------------------------------------
create or replace function public.global_admin_audit_redact(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when p_data is null or jsonb_typeof(p_data) <> 'object' then p_data
    else coalesce(
      (select jsonb_object_agg(key, value)
         from jsonb_each(p_data)
        where key !~* '(token|secret|password|hash|otp)'),
      '{}'::jsonb)
  end;
$$;

-- 3. Actor attribution + redaction in the capture trigger ------------------
create or replace function public.capture_global_admin_audit_log()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_record jsonb;
  v_record_key jsonb;
  v_actor uuid := auth.uid();
begin
  if v_actor is null and auth.role() = 'service_role' then
    begin
      v_actor := nullif(current_setting('request.headers', true)::jsonb ->> 'x-admin-actor', '')::uuid;
    exception when others then
      v_actor := null;
    end;
  end if;

  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  v_record := coalesce(v_new, v_old);
  v_record_key := jsonb_strip_nulls(jsonb_build_object(
    'id', v_record ->> 'id',
    'code', v_record ->> 'code',
    'organization_id', v_record ->> 'organization_id',
    'user_id', v_record ->> 'user_id',
    'province_id', v_record ->> 'province_id',
    'commune_id', v_record ->> 'commune_id'
  ));

  insert into public.global_admin_audit_logs (
    actor_user_id, action, table_schema, table_name, record_key, old_data, new_data
  ) values (
    v_actor, tg_op, tg_table_schema, tg_table_name, v_record_key,
    public.global_admin_audit_redact(v_old), public.global_admin_audit_redact(v_new)
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.capture_global_admin_audit_log() from public, anon, authenticated;

-- 5. SQL editor tamper guard ----------------------------------------------
create or replace function public.global_admin_execute_sql(p_query text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
set statement_timeout = '15s'
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_row record;
  v_rows jsonb := '[]'::jsonb;
  v_row_count bigint := 0;
  v_truncated boolean := false;
  v_returns_rows boolean;
begin
  if auth.uid() is null or not coalesce(public.is_active_superuser(), false) then
    raise exception 'Active Global Admin access is required.' using errcode = '42501';
  end if;
  if v_query = '' then
    raise exception 'Enter a SQL statement.' using errcode = '22023';
  end if;
  if length(v_query) > 50000 then
    raise exception 'SQL statements are limited to 50,000 characters.' using errcode = '22023';
  end if;

  -- Defence in depth (not a sandbox): block attempts to disable or bypass
  -- audit triggers, or to alter the audit objects with anything but a plain read.
  if v_query ~* '(session_replication_role|disable[[:space:]]+trigger)' then
    raise exception 'Disabling triggers or changing the replication role is not allowed in the SQL editor.' using errcode = '42501';
  end if;
  if v_query ~* '(global_admin_audit|capture_global_admin_audit_log)'
     and (v_query !~* '^(select|table|show|explain)([[:space:]]|$)'
          or rtrim(v_query, E'; \n\t') ~ ';') then
    raise exception 'The audit log is read-only in the SQL editor.' using errcode = '42501';
  end if;

  v_returns_rows := v_query ~* '^(select|with|values|table|show|explain)([[:space:]]|$)'
    or (
      v_query ~* '^(insert|update|delete|merge)([[:space:]]|$)'
      and v_query ~* 'returning([[:space:]]|$)'
    );

  if v_returns_rows then
    for v_row in execute v_query loop
      if v_row_count < 500 then
        v_rows := v_rows || jsonb_build_array(to_jsonb(v_row));
        v_row_count := v_row_count + 1;
      else
        v_truncated := true;
        exit;
      end if;
    end loop;
    return jsonb_build_object(
      'kind', 'rows',
      'rows', v_rows,
      'rowCount', v_row_count,
      'truncated', v_truncated
    );
  end if;

  execute v_query;
  get diagnostics v_row_count = row_count;
  return jsonb_build_object(
    'kind', 'command',
    'rowsAffected', v_row_count
  );
end;
$$;

revoke all on function public.global_admin_execute_sql(text) from public, anon;
grant execute on function public.global_admin_execute_sql(text) to authenticated;

notify pgrst, 'reload schema';
