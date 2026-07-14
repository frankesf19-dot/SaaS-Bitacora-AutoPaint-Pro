-- DEFAULT de organization_id desde el perfil autenticado (RLS-safe).
-- Permite omitir organization_id en INSERT desde el cliente; Postgres asigna el tenant correcto.
-- Idempotente — seguro en producción.

create or replace function public.default_session_organization_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select public.current_organization_id();
$$;

comment on function public.default_session_organization_id() is
  'organization_id por defecto en inserts multi-tenant (perfil JWT activo).';

alter table public.job_orders
  alter column organization_id set default public.default_session_organization_id();

alter table public.job_order_pieces
  alter column organization_id set default public.default_session_organization_id();

alter table public.job_order_mix_lines
  alter column organization_id set default public.default_session_organization_id();

alter table public.job_order_processives
  alter column organization_id set default public.default_session_organization_id();

alter table public.job_order_evidence
  alter column organization_id set default public.default_session_organization_id();

alter table public.waste_logs
  alter column organization_id set default public.default_session_organization_id();
