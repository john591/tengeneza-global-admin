-- User Management: role assignment, role revocation and membership status
-- changes, each in ONE transaction with row locks.
-- Requires 20261213000200 (public.assert_org_superuser).
-- Errors carry stable codes in the message (USER_*, ORG_*, ROLE_*, MEMBER_*).

create or replace function public.assign_organization_roles(
  p_user_id uuid,
  p_organization_id uuid,
  p_roles text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_roles text[];
  v_status text;
  v_membership record;
  v_primary boolean;
  v_added integer := 0;
begin
  perform public.assert_org_superuser();

  select coalesce(array_agg(distinct upper(btrim(r))), '{}') into v_roles
  from unnest(coalesce(p_roles, '{}')) r where btrim(r) <> '';
  if cardinality(v_roles) = 0
     or exists (select 1 from unnest(v_roles) r where r !~ '^[A-Z][A-Z0-9_]{1,49}$') then
    raise exception 'ROLE_INVALID';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'USER_NOT_FOUND';
  end if;

  -- Locking the organization serializes concurrent primary-admin assignments.
  select status into v_status from public.organizations where id = p_organization_id for update;
  if not found then raise exception 'ORG_NOT_FOUND'; end if;
  if v_status <> 'ACTIVE' then raise exception 'ORG_NOT_ACTIVE'; end if;

  v_primary := 'ORG_ADMIN' = any (v_roles);
  if v_primary and exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id and is_primary_admin
      and status = 'ACTIVE' and user_id <> p_user_id
  ) then
    raise exception 'PRIMARY_ADMIN_EXISTS';
  end if;

  select id, status into v_membership
  from public.organization_members
  where organization_id = p_organization_id and user_id = p_user_id
  for update;
  if found and v_membership.status <> 'ACTIVE' then raise exception 'MEMBER_INACTIVE'; end if;

  if not found then
    insert into public.organization_members (organization_id, user_id, status, is_primary_admin, invited_by, joined_at)
    values (p_organization_id, p_user_id, 'ACTIVE', v_primary, auth.uid(), now());
  elsif v_primary then
    update public.organization_members set is_primary_admin = true where id = v_membership.id;
  end if;

  insert into public.user_roles (user_id, scope, role, organization_id, assigned_by)
  select p_user_id, 'ORGANIZATION', r, p_organization_id, auth.uid()
  from unnest(v_roles) r
  where not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_user_id and ur.organization_id = p_organization_id
      and upper(ur.role) = r and ur.revoked_at is null
  );
  get diagnostics v_added = row_count;

  return jsonb_build_object('added', v_added);
end;
$$;

create or replace function public.revoke_organization_role(p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role record;
begin
  perform public.assert_org_superuser();

  select id, user_id, organization_id, scope, role into v_role
  from public.user_roles where id = p_role_id and revoked_at is null
  for update;
  if not found then raise exception 'ROLE_NOT_FOUND'; end if;
  if v_role.scope <> 'ORGANIZATION' or v_role.organization_id is null then
    raise exception 'ROLE_NOT_ORGANIZATION';
  end if;

  update public.user_roles set revoked_at = now() where id = p_role_id;

  if upper(v_role.role) = 'ORG_ADMIN' and not exists (
    select 1 from public.user_roles
    where user_id = v_role.user_id and organization_id = v_role.organization_id
      and upper(role) = 'ORG_ADMIN' and revoked_at is null
  ) then
    update public.organization_members set is_primary_admin = false
    where organization_id = v_role.organization_id and user_id = v_role.user_id;
  end if;
end;
$$;

create or replace function public.set_organization_member_status(
  p_membership_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member record;
  v_org_status text;
begin
  perform public.assert_org_superuser();
  if p_status is null or p_status not in ('ACTIVE', 'SUSPENDED', 'REMOVED') then
    raise exception 'MEMBER_INVALID_STATUS';
  end if;

  select id, user_id, organization_id into v_member
  from public.organization_members where id = p_membership_id
  for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;

  if p_status = 'ACTIVE' then
    select status into v_org_status from public.organizations where id = v_member.organization_id;
    if v_org_status is distinct from 'ACTIVE' then raise exception 'ORG_NOT_ACTIVE'; end if;
  else
    update public.user_roles set revoked_at = now()
    where user_id = v_member.user_id and organization_id = v_member.organization_id and revoked_at is null;
  end if;

  update public.organization_members
     set status = p_status,
         is_primary_admin = case when p_status = 'ACTIVE' then is_primary_admin else false end
   where id = p_membership_id;
end;
$$;

-- Global Admin access. The table lock serializes concurrent changes so two
-- admins cannot suspend each other and leave the platform without one.
create or replace function public.set_global_admin_status(
  p_user_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
begin
  perform public.assert_org_superuser();
  if p_status is null or p_status not in ('ACTIVE', 'SUSPENDED', 'REMOVED') then
    raise exception 'GLOBAL_ADMIN_INVALID_STATUS';
  end if;
  if p_user_id = auth.uid() and p_status <> 'ACTIVE' then
    raise exception 'GLOBAL_ADMIN_SELF';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'USER_NOT_FOUND';
  end if;

  lock table public.global_admins in share row exclusive mode;
  select status into v_current from public.global_admins where user_id = p_user_id;

  if p_status <> 'ACTIVE' and v_current = 'ACTIVE' and not exists (
    select 1 from public.global_admins where status = 'ACTIVE' and user_id <> p_user_id
  ) then
    raise exception 'GLOBAL_ADMIN_LAST';
  end if;

  if p_status = 'REMOVED' then
    delete from public.global_admins where user_id = p_user_id;
  else
    insert into public.global_admins (user_id, status, created_by)
    values (p_user_id, p_status, auth.uid())
    on conflict (user_id) do update set status = excluded.status;
  end if;
end;
$$;

-- Paginated, searchable account directory. auth.admin.listUsers cannot
-- search, so the dashboard reads auth.users through this superuser-only RPC.
-- p_ids restricts the result to known accounts (used to name role holders).
create or replace function public.list_platform_users(
  p_search text default null,
  p_status text default null,
  p_limit integer default 25,
  p_offset integer default 0,
  p_ids uuid[] default null
)
returns table (
  id uuid,
  email text,
  full_name text,
  organization_name text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed_at timestamptz,
  banned_until timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform public.assert_org_superuser();
  if p_status is not null and p_status not in ('ACTIVE', 'PENDING', 'DISABLED') then
    raise exception 'USER_INVALID_FILTER';
  end if;
  if v_search is not null then
    v_search := '%' || replace(replace(replace(left(v_search, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select u.id,
         u.email::text,
         nullif(u.raw_user_meta_data ->> 'full_name', ''),
         nullif(u.raw_user_meta_data ->> 'organization_name', ''),
         u.created_at,
         u.last_sign_in_at,
         u.email_confirmed_at,
         u.banned_until,
         count(*) over ()
  from auth.users u
  where u.deleted_at is null
    and (p_ids is null or u.id = any (p_ids))
    and (v_search is null
         or u.email ilike v_search
         or (u.raw_user_meta_data ->> 'full_name') ilike v_search
         or u.id::text = btrim(p_search))
    and (p_status is null
         or (p_status = 'DISABLED' and u.banned_until > now())
         or (p_status = 'PENDING' and coalesce(u.banned_until <= now(), true) and u.email_confirmed_at is null)
         or (p_status = 'ACTIVE' and coalesce(u.banned_until <= now(), true) and u.email_confirmed_at is not null))
  order by u.created_at desc, u.id
  limit least(greatest(coalesce(p_limit, 25), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke all on function public.assign_organization_roles(uuid, uuid, text[]) from public, anon;
grant execute on function public.assign_organization_roles(uuid, uuid, text[]) to authenticated;
revoke all on function public.revoke_organization_role(uuid) from public, anon;
grant execute on function public.revoke_organization_role(uuid) to authenticated;
revoke all on function public.set_organization_member_status(uuid, text) from public, anon;
grant execute on function public.set_organization_member_status(uuid, text) to authenticated;

revoke all on function public.set_global_admin_status(uuid, text) from public, anon;
grant execute on function public.set_global_admin_status(uuid, text) to authenticated;

revoke all on function public.list_platform_users(text, text, integer, integer, uuid[]) from public, anon;
grant execute on function public.list_platform_users(text, text, integer, integer, uuid[]) to authenticated;

notify pgrst, 'reload schema';
