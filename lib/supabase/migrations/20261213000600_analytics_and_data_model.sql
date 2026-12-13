-- Analytics aggregates, a richer schema model, and a read-only mode for the
-- SQL editor. Requires 20261213000100 (audit hardening).

-- Analytics -----------------------------------------------------------------
-- Every figure is aggregated in the database: the dashboard never downloads
-- whole tables to count them.
create or replace function public.global_admin_analytics(p_months integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_months integer := least(greatest(coalesce(p_months, 12), 3), 36);
  v_start timestamptz := date_trunc('month', now()) - make_interval(months => v_months - 1);
  v_result jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_superuser(), false) then
    raise exception 'Active Global Admin access is required.' using errcode = '42501';
  end if;

  with months as (
    select generate_series(v_start, date_trunc('month', now()), interval '1 month') as month
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'months', v_months,
    'users', (
      select jsonb_build_object(
        'total', count(*),
        'confirmed', count(*) filter (where email_confirmed_at is not null),
        'disabled', count(*) filter (where banned_until > now()),
        'activeLast30Days', count(*) filter (where last_sign_in_at >= now() - interval '30 days'),
        'neverSignedIn', count(*) filter (where last_sign_in_at is null),
        'newLast30Days', count(*) filter (where created_at >= now() - interval '30 days'),
        'newPrevious30Days', count(*) filter (where created_at >= now() - interval '60 days' and created_at < now() - interval '30 days')
      )
      from auth.users where deleted_at is null
    ),
    'globalAdmins', (select count(*) from public.global_admins where status = 'ACTIVE'),
    'organizations', (
      select jsonb_build_object(
        'total', count(*),
        'newLast30Days', count(*) filter (where created_at >= now() - interval '30 days'),
        'newPrevious30Days', count(*) filter (where created_at >= now() - interval '60 days' and created_at < now() - interval '30 days'),
        'byStatus', coalesce((
          select jsonb_object_agg(status, total) from (
            select upper(status) as status, count(*) as total from public.organizations group by 1
          ) s
        ), '{}'::jsonb)
      )
      from public.organizations
    ),
    'countries', (
      select jsonb_build_object(
        'configured', count(*),
        'withInstitutions', count(*) filter (where exists (
          select 1 from public.organizations o where btrim(o.country_code) = btrim(c.code)
        ))
      )
      from public.countries c
    ),
    'topCountries', coalesce((
      select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'count', total) order by total desc, name)
      from (
        select btrim(o.country_code) as code, coalesce(min(c.name), btrim(o.country_code)) as name, count(*) as total
        from public.organizations o
        left join public.countries c on btrim(c.code) = btrim(o.country_code)
        where o.country_code is not null
        group by 1
        order by total desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'memberships', coalesce((
      select jsonb_object_agg(status, total) from (
        select upper(status) as status, count(*) as total from public.organization_members group by 1
      ) s
    ), '{}'::jsonb),
    'invitations', coalesce((
      select jsonb_object_agg(status, total) from (
        select upper(status) as status, count(*) as total from public.organization_invitations group by 1
      ) s
    ), '{}'::jsonb),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('role', role, 'count', total) order by total desc, role)
      from (
        select upper(role) as role, count(*) as total
        from public.user_roles where revoked_at is null group by 1
      ) r
    ), '[]'::jsonb),
    'series', (
      select jsonb_agg(jsonb_build_object(
        'month', to_char(m.month, 'YYYY-MM'),
        'organizations', (select count(*) from public.organizations o where o.created_at >= m.month and o.created_at < m.month + interval '1 month'),
        'users', (select count(*) from auth.users u where u.deleted_at is null and u.created_at >= m.month and u.created_at < m.month + interval '1 month'),
        'invitations', (select count(*) from public.organization_invitations i where i.created_at >= m.month and i.created_at < m.month + interval '1 month')
      ) order by m.month)
      from months m
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.global_admin_analytics(integer) from public, anon;
grant execute on function public.global_admin_analytics(integer) to authenticated;

-- Data model ----------------------------------------------------------------
-- Reads pg_catalog directly (information_schema is slow and hides tables the
-- caller does not own). Adds what an administrator needs to judge a table:
-- RLS state and policy count, estimated rows, size, indexes and comments.
create or replace function public.global_admin_get_data_model()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_model jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_superuser(), false) then
    raise exception 'Active Global Admin access is required.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'databaseName', current_database(),
    'generatedAt', now(),
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'schema', ns.nspname,
        'name', cls.relname,
        'comment', pg_catalog.obj_description(cls.oid, 'pg_class'),
        'rlsEnabled', cls.relrowsecurity,
        'rlsForced', cls.relforcerowsecurity,
        'policyCount', (select count(*) from pg_catalog.pg_policy pol where pol.polrelid = cls.oid),
        'estimatedRows', greatest(cls.reltuples, 0)::bigint,
        'sizeBytes', pg_catalog.pg_total_relation_size(cls.oid),
        'indexes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', idx_cls.relname,
            'unique', idx.indisunique,
            'primary', idx.indisprimary,
            'definition', pg_catalog.pg_get_indexdef(idx.indexrelid)
          ) order by idx_cls.relname)
          from pg_catalog.pg_index idx
          join pg_catalog.pg_class idx_cls on idx_cls.oid = idx.indexrelid
          where idx.indrelid = cls.oid
        ), '[]'::jsonb),
        'columns', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', att.attname,
            'type', pg_catalog.format_type(att.atttypid, att.atttypmod),
            'nullable', not att.attnotnull,
            'defaultValue', pg_catalog.pg_get_expr(def.adbin, def.adrelid),
            'comment', pg_catalog.col_description(cls.oid, att.attnum),
            'primaryKey', exists (
              select 1 from pg_catalog.pg_constraint pk
              where pk.conrelid = cls.oid and pk.contype = 'p' and att.attnum = any (pk.conkey)
            ),
            'unique', exists (
              select 1 from pg_catalog.pg_constraint uq
              where uq.conrelid = cls.oid and uq.contype = 'u' and uq.conkey = array[att.attnum]
            )
          ) order by att.attnum)
          from pg_catalog.pg_attribute att
          left join pg_catalog.pg_attrdef def on def.adrelid = att.attrelid and def.adnum = att.attnum
          where att.attrelid = cls.oid and att.attnum > 0 and not att.attisdropped
        ), '[]'::jsonb)
      ) order by ns.nspname, cls.relname)
      from pg_catalog.pg_class cls
      join pg_catalog.pg_namespace ns on ns.oid = cls.relnamespace
      where cls.relkind in ('r', 'p')
        and not cls.relispartition
        and ns.nspname not in ('pg_catalog', 'information_schema')
        and ns.nspname not like 'pg_toast%'
        and ns.nspname not like 'pg_temp_%'
    ), '[]'::jsonb),
    'relationships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', fk.constraint_name,
        'sourceSchema', fk.source_schema,
        'sourceTable', fk.source_table,
        'sourceColumns', fk.source_columns,
        'targetSchema', fk.target_schema,
        'targetTable', fk.target_table,
        'targetColumns', fk.target_columns,
        'onDelete', fk.on_delete
      ) order by fk.source_schema, fk.source_table, fk.constraint_name)
      from (
        select
          con.conname as constraint_name,
          source_ns.nspname as source_schema,
          source_table.relname as source_table,
          target_ns.nspname as target_schema,
          target_table.relname as target_table,
          case con.confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' when 'r' then 'RESTRICT' else 'NO ACTION' end as on_delete,
          jsonb_agg(source_column.attname order by source_key.ordinality) as source_columns,
          jsonb_agg(target_column.attname order by source_key.ordinality) as target_columns
        from pg_catalog.pg_constraint con
        join pg_catalog.pg_class source_table on source_table.oid = con.conrelid
        join pg_catalog.pg_namespace source_ns on source_ns.oid = source_table.relnamespace
        join pg_catalog.pg_class target_table on target_table.oid = con.confrelid
        join pg_catalog.pg_namespace target_ns on target_ns.oid = target_table.relnamespace
        cross join lateral unnest(con.conkey) with ordinality as source_key(attnum, ordinality)
        join lateral unnest(con.confkey) with ordinality as target_key(attnum, ordinality)
          on target_key.ordinality = source_key.ordinality
        join pg_catalog.pg_attribute source_column
          on source_column.attrelid = source_table.oid and source_column.attnum = source_key.attnum
        join pg_catalog.pg_attribute target_column
          on target_column.attrelid = target_table.oid and target_column.attnum = target_key.attnum
        where con.contype = 'f'
          and source_ns.nspname not in ('pg_catalog', 'information_schema')
          and source_ns.nspname not like 'pg_toast%'
          and source_ns.nspname not like 'pg_temp_%'
        group by con.oid, con.conname, con.confdeltype, source_ns.nspname, source_table.relname, target_ns.nspname, target_table.relname
      ) fk
    ), '[]'::jsonb)
  ) into v_model;

  return v_model;
end;
$$;

revoke all on function public.global_admin_get_data_model() from public, anon;
grant execute on function public.global_admin_get_data_model() to authenticated;

-- SQL editor ----------------------------------------------------------------
-- Replaces global_admin_execute_sql(text) with a version that defaults to a
-- READ ONLY transaction. Writes need p_read_only = false, which the dashboard
-- only sends after an explicit confirmation. The single-argument overload is
-- dropped so PostgREST cannot resolve an ambiguous call.
drop function if exists public.global_admin_execute_sql(text);

create or replace function public.global_admin_execute_sql(p_query text, p_read_only boolean default true)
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
  v_started timestamptz := clock_timestamp();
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
  if v_query ~* '(session_replication_role|disable[[:space:]]+trigger|transaction_read_only|default_transaction_read_only)' then
    raise exception 'Changing triggers, the replication role or the transaction mode is not allowed in the SQL editor.' using errcode = '42501';
  end if;
  if v_query ~* '(global_admin_audit|capture_global_admin_audit_log)'
     and (v_query !~* '^(select|table|show|explain)([[:space:]]|$)'
          or rtrim(v_query, E'; \n\t') ~ ';') then
    raise exception 'The audit log is read-only in the SQL editor.' using errcode = '42501';
  end if;

  if coalesce(p_read_only, true) then
    -- Switching an open transaction to read-only is always allowed; any write
    -- inside the statement then fails with SQLSTATE 25006.
    perform pg_catalog.set_config('transaction_read_only', 'on', true);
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
      'truncated', v_truncated,
      'durationMs', round(extract(epoch from clock_timestamp() - v_started) * 1000)
    );
  end if;

  execute v_query;
  get diagnostics v_row_count = row_count;
  return jsonb_build_object(
    'kind', 'command',
    'rowsAffected', v_row_count,
    'durationMs', round(extract(epoch from clock_timestamp() - v_started) * 1000)
  );
end;
$$;

revoke all on function public.global_admin_execute_sql(text, boolean) from public, anon;
grant execute on function public.global_admin_execute_sql(text, boolean) to authenticated;

notify pgrst, 'reload schema';
