-- Endurecimiento RLS para datos financieros de reportes.
-- Solo DISTRIBUIDOR y GERENTE pueden leer waste_logs y job_order_mix_lines directamente.
-- BITACORISTA/PINTOR usan RPC operacional para la bitácora en piso.

-- ---------------------------------------------------------------------------
-- Helper: roles con acceso a analítica financiera / reportes
-- ---------------------------------------------------------------------------
create or replace function public.can_access_financial_report_data()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select public.current_user_role() in ('DISTRIBUIDOR', 'GERENTE');
$$;

comment on function public.can_access_financial_report_data() is
  'True si el perfil autenticado puede leer tablas financieras para reportes (Distribuidor o Gerente).';

-- ---------------------------------------------------------------------------
-- waste_logs: SELECT restringido a roles financieros
-- ---------------------------------------------------------------------------
drop policy if exists "waste_logs_select" on public.waste_logs;

create policy "waste_logs_select"
  on public.waste_logs for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.can_access_financial_report_data()
  );

-- INSERT sin cambios (bitacorista registra merma al confirmar OT)
drop policy if exists "waste_logs_insert" on public.waste_logs;
create policy "waste_logs_insert"
  on public.waste_logs for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

-- ---------------------------------------------------------------------------
-- job_order_mix_lines: separar SELECT financiero vs escritura operacional
-- ---------------------------------------------------------------------------
drop policy if exists "job_order_mix_lines_all" on public.job_order_mix_lines;

create policy "job_order_mix_lines_select_financial"
  on public.job_order_mix_lines for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_financial_report_data()
  );

create policy "job_order_mix_lines_insert"
  on public.job_order_mix_lines for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

create policy "job_order_mix_lines_update"
  on public.job_order_mix_lines for update
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  )
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

create policy "job_order_mix_lines_delete"
  on public.job_order_mix_lines for delete
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

-- RPC: lectura operacional de líneas de mezcla (bitácora en piso)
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
    and public.current_user_role() in ('DISTRIBUIDOR', 'GERENTE', 'BITACORISTA', 'PINTOR');
$$;

revoke all on function public.get_job_order_mix_lines_operational(uuid[]) from public;
grant execute on function public.get_job_order_mix_lines_operational(uuid[]) to authenticated;

comment on function public.get_job_order_mix_lines_operational(uuid[]) is
  'Lectura de líneas de mezcla para captura operativa (no expone SELECT directo a roles sin permiso financiero).';

-- ---------------------------------------------------------------------------
-- job_orders: OT cerradas solo visibles con rol financiero (costos históricos)
-- ---------------------------------------------------------------------------
drop policy if exists "job_orders_select" on public.job_orders;

create policy "job_orders_select"
  on public.job_orders for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and (
      status is distinct from 'completed'
      or public.can_access_financial_report_data()
      or public.current_user_role() in ('BITACORISTA', 'PINTOR')
    )
  );

comment on table public.job_orders is
  'OT completed: visibles en bitácora operativa (Bitacorista/Pintor) y en analítica financiera (Distribuidor/Gerente).';
