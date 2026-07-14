-- Elimina un pedido de compra pendiente o enviado (no altera inventario).

create or replace function public.delete_purchase_order(p_purchase_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_org_id uuid;
  v_role public.user_role;
  v_po public.purchase_orders%rowtype;
begin
  v_org_id := public.current_organization_id();
  v_role := public.current_user_role();

  if v_org_id is null then
    raise exception 'Sesión sin organización válida.';
  end if;

  if v_role not in ('DISTRIBUIDOR', 'ADMINISTRADOR', 'GERENTE') then
    raise exception 'No tiene permiso para eliminar pedidos de compra.';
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
    raise exception 'No se puede eliminar un pedido ya recibido. El inventario ya fue actualizado.';
  end if;

  if v_po.status not in ('Pendiente', 'Enviado') then
    raise exception 'Solo se pueden eliminar pedidos pendientes o enviados.';
  end if;

  delete from public.purchase_orders
  where id = v_po.id
    and organization_id = v_org_id;

  return jsonb_build_object(
    'purchase_order_id', v_po.id,
    'product', v_po.product,
    'deleted', true
  );
end;
$$;

revoke all on function public.delete_purchase_order(uuid) from public;
grant execute on function public.delete_purchase_order(uuid) to authenticated;

comment on function public.delete_purchase_order(uuid) is
  'Elimina un pedido de compra no recibido sin modificar inventario.';
