alter table public.countries
  add column if not exists latitude numeric(9, 6),
  add column if not exists longitude numeric(9, 6);

alter table public.provinces
  add column if not exists latitude numeric(9, 6),
  add column if not exists longitude numeric(9, 6);

alter table public.communes
  add column if not exists latitude numeric(9, 6),
  add column if not exists longitude numeric(9, 6);

alter table public.countries
  drop constraint if exists countries_coordinates_range_check;
alter table public.countries
  add constraint countries_coordinates_range_check check (
    (latitude is null and longitude is null)
    or (
      latitude is not null and longitude is not null
      and latitude between -90 and 90
      and longitude between -180 and 180
    )
  );

alter table public.provinces
  drop constraint if exists provinces_coordinates_range_check;
alter table public.provinces
  add constraint provinces_coordinates_range_check check (
    (latitude is null and longitude is null)
    or (
      latitude is not null and longitude is not null
      and latitude between -90 and 90
      and longitude between -180 and 180
    )
  );

alter table public.communes
  drop constraint if exists communes_coordinates_range_check;
alter table public.communes
  add constraint communes_coordinates_range_check check (
    (latitude is null and longitude is null)
    or (
      latitude is not null and longitude is not null
      and latitude between -90 and 90
      and longitude between -180 and 180
    )
  );

create or replace function public.apply_country_coordinate_centroids(
  p_country_code text,
  p_country_latitude numeric,
  p_country_longitude numeric,
  p_provinces jsonb,
  p_communes jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  updated_country integer := 0;
  updated_provinces integer := 0;
  updated_communes integer := 0;
begin
  update public.countries
  set latitude = p_country_latitude,
      longitude = p_country_longitude,
      updated_at = now()
  where trim(code) = p_country_code;
  get diagnostics updated_country = row_count;

  update public.provinces as p
  set latitude = coordinates.latitude,
      longitude = coordinates.longitude
  from pg_catalog.jsonb_to_recordset(p_provinces)
    as coordinates(code text, latitude numeric, longitude numeric)
  where trim(p.country_code) = p_country_code
    and trim(p.code) = coordinates.code;
  get diagnostics updated_provinces = row_count;

  update public.communes as c
  set latitude = coordinates.latitude,
      longitude = coordinates.longitude
  from pg_catalog.jsonb_to_recordset(p_communes)
    as coordinates(code text, latitude numeric, longitude numeric)
  where trim(c.country_code) = p_country_code
    and trim(c.code) = coordinates.code;
  get diagnostics updated_communes = row_count;

  return pg_catalog.jsonb_build_object(
    'countries', updated_country,
    'provinces', updated_provinces,
    'communes', updated_communes
  );
end;
$$;

revoke all on function public.apply_country_coordinate_centroids(text, numeric, numeric, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_country_coordinate_centroids(text, numeric, numeric, jsonb, jsonb)
  to service_role;
