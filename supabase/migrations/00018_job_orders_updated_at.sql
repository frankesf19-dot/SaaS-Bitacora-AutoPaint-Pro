-- Reparación: job_orders tiene trigger set_updated_at pero puede faltar la columna updated_at
-- (común tras 00017 en despliegues parciales). Idempotente.

alter table public.job_orders
  add column if not exists created_at timestamptz;

alter table public.job_orders
  add column if not exists updated_at timestamptz;

update public.job_orders
set
  created_at = coalesce(created_at, now()),
  updated_at = coalesce(updated_at, created_at, now())
where created_at is null or updated_at is null;

alter table public.job_orders
  alter column created_at set default now(),
  alter column updated_at set default now();

-- Solo NOT NULL si no quedan nulos (evita fallo en tablas vacías o ya saneadas)
do $$
begin
  if not exists (select 1 from public.job_orders where created_at is null) then
    alter table public.job_orders alter column created_at set not null;
  end if;
  if not exists (select 1 from public.job_orders where updated_at is null) then
    alter table public.job_orders alter column updated_at set not null;
  end if;
end $$;

drop trigger if exists job_orders_set_updated_at on public.job_orders;
create trigger job_orders_set_updated_at
  before update on public.job_orders
  for each row execute function public.set_updated_at();
