-- Guarda fórmula maestra + componentes en una sola transacción (sin cabeceras huérfanas).

create or replace function public.save_formula_master(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_org_id uuid;
  v_role public.user_role;
  v_formula_id uuid;
  v_workshop_id uuid;
  v_component jsonb;
  v_idx int := 0;
  v_components jsonb;
  v_result jsonb;
begin
  v_org_id := public.current_organization_id();
  if v_org_id is null then
    raise exception 'Sesión sin organización válida.';
  end if;

  v_role := public.current_user_role();
  if v_role not in ('DISTRIBUIDOR', 'BITACORISTA') then
    raise exception 'No tiene permiso para guardar fórmulas maestras.';
  end if;

  v_components := coalesce(p_payload->'components', '[]'::jsonb);
  if jsonb_typeof(v_components) <> 'array' or jsonb_array_length(v_components) = 0 then
    raise exception 'La fórmula debe incluir al menos un ingrediente.';
  end if;

  v_workshop_id := nullif(trim(p_payload->>'workshop_id'), '')::uuid;
  if v_workshop_id is not null and not public.can_access_workshop(v_workshop_id) then
    raise exception 'La sede seleccionada no es accesible.';
  end if;

  v_formula_id := nullif(trim(p_payload->>'id'), '')::uuid;

  if v_formula_id is not null then
    if not exists (
      select 1 from public.paint_formulas pf
      where pf.id = v_formula_id and pf.organization_id = v_org_id
    ) then
      raise exception 'Fórmula no encontrada en su organización.';
    end if;

    update public.paint_formulas
    set
      workshop_id = v_workshop_id,
      name = coalesce(trim(p_payload->>'name'), ''),
      client_code = coalesce(trim(p_payload->>'client_code'), ''),
      assembler_code = coalesce(trim(p_payload->>'assembler_code'), ''),
      assembler = coalesce(trim(p_payload->>'assembler'), ''),
      automobile = coalesce(trim(p_payload->>'automobile'), ''),
      year = coalesce(trim(p_payload->>'year'), ''),
      color = coalesce(trim(p_payload->>'color'), ''),
      notes = coalesce(trim(p_payload->>'notes'), ''),
      base_weight = coalesce((p_payload->>'base_weight')::numeric(18, 6), 100),
      is_active = true,
      updated_at = now()
    where id = v_formula_id
      and organization_id = v_org_id;

    delete from public.formula_components
    where formula_id = v_formula_id
      and organization_id = v_org_id;
  else
    insert into public.paint_formulas (
      organization_id,
      workshop_id,
      name,
      client_code,
      assembler_code,
      assembler,
      automobile,
      year,
      color,
      notes,
      base_weight,
      is_active
    )
    values (
      v_org_id,
      v_workshop_id,
      coalesce(trim(p_payload->>'name'), ''),
      coalesce(trim(p_payload->>'client_code'), ''),
      coalesce(trim(p_payload->>'assembler_code'), ''),
      coalesce(trim(p_payload->>'assembler'), ''),
      coalesce(trim(p_payload->>'automobile'), ''),
      coalesce(trim(p_payload->>'year'), ''),
      coalesce(trim(p_payload->>'color'), ''),
      coalesce(trim(p_payload->>'notes'), ''),
      coalesce((p_payload->>'base_weight')::numeric(18, 6), 100),
      true
    )
    returning id into v_formula_id;
  end if;

  for v_component in select value from jsonb_array_elements(v_components)
  loop
    insert into public.formula_components (
      organization_id,
      formula_id,
      inventory_item_id,
      product_code,
      description,
      unit,
      base_qty,
      cost_per_unit,
      sort_order
    )
    values (
      v_org_id,
      v_formula_id,
      nullif(trim(v_component->>'inventory_item_id'), '')::uuid,
      coalesce(trim(v_component->>'product_code'), ''),
      coalesce(trim(v_component->>'description'), ''),
      (coalesce(trim(v_component->>'unit'), 'g'))::public.inventory_unit,
      coalesce((v_component->>'base_qty')::numeric(18, 6), 0),
      coalesce((v_component->>'cost_per_unit')::numeric(18, 6), 0),
      v_idx
    );
    v_idx := v_idx + 1;
  end loop;

  select jsonb_build_object(
    'formula', to_jsonb(f),
    'components', coalesce(
      (
        select jsonb_agg(to_jsonb(c) order by c.sort_order)
        from public.formula_components c
        where c.formula_id = v_formula_id
          and c.organization_id = v_org_id
      ),
      '[]'::jsonb
    )
  )
  into v_result
  from public.paint_formulas f
  where f.id = v_formula_id;

  return v_result;
end;
$$;

revoke all on function public.save_formula_master(jsonb) from public;
grant execute on function public.save_formula_master(jsonb) to authenticated;

comment on function public.save_formula_master(jsonb) is
  'Inserta o actualiza paint_formulas y formula_components en una transacción atómica.';
