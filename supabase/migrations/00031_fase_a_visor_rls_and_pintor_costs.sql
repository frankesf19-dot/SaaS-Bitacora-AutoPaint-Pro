-- =============================================================================
-- Fase A · Paso 2/2: RLS / RPC con rol VISOR + SELECT costos operativos (PINTOR)
-- Ejecutar DESPUÉS de 00030 (enum VISOR ya commitado).
-- =============================================================================

-- Acceso financiero de lectura: Dist, Gerente y Visor (reportes / PDF)
create or replace function public.can_access_financial_report_data()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select public.current_user_role() in ('DISTRIBUIDOR', 'GERENTE', 'VISOR');
$$;

comment on function public.can_access_financial_report_data() is
  'True si el perfil autenticado puede leer datos financieros (Distribuidor, Gerente o Visor).';

-- job_order_mix_lines: SELECT operacional (incluye cost_per_unit) para piso / visor
drop policy if exists "job_order_mix_lines_select_operational_roles" on public.job_order_mix_lines;

create policy "job_order_mix_lines_select_operational_roles"
  on public.job_order_mix_lines for select
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('BITACORISTA', 'PINTOR', 'VISOR')
    and exists (
      select 1
      from public.job_orders o
      where o.id = job_order_id
        and public.can_access_workshop(o.workshop_id)
    )
  );

-- RPC operacional: incluir VISOR
create or replace function public.get_job_order_mix_lines_operational(p_order_ids uuid[])
returns setof public.job_order_mix_lines
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select m.*
  from public.job_order_mix_lines m
  inner join public.job_orders o on o.id = m.job_order_id
  where m.job_order_id = any(p_order_ids)
    and m.organization_id = public.current_organization_id()
    and public.can_access_workshop(o.workshop_id)
    and public.current_user_role() in (
      'DISTRIBUIDOR', 'GERENTE', 'BITACORISTA', 'PINTOR', 'VISOR'
    );
$$;

revoke all on function public.get_job_order_mix_lines_operational(uuid[]) from public;
grant execute on function public.get_job_order_mix_lines_operational(uuid[]) to authenticated;

-- job_orders: VISOR ve activas y cerradas (completed) en su sede
drop policy if exists "job_orders_select" on public.job_orders;

create policy "job_orders_select"
  on public.job_orders for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and (
      status is distinct from 'completed'
      or public.can_access_financial_report_data()
      or public.current_user_role() in ('BITACORISTA', 'PINTOR', 'VISOR')
    )
  );

comment on table public.job_orders is
  'OT completed: visibles en bitácora operativa (Bitacorista/Pintor/Visor) y en analítica financiera (Distribuidor/Gerente/Visor).';
