-- Las OT completed deben verse en el grid de Bitácora (Bitacorista/Pintor).
-- La migración 00025 las ocultaba al restringir SELECT solo a roles financieros.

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
  'OT completed: visibles en bitácora operativa (Bitacorista/Pintor) y en analítica financiera (Distribuidor/Gerente). Costos agregados en reportes siguen protegidos por RLS en waste_logs y mix_lines.';
