create table if not exists public.organization_deletion_codes (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

alter table public.organization_deletion_codes enable row level security;
grant select, insert, update, delete
  on public.organization_deletion_codes to authenticated;

drop policy if exists "Active superusers manage organization deletion codes"
  on public.organization_deletion_codes;
create policy "Active superusers manage organization deletion codes"
  on public.organization_deletion_codes
  for all
  to authenticated
  using (user_id = auth.uid() and public.is_active_superuser())
  with check (user_id = auth.uid() and public.is_active_superuser());

drop policy if exists "Active superusers can delete organizations"
  on public.organizations;
create policy "Active superusers can delete organizations"
  on public.organizations
  for delete
  to authenticated
  using (public.is_active_superuser());
