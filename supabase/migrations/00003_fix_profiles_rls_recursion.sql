-- Corrige error 42P17: infinite recursion detected in policy for relation "profiles"
--
-- Causa: las políticas RLS llaman a current_organization_id() → current_profile()
-- que vuelve a leer profiles con RLS activo → bucle infinito.
--
-- Solución:
-- 1) Funciones SECURITY DEFINER con row_security = off (patrón Supabase).
-- 2) Política profiles_select_self para lectura del propio perfil (bootstrap).
-- 3) Política same_org reescrita usando la función corregida.

-- ---------------------------------------------------------------------------
-- Helpers RLS (bypass controlado dentro de security definer)
-- ---------------------------------------------------------------------------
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

create or replace function public.can_access_workshop(p_workshop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select
    public.current_organization_id() is not null
    and exists (
      select 1
      from public.workshops w
      where w.id = p_workshop_id
        and w.organization_id = public.current_organization_id()
        and (
          public.is_distributor()
          or w.id = public.current_workshop_id()
        )
    );
$$;

-- ---------------------------------------------------------------------------
-- Políticas profiles: bootstrap + misma organización
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self"
  on public.profiles for select
  using (id = auth.uid());

drop policy if exists "profiles_select_same_org" on public.profiles;
create policy "profiles_select_same_org"
  on public.profiles for select
  using (public.row_in_user_organization(organization_id));

-- INSERT gerente: distribuidor puede insertar en su org (sin recursión)
drop policy if exists "profiles_insert_distributor" on public.profiles;
create policy "profiles_insert_distributor"
  on public.profiles for insert
  with check (
    public.is_distributor()
    and organization_id = public.current_organization_id()
  );
