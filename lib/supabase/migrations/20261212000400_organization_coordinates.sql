alter table public.organizations
  add column if not exists latitude numeric(9, 6),
  add column if not exists longitude numeric(9, 6);

alter table public.organizations
  drop constraint if exists organizations_coordinates_range_check;

alter table public.organizations
  add constraint organizations_coordinates_range_check
  check (
    (latitude is null and longitude is null)
    or (
      latitude is not null
      and longitude is not null
      and
      latitude between -90 and 90
      and longitude between -180 and 180
    )
  );
