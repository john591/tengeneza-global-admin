-- Import a country's administrative boundaries WITH their geometry (OCHA COD-AB),
-- optionally replacing an existing import, in ONE transaction.
-- Requires 20261213000200 (public.assert_org_superuser) and PostGIS.
--
-- Institution assignments are carried over: the caller passes, for each old
-- province/commune id, the code of the new area that replaces it
-- (p_province_map / p_commune_map). Assignments without a match are dropped
-- and reported.

do $do$
declare
  v_postgis text;
begin
  select n.nspname into v_postgis
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'postgis';
  if v_postgis is null then
    raise exception 'PostGIS is required for import_country_boundaries.';
  end if;

  execute format($fmt$
create or replace function public.import_country_boundaries(
  p_country jsonb,
  p_provinces jsonb,
  p_communes jsonb,
  p_province_map jsonb,
  p_commune_map jsonb,
  p_replace boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, %I
as $fn$
declare
  v_code text := upper(btrim(p_country ->> 'code'));
  v_existing integer;
  v_assignments_before integer := 0;
  v_provinces integer := 0;
  v_communes integer := 0;
  v_linked integer := 0;
  v_restored_provinces integer := 0;
  v_restored_communes integer := 0;
begin
  perform public.assert_org_superuser();
  if v_code !~ '^[A-Z]{2}$' then raise exception 'COUNTRY_INVALID'; end if;

  select (select count(*) from public.provinces where btrim(country_code) = v_code)
       + (select count(*) from public.communes where btrim(country_code) = v_code)
    into v_existing;
  if v_existing > 0 and not coalesce(p_replace, false) then
    raise exception 'COUNTRY_ALREADY_IMPORTED';
  end if;

  -- Assignments to carry over, keyed by the NEW area code.
  create temporary table keep_provinces on commit drop as
    select distinct op.organization_id, m.new_code
    from public.organization_provinces op
    join public.provinces p on p.id = op.province_id and btrim(p.country_code) = v_code
    join jsonb_to_recordset(coalesce(p_province_map, '[]'::jsonb)) as m(old_id integer, new_code text)
      on m.old_id = op.province_id;
  create temporary table keep_communes on commit drop as
    select distinct oc.organization_id, m.new_code
    from public.organization_communes oc
    join public.communes c on c.id = oc.commune_id and btrim(c.country_code) = v_code
    join jsonb_to_recordset(coalesce(p_commune_map, '[]'::jsonb)) as m(old_id integer, new_code text)
      on m.old_id = oc.commune_id;
  select (select count(*) from public.organization_provinces op
            join public.provinces p on p.id = op.province_id and btrim(p.country_code) = v_code)
       + (select count(*) from public.organization_communes oc
            join public.communes c on c.id = oc.commune_id and btrim(c.country_code) = v_code)
    into v_assignments_before;

  if v_existing > 0 then
    delete from public.organization_communes oc
      using public.communes c
      where c.id = oc.commune_id and btrim(c.country_code) = v_code;
    delete from public.organization_provinces op
      using public.provinces p
      where p.id = op.province_id and btrim(p.country_code) = v_code;
    delete from public.communes where btrim(country_code) = v_code;
    delete from public.provinces where btrim(country_code) = v_code;
  end if;

  insert into public.countries (
    code, iso3, name, currency, timezone, subdivision_name, subdivision_level,
    boundary_source, boundary_source_url, boundary_license, boundary_year, updated_at
  ) values (
    v_code,
    upper(btrim(p_country ->> 'iso3')),
    p_country ->> 'name',
    upper(btrim(p_country ->> 'currency')),
    p_country ->> 'timezone',
    coalesce(p_country ->> 'subdivision_name', 'administrative division'),
    (p_country ->> 'subdivision_level')::smallint,
    p_country ->> 'boundary_source',
    p_country ->> 'boundary_source_url',
    p_country ->> 'boundary_license',
    (p_country ->> 'boundary_year')::integer,
    now()
  )
  on conflict (code) do update set
    iso3 = excluded.iso3, name = excluded.name, currency = excluded.currency,
    timezone = excluded.timezone, subdivision_name = excluded.subdivision_name,
    subdivision_level = excluded.subdivision_level, boundary_source = excluded.boundary_source,
    boundary_source_url = excluded.boundary_source_url, boundary_license = excluded.boundary_license,
    boundary_year = excluded.boundary_year, updated_at = now();

  -- Geometry: repaired, polygons only, multi, WGS84. Centres use a point
  -- guaranteed to lie inside the area.
  insert into public.provinces (code, nom, country_code, geom, latitude, longitude)
  select s.code, s.name, v_code, s.g,
         round(st_y(st_pointonsurface(s.g))::numeric, 6),
         round(st_x(st_pointonsurface(s.g))::numeric, 6)
  from (
    select x.code, x.name,
           st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(x.geometry::text), 4326)), 3)) as g
    from jsonb_to_recordset(coalesce(p_provinces, '[]'::jsonb)) as x(code text, name text, geometry jsonb)
  ) s;
  get diagnostics v_provinces = row_count;

  insert into public.communes (province_id, country_code, administrative_level, code, nom, geom, latitude, longitude)
  select pr.id, v_code, (p_country ->> 'subdivision_level')::smallint, s.code, s.name, s.g,
         round(st_y(st_pointonsurface(s.g))::numeric, 6),
         round(st_x(st_pointonsurface(s.g))::numeric, 6)
  from (
    select x.code, x.name, x.parent_code,
           st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(x.geometry::text), 4326)), 3)) as g
    from jsonb_to_recordset(coalesce(p_communes, '[]'::jsonb)) as x(code text, name text, parent_code text, geometry jsonb)
  ) s
  left join public.provinces pr on btrim(pr.country_code) = v_code and pr.code = s.parent_code;
  get diagnostics v_communes = row_count;

  select count(*) into v_linked
  from public.communes where btrim(country_code) = v_code and province_id is not null;

  update public.countries c
     set subdivision_count = v_communes,
         latitude = round(st_y(st_pointonsurface(u.g))::numeric, 6),
         longitude = round(st_x(st_pointonsurface(u.g))::numeric, 6)
    from (
      select coalesce(
        (select st_union(geom) from public.provinces where btrim(country_code) = v_code),
        (select st_union(geom) from public.communes where btrim(country_code) = v_code)
      ) as g
    ) u
   where btrim(c.code) = v_code and u.g is not null;

  insert into public.organization_provinces (organization_id, province_id)
  select k.organization_id, p.id
  from keep_provinces k
  join public.provinces p on btrim(p.country_code) = v_code and p.code = k.new_code
  on conflict do nothing;
  get diagnostics v_restored_provinces = row_count;

  -- A commune can only be assigned when its province is assigned too.
  insert into public.organization_communes (organization_id, commune_id)
  select k.organization_id, c.id
  from keep_communes k
  join public.communes c on btrim(c.country_code) = v_code and c.code = k.new_code
  where exists (select 1 from public.organization_provinces op
                 where op.organization_id = k.organization_id and op.province_id = c.province_id)
  on conflict do nothing;
  get diagnostics v_restored_communes = row_count;

  return jsonb_build_object(
    'provinces', v_provinces,
    'communes', v_communes,
    'linked', v_linked,
    'assignmentsBefore', v_assignments_before,
    'assignmentsRestored', v_restored_provinces + v_restored_communes
  );
end;
$fn$;
$fmt$, v_postgis);
end;
$do$;

revoke all on function public.import_country_boundaries(jsonb, jsonb, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.import_country_boundaries(jsonb, jsonb, jsonb, jsonb, jsonb, boolean) to authenticated;

notify pgrst, 'reload schema';
