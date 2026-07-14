-- Corrige receive_purchase_order cuando inventory_items no tiene created_at.

alter table public.inventory_items
  add column if not exists created_at timestamptz not null default now();

alter table public.inventory_items
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.receive_purchase_order(p_purchase_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_org_id uuid;
  v_user_id uuid;
  v_role public.user_role;
  v_po public.purchase_orders%rowtype;
  v_item public.inventory_items%rowtype;
  v_new_qty numeric(18, 6);
begin
  v_org_id := public.current_organization_id();
  v_user_id := auth.uid();
  v_role := public.current_user_role();

  if v_org_id is null then
    raise exception 'Sesión sin organización válida.';
  end if;

  if v_role not in ('DISTRIBUIDOR', 'ADMINISTRADOR', 'GERENTE') then
    raise exception 'No tiene permiso para recibir pedidos de compra.';
  end if;

  select *
  into v_po
  from public.purchase_orders po
  where po.id = p_purchase_order_id
    and po.organization_id = v_org_id
  for update;

  if not found then
    raise exception 'Pedido de compra no encontrado.';
  end if;

  if not public.can_access_workshop(v_po.workshop_id) then
    raise exception 'No tiene acceso a la sede del pedido.';
  end if;

  if v_po.status = 'Recibido' then
    raise exception 'El pedido ya fue recibido.';
  end if;

  if v_po.status not in ('Pendiente', 'Enviado') then
    raise exception 'Solo se pueden recibir pedidos pendientes o enviados.';
  end if;

  select *
  into v_item
  from public.inventory_items ii
  where ii.organization_id = v_org_id
    and ii.workshop_id = v_po.workshop_id
    and lower(trim(ii.name)) = lower(trim(v_po.product))
    and ii.unit = v_po.unit
  order by ii.id
  limit 1
  for update;

  if not found then
    raise exception 'No se encontró el producto "%" con unidad % en inventario de la sede.', v_po.product, v_po.unit;
  end if;

  v_new_qty := coalesce(v_item.quantity, 0) + v_po.quantity;

  update public.inventory_items
  set quantity = v_new_qty,
      updated_at = now()
  where id = v_item.id
    and organization_id = v_org_id;

  insert into public.inventory_movements (
    organization_id,
    workshop_id,
    inventory_item_id,
    direction,
    quantity,
    unit,
    reason,
    created_by
  ) values (
    v_org_id,
    v_po.workshop_id,
    v_item.id,
    'in',
    v_po.quantity,
    v_po.unit,
    'Reabastecimiento de Compra',
    v_user_id
  );

  update public.purchase_orders
  set status = 'Recibido',
      updated_at = now()
  where id = v_po.id
    and organization_id = v_org_id;

  return jsonb_build_object(
    'purchase_order_id', v_po.id,
    'inventory_item_id', v_item.id,
    'product', v_po.product,
    'previous_quantity', v_item.quantity,
    'new_quantity', v_new_qty,
    'received_quantity', v_po.quantity,
    'status', 'Recibido'
  );
end;
$$;

revoke all on function public.receive_purchase_order(uuid) from public;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
