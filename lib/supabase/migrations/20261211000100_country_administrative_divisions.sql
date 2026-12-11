create table if not exists public.countries (
  code character(2) primary key,
  iso3 character(3) unique,
  name text not null,
  currency character(3) not null,
  timezone text not null,
  subdivision_name text not null default 'administrative division',
  subdivision_level smallint not null default 2,
  subdivision_count integer not null default 0 check (subdivision_count >= 0),
  boundary_source text,
  boundary_source_url text,
  boundary_license text,
  boundary_year integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint countries_code_format check (code ~ '^[A-Z]{2}$'),
  constraint countries_iso3_format check (iso3 is null or iso3 ~ '^[A-Z]{3}$'),
  constraint countries_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint countries_subdivision_level_check check (subdivision_level between 1 and 5)
);

insert into public.countries (code, iso3, name, currency, timezone)
values ('CD', 'COD', 'Democratic Republic of the Congo', 'CDF', 'Africa/Kinshasa')
on conflict (code) do nothing;

insert into public.countries (code, name, currency, timezone)
select distinct
  trim(country_code)::character(2),
  trim(country_code),
  coalesce(nullif(trim(currency), ''), 'USD')::character(3),
  coalesce(nullif(trim(timezone), ''), 'UTC')
from public.organizations
where nullif(trim(country_code), '') is not null
on conflict (code) do nothing;

alter table public.organizations
  add constraint organizations_country_code_fkey
  foreign key (country_code) references public.countries(code)
  on update cascade on delete restrict;

alter table public.provinces
  add column if not exists country_code character(2) not null default 'CD'
  references public.countries(code) on update cascade on delete restrict;

alter table public.communes
  alter column province_id drop not null;

alter table public.communes
  add column if not exists country_code character(2) not null default 'CD'
  references public.countries(code) on update cascade on delete restrict,
  add column if not exists administrative_level smallint not null default 2;

alter table public.countries enable row level security;
grant select on public.countries to anon, authenticated;
grant insert, update, delete on public.countries to authenticated;

drop policy if exists "Anyone can read countries" on public.countries;
create policy "Anyone can read countries"
  on public.countries for select to anon, authenticated using (true);

drop policy if exists "Active superusers can manage countries" on public.countries;
create policy "Active superusers can manage countries"
  on public.countries for all to authenticated
  using (public.is_active_superuser())
  with check (public.is_active_superuser());

create index if not exists provinces_country_code_idx
  on public.provinces(country_code);
create index if not exists communes_country_code_idx
  on public.communes(country_code);

update public.countries c
set subdivision_count = counts.total
from (
  select country_code, count(*)::integer as total
  from public.communes
  group by country_code
) counts
where c.code = counts.country_code;
