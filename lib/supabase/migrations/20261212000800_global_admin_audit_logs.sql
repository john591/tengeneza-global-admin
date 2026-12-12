create table if not exists public.global_admin_audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_user_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  table_schema text not null,
  table_name text not null,
  record_key jsonb not null default '{}'::jsonb,
  old_data jsonb,
  new_data jsonb
);

create index if not exists global_admin_audit_logs_occurred_at_idx
  on public.global_admin_audit_logs (occurred_at desc);

alter table public.global_admin_audit_logs enable row level security;
drop policy if exists "Active superusers can read audit logs" on public.global_admin_audit_logs;
create policy "Active superusers can read audit logs"
  on public.global_admin_audit_logs for select to authenticated
  using (public.is_active_superuser());
revoke all on public.global_admin_audit_logs from public, anon, authenticated;
grant select on public.global_admin_audit_logs to authenticated;
grant select, insert on public.global_admin_audit_logs to service_role;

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
begin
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
    auth.uid(), tg_op, tg_table_schema, tg_table_name, v_record_key, v_old, v_new
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'organizations',
    'organization_members',
    'organization_invitations',
    'user_roles',
    'global_admins',
    'countries',
    'organization_provinces',
    'organization_communes'
  ];
begin
  foreach v_table in array v_tables loop
    if to_regclass(format('public.%I', v_table)) is not null then
      execute format('drop trigger if exists global_admin_audit_trigger on public.%I', v_table);
      execute format(
        'create trigger global_admin_audit_trigger after insert or update or delete on public.%I for each row execute function public.capture_global_admin_audit_log()',
        v_table
      );
    end if;
  end loop;
end;
$$;

revoke all on function public.capture_global_admin_audit_log() from public, anon, authenticated;

notify pgrst, 'reload schema';
