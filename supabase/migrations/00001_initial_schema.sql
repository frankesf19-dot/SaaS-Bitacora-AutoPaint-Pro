-- =============================================================================
-- Auto Paint Pro — Esquema inicial multi-tenant (Supabase)
-- Ejecutar en: SQL Editor → New query → Run
-- Alineado con tipos de lib/session-types, inventory-store, paint-formulas,
-- work-orders-store y vehicle-step1-schema.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Extensiones
-- ---------------------------------------------------------------------------
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tipos enumerados
-- ---------------------------------------------------------------------------
create type public.user_role as enum (
  'DISTRIBUIDOR',
  'GERENTE',
  'ADMINISTRADOR',
  'BITACORISTA'
);

create type public.inventory_unit as enum (
  'ml',
  'g',
  'pzas',
  'rollos'
);

create type public.job_order_status as enum (
  'draft',
  'active',
  'completed',
  'cancelled'
);

create type public.piece_work_mode as enum (
  'internal',
  'external',
  'both',
  'fading'
);

create type public.inventory_movement_direction as enum (
  'in',
  'out'
);

create type public.purchase_order_status as enum (
  'Pendiente',
  'Enviado',
  'Recibido'
);

create type public.evidence_type as enum (
  'before',
  'after'
);

-- ---------------------------------------------------------------------------
-- Organizaciones (Distribuidores / tenant raíz)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  slug          text not null unique,
  contact_email text,
  phone         text,
  settings      jsonb not null default '{}'::jsonb,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.organizations is 'Distribuidor / red corporativa (tenant raíz).';

-- ---------------------------------------------------------------------------
-- Talleres (sucursales dentro de una organización)
-- ---------------------------------------------------------------------------
create table public.workshops (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null,
  code             text not null,
  city_label       text,
  address          text,
  efficiency_score numeric(5, 2) check (efficiency_score >= 0 and efficiency_score <= 100),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, code)
);

create index workshops_organization_id_idx on public.workshops (organization_id);

comment on table public.workshops is 'Taller / sucursal. Equivale a branchId en el demo local.';

-- ---------------------------------------------------------------------------
-- Perfiles de usuario (1:1 con auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  workshop_id     uuid references public.workshops (id) on delete set null,
  role            public.user_role not null default 'BITACORISTA',
  display_name    text not null,
  email           text not null,
  avatar_url      text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create or replace function public.enforce_profile_workshop_org()
returns trigger
language plpgsql
as $$
begin
  if new.workshop_id is not null then
    if not exists (
      select 1
      from public.workshops w
      where w.id = new.workshop_id
        and w.organization_id = new.organization_id
    ) then
      raise exception 'workshop_id must belong to the same organization_id';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_workshop_org_check
  before insert or update on public.profiles
  for each row execute function public.enforce_profile_workshop_org();

create index profiles_organization_id_idx on public.profiles (organization_id);
create index profiles_workshop_id_idx on public.profiles (workshop_id);
create index profiles_role_idx on public.profiles (role);

comment on table public.profiles is 'Usuario de la app con rol y alcance por organización/taller.';

-- ---------------------------------------------------------------------------
-- Inventario por taller (soporta ml, g, pzas, rollos)
-- ---------------------------------------------------------------------------
create table public.inventory_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  workshop_id     uuid not null references public.workshops (id) on delete cascade,
  product_code    text,
  name            text not null,
  category        text not null default 'General',
  quantity        numeric(18, 6) not null default 0 check (quantity >= 0),
  unit            public.inventory_unit not null,
  min_stock       numeric(18, 6) not null default 0 check (min_stock >= 0),
  cost_per_unit   numeric(18, 6) not null default 0 check (cost_per_unit >= 0),
  supplier        text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (workshop_id, name, unit)
);

create index inventory_items_org_idx on public.inventory_items (organization_id);
create index inventory_items_workshop_idx on public.inventory_items (workshop_id);
create index inventory_items_product_code_idx on public.inventory_items (product_code) where product_code is not null;

comment on table public.inventory_items is 'Stock por taller. Cantidades sin redondeo de negocio (hasta 6 decimales).';

-- ---------------------------------------------------------------------------
-- Movimientos de inventario (auditoría / bitácora de almacén)
-- ---------------------------------------------------------------------------
create table public.inventory_movements (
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

create index inventory_movements_org_idx on public.inventory_movements (organization_id);
create index inventory_movements_workshop_idx on public.inventory_movements (workshop_id);
create index inventory_movements_item_idx on public.inventory_movements (inventory_item_id);
create index inventory_movements_job_order_idx on public.inventory_movements (job_order_id);

-- ---------------------------------------------------------------------------
-- Fórmulas maestras (catálogo de pintura)
-- ---------------------------------------------------------------------------
create table public.paint_formulas (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  workshop_id     uuid references public.workshops (id) on delete cascade,
  name            text not null,
  client_code     text not null default '',
  assembler_code  text not null default '',
  assembler       text not null default '',
  automobile      text not null default '',
  year            text not null default '',
  color           text not null default '',
  notes           text not null default '',
  base_weight     numeric(18, 6) not null default 100 check (base_weight > 0),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index paint_formulas_org_idx on public.paint_formulas (organization_id);
create index paint_formulas_workshop_idx on public.paint_formulas (workshop_id);

comment on column public.paint_formulas.workshop_id is 'NULL = catálogo compartido a nivel organización.';

-- ---------------------------------------------------------------------------
-- Ingredientes / componentes de fórmula
-- ---------------------------------------------------------------------------
create table public.formula_components (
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

create index formula_components_formula_idx on public.formula_components (formula_id);
create index formula_components_org_idx on public.formula_components (organization_id);

-- ---------------------------------------------------------------------------
-- Órdenes de trabajo / bitácora (job_orders)
-- ---------------------------------------------------------------------------
create table public.job_orders (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  workshop_id      uuid not null references public.workshops (id) on delete cascade,
  order_num        text not null,
  status           public.job_order_status not null default 'draft',
  assigned_to      uuid references public.profiles (id) on delete set null,

  -- Vehículo (vehicle-step1-schema)
  client           text not null default '',
  piramide         text not null default '',
  brand            text not null default '',
  line             text not null default '',
  year             text not null default '',
  vin              text,
  plates           text not null default '',
  color_code       text not null default '',
  color_name       text not null default '',
  painter          text not null default '',
  tone_variant     text,
  vehicle_size     text not null default 'Compacto',
  vehicle_label    text,

  -- Mezcla / fórmula
  formula_id       uuid references public.paint_formulas (id) on delete set null,
  formula_name     text,
  formula_code     text,
  target_weight    numeric(18, 6) not null default 0,
  real_prepared    numeric(18, 6) not null default 0,
  suggested_price  numeric(18, 6) not null default 0,

  -- Estado congelado y borrador del wizard (compatibilidad con SavedWorkOrder)
  snapshot         jsonb,
  draft_wizard     jsonb,

  confirmed_at     timestamptz,
  cancelled_at     timestamptz,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  unique (workshop_id, order_num)
);

create index job_orders_org_idx on public.job_orders (organization_id);
create index job_orders_workshop_idx on public.job_orders (workshop_id);
create index job_orders_status_idx on public.job_orders (status);
create index job_orders_assigned_idx on public.job_orders (assigned_to);
create index job_orders_created_at_idx on public.job_orders (created_at desc);

comment on table public.job_orders is 'Bitácora / OT. Piezas y evidencia en tablas hijas.';

-- FK tardía: movimientos de inventario → job_orders
alter table public.inventory_movements
  add constraint inventory_movements_job_order_fk
  foreign key (job_order_id) references public.job_orders (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Piezas por orden de trabajo
-- ---------------------------------------------------------------------------
create table public.job_order_pieces (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_order_id    uuid not null references public.job_orders (id) on delete cascade,
  label           text not null,
  quantity        integer not null default 1 check (quantity > 0),
  mode            public.piece_work_mode not null default 'external',
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now()
);

create index job_order_pieces_order_idx on public.job_order_pieces (job_order_id);
create index job_order_pieces_org_idx on public.job_order_pieces (organization_id);

-- ---------------------------------------------------------------------------
-- Evidencia fotográfica (antes / después por pieza)
-- ---------------------------------------------------------------------------
create table public.job_order_evidence (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_order_id    uuid not null references public.job_orders (id) on delete cascade,
  piece_id        uuid references public.job_order_pieces (id) on delete cascade,
  piece_label     text not null,
  evidence_type   public.evidence_type not null,
  storage_path    text not null,
  mime_type       text,
  file_size_bytes bigint,
  captured_by     uuid references public.profiles (id) on delete set null,
  captured_at     timestamptz not null default now()
);

create index job_order_evidence_order_idx on public.job_order_evidence (job_order_id);
create index job_order_evidence_org_idx on public.job_order_evidence (organization_id);

comment on column public.job_order_evidence.storage_path is 'Ruta en Supabase Storage, ej. org_id/workshop_id/job_order_id/before-puerta-chofer.jpg';

-- ---------------------------------------------------------------------------
-- Líneas de mezcla consumidas en la OT
-- ---------------------------------------------------------------------------
create table public.job_order_mix_lines (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_order_id    uuid not null references public.job_orders (id) on delete cascade,
  product_code    text not null,
  description     text not null,
  unit            public.inventory_unit not null,
  cost_per_unit   numeric(18, 6) not null default 0,
  theoretical_qty numeric(18, 6) not null default 0,
  actual_qty      numeric(18, 6),
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now()
);

create index job_order_mix_lines_order_idx on public.job_order_mix_lines (job_order_id);

-- ---------------------------------------------------------------------------
-- Procesivos / materiales auxiliares de la OT
-- ---------------------------------------------------------------------------
create table public.job_order_processives (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  job_order_id      uuid not null references public.job_orders (id) on delete cascade,
  inventory_item_id uuid references public.inventory_items (id) on delete set null,
  name              text not null,
  qty               numeric(18, 6) not null default 0,
  unit              public.inventory_unit not null,
  cost_per_unit     numeric(18, 6) not null default 0,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now()
);

create index job_order_processives_order_idx on public.job_order_processives (job_order_id);

-- ---------------------------------------------------------------------------
-- Registro de mermas
-- ---------------------------------------------------------------------------
create table public.waste_logs (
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

create index waste_logs_org_idx on public.waste_logs (organization_id);
create index waste_logs_workshop_idx on public.waste_logs (workshop_id);
create index waste_logs_job_order_idx on public.waste_logs (job_order_id);

-- ---------------------------------------------------------------------------
-- Órdenes de compra (módulo almacén / proveedores)
-- ---------------------------------------------------------------------------
create table public.purchase_orders (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  workshop_id     uuid not null references public.workshops (id) on delete cascade,
  supplier        text not null,
  product         text not null,
  quantity        numeric(18, 6) not null check (quantity > 0),
  unit            public.inventory_unit not null,
  status          public.purchase_order_status not null default 'Pendiente',
  eta             date,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index purchase_orders_org_idx on public.purchase_orders (organization_id);
create index purchase_orders_workshop_idx on public.purchase_orders (workshop_id);

-- ---------------------------------------------------------------------------
-- Utilidades: updated_at automático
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

create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

create trigger workshops_set_updated_at
  before update on public.workshops
  for each row execute function public.set_updated_at();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger inventory_items_set_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

create trigger paint_formulas_set_updated_at
  before update on public.paint_formulas
  for each row execute function public.set_updated_at();

create trigger formula_components_set_updated_at
  before update on public.formula_components
  for each row execute function public.set_updated_at();

create trigger job_orders_set_updated_at
  before update on public.job_orders
  for each row execute function public.set_updated_at();

create trigger purchase_orders_set_updated_at
  before update on public.purchase_orders
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Perfil automático al registrarse (opcional; ajustar organization_id manual
-- o vía invitación en producción)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sin organización asignada: el admin debe vincular al usuario después.
  -- Evita fallos silenciosos si no hay org por defecto.
  return new;
end;
$$;

-- Descomentar si quieres hook mínimo en signup:
-- create trigger on_auth_user_created
--   after insert on auth.users
--   for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Helpers RLS (security definer — leen el perfil del usuario autenticado)
-- ---------------------------------------------------------------------------
create or replace function public.current_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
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
as $$
  select (public.current_profile()).organization_id;
$$;

create or replace function public.current_workshop_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select (public.current_profile()).workshop_id;
$$;

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select (public.current_profile()).role;
$$;

create or replace function public.is_distributor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((public.current_user_role()) = 'DISTRIBUIDOR', false);
$$;

create or replace function public.can_access_workshop(p_workshop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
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

create or replace function public.row_in_user_organization(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_organization_id = public.current_organization_id();
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security (RLS)
-- ---------------------------------------------------------------------------
alter table public.organizations      enable row level security;
alter table public.workshops          enable row level security;
alter table public.profiles           enable row level security;
alter table public.inventory_items    enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.paint_formulas     enable row level security;
alter table public.formula_components enable row level security;
alter table public.job_orders         enable row level security;
alter table public.job_order_pieces   enable row level security;
alter table public.job_order_evidence enable row level security;
alter table public.job_order_mix_lines enable row level security;
alter table public.job_order_processives enable row level security;
alter table public.waste_logs         enable row level security;
alter table public.purchase_orders    enable row level security;

-- Organizaciones: solo la propia
create policy "organizations_select_own"
  on public.organizations for select
  using (id = public.current_organization_id());

create policy "organizations_update_distributor"
  on public.organizations for update
  using (id = public.current_organization_id() and public.is_distributor())
  with check (id = public.current_organization_id());

-- Talleres: distribuidor ve todos los de su org; resto solo el suyo
create policy "workshops_select"
  on public.workshops for select
  using (public.row_in_user_organization(organization_id));

create policy "workshops_insert_distributor"
  on public.workshops for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.is_distributor()
  );

create policy "workshops_update_distributor"
  on public.workshops for update
  using (public.row_in_user_organization(organization_id) and public.is_distributor())
  with check (public.row_in_user_organization(organization_id));

create policy "workshops_delete_distributor"
  on public.workshops for delete
  using (public.row_in_user_organization(organization_id) and public.is_distributor());

-- Perfiles: misma organización; cada usuario edita su propio perfil básico
create policy "profiles_select_same_org"
  on public.profiles for select
  using (public.row_in_user_organization(organization_id));

create policy "profiles_update_self_or_distributor"
  on public.profiles for update
  using (
    id = auth.uid()
    or (public.row_in_user_organization(organization_id) and public.is_distributor())
  )
  with check (public.row_in_user_organization(organization_id));

create policy "profiles_insert_distributor"
  on public.profiles for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.is_distributor()
  );

-- Inventario
create policy "inventory_items_select"
  on public.inventory_items for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "inventory_items_insert"
  on public.inventory_items for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'ADMINISTRADOR')
  );

create policy "inventory_items_update"
  on public.inventory_items for update
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'ADMINISTRADOR')
  )
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "inventory_items_delete"
  on public.inventory_items for delete
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'ADMINISTRADOR')
  );

-- Movimientos de inventario
create policy "inventory_movements_select"
  on public.inventory_movements for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "inventory_movements_insert"
  on public.inventory_movements for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'ADMINISTRADOR', 'BITACORISTA')
  );

-- Fórmulas (catálogo org o por taller)
create policy "paint_formulas_select"
  on public.paint_formulas for select
  using (
    public.row_in_user_organization(organization_id)
    and (
      workshop_id is null
      or public.can_access_workshop(workshop_id)
    )
  );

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

create policy "formula_components_select"
  on public.formula_components for select
  using (public.row_in_user_organization(organization_id));

create policy "formula_components_manage"
  on public.formula_components for all
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  )
  with check (public.row_in_user_organization(organization_id));

-- Job orders (bitácora)
create policy "job_orders_select"
  on public.job_orders for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "job_orders_insert"
  on public.job_orders for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

create policy "job_orders_update"
  on public.job_orders for update
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA', 'GERENTE')
  )
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "job_orders_delete"
  on public.job_orders for delete
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() = 'DISTRIBUIDOR'
  );

-- Política genérica para tablas hijas de job_orders (piezas, evidencia, mezcla, procesivos)
create policy "job_order_pieces_all"
  on public.job_order_pieces for all
  using (public.row_in_user_organization(organization_id))
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA', 'GERENTE')
  );

create policy "job_order_evidence_all"
  on public.job_order_evidence for all
  using (public.row_in_user_organization(organization_id))
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

create policy "job_order_mix_lines_all"
  on public.job_order_mix_lines for all
  using (public.row_in_user_organization(organization_id))
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

create policy "job_order_processives_all"
  on public.job_order_processives for all
  using (public.row_in_user_organization(organization_id))
  with check (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

-- Mermas
create policy "waste_logs_select"
  on public.waste_logs for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "waste_logs_insert"
  on public.waste_logs for insert
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
  );

-- Órdenes de compra
create policy "purchase_orders_select"
  on public.purchase_orders for select
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

create policy "purchase_orders_manage"
  on public.purchase_orders for all
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'ADMINISTRADOR')
  )
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );

-- ---------------------------------------------------------------------------
-- Storage (evidencia fotográfica) — ejecutar después de crear el bucket
-- Dashboard → Storage → New bucket: "job-evidence" (privado)
-- ---------------------------------------------------------------------------
-- insert into storage.buckets (id, name, public) values ('job-evidence', 'job-evidence', false);
--
-- create policy "job_evidence_storage_select"
--   on storage.objects for select
--   using (
--     bucket_id = 'job-evidence'
--     and (storage.foldername(name))[1] = public.current_organization_id()::text
--   );
--
-- create policy "job_evidence_storage_insert"
--   on storage.objects for insert
--   with check (
--     bucket_id = 'job-evidence'
--     and (storage.foldername(name))[1] = public.current_organization_id()::text
--     and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA')
--   );

-- ---------------------------------------------------------------------------
-- Datos semilla opcionales (descomentar para demo inicial)
-- ---------------------------------------------------------------------------
/*
insert into public.organizations (id, name, slug, contact_email)
values (
  'a0000000-0000-4000-8000-000000000001',
  'Auto Paint Pro Demo',
  'auto-paint-demo',
  'demo@auto-paint.mx'
);

insert into public.workshops (id, organization_id, name, code, city_label, efficiency_score)
values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Guadalajara Matriz', 'GDL', 'GDL · Jalisco', 92),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Monterrey Centro', 'MTY', 'MTY · Nuevo León', 84),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'Cancún Caribe', 'CUN', 'CUN · Quintana Roo', 78);
*/
