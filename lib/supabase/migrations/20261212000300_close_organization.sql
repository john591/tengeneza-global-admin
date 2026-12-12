create or replace function public.close_organization(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_active_superuser() then
    raise exception 'Superuser access is required' using errcode = '42501';
  end if;

  perform 1
  from public.organizations
  where id = p_organization_id
  for update;

  if not found then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;

  update public.organizations
  set status = 'CLOSED', updated_at = now()
  where id = p_organization_id;

  update public.organization_members
  set status = 'SUSPENDED', is_primary_admin = false
  where organization_id = p_organization_id
    and status <> 'REMOVED';

  update public.user_roles
  set revoked_at = coalesce(revoked_at, now())
  where organization_id = p_organization_id
    and revoked_at is null;

  delete from public.organization_communes
  where organization_id = p_organization_id;

  delete from public.organization_provinces
  where organization_id = p_organization_id;
end;
$$;

revoke all on function public.close_organization(uuid) from public;
grant execute on function public.close_organization(uuid) to authenticated;

notify pgrst, 'reload schema';
