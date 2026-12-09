create policy "Active superusers can update organizations"
on public.organizations
for update
to authenticated
using (public.is_active_superuser())
with check (public.is_active_superuser());
