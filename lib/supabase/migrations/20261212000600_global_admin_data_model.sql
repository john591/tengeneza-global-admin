create or replace function public.global_admin_get_data_model()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_model jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_superuser(), false) then
    raise exception 'Active Global Admin access is required.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'databaseName', current_database(),
    'tables', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'schema', t.table_schema,
          'name', t.table_name,
          'columns', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'name', c.column_name,
                'type', c.data_type,
                'nullable', c.is_nullable = 'YES',
                'defaultValue', c.column_default,
                'primaryKey', exists (
                  select 1
                  from information_schema.table_constraints pk
                  join information_schema.key_column_usage pkc
                    on pk.constraint_catalog = pkc.constraint_catalog
                   and pk.constraint_schema = pkc.constraint_schema
                   and pk.constraint_name = pkc.constraint_name
                   and pk.table_schema = pkc.table_schema
                   and pk.table_name = pkc.table_name
                  where pk.constraint_type = 'PRIMARY KEY'
                    and pk.table_schema = c.table_schema
                    and pk.table_name = c.table_name
                    and pkc.column_name = c.column_name
                )
              ) order by c.ordinal_position
            )
            from information_schema.columns c
            where c.table_schema = t.table_schema
              and c.table_name = t.table_name
          ), '[]'::jsonb)
        ) order by t.table_schema, t.table_name
      )
      from information_schema.tables t
      where t.table_type = 'BASE TABLE'
        and t.table_schema not in ('pg_catalog', 'information_schema')
        and t.table_schema not like 'pg_toast%'
        and t.table_schema not like 'pg_temp_%'
    ), '[]'::jsonb),
    'relationships', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'name', fk.constraint_name,
          'sourceSchema', fk.source_schema,
          'sourceTable', fk.source_table,
          'sourceColumns', fk.source_columns,
          'targetSchema', fk.target_schema,
          'targetTable', fk.target_table,
          'targetColumns', fk.target_columns
        ) order by fk.source_schema, fk.source_table, fk.constraint_name
      )
      from (
        select
          con.oid as constraint_oid,
          con.conname as constraint_name,
          source_ns.nspname as source_schema,
          source_table.relname as source_table,
          target_ns.nspname as target_schema,
          target_table.relname as target_table,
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
          on source_column.attrelid = source_table.oid
         and source_column.attnum = source_key.attnum
        join pg_catalog.pg_attribute target_column
          on target_column.attrelid = target_table.oid
         and target_column.attnum = target_key.attnum
        where con.contype = 'f'
          and source_ns.nspname not in ('pg_catalog', 'information_schema')
          and source_ns.nspname not like 'pg_toast%'
          and source_ns.nspname not like 'pg_temp_%'
        group by
          con.oid,
          con.conname,
          source_ns.nspname,
          source_table.relname,
          target_ns.nspname,
          target_table.relname
      ) fk
    ), '[]'::jsonb)
  ) into v_model;

  return v_model;
end;
$$;

revoke all on function public.global_admin_get_data_model() from public, anon;
grant execute on function public.global_admin_get_data_model() to authenticated;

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
