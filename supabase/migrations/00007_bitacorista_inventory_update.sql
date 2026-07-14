-- BITACORISTA debe poder actualizar stock al confirmar OT (movimientos ya permitidos en insert).
drop policy if exists "inventory_items_update" on public.inventory_items;

create policy "inventory_items_update"
  on public.inventory_items for update
  using (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'ADMINISTRADOR', 'BITACORISTA')
  )
  with check (
    public.row_in_user_organization(organization_id)
    and public.can_access_workshop(workshop_id)
  );
