-- Bootstrap RLS: el usuario debe poder leer SU propio perfil sin depender de
-- current_organization_id() (evita dependencia circular en la primera consulta).

drop policy if exists "profiles_select_self" on public.profiles;

create policy "profiles_select_self"
  on public.profiles for select
  using (id = auth.uid());
