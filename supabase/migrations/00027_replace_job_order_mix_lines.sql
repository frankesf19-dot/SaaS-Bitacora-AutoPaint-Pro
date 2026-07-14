-- Reemplazo atómico de líneas de mezcla (DELETE + INSERT en una transacción).
-- Elimina mixRows obsoleto del JSON draft_wizard en OT confirmadas.

create or replace function public.replace_job_order_mix_lines(
  p_order_id uuid,
  p_lines jsonb,
  p_strip_draft_mix_rows boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_org_id uuid;
  v_line jsonb;
  v_idx int := 0;
begin
  select o.organization_id
  into v_org_id
  from public.job_orders o
  where o.id = p_order_id
    and o.organization_id = public.current_organization_id()
    and public.can_access_workshop(o.workshop_id);

  if v_org_id is null then
    raise exception 'Orden no encontrada o sin permiso de acceso';
  end if;

  if public.current_user_role() not in ('DISTRIBUIDOR', 'BITACORISTA') then
    raise exception 'Sin permiso para guardar la mezcla';
  end if;

  delete from public.job_order_mix_lines
  where job_order_id = p_order_id;

  for v_line in select value from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) as t(value)
  loop
    insert into public.job_order_mix_lines (
      organization_id,
      job_order_id,
      product_code,
      description,
      unit,
      cost_per_unit,
      theoretical_qty,
      actual_qty,
      mixing_ratio,
      supply_type,
      line_subtotal,
      sort_order
    ) values (
      v_org_id,
      p_order_id,
      coalesce(v_line->>'product_code', ''),
      coalesce(v_line->>'description', ''),
      coalesce(v_line->>'unit', 'g')::public.inventory_unit,
      coalesce((v_line->>'cost_per_unit')::numeric, 0),
      coalesce((v_line->>'theoretical_qty')::numeric, 0),
      coalesce(
        (v_line->>'actual_qty')::numeric,
        coalesce((v_line->>'theoretical_qty')::numeric, 0)
      ),
      nullif(v_line->>'mixing_ratio', ''),
      coalesce(
        nullif(v_line->>'supply_type', '')::public.inventory_supply_type,
        'SISTEMA_PRINCIPAL'::public.inventory_supply_type
      ),
      coalesce((v_line->>'line_subtotal')::numeric, 0),
      v_idx
    );
    v_idx := v_idx + 1;
  end loop;

  if p_strip_draft_mix_rows then
    update public.job_orders
    set draft_wizard = case
      when draft_wizard is null then null
      else draft_wizard - 'mixRows'
    end
    where id = p_order_id
      and organization_id = v_org_id;
  end if;
end;
$$;

revoke all on function public.replace_job_order_mix_lines(uuid, jsonb, boolean) from public;
grant execute on function public.replace_job_order_mix_lines(uuid, jsonb, boolean) to authenticated;

comment on function public.replace_job_order_mix_lines(uuid, jsonb, boolean) is
  'Reemplazo atómico de job_order_mix_lines para captura en bitácora; opcionalmente purga draft_wizard.mixRows.';
