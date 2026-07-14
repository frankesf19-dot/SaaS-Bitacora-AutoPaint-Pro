import { supabase } from "@/lib/supabase/client"
import { toInventoryUnit } from "@/lib/supabase/mappers"
import type { PurchaseOrderStatus } from "@/lib/supabase/database.types"

export interface PurchaseOrder {
  id: string
  supplier: string
  product: string
  quantity: number
  unit: string
  status: PurchaseOrderStatus
  createdAt: string
  eta: string
}

export async function fetchPurchaseOrders(
  organizationId: string,
  workshopId: string
): Promise<PurchaseOrder[]> {
  const { data, error } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("workshop_id", workshopId)
    .order("created_at", { ascending: false })

  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id,
    supplier: row.supplier,
    product: row.product,
    quantity: Number(row.quantity),
    unit: row.unit,
    status: row.status,
    createdAt: new Date(row.created_at).toLocaleDateString("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    eta: row.eta
      ? new Date(row.eta).toLocaleDateString("es-MX", { day: "2-digit", month: "short" })
      : "—",
  }))
}

export async function createPurchaseOrder(
  organizationId: string,
  workshopId: string,
  order: Omit<PurchaseOrder, "id" | "createdAt" | "eta"> & { eta?: string },
  userId?: string
): Promise<PurchaseOrder> {
  const { data, error } = await supabase
    .from("purchase_orders")
    .insert({
      organization_id: organizationId,
      workshop_id: workshopId,
      supplier: order.supplier,
      product: order.product,
      quantity: order.quantity,
      unit: toInventoryUnit(order.unit),
      status: order.status,
      created_by: userId ?? null,
    })
    .select("*")
    .single()

  if (error) throw error

  return {
    id: data.id,
    supplier: data.supplier,
    product: data.product,
    quantity: Number(data.quantity),
    unit: data.unit,
    status: data.status,
    createdAt: new Date(data.created_at).toLocaleDateString("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    eta: "—",
  }
}
