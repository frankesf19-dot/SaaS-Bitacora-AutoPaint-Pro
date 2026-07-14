-- Reparación idempotente del esquema de fórmulas maestras (paint_formulas + formula_components).
-- Para proyectos donde 00015 (RPC) y 00014 (precisión) ya están aplicados pero faltan tablas/columnas de 00001.
-- Seguro de ejecutar varias veces en producción.

-- ---------------------------------------------------------------------------
-- Tipos requeridos (inventory_unit ya existe en la mayoría de despliegues)
-- ---------------------------------------------------------------------------
do $$
begin
  create type public.inventory_unit as enum ('ml', 'g', 'pzas', 'rollos');
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- paint_formulas: columnas faltantes (solo si no existen)
-- ---------------------------------------------------------------------------
alter table public.paint_formulas
  add column if not exists workshop_id uuid references public.workshops (id) on delete cascade;

alter table public.paint_formulas
  add column if not exists client_code text;

alter table public.paint_formulas
  add column if not exists assembler_code text;

alter table public.paint_formulas
  add column if not exists assembler text;

alter table public.paint_formulas
  add column if not exists automobile text;

alter table public.paint_formulas
  add column if not exists year text;

alter table public.paint_formulas
  add column if not exists color text;

alter table public.paint_formulas
  add column if not exists notes text;

alter table public.paint_formulas
  add column if not exists is_active boolean;

alter table public.paint_formulas
  add column if not exists created_at timestamptz;

alter table public.paint_formulas
  add column if not exists updated_at timestamptz;

-- Valores por defecto y NOT NULL en filas existentes (tabla vacía o con datos legacy)
update public.paint_formulas
set
  client_code = coalesce(client_code, ''),
  assembler_code = coalesce(assembler_code, ''),
  assembler = coalesce(assembler, ''),
  automobile = coalesce(automobile, ''),
  year = coalesce(year, ''),
  color = coalesce(color, ''),
  notes = coalesce(notes, ''),
  is_active = coalesce(is_active, true),
  created_at = coalesce(created_at, now()),
  updated_at = coalesce(updated_at, now())
where
  client_code is null
  or assembler_code is null
  or assembler is null
  or automobile is null
  or year is null
  or color is null
  or notes is null
  or is_active is null
  or created_at is null
  or updated_at is null;

alter table public.paint_formulas
  alter column client_code set default '',
  alter column client_code set not null,
  alter column assembler_code set default '',
  alter column assembler_code set not null,
  alter column assembler set default '',
  alter column assembler set not null,
  alter column automobile set default '',
  alter column automobile set not null,
  alter column year set default '',
  alter column year set not null,
  alter column color set default '',
  alter column color set not null,
  alter column notes set default '',
  alter column notes set not null,
  alter column is_active set default true,
  alter column is_active set not null,
  alter column created_at set default now(),
  alter column created_at set not null,
  alter column updated_at set default now(),
  alter column updated_at set not null;

-- Alinear precisión de base_weight con 00014 (idempotente si ya es numeric(18,6))
alter table public.paint_formulas
  alter column base_weight type numeric(18, 6) using base_weight::numeric(18, 6);

do $$
begin
  alter table public.paint_formulas
    add constraint paint_formulas_base_weight_positive check (base_weight > 0);
exception
  when duplicate_object then null;
end $$;

comment on column public.paint_formulas.workshop_id is
  'NULL = catálogo compartido a nivel organización.';
comment on column public.paint_formulas.base_weight is
  'Peso base de referencia (g). NUMERIC(18,6).';

create index if not exists paint_formulas_org_idx on public.paint_formulas (organization_id);
create index if not exists paint_formulas_workshop_idx on public.paint_formulas (workshop_id);

-- ---------------------------------------------------------------------------
-- formula_components: tabla completa (crear solo si no existe)
-- ---------------------------------------------------------------------------
create table if not exists public.formula_components (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  formula_id        uuid not null references public.paint_formulas (id) on delete cascade,
  inventory_item_id uuid references public.inventory_items (id) on delete set null,
  product_code      text not null,
  description       text not null,
  unit              public.inventory_unit not null,
  base_qty          numeric(18, 6) not null check (base_qty >= 0),
  cost_per_unit     numeric(18, 6) not null default 0 check (cost_per_unit >= 0),
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists formula_components_formula_idx on public.formula_components (formula_id);
create index if not exists formula_components_org_idx on public.formula_components (organization_id);

comment on column public.formula_components.base_qty is
  'Cantidad base del ingrediente en la fórmula maestra. NUMERIC(18,6).';
comment on column public.formula_components.cost_per_unit is
  'Costo unitario del ingrediente. NUMERIC(18,6).';

-- ---------------------------------------------------------------------------
-- Triggers updated_at (idempotentes)
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists paint_formulas_set_updated_at on public.paint_formulas;
create trigger paint_formulas_set_updated_at
  before update on public.paint_formulas
  for each row execute function public.set_updated_at();

drop trigger if exists formula_components_set_updated_at on public.formula_components;
create trigger formula_components_set_updated_at
  before update on public.formula_components
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.paint_formulas enable row level security;
alter table public.formula_components enable row level security;

drop policy if exists "paint_formulas_select" on public.paint_formulas;
create policy "paint_formulas_select"
  on public.paint_formulas for select
  using (
    public.row_in_user_organization(organization_id)
    and (
      workshop_id is null
      or public.can_access_workshop(workshop_id)
    )
  );

drop policy if exists "paint_formulas_manage" on public.paint_formulas;
create policy "paint_formulas_manage"
  on public.paint_formulas for all
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
    and (workshop_id is null or public.can_access_workshop(workshop_id))
  )
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
    and (workshop_id is null or public.can_access_workshop(workshop_id))
  );

drop policy if exists "formula_components_select" on public.formula_components;
create policy "formula_components_select"
  on public.formula_components for select
  using (public.row_in_user_organization(organization_id));

drop policy if exists "formula_components_manage" on public.formula_components;
create policy "formula_components_manage"
  on public.formula_components for all
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  )
  with check (public.row_in_user_organization(organization_id));
