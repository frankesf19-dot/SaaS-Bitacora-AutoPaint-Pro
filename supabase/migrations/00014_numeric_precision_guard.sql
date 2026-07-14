-- Garantiza NUMERIC(18,6) en cantidades de inventario y fórmulas (sin float/double).
-- Idempotente: seguro si 00001_initial_schema.sql ya definió estos tipos.

-- Inventario (existencias y mínimos)
alter table public.inventory_items
  alter column quantity type numeric(18, 6) using quantity::numeric(18, 6),
  alter column min_stock type numeric(18, 6) using min_stock::numeric(18, 6),
  alter column cost_per_unit type numeric(18, 6) using cost_per_unit::numeric(18, 6);

comment on column public.inventory_items.quantity is 'Existencia actual. NUMERIC(18,6) — sin pérdida de precisión float.';
comment on column public.inventory_items.min_stock is 'Stock mínimo. NUMERIC(18,6).';
comment on column public.inventory_items.cost_per_unit is 'Costo unitario. NUMERIC(18,6).';

-- Componentes de fórmula (cantidad base por ingrediente)
alter table public.formula_components
  alter column base_qty type numeric(18, 6) using base_qty::numeric(18, 6),
  alter column cost_per_unit type numeric(18, 6) using cost_per_unit::numeric(18, 6);

comment on column public.formula_components.base_qty is 'Cantidad base del ingrediente en la fórmula maestra. NUMERIC(18,6).';

-- Peso base de la fórmula maestra
alter table public.paint_formulas
  alter column base_weight type numeric(18, 6) using base_weight::numeric(18, 6);

comment on column public.paint_formulas.base_weight is 'Peso base de referencia (g). NUMERIC(18,6).';

-- Movimientos de inventario (afectan existencias)
alter table public.inventory_movements
  alter column quantity type numeric(18, 6) using quantity::numeric(18, 6);
