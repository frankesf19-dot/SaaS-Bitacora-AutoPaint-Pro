"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { receivePurchaseOrderAction } from "@/app/actions/receive-purchase-order"
import { deletePurchaseOrderAction } from "@/app/actions/delete-purchase-order"
import { fetchInventoryItems, type InventoryItem } from "@/lib/inventory-store"
import { createPurchaseOrder, fetchPurchaseOrders, type PurchaseOrder } from "@/lib/purchase-orders-store"
import { can } from "@/lib/permissions"
import { supabase } from "@/lib/supabase/client"
import type { UserRole } from "@/lib/session-types"
import { ACTION_PRESS_CLASS } from "@/lib/ui/action-button"
import { cn } from "@/lib/utils"
import { useSession } from "@/components/session-provider"
import { useTranslation } from "@/components/language-context"
import {
  formatDateTimePrint,
  localePrint,
  resolvePrintLanguage,
  tPrint,
} from "@/lib/i18n/print"
import type { Language as Lang } from "@/lib/i18n"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Search,
  Plus,
  Truck,
  Package,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  Printer,
  Trash2,
} from "lucide-react"

type OrderStatus = "Pendiente" | "Enviado" | "Recibido"

interface LowStockMaterial {
  id: string
  name: string
  unit: string
  quantity: number
  minStock: number
  supplier: string
}

const SUPPLIERS: string[] = []

function resolveSupplierFromInventory(product: string, items: InventoryItem[]): string | null {
  const key = product.trim().toLowerCase()
  if (!key) return null
  const match = items.find((item) => item.name.trim().toLowerCase() === key)
  const supplier = match?.supplier?.trim()
  return supplier || null
}

function withCurrentSupplier(order: PurchaseOrder, items: InventoryItem[]): PurchaseOrder {
  const supplier = resolveSupplierFromInventory(order.product, items)
  return supplier ? { ...order, supplier } : order
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function openPurchaseOrderPrintWindow(title: string, bodyInnerHtml: string, lang?: Lang) {
  const l = lang ?? resolvePrintLanguage()
  const htmlLang = l === "zh" ? "zh-Hans" : l
  const w = window.open("", "_blank")
  if (!w) return
  w.document.open()
  w.document.write(`<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" />
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, ui-sans-serif, system-ui, sans-serif; padding: 16px 20px; color: #18181b; font-size: 11px; line-height: 1.45; }
    h1 { font-size: 16px; font-weight: 700; margin: 0 0 4px 0; }
    .meta { color: #71717a; font-size: 10px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
    th, td { border: 1px solid #d4d4d8; padding: 6px 8px; vertical-align: top; }
    th { background: #f4f4f5; font-weight: 600; text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; color: #52525b; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .blank { min-height: 28px; background: #fafafa; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 28px; page-break-inside: avoid; }
    .sign-box { border: 1px solid #d4d4d8; border-radius: 8px; padding: 12px; }
    .sign-box h2 { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #52525b; margin: 0 0 10px 0; font-weight: 600; }
    .sign-line { border-bottom: 1px solid #18181b; min-height: 36px; margin-bottom: 8px; }
    .sign-label { font-size: 9px; color: #71717a; }
    .note { font-size: 9px; color: #71717a; margin-top: 14px; padding-top: 10px; border-top: 1px solid #e4e4e7; }
    .screen-only { margin-top: 14px; padding: 10px 12px; background: #f4f4f5; border-radius: 8px; font-size: 10px; color: #52525b; }
    @page { size: A4 portrait; margin: 12mm; }
    @media print {
      body { padding: 0; }
      .screen-only { display: none !important; }
    }
  </style>
</head>
<body>
${bodyInnerHtml}
<p class="screen-only">${escapeHtml(tPrint("reports.printCloseHint", l))}</p>
</body>
</html>`)
  w.document.close()
  w.focus()
  window.setTimeout(() => {
    w.print()
  }, 200)
}

function orderStatusPrintKey(status: OrderStatus): string {
  if (status === "Pendiente") return "orders.statusPending"
  if (status === "Enviado") return "orders.statusSent"
  return "orders.statusReceived"
}

function printPurchaseOrderReceipt(order: PurchaseOrder, workshopLabel: string, lang?: Lang) {
  const l = lang ?? resolvePrintLanguage()
  const loc = localePrint(l)
  const fecha = formatDateTimePrint(l)
  const statusLabel = tPrint(orderStatusPrintKey(order.status), l)
  const html = `
    <h1>${escapeHtml(tPrint("reports.receiptTitle", l))}</h1>
    <p class="meta">${escapeHtml(workshopLabel)} · ${escapeHtml(tPrint("reports.generated", l))} ${escapeHtml(fecha)} · ${escapeHtml(tPrint("reports.warehouseDoc", l))}</p>
    <table>
      <thead>
        <tr>
          <th>${escapeHtml(tPrint("orders.orderCol", l))}</th>
          <th>${escapeHtml(tPrint("orders.supplierCol", l))}</th>
          <th>${escapeHtml(tPrint("orders.productCol", l))}</th>
          <th class="num">${escapeHtml(tPrint("reports.qtyOrdered", l))}</th>
          <th>${escapeHtml(tPrint("inventory.unit", l))}</th>
          <th class="num">${escapeHtml(tPrint("reports.qtyReceived", l))}</th>
          <th>${escapeHtml(tPrint("reports.observations", l))}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>${escapeHtml(order.id)}</strong></td>
          <td>${escapeHtml(order.supplier)}</td>
          <td>${escapeHtml(order.product)}</td>
          <td class="num">${order.quantity.toLocaleString(loc)}</td>
          <td>${escapeHtml(order.unit)}</td>
          <td class="num blank">&nbsp;</td>
          <td class="blank">&nbsp;</td>
        </tr>
      </tbody>
    </table>
    <p class="meta">${escapeHtml(tPrint("reports.systemStatus", l))} <strong>${escapeHtml(statusLabel)}</strong> · ${escapeHtml(tPrint("orders.createdCol", l))}: ${escapeHtml(order.createdAt)} · ${escapeHtml(tPrint("orders.etaCol", l))}: ${escapeHtml(order.eta)}</p>
    <div class="signatures">
      <div class="sign-box">
        <h2>${escapeHtml(tPrint("reports.signReceiver", l))}</h2>
        <p class="sign-label">${escapeHtml(tPrint("reports.signReceiverSub", l))}</p>
        <div class="sign-line"></div>
        <p class="sign-label">${escapeHtml(tPrint("reports.fullName", l))}</p>
        <div class="sign-line" style="min-height:22px;margin-top:10px"></div>
        <p class="sign-label">${escapeHtml(tPrint("reports.receptionDate", l))}</p>
      </div>
      <div class="sign-box">
        <h2>${escapeHtml(tPrint("reports.signDeliverer", l))}</h2>
        <p class="sign-label">${escapeHtml(tPrint("reports.signDelivererSub", l))}</p>
        <div class="sign-line"></div>
        <p class="sign-label">${escapeHtml(tPrint("reports.fullName", l))}</p>
        <div class="sign-line" style="min-height:22px;margin-top:10px"></div>
        <p class="sign-label">${escapeHtml(tPrint("reports.companyOptional", l))}</p>
      </div>
    </div>
    <p class="note">${escapeHtml(tPrint("reports.receiptNote", l))}</p>
  `
  openPurchaseOrderPrintWindow(`${tPrint("orders.receiptCol", l)} ${order.id}`, html, l)
}

function NewOrderModal({
  open,
  onClose,
  onCreate,
  workshopLabel,
  lowStock,
  initialMaterialId,
}: {
  open: boolean
  onClose: () => void
  onCreate: (order: Omit<PurchaseOrder, "id" | "status" | "createdAt" | "eta">) => Promise<PurchaseOrder>
  workshopLabel: string
  lowStock: LowStockMaterial[]
  initialMaterialId?: string
}) {
  const { t, tParams, formatNumber, language } = useTranslation()

  const resolveMaterialId = (preferredId?: string) => {
    if (preferredId && lowStock.some((item) => item.id === preferredId)) return preferredId
    return lowStock[0]?.id ?? ""
  }

  const [supplier, setSupplier] = useState("")
  const [materialId, setMaterialId] = useState(() => resolveMaterialId(initialMaterialId))
  const [qty, setQty] = useState<number>(0)

  useEffect(() => {
    if (!open || lowStock.length === 0) return
    const nextId = resolveMaterialId(initialMaterialId)
    const nextMaterial = lowStock.find((item) => item.id === nextId) ?? lowStock[0]
    if (!nextMaterial) return
    setMaterialId(nextMaterial.id)
    setSupplier(nextMaterial.supplier || SUPPLIERS[0] || "")
    setQty(0)
  }, [open, initialMaterialId, lowStock])

  if (!open) return null
  if (lowStock.length === 0) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div className="bg-card border rounded-xl p-6 max-w-sm text-center space-y-3">
          <p className="text-sm text-muted-foreground">No hay materiales en bajo stock para pedir.</p>
          <Button onClick={onClose}>{t("buttons.close")}</Button>
        </div>
      </div>
    )
  }

  const material = lowStock.find((m) => m.id === materialId) ?? lowStock[0]!

  const buildPayload = (): Omit<PurchaseOrder, "id" | "status" | "createdAt" | "eta"> | null => {
    if (!material) return null
    const baseQty = qty > 0 ? qty : material.minStock * 2
    return {
      supplier,
      product: material.name,
      quantity: baseQty,
      unit: material.unit,
    }
  }

  const handleSave = async () => {
    const payload = buildPayload()
    if (!payload) return
    await onCreate(payload)
    onClose()
  }

  const handleSaveAndPrint = async (label: string) => {
    const payload = buildPayload()
    if (!payload) return
    const created = await onCreate(payload)
    printPurchaseOrderReceipt(created, label, language)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-card border border-border rounded-xl shadow-2xl">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-foreground">{t("orders.newOrderModalTitle")}</h3>
            <p className="text-xs text-muted-foreground mt-0.5">{t("orders.newOrderModalSub")}</p>
          </div>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("orders.supplierCol")}</Label>
            <select
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              className="w-full h-9 rounded-md border border-border bg-secondary text-sm px-3 focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {SUPPLIERS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("orders.productCol")}</Label>
            <select
              value={materialId}
              onChange={(e) => {
                const nextId = e.target.value
                setMaterialId(nextId)
                const nextMaterial = lowStock.find((item) => item.id === nextId)
                if (nextMaterial?.supplier) setSupplier(nextMaterial.supplier)
                setQty(0)
              }}
              className="w-full h-9 rounded-md border border-border bg-secondary text-sm px-3 focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {lowStock.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {tParams("orders.inStock", { qty: formatNumber(m.quantity), unit: m.unit })}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.quantity")}</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={qty || ""}
                onChange={(e) => setQty(parseFloat(e.target.value) || 0)}
                className="bg-secondary border-border focus-visible:ring-primary"
                placeholder={`${(material.minStock * 2).toLocaleString()} ${material.unit}`}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("inventory.unit")}</Label>
              <Input disabled value={material.unit} className="bg-muted border-border h-9 text-sm" />
            </div>
          </div>
        </div>
        <div className="px-6 pb-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3">
          <Button variant="ghost" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            {t("buttons.cancel")}
          </Button>
          <Button variant="outline" onClick={() => handleSaveAndPrint(workshopLabel)} className="gap-1.5">
            <Printer className="w-4 h-4" />
            {t("orders.saveAndPrint")}
          </Button>
          <Button onClick={handleSave} className="bg-primary text-primary-foreground hover:bg-primary/90">
            {t("orders.saveOrder")}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function OrdersView({
  organizationId,
  workshopId,
  workshopLabel,
  userRole,
}: {
  organizationId: string
  workshopId: string
  workshopLabel: string
  userRole: UserRole
}) {
  const session = useSession()
  const { t, tParams, formatNumber, language } = useTranslation()
  const [search, setSearch] = useState("")
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([])
  const [lowStock, setLowStock] = useState<LowStockMaterial[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMaterialId, setModalMaterialId] = useState<string | undefined>()
  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null)
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null)

  const canReceivePurchase = can(userRole, "orders.receive_purchase")
  const canManageOrders = can(userRole, "orders.manage") || canReceivePurchase

  const applyInventorySnapshot = useCallback((items: InventoryItem[]) => {
    setInventoryItems(items)
    const atRisk = items
      .filter((i) => i.minStock > 0 && i.quantity / i.minStock <= 1)
      .map((i) => ({
        id: i.id,
        name: i.name,
        unit: i.unit,
        quantity: i.quantity,
        minStock: i.minStock,
        supplier: i.supplier,
      }))
    setLowStock(atRisk)
    const suppliers = Array.from(new Set(items.map((i) => i.supplier).filter(Boolean)))
    if (suppliers.length) SUPPLIERS.splice(0, SUPPLIERS.length, ...suppliers)
  }, [])

  const reloadInventorySnapshot = useCallback(async () => {
    const items = await fetchInventoryItems(organizationId, workshopId)
    applyInventorySnapshot(items)
  }, [organizationId, workshopId, applyInventorySnapshot])

  useEffect(() => {
    fetchInventoryItems(organizationId, workshopId)
      .then(applyInventorySnapshot)
      .catch(() => {
        setInventoryItems([])
        setLowStock([])
      })
    fetchPurchaseOrders(organizationId, workshopId)
      .then(setOrders)
      .catch(() => setOrders([]))
  }, [organizationId, workshopId, applyInventorySnapshot])

  const ordersWithCurrentSupplier = useMemo(
    () => orders.map((order) => withCurrentSupplier(order, inventoryItems)),
    [orders, inventoryItems]
  )

  const filteredMaterials = lowStock.filter((m) => {
    const q = search.toLowerCase()
    return m.name.toLowerCase().includes(q) || m.supplier.toLowerCase().includes(q)
  })

  const createOrder = async (
    base: Omit<PurchaseOrder, "id" | "status" | "createdAt" | "eta">
  ): Promise<PurchaseOrder> => {
    const row = await createPurchaseOrder(
      organizationId,
      workshopId,
      { ...base, status: "Pendiente" },
      session.userId
    )
    setOrders((prev) => [row, ...prev])
    return row
  }

  const handleReceiveOrder = async (order: PurchaseOrder) => {
    if (receivingOrderId || !canReceivePurchase) return
    if (order.status !== "Pendiente" && order.status !== "Enviado") return
    if (!window.confirm(t("orders.receiveConfirm"))) return

    setReceivingOrderId(order.id)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (!accessToken) {
        throw new Error("Sesión expirada. Vuelva a iniciar sesión.")
      }

      const result = await receivePurchaseOrderAction(accessToken, order.id)
      if (!result.ok) {
        throw new Error(result.error)
      }

      const [nextOrders] = await Promise.all([
        fetchPurchaseOrders(organizationId, workshopId),
        reloadInventorySnapshot(),
      ])
      setOrders(nextOrders)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "No se pudo recibir el pedido.")
    } finally {
      setReceivingOrderId(null)
    }
  }

  const handleDeleteOrder = async (order: PurchaseOrder) => {
    if (deletingOrderId || receivingOrderId || !canManageOrders) return
    if (order.status === "Recibido") return
    if (order.status !== "Pendiente" && order.status !== "Enviado") return
    if (!window.confirm(t("orders.deleteOrderConfirm"))) return

    setDeletingOrderId(order.id)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (!accessToken) {
        throw new Error("Sesión expirada. Vuelva a iniciar sesión.")
      }

      const result = await deletePurchaseOrderAction(accessToken, order.id)
      if (!result.ok) {
        throw new Error(result.error)
      }

      setOrders((prev) => prev.filter((row) => row.id !== order.id))
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "No se pudo eliminar el pedido.")
    } finally {
      setDeletingOrderId(null)
    }
  }

  const statusConfig = useMemo<
    Record<OrderStatus, { label: string; color: string; bg: string; icon: React.ElementType }>
  >(
    () => ({
      Pendiente: {
        label: t("orders.statusPending"),
        color: "text-amber-700",
        bg: "bg-amber-50 border-amber-200",
        icon: Clock,
      },
      Enviado: {
        label: t("orders.statusSent"),
        color: "text-blue-700",
        bg: "bg-blue-50 border-blue-200",
        icon: Truck,
      },
      Recibido: {
        label: t("orders.statusReceived"),
        color: "text-emerald-700",
        bg: "bg-emerald-50 border-emerald-200",
        icon: CheckCircle2,
      },
    }),
    [t]
  )

  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-5 sm:space-y-6 max-w-[100vw] overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-foreground">{t("orders.title")}</h2>
          <p className="text-sm text-muted-foreground mt-0.5">{t("orders.subtitle")}</p>
        </div>
        <Button
          className="bg-primary text-primary-foreground hover:bg-primary/90 self-start sm:self-auto"
          onClick={() => {
            setModalMaterialId(undefined)
            setModalOpen(true)
          }}
        >
          <Plus className="w-4 h-4 mr-2" />
          {t("orders.newOrder")}
        </Button>
      </div>

      <Card className="border-border bg-card">
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              {t("orders.lowStockTitle")}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">{t("orders.lowStockSub")}</p>
          </div>
          <Badge variant="outline" className="text-[11px] border-amber-300 bg-amber-50 text-amber-700">
            {tParams("orders.materialsAtRisk", { count: lowStock.length })}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder={t("orders.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-secondary border-border focus-visible:ring-primary h-9 text-sm"
            />
          </div>
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-border bg-secondary/60">
                    <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.materialCol")}
                    </th>
                    <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("inventory.stock")}
                    </th>
                    <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.minimumCol")}
                    </th>
                    <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.supplierCol")}
                    </th>
                    <th className="text-center px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.actionCol")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMaterials.map((m, i) => {
                    const ratio = m.quantity / m.minStock
                    const critical = ratio <= 0.5
                    return (
                      <tr
                        key={m.id}
                        className={cn(
                          "border-b border-border/60",
                          i % 2 === 0 ? "bg-card" : "bg-secondary/30",
                          critical && "bg-red-50"
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                              <Package className="w-3.5 h-3.5 text-primary" />
                            </div>
                            <span className="font-medium text-foreground">{m.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <span className="font-bold text-foreground">
                            {formatNumber(m.quantity)}
                          </span>
                          <span className="text-xs text-muted-foreground ml-1">{m.unit}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-sm text-muted-foreground">
                          {formatNumber(m.minStock)} {m.unit}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-muted-foreground">{m.supplier}</td>
                        <td className="px-4 py-2.5 text-center">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs"
                            onClick={() => {
                              setModalMaterialId(m.id)
                              setModalOpen(true)
                            }}
                          >
                            {t("orders.createOrder")}
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {filteredMaterials.length === 0 && (
              <div className="py-10 text-center text-sm text-muted-foreground">
                {t("orders.noFilterMatch")}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              {t("orders.recentOrders")}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">{t("orders.recentSub")}</p>
          </div>
          <Badge variant="outline" className="text-[11px]">
            {tParams("orders.ordersCount", { count: ordersWithCurrentSupplier.length })}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[860px]">
                <thead>
                  <tr className="border-b border-border bg-secondary/60">
                    <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.orderCol")}
                    </th>
                    <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.supplierCol")}
                    </th>
                    <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.productCol")}
                    </th>
                    <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.quantityCol")}
                    </th>
                    <th className="text-center px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.statusCol")}
                    </th>
                    <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.createdCol")}
                    </th>
                    <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("orders.etaCol")}
                    </th>
                    <th className="text-center px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider w-[120px]">
                      {t("orders.receiveCol")}
                    </th>
                    <th className="text-center px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider w-[72px]">
                      {t("orders.receiptCol")}
                    </th>
                    {canManageOrders && (
                      <th className="text-center px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider w-[56px]">
                        {t("buttons.delete")}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {ordersWithCurrentSupplier.map((o, i) => {
                    const cfg = statusConfig[o.status]
                    const Icon = cfg.icon
                    return (
                      <tr
                        key={o.id}
                        className={cn(
                          "border-b border-border/60",
                          i % 2 === 0 ? "bg-card" : "bg-secondary/30"
                        )}
                      >
                        <td className="px-4 py-2.5 text-xs font-semibold text-primary">
                          {o.id}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-foreground">{o.supplier}</td>
                        <td className="px-4 py-2.5 text-sm text-muted-foreground">{o.product}</td>
                        <td className="px-4 py-2.5 text-right">
                          <span className="font-bold text-foreground">
                            {formatNumber(o.quantity)}
                          </span>
                          <span className="text-xs text-muted-foreground ml-1">{o.unit}</span>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold",
                              cfg.bg,
                              cfg.color
                            )}
                          >
                            <Icon className="w-3 h-3" />
                            {cfg.label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                          {o.createdAt}
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                          {o.eta}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {canReceivePurchase &&
                          (o.status === "Pendiente" || o.status === "Enviado") ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={receivingOrderId !== null}
                              className={cn(
                                "h-8 min-w-[5.5rem] text-xs font-semibold",
                                ACTION_PRESS_CLASS,
                                receivingOrderId === o.id && "pointer-events-none opacity-80"
                              )}
                              onClick={() => void handleReceiveOrder(o)}
                            >
                              {receivingOrderId === o.id ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  {t("orders.receiveProcessing")}
                                </span>
                              ) : (
                                t("orders.receive")
                              )}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            aria-label={tParams("orders.printReceiptAria", { id: o.id })}
                            title={t("orders.printReceiptTitle")}
                            onClick={() => printPurchaseOrderReceipt(o, workshopLabel, language)}
                          >
                            <Printer className="h-4 w-4" />
                          </Button>
                        </td>
                        {canManageOrders && (
                          <td className="px-4 py-2.5 text-center">
                            {(o.status === "Pendiente" || o.status === "Enviado") ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={deletingOrderId !== null || receivingOrderId !== null}
                                className={cn(
                                  "h-8 w-8 text-muted-foreground hover:text-destructive",
                                  ACTION_PRESS_CLASS,
                                  deletingOrderId === o.id && "pointer-events-none opacity-80"
                                )}
                                aria-label={tParams("orders.deleteOrderAria", { id: o.id })}
                                title={t("orders.deleteOrder")}
                                onClick={() => void handleDeleteOrder(o)}
                              >
                                {deletingOrderId === o.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Trash2 className="h-4 w-4" />
                                )}
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {ordersWithCurrentSupplier.length === 0 && (
              <div className="py-10 text-center text-sm text-muted-foreground">
                {t("orders.noOrdersYet")}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <NewOrderModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false)
          setModalMaterialId(undefined)
        }}
        onCreate={createOrder}
        workshopLabel={workshopLabel}
        lowStock={lowStock}
        initialMaterialId={modalMaterialId}
      />
    </div>
  )
}

