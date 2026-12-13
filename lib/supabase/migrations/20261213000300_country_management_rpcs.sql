-- Country Management: transactional import and coordinate/parent refresh.
-- Requires 20261213000200 (public.assert_org_superuser).

-- Import ------------------------------------------------------------------
-- Inserts or updates the country, then its provinces and subdivisions, in ONE
-- transaction. Subdivisions reference their province by code (province_code),
-- resolved to province ids here.
create or replace function public.import_country_subdivisions(
  p_country jsonb,
  p_provinces jsonb,
  p_communes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(p_country ->> 'code'));
  v_provinces integer := 0;
  v_communes integer := 0;
  v_linked integer := 0;
begin
  perform public.assert_org_superuser();

  if v_code !~ '^[A-Z]{2}$' then raise exception 'COUNTRY_INVALID'; end if;
  if exists (select 1 from public.provinces where btrim(country_code) = v_code)
     or exists (select 1 from public.communes where btrim(country_code) = v_code) then
    raise exception 'COUNTRY_ALREADY_IMPORTED';
  end if;

  insert into public.countries (
    code, iso3, name, currency, timezone, latitude, longitude,
    subdivision_name, subdivision_level, subdivision_count,
    boundary_source, boundary_source_url, boundary_license, boundary_year, updated_at
  ) values (
    v_code,
    upper(btrim(p_country ->> 'iso3')),
    p_country ->> 'name',
    upper(btrim(p_country ->> 'currency')),
    p_country ->> 'timezone',
    (p_country ->> 'latitude')::numeric,
    (p_country ->> 'longitude')::numeric,
    coalesce(p_country ->> 'subdivision_name', 'administrative division'),
    (p_country ->> 'subdivision_level')::smallint,
    coalesce(jsonb_array_length(p_communes), 0),
    p_country ->> 'boundary_source',
    p_country ->> 'boundary_source_url',
    p_country ->> 'boundary_license',
    (p_country ->> 'boundary_year')::integer,
    now()
  )
  on conflict (code) do update set
    iso3 = excluded.iso3, name = excluded.name, currency = excluded.currency,
    timezone = excluded.timezone, latitude = excluded.latitude, longitude = excluded.longitude,
    subdivision_name = excluded.subdivision_name, subdivision_level = excluded.subdivision_level,
    subdivision_count = excluded.subdivision_count, boundary_source = excluded.boundary_source,
    boundary_source_url = excluded.boundary_source_url, boundary_license = excluded.boundary_license,
    boundary_year = excluded.boundary_year, updated_at = now();

  insert into public.provinces (code, nom, country_code, latitude, longitude)
  select p.code, p.nom, v_code, p.latitude, p.longitude
  from jsonb_to_recordset(coalesce(p_provinces, '[]'::jsonb))
    as p(code text, nom text, latitude numeric, longitude numeric);
  get diagnostics v_provinces = row_count;

  insert into public.communes (province_id, country_code, administrative_level, code, nom, latitude, longitude)
  select pr.id, v_code, c.administrative_level, c.code, c.nom, c.latitude, c.longitude
  from jsonb_to_recordset(coalesce(p_communes, '[]'::jsonb))
    as c(code text, nom text, administrative_level smallint, latitude numeric, longitude numeric, province_code text)
  left join public.provinces pr
    on btrim(pr.country_code) = v_code and btrim(pr.code) = btrim(c.province_code);
  get diagnostics v_communes = row_count;

  select count(*) into v_linked
  from public.communes where btrim(country_code) = v_code and province_id is not null;

  return jsonb_build_object('provinces', v_provinces, 'communes', v_communes, 'linked', v_linked);
end;
$$;

-- Refresh -----------------------------------------------------------------
-- Updates centres by row id and links subdivisions that have NO province yet.
-- Existing province links are never overwritten.
create or replace function public.refresh_country_administrative_data(
  p_country_code text,
  p_country_latitude numeric,
  p_country_longitude numeric,
  p_provinces jsonb,
  p_communes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(p_country_code));
  v_country integer := 0;
  v_provinces integer := 0;
  v_communes integer := 0;
  v_linked integer := 0;
begin
  perform public.assert_org_superuser();

  update public.countries
     set latitude = p_country_latitude, longitude = p_country_longitude, updated_at = now()
   where btrim(code) = v_code;
  get diagnostics v_country = row_count;
  if v_country = 0 then raise exception 'COUNTRY_NOT_FOUND'; end if;

  update public.provinces p
     set latitude = x.latitude, longitude = x.longitude
    from jsonb_to_recordset(coalesce(p_provinces, '[]'::jsonb)) as x(id integer, latitude numeric, longitude numeric)
   where p.id = x.id and btrim(p.country_code) = v_code;
  get diagnostics v_provinces = row_count;

  update public.communes c
     set latitude = x.latitude, longitude = x.longitude
    from jsonb_to_recordset(coalesce(p_communes, '[]'::jsonb)) as x(id integer, latitude numeric, longitude numeric, province_id integer)
   where c.id = x.id and btrim(c.country_code) = v_code;
  get diagnostics v_communes = row_count;

  update public.communes c
     set province_id = x.province_id
    from jsonb_to_recordset(coalesce(p_communes, '[]'::jsonb)) as x(id integer, latitude numeric, longitude numeric, province_id integer)
    join public.provinces p on p.id = x.province_id and btrim(p.country_code) = v_code
   where c.id = x.id and btrim(c.country_code) = v_code and c.province_id is null;
  get diagnostics v_linked = row_count;

  return jsonb_build_object('countries', v_country, 'provinces', v_provinces, 'communes', v_communes, 'linked', v_linked);
end;
$$;

revoke all on function public.import_country_subdivisions(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.import_country_subdivisions(jsonb, jsonb, jsonb) to authenticated;
revoke all on function public.refresh_country_administrative_data(text, numeric, numeric, jsonb, jsonb) from public, anon;
grant execute on function public.refresh_country_administrative_data(text, numeric, numeric, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
