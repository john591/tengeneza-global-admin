create table if not exists public.organization_communes (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  commune_id integer not null references public.communes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (organization_id, commune_id)
);

create index if not exists organization_communes_commune_id_idx
  on public.organization_communes(commune_id);

alter table public.organization_communes enable row level security;
grant select, insert, update, delete on public.organization_communes to authenticated;

drop policy if exists "Superusers can manage organization communes" on public.organization_communes;
create policy "Superusers can manage organization communes"
  on public.organization_communes for all to authenticated
  using (public.is_active_superuser())
  with check (public.is_active_superuser());

create or replace function public.validate_organization_commune_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  organization_country character(2);
  commune_country character(2);
  commune_province_id smallint;
begin
  select country_code into organization_country
  from public.organizations where id = new.organization_id;

  select country_code, province_id into commune_country, commune_province_id
  from public.communes where id = new.commune_id;

  if organization_country is null or commune_country is null
     or trim(organization_country) <> trim(commune_country) then
    raise exception 'The commune must belong to the organization country';
  end if;

  if not exists (
    select 1 from public.organization_provinces
    where organization_id = new.organization_id
      and province_id = commune_province_id
  ) then
    raise exception 'The commune province must be attached to the organization';
  end if;

  return new;
end;
$$;

drop trigger if exists organization_communes_assignment_check on public.organization_communes;
create trigger organization_communes_assignment_check
  before insert or update on public.organization_communes
  for each row execute function public.validate_organization_commune_assignment();
