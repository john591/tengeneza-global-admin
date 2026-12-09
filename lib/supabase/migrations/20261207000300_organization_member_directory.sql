drop function if exists public.get_organization_member_directory(uuid);

create function public.get_organization_member_directory(
  p_organization_id uuid
)
returns table (
  user_id uuid,
  user_email text,
  full_name text,
  telephone text,
  membership_status text,
  is_primary_admin boolean,
  joined_at timestamptz,
  role text
)
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select
    om.user_id,
    coalesce(u.email, '')::text,
    coalesce(nullif(p.nom, ''), nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), u.email, 'Unknown user')::text,
    p.telephone,
    om.status,
    om.is_primary_admin,
    om.joined_at,
    coalesce(member_roles.roles, p.role, 'Member')::text
  from public.organization_members as om
  left join auth.users as u on u.id = om.user_id
  left join public.profiles as p on p.id = om.user_id
  left join lateral (
    select string_agg(distinct ur.role, ', ' order by ur.role) as roles
    from public.user_roles as ur
    where ur.user_id = om.user_id
      and ur.organization_id = om.organization_id
      and ur.revoked_at is null
  ) as member_roles on true
  where om.organization_id = p_organization_id
    and public.is_active_superuser()
  order by om.created_at desc;
$$;

revoke all on function public.get_organization_member_directory(uuid) from public;
grant execute on function public.get_organization_member_directory(uuid) to authenticated;

notify pgrst, 'reload schema';
