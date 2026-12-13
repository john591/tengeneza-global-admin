-- Transactional institution management.
-- Each function runs in ONE transaction, so a failure rolls everything back
-- (no hand-written compensation in the application).
-- Errors are raised with stable codes in the message (ORG_*) that the app maps
-- to user-facing text. Unique violations (23505) propagate unchanged.

-- Shared guard ------------------------------------------------------------
create or replace function public.assert_org_superuser()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not coalesce(public.is_active_superuser(), false) then
    raise exception 'Superuser access is required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.assert_org_superuser() from public, anon, authenticated;

-- Create ------------------------------------------------------------------
create or replace function public.create_organization_with_geography(
  p_name text,
  p_slug text,
  p_country_code text,
  p_latitude numeric,
  p_longitude numeric,
  p_province_ids integer[],
  p_commune_ids integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_country_code text := upper(btrim(p_country_code));
  v_country record;
  v_provinces integer[];
  v_communes integer[];
  v_org record;
begin
  perform public.assert_org_superuser();

  select c.currency, c.timezone, c.iso3, c.subdivision_count into v_country
  from public.countries c where btrim(c.code) = v_country_code;
  if not found or v_country.iso3 is null or v_country.subdivision_count < 1 then
    raise exception 'ORG_COUNTRY_NOT_READY';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_provinces from unnest(coalesce(p_province_ids, '{}')) x;
  select coalesce(array_agg(distinct x), '{}') into v_communes from unnest(coalesce(p_commune_ids, '{}')) x;
  if cardinality(v_provinces) = 0 then raise exception 'ORG_PROVINCES_REQUIRED'; end if;

  if (select count(*) from public.provinces p
        where btrim(p.country_code) = v_country_code and p.id = any (v_provinces)) <> cardinality(v_provinces) then
    raise exception 'ORG_INVALID_PROVINCES';
  end if;
  if cardinality(v_communes) > 0 and (select count(*) from public.communes c
        where btrim(c.country_code) = v_country_code
          and c.province_id = any (v_provinces) and c.id = any (v_communes)) <> cardinality(v_communes) then
    raise exception 'ORG_INVALID_COMMUNES';
  end if;

  insert into public.organizations (name, slug, country_code, timezone, currency, status, latitude, longitude, created_by)
  values (p_name, p_slug, v_country_code, v_country.timezone, v_country.currency, 'ACTIVE', p_latitude, p_longitude, auth.uid())
  returning id, name, slug, status into v_org;

  insert into public.organization_provinces (organization_id, province_id)
  select v_org.id, x::smallint from unnest(v_provinces) x;
  if cardinality(v_communes) > 0 then
    insert into public.organization_communes (organization_id, commune_id)
    select v_org.id, x from unnest(v_communes) x;
  end if;

  return jsonb_build_object('id', v_org.id, 'name', v_org.name, 'slug', v_org.slug, 'status', v_org.status);
end;
$$;

-- Update (details + status + geography) -----------------------------------
create or replace function public.update_organization_with_geography(
  p_organization_id uuid,
  p_name text,
  p_slug text,
  p_country_code text,
  p_status text,
  p_latitude numeric,
  p_longitude numeric,
  p_province_ids integer[],
  p_commune_ids integer[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_country_code text := upper(btrim(p_country_code));
  v_current record;
  v_country record;
  v_provinces integer[];
  v_communes integer[];
begin
  perform public.assert_org_superuser();

  if p_status is null or p_status not in ('PENDING', 'ACTIVE', 'SUSPENDED', 'CLOSED') then
    raise exception 'ORG_INVALID_STATUS';
  end if;

  select o.id, o.status, o.country_code into v_current
  from public.organizations o where o.id = p_organization_id for update;
  if not found then raise exception 'ORG_NOT_FOUND'; end if;

  -- A closed institution stays closed: closure removed members and geography.
  if v_current.status = 'CLOSED' and p_status <> 'CLOSED' then
    raise exception 'ORG_REOPEN_FORBIDDEN';
  end if;

  select c.currency, c.timezone, c.iso3, c.subdivision_count into v_country
  from public.countries c where btrim(c.code) = v_country_code;
  if not found then raise exception 'ORG_COUNTRY_NOT_READY'; end if;

  if p_status = 'CLOSED' then
    if v_current.status <> 'CLOSED' then
      perform public.close_organization(p_organization_id);
    end if;
    update public.organizations
       set name = p_name, slug = p_slug, country_code = v_country_code,
           timezone = v_country.timezone, currency = v_country.currency,
           status = 'CLOSED', latitude = p_latitude, longitude = p_longitude, updated_at = now()
     where id = p_organization_id;
    return jsonb_build_object('id', p_organization_id, 'status', 'CLOSED');
  end if;

  if btrim(v_current.country_code) <> v_country_code
     and (v_country.iso3 is null or v_country.subdivision_count < 1) then
    raise exception 'ORG_COUNTRY_NOT_READY';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_provinces from unnest(coalesce(p_province_ids, '{}')) x;
  select coalesce(array_agg(distinct x), '{}') into v_communes from unnest(coalesce(p_commune_ids, '{}')) x;
  if cardinality(v_provinces) = 0 then raise exception 'ORG_PROVINCES_REQUIRED'; end if;

  if (select count(*) from public.provinces p
        where btrim(p.country_code) = v_country_code and p.id = any (v_provinces)) <> cardinality(v_provinces) then
    raise exception 'ORG_INVALID_PROVINCES';
  end if;
  if cardinality(v_communes) > 0 and (select count(*) from public.communes c
        where btrim(c.country_code) = v_country_code
          and c.province_id = any (v_provinces) and c.id = any (v_communes)) <> cardinality(v_communes) then
    raise exception 'ORG_INVALID_COMMUNES';
  end if;

  update public.organizations
     set name = p_name, slug = p_slug, country_code = v_country_code,
         timezone = v_country.timezone, currency = v_country.currency,
         status = p_status, latitude = p_latitude, longitude = p_longitude, updated_at = now()
   where id = p_organization_id;

  delete from public.organization_communes where organization_id = p_organization_id;
  delete from public.organization_provinces where organization_id = p_organization_id;
  insert into public.organization_provinces (organization_id, province_id)
  select p_organization_id, x::smallint from unnest(v_provinces) x;
  if cardinality(v_communes) > 0 then
    insert into public.organization_communes (organization_id, commune_id)
    select p_organization_id, x from unnest(v_communes) x;
  end if;

  return jsonb_build_object('id', p_organization_id, 'status', p_status);
end;
$$;

-- Province assignments (keeps communes that remain inside the new provinces)
create or replace function public.set_organization_provinces(
  p_organization_id uuid,
  p_province_ids integer[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org record;
  v_provinces integer[];
begin
  perform public.assert_org_superuser();

  select o.id, o.status, o.country_code into v_org
  from public.organizations o where o.id = p_organization_id for update;
  if not found then raise exception 'ORG_NOT_FOUND'; end if;
  if v_org.status = 'CLOSED' then raise exception 'ORG_CLOSED'; end if;

  select coalesce(array_agg(distinct x), '{}') into v_provinces from unnest(coalesce(p_province_ids, '{}')) x;
  if cardinality(v_provinces) = 0 then raise exception 'ORG_PROVINCES_REQUIRED'; end if;
  if (select count(*) from public.provinces p
        where btrim(p.country_code) = btrim(v_org.country_code) and p.id = any (v_provinces)) <> cardinality(v_provinces) then
    raise exception 'ORG_INVALID_PROVINCES';
  end if;

  delete from public.organization_communes oc
   where oc.organization_id = p_organization_id
     and oc.commune_id not in (select c.id from public.communes c where c.province_id = any (v_provinces));
  delete from public.organization_provinces op
   where op.organization_id = p_organization_id and not (op.province_id = any (v_provinces));
  insert into public.organization_provinces (organization_id, province_id)
  select p_organization_id, x::smallint from unnest(v_provinces) x
  on conflict do nothing;
end;
$$;

-- Commune assignments for one province -------------------------------------
create or replace function public.set_organization_province_communes(
  p_organization_id uuid,
  p_province_id integer,
  p_commune_ids integer[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org record;
  v_communes integer[];
begin
  perform public.assert_org_superuser();

  select o.id, o.status, o.country_code into v_org
  from public.organizations o where o.id = p_organization_id for update;
  if not found then raise exception 'ORG_NOT_FOUND'; end if;
  if v_org.status = 'CLOSED' then raise exception 'ORG_CLOSED'; end if;

  if not exists (select 1 from public.organization_provinces
                  where organization_id = p_organization_id and province_id = p_province_id) then
    raise exception 'ORG_PROVINCE_NOT_ATTACHED';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_communes from unnest(coalesce(p_commune_ids, '{}')) x;
  if cardinality(v_communes) > 0 and (select count(*) from public.communes c
        where btrim(c.country_code) = btrim(v_org.country_code)
          and c.province_id = p_province_id and c.id = any (v_communes)) <> cardinality(v_communes) then
    raise exception 'ORG_INVALID_COMMUNES';
  end if;

  delete from public.organization_communes oc
   where oc.organization_id = p_organization_id
     and oc.commune_id in (select c.id from public.communes c where c.province_id = p_province_id);
  if cardinality(v_communes) > 0 then
    insert into public.organization_communes (organization_id, commune_id)
    select p_organization_id, x from unnest(v_communes) x;
  end if;
end;
$$;

-- Deletion: atomic code check + attempt counter + delete -------------------
-- Returns one of: DELETED, NOT_FOUND, NOT_CLOSED, NO_CODE, LOCKED, EXPIRED, INCORRECT.
-- Failures are RETURNED (not raised) so the attempt increment is committed.
-- Only closed institutions can be deleted.
create or replace function public.confirm_organization_deletion(
  p_organization_id uuid,
  p_code_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_code record;
begin
  perform public.assert_org_superuser();

  select o.status into v_status
  from public.organizations o where o.id = p_organization_id for update;
  if not found then return 'NOT_FOUND'; end if;
  if v_status <> 'CLOSED' then return 'NOT_CLOSED'; end if;

  select d.code_hash, d.expires_at, d.attempts into v_code
  from public.organization_deletion_codes d
  where d.organization_id = p_organization_id and d.user_id = auth.uid()
  for update;
  if not found then return 'NO_CODE'; end if;
  if v_code.attempts >= 5 then return 'LOCKED'; end if;
  if v_code.expires_at <= now() then return 'EXPIRED'; end if;

  -- Both values are HMAC digests keyed with a server secret, so a timing
  -- side-channel on this comparison is not exploitable.
  if v_code.code_hash <> p_code_hash then
    update public.organization_deletion_codes
       set attempts = attempts + 1
     where organization_id = p_organization_id and user_id = auth.uid();
    return 'INCORRECT';
  end if;

  delete from public.organizations where id = p_organization_id;
  return 'DELETED';
end;
$$;

do $$
declare
  v_sig text;
begin
  foreach v_sig in array array[
    'public.create_organization_with_geography(text,text,text,numeric,numeric,integer[],integer[])',
    'public.update_organization_with_geography(uuid,text,text,text,text,numeric,numeric,integer[],integer[])',
    'public.set_organization_provinces(uuid,integer[])',
    'public.set_organization_province_communes(uuid,integer,integer[])',
    'public.confirm_organization_deletion(uuid,text)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
