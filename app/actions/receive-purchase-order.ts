"use server"

import { createClient } from "@supabase/supabase-js"

export type ReceivePurchaseOrderResult =
  | {
      ok: true
      purchaseOrderId: string
      inventoryItemId: string
      product: string
      newQuantity: number
      receivedQuantity: number
    }
  | { ok: false; error: string }

export async function receivePurchaseOrderAction(
  accessToken: string,
  purchaseOrderId: string
): Promise<ReceivePurchaseOrderResult> {
  const id = purchaseOrderId?.trim()
  if (!id) {
    return { ok: false, error: "Pedido de compra inválido." }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) {
    return { ok: false, error: "Configuración de Supabase incompleta." }
  }
  if (!accessToken?.trim()) {
    return { ok: false, error: "Sesión no válida." }
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: caller, error: callerError } = await authClient.auth.getUser(accessToken)
  if (callerError || !caller.user) {
    return { ok: false, error: callerError?.message ?? "Sesión expirada." }
  }

  const authed = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })

  const { data, error } = await authed.rpc("receive_purchase_order", {
    p_purchase_order_id: id,
  })

  if (error) {
    return { ok: false, error: error.message || "No se pudo recibir el pedido." }
  }

  const payload = data as Record<string, unknown> | null
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Respuesta inválida al recibir el pedido." }
  }

  return {
    ok: true,
    purchaseOrderId: String(payload.purchase_order_id ?? id),
    inventoryItemId: String(payload.inventory_item_id ?? ""),
    product: String(payload.product ?? ""),
    newQuantity: Number(payload.new_quantity ?? 0),
    receivedQuantity: Number(payload.received_quantity ?? 0),
  }
}
