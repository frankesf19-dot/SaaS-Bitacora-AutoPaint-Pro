"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { AppSidebar, type ActiveView } from "@/components/app-sidebar"
import { TopHeader } from "@/components/top-header"
import { DashboardView } from "@/components/dashboard-view"
import { BitacoraAdvancedView } from "@/components/bitacora-advanced-view"
import { InventoryView } from "@/components/inventory-view"
import { OrdersView } from "@/components/orders-view"
import { FormulasView } from "@/components/formulas-view"
import { useSession } from "@/components/session-provider"
import { can, sidebarPermissionForView } from "@/lib/permissions"
import { ROLE_DISTRIBUIDOR, type UserRole } from "@/lib/session-types"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { SettingsView } from "@/components/settings-view"
import { AccessRestricted } from "@/components/access-restricted"
import { useTranslation } from "@/components/language-context"
import { isAppAuthenticated } from "@/lib/app-auth"

function firstAllowedView(role: UserRole): ActiveView {
  const priority: Record<UserRole, ActiveView[]> = {
    DISTRIBUIDOR: ["dashboard", "bitacora", "new-bitacora", "inventory", "formulas", "orders", "settings"],
    GERENTE: ["dashboard", "bitacora", "formulas"],
    ADMINISTRADOR: ["inventory", "orders"],
    BITACORISTA: ["bitacora", "new-bitacora", "formulas"],
  }
  const list = priority[role]
  return list.find((v) => can(role, sidebarPermissionForView(v))) ?? "dashboard"
}

export default function Home() {
  const router = useRouter()
  const session = useSession()
  const { t } = useTranslation()
  const [authReady, setAuthReady] = useState(false)
  const [activeView, setActiveView] = useState<ActiveView>("dashboard")
  const [deepLinkOrder, setDeepLinkOrder] = useState<string | undefined>()
  const [deepLinkStep, setDeepLinkStep] = useState<number | undefined>()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const allowedForView = (view: ActiveView) => can(session.role, sidebarPermissionForView(view))

  useEffect(() => {
    if (!isAppAuthenticated()) {
      router.replace("/login")
      return
    }
    setAuthReady(true)
  }, [router])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const view = params.get("view") as ActiveView | null
    const order = params.get("order")
    const step = Number(params.get("step") || "")
    const validViews: ActiveView[] = ["dashboard", "bitacora", "new-bitacora", "inventory", "orders", "formulas", "settings"]
    if (view && validViews.includes(view)) {
      setActiveView(view)
    }
    if (order) setDeepLinkOrder(order)
    if (Number.isFinite(step) && step > 0) setDeepLinkStep(step)
  }, [])

  useEffect(() => {
    if (!allowedForView(activeView)) {
      setActiveView(firstAllowedView(session.role))
    }
  }, [session.role])

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)")
    const close = () => setMobileNavOpen(false)
    mq.addEventListener("change", close)
    return () => mq.removeEventListener("change", close)
  }, [])

  const goSafe = () => setActiveView(firstAllowedView(session.role))

  const supplyChainOnly = !can(session.role, "orders.see_sale_prices")

  if (!authReady) {
    return <div className="min-h-dvh bg-background" aria-busy="true" />
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {mobileNavOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          aria-label="Cerrar menú"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <AppSidebar
        activeView={activeView}
        onNavigate={setActiveView}
        mobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
      />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden w-full">
        <TopHeader activeView={activeView} onMenuClick={() => setMobileNavOpen(true)} />
        <main className="flex-1 overflow-y-auto">
          <div key={activeView} className="app-view-transition min-h-full">
          {!allowedForView(activeView) ? (
            <AccessRestricted view={activeView} onGoSafe={goSafe} />
          ) : (
            <>
              {activeView === "dashboard" && (
                <DashboardView
                  onOperatorGoBitacora={() => setActiveView("bitacora")}
                  onOperatorGoFormulas={() => setActiveView("formulas")}
                  onOpenOrderInBitacora={(branchId, orderId) => {
                    if (session.role === ROLE_DISTRIBUIDOR) {
                      session.setCorporateBranchFilter(branchId)
                    }
                    setDeepLinkOrder(orderId)
                    setDeepLinkStep(1)
                    setActiveView("bitacora")
                  }}
                />
              )}
              {activeView === "bitacora" &&
                (session.role === ROLE_DISTRIBUIDOR && session.operationalBranchId === null ? (
                  <div className="p-6">
                    <Card className="max-w-xl border-amber-300/70 bg-amber-50/50 dark:bg-amber-950/25">
                      <CardHeader>
                        <CardTitle>{t("dashboard.chooseBranchTitle")}</CardTitle>
                        <p className="text-sm text-muted-foreground">{t("dashboard.chooseBranchGlobal")}</p>
                      </CardHeader>
                      <CardContent />
                    </Card>
                  </div>
                ) : (
                  <BitacoraAdvancedView
                    branchId={(session.operationalBranchId ?? session.personaHomeBranchId)!}
                    role={session.role}
                    operatorId={session.operatorId ?? undefined}
                    operatorDisplayName={session.displayName}
                    showOrdersPanel
                    showCreateForm={session.role === "GERENTE"}
                    initialOrderId={deepLinkOrder}
                    initialStep={deepLinkStep}
                    onOrderConfirmed={() => {
                      setDeepLinkOrder(undefined)
                      setDeepLinkStep(undefined)
                      setActiveView(session.role === "DISTRIBUIDOR" || session.role === "BITACORISTA" ? "bitacora" : "dashboard")
                    }}
                  />
                ))}
              {activeView === "new-bitacora" &&
                (session.role === ROLE_DISTRIBUIDOR && session.operationalBranchId === null ? (
                  <div className="p-6">
                    <Card className="max-w-xl border-amber-300/70 bg-amber-50/50 dark:bg-amber-950/25">
                      <CardHeader>
                        <CardTitle>{t("dashboard.chooseBranchTitle")}</CardTitle>
                        <p className="text-sm text-muted-foreground">{t("dashboard.chooseBranchNewOt")}</p>
                      </CardHeader>
                      <CardContent />
                    </Card>
                  </div>
                ) : (
                  <BitacoraAdvancedView
                    branchId={(session.operationalBranchId ?? session.personaHomeBranchId)!}
                    role={session.role}
                    operatorId={session.operatorId ?? undefined}
                    operatorDisplayName={session.displayName}
                    showOrdersPanel={false}
                    showCreateForm
                    onOrderConfirmed={() => {
                      setActiveView("bitacora")
                    }}
                  />
                ))}
              {activeView === "inventory" && session.operationalBranchId === null && session.role === ROLE_DISTRIBUIDOR ? (
                <div className="p-6">
                  <Card className="max-w-lg border-dashed border-border">
                    <CardHeader>
                      <CardTitle className="text-base">{t("inventory.requiresBranchTitle")}</CardTitle>
                      <p className="text-sm text-muted-foreground">{t("inventory.requiresBranchBody")}</p>
                    </CardHeader>
                  </Card>
                </div>
              ) : activeView === "inventory" ? (
                <InventoryView branchId={(session.operationalBranchId ?? session.personaHomeBranchId)!} userRole={session.role} />
              ) : null}
              {activeView === "orders" && <OrdersView supplyChainOnly={supplyChainOnly} />}
              {activeView === "formulas" && <FormulasView />}
              {activeView === "settings" && <SettingsView />}
            </>
          )}
          </div>
        </main>
      </div>
    </div>
  )
}
