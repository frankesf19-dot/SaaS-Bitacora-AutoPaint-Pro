-- Lectura bootstrap del perfil propio sin pasar por políticas RLS recursivas.
-- Ejecutar en Supabase SQL Editor si el login muestra "Tiempo de espera agotado al cargar perfil".

-- Helpers RLS (idempotente con 00003)
create or replace function public.current_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select p.*
  from public.profiles p
  where p.id = auth.uid()
    and p.is_active = true
  limit 1;
$$;

create or replace function public.current_organization_id()
returns uuid
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select (public.current_profile()).organization_id;
$$;

create or replace function public.current_workshop_id()
returns uuid
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select (public.current_profile()).workshop_id;
$$;

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select (public.current_profile()).role;
$$;

create or replace function public.is_distributor()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce((public.current_user_role()) = 'DISTRIBUIDOR', false);
$$;

create or replace function public.row_in_user_organization(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select p_organization_id = public.current_organization_id();
$$;

drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self"
  on public.profiles for select
  using (id = auth.uid());

-- RPC: una sola lectura por PK, sin evaluar políticas pesadas
create or replace function public.get_my_profile()
returns json
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select coalesce(
    (
      select json_build_object(
        'id', p.id,
        'organization_id', p.organization_id,
        'workshop_id', p.workshop_id,
        'role', p.role,
        'display_name', p.display_name,
        'email', p.email,
        'is_active', p.is_active
      )
      from public.profiles p
      where p.id = auth.uid()
        and coalesce(p.is_active, true) = true
      limit 1
    ),
    'null'::json
  );
$$;

revoke all on function public.get_my_profile() from public;
grant execute on function public.get_my_profile() to authenticated;
