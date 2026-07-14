-- Reparación idempotente del esquema de bitácora (job_orders, waste_logs, movimientos).
-- Para despliegues donde faltaban columnas/tablas respecto a 00001_initial_schema.sql.
-- Seguro de ejecutar varias veces en producción.

-- ---------------------------------------------------------------------------
-- job_orders: columnas operativas faltantes
-- ---------------------------------------------------------------------------
alter table public.job_orders
  add column if not exists assigned_to uuid references public.profiles (id) on delete set null;

alter table public.job_orders
  add column if not exists ot_type text;

alter table public.job_orders
  add column if not exists service_source text;

alter table public.job_orders
  add column if not exists advisor_consultant text;

alter table public.job_orders
  add column if not exists brand text;

alter table public.job_orders
  add column if not exists line text;

alter table public.job_orders
  add column if not exists year text;

alter table public.job_orders
  add column if not exists vin text;

alter table public.job_orders
  add column if not exists plates text;

alter table public.job_orders
  add column if not exists color_code text;

alter table public.job_orders
  add column if not exists color_name text;

alter table public.job_orders
  add column if not exists painter text;

alter table public.job_orders
  add column if not exists tone_variant text;

alter table public.job_orders
  add column if not exists vehicle_size text;

alter table public.job_orders
  add column if not exists vehicle_label text;

alter table public.job_orders
  add column if not exists formula_id uuid references public.paint_formulas (id) on delete set null;

alter table public.job_orders
  add column if not exists formula_name text;

alter table public.job_orders
  add column if not exists formula_code text;

alter table public.job_orders
  add column if not exists target_weight numeric(18, 6);

alter table public.job_orders
  add column if not exists real_prepared numeric(18, 6);

alter table public.job_orders
  add column if not exists suggested_price numeric(18, 6);

alter table public.job_orders
  add column if not exists snapshot jsonb;

alter table public.job_orders
  add column if not exists draft_wizard jsonb;

alter table public.job_orders
  add column if not exists confirmed_at timestamptz;

alter table public.job_orders
  add column if not exists created_by uuid references public.profiles (id) on delete set null;

update public.job_orders set
  ot_type = coalesce(ot_type, 'NORMAL'),
  service_source = coalesce(service_source, ''),
  advisor_consultant = coalesce(advisor_consultant, ''),
  brand = coalesce(brand, ''),
  line = coalesce(line, ''),
  year = coalesce(year, ''),
  plates = coalesce(plates, ''),
  color_code = coalesce(color_code, ''),
  color_name = coalesce(color_name, ''),
  painter = coalesce(painter, ''),
  vehicle_size = coalesce(vehicle_size, 'Compacto'),
  target_weight = coalesce(target_weight, 0),
  real_prepared = coalesce(real_prepared, 0),
  suggested_price = coalesce(suggested_price, 0)
where ot_type is null
   or brand is null
   or target_weight is null
   or real_prepared is null
   or suggested_price is null;

-- ---------------------------------------------------------------------------
-- waste_logs
-- ---------------------------------------------------------------------------
create table if not exists public.waste_logs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  workshop_id     uuid not null references public.workshops (id) on delete cascade,
  job_order_id    uuid not null references public.job_orders (id) on delete cascade,
  order_num       text not null,
  formula_id      uuid references public.paint_formulas (id) on delete set null,
  theoretical     numeric(18, 6) not null,
  real_amount     numeric(18, 6) not null,
  waste_amount    numeric(18, 6) not null,
  reason          text not null default 'Merma por Preparación',
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists waste_logs_org_idx on public.waste_logs (organization_id);
create index if not exists waste_logs_workshop_idx on public.waste_logs (workshop_id);
create index if not exists waste_logs_job_order_idx on public.waste_logs (job_order_id);

alter table public.waste_logs enable row level security;

drop policy if exists "waste_logs_select" on public.waste_logs;
create policy "waste_logs_select"
  on public.waste_logs for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

drop policy if exists "waste_logs_insert" on public.waste_logs;
create policy "waste_logs_insert"
  on public.waste_logs for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

-- ---------------------------------------------------------------------------
-- inventory_movements (auditoría de consumo)
-- ---------------------------------------------------------------------------
do $$
begin
  create type public.inventory_movement_direction as enum ('in', 'out');
exception
  when duplicate_object then null;
end $$;

create table if not exists public.inventory_movements (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  workshop_id       uuid not null references public.workshops (id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items (id) on delete restrict,
  job_order_id      uuid,
  direction         public.inventory_movement_direction not null,
  quantity          numeric(18, 6) not null check (quantity > 0),
  unit              public.inventory_unit not null,
  reason            text,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now()
);

create index if not exists inventory_movements_org_idx on public.inventory_movements (organization_id);
create index if not exists inventory_movements_workshop_idx on public.inventory_movements (workshop_id);
create index if not exists inventory_movements_item_idx on public.inventory_movements (inventory_item_id);
create index if not exists inventory_movements_job_order_idx on public.inventory_movements (job_order_id);

do $$
begin
  alter table public.inventory_movements
    add constraint inventory_movements_job_order_fk
    foreign key (job_order_id) references public.job_orders (id) on delete set null;
exception
  when duplicate_object then null;
end $$;

alter table public.inventory_movements enable row level security;

drop policy if exists "inventory_movements_select" on public.inventory_movements;
create policy "inventory_movements_select"
  on public.inventory_movements for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

drop policy if exists "inventory_movements_insert" on public.inventory_movements;
create policy "inventory_movements_insert"
  on public.inventory_movements for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );
