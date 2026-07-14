-- Campos técnicos de clasificación de insumos y tipo de OT

create type public.inventory_supply_type as enum (
  'SISTEMA_PRINCIPAL',
  'COMPLEMENTARIOS_ALIADOS'
);

create type public.job_order_type as enum (
  'NORMAL',
  'RETRABAJO',
  'CORTESIA'
);

alter table public.inventory_items
  add column if not exists supply_type public.inventory_supply_type not null default 'SISTEMA_PRINCIPAL',
  add column if not exists mixing_ratio text;

comment on column public.inventory_items.supply_type is 'Clasificación para reportes: línea principal vs abrasivos/varios.';
comment on column public.inventory_items.mixing_ratio is 'Relación de mezcla, ej. 2:1 o 4:1 + 10%.';

alter table public.job_orders
  add column if not exists ot_type public.job_order_type not null default 'NORMAL',
  add column if not exists service_source text not null default '',
  add column if not exists advisor_consultant text not null default '';

comment on column public.job_orders.ot_type is 'NORMAL, RETRABAJO (no cuenta como ingreso) o CORTESIA.';
comment on column public.job_orders.service_source is 'Fuente de servicio (aseguradora/cliente).';
comment on column public.job_orders.advisor_consultant is 'Consultor o asesor que recibió el vehículo.';

alter table public.job_order_mix_lines
  add column if not exists mixing_ratio text,
  add column if not exists supply_type public.inventory_supply_type,
  add column if not exists line_subtotal numeric(18, 6) not null default 0;

alter table public.job_order_processives
  add column if not exists supply_type public.inventory_supply_type,
  add column if not exists line_subtotal numeric(18, 6) not null default 0;
