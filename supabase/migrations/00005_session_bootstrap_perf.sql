-- Optimización de arranque de sesión: lectura de perfil propio sin subconsultas pesadas.
-- La política profiles_select_self (id = auth.uid()) usa la PK y es O(1).
-- Índice compuesto para listados por organización (equipo, gerentes).

create index if not exists profiles_org_active_idx
  on public.profiles (organization_id)
  where is_active = true;

comment on policy "profiles_select_self" on public.profiles is
  'Bootstrap rápido: el usuario lee solo su fila por PK (auth.uid()).';
