-- Cartera de equipo: lectura fiable sin depender de políticas RLS en profiles.
-- Ejecutar en Supabase SQL Editor si «Cartera registrada» aparece vacía con miembros existentes.

create or replace function public.list_organization_profiles()
returns setof public.profiles
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select p.*
  from public.profiles p
  where p.organization_id = public.current_organization_id()
    and coalesce(p.is_active, true) = true
    and p.role <> 'DISTRIBUIDOR'
  order by p.display_name;
$$;

revoke all on function public.list_organization_profiles() from public;
grant execute on function public.list_organization_profiles() to authenticated;

comment on function public.list_organization_profiles() is
  'Devuelve perfiles activos de la organización del usuario (excluye DISTRIBUIDOR).';
