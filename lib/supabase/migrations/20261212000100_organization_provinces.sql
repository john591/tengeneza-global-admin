create table if not exists public.organization_provinces (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  province_id smallint not null references public.provinces(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (organization_id, province_id)
);

create index if not exists organization_provinces_province_id_idx
  on public.organization_provinces(province_id);

alter table public.organization_provinces enable row level security;
grant select, insert, update, delete on public.organization_provinces to authenticated;

drop policy if exists "Superusers can manage organization provinces" on public.organization_provinces;
create policy "Superusers can manage organization provinces"
  on public.organization_provinces for all to authenticated
  using (public.is_active_superuser())
  with check (public.is_active_superuser());

-- Keep assignments within the organization's country.
create or replace function public.validate_organization_province_country()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  organization_country character(2);
  province_country character(2);
begin
  select country_code into organization_country
  from public.organizations where id = new.organization_id;

  select country_code into province_country
  from public.provinces where id = new.province_id;

  if organization_country is null or province_country is null
     or trim(organization_country) <> trim(province_country) then
    raise exception 'The province must belong to the organization country';
  end if;

  return new;
end;
$$;

drop trigger if exists organization_provinces_country_check on public.organization_provinces;
create trigger organization_provinces_country_check
  before insert or update on public.organization_provinces
  for each row execute function public.validate_organization_province_country();
