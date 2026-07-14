"use client"

import dynamic from "next/dynamic"
import { useCallback, useEffect, useState } from "react"
import { AppSidebar, firstSidebarViewForRole, type ActiveView } from "@/components/app-sidebar"
import { TopHeader } from "@/components/top-header"
import { DashboardView } from "@/components/dashboard-view"
import { InventoryView } from "@/components/inventory-view"
import { OrdersView } from "@/components/orders-view"
import { FormulasView } from "@/components/formulas-view"
import { useSession } from "@/components/session-provider"
import { can, sidebarPermissionForView } from "@/lib/permissions"
import { isAssignedOrdersRole } from "@/lib/session-types"
import { ROLE_DISTRIBUIDOR, type UserRole } from "@/lib/session-types"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { SettingsView } from "@/components/settings-view"
import { ProfileView } from "@/components/profile-view"
import { ReportsView } from "@/components/reports-view"
import { ViewTransition } from "@/components/view-transition"
import { AccessRestricted } from "@/components/access-restricted"
import { ModuleErrorBoundary } from "@/components/module-error-boundary"
import { useTranslation } from "@/components/language-context"
import { safeNavigate } from "@/lib/safe-navigate"
import { DEFAULT_PLATFORM_NAME } from "@/lib/organization-branding"
import { searchWorkOrders } from "@/lib/work-orders-store"
import { toast } from "@/hooks/use-toast"

const BitacoraAdvancedView = dynamic(
  () =>
    import("@/components/bitacora-advanced-view").then((mod) => ({
      default: mod.BitacoraAdvancedView,
    })),
  {
    ssr: false,
    loading: () => <div className="min-h-[40vh] p-6" aria-busy="true" />,
  }
)

function firstAllowedView(role: UserRole): ActiveView {
  return firstSidebarViewForRole(role)
}

export default function Home() {
  const session = useSession()
  const { t, tParams } = useTranslation()
  const [activeView, setActiveView] = useState<ActiveView>("dashboard")
  const [deepLinkOrder, setDeepLinkOrder] = useState<string | undefined>()
  const [deepLinkStep, setDeepLinkStep] = useState<number | undefined>()
  const [deepLinkSearchQuery, setDeepLinkSearchQuery] = useState<string | undefined>()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const allowedForView = (view: ActiveView) => can(session.role, sidebarPermissionForView(view))

  useEffect(() => {
    if (session.loading) return
    if (session.isAuthenticated) return
    safeNavigate("/login")
  }, [session.loading, session.isAuthenticated])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const view = params.get("view") as ActiveView | null
    const order = params.get("order")
    const step = Number(params.get("step") || "")
    const validViews: ActiveView[] = [
      "dashboard",
      "bitacora",
      "new-bitacora",
      "inventory",
      "orders",
      "formulas",
      "reportes",
      "settings",
      "profile",
    ]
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
  }, [session.role, activeView])

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)")
    const close = () => setMobileNavOpen(false)
    mq.addEventListener("change", close)
    return () => mq.removeEventListener("change", close)
  }, [])

  const goSafe = () => setActiveView(firstAllowedView(session.role))

  const resolveSearchWorkshopIds = useCallback((): string[] => {
    if (session.role === ROLE_DISTRIBUIDOR) {
      if (session.corporateBranchFilter !== "global" && session.operationalBranchId) {
        return [session.operationalBranchId]
      }
      return session.branches.map((branch) => branch.id)
    }
    const homeBranchId = session.personaHomeBranchId ?? session.operationalBranchId
    return homeBranchId ? [homeBranchId] : []
  }, [
    session.role,
    session.corporateBranchFilter,
    session.operationalBranchId,
    session.personaHomeBranchId,
    session.branches,
  ])

  const handleHeaderOrderSearch = useCallback(
    async (query: string) => {
      const trimmed = query.trim()
      if (!trimmed) return

      if (!can(session.role, "sidebar.bitacora")) {
        toast({
          variant: "destructive",
          title: t("header.searchBitacoraDenied"),
        })
        return
      }

      const workshopIds = resolveSearchWorkshopIds()
      if (workshopIds.length === 0) {
        toast({
          variant: "destructive",
          title: t("dashboard.chooseBranchTitle"),
          description: t("dashboard.chooseBranchGlobal"),
        })
        return
      }

      try {
        const hits = await searchWorkOrders(session.organizationId, workshopIds, trimmed)
        if (hits.length === 0) {
          toast({
            variant: "destructive",
            title: t("header.searchNoResults"),
          })
          return
        }

        const qLower = trimmed.toLowerCase()
        const exact = hits.find((hit) => hit.orderNum.toLowerCase() === qLower)
        const primary = exact ?? hits[0]
        const canOpenFromSearch =
          can(session.role, "bitacora.capture") || can(session.role, "bitacora.see_assigned")

        if (session.role === ROLE_DISTRIBUIDOR) {
          session.setCorporateBranchFilter(primary.workshopId)
        }

        if ((hits.length === 1 || exact) && canOpenFromSearch) {
          setDeepLinkOrder(primary.orderId)
          setDeepLinkSearchQuery(undefined)
          setDeepLinkStep(1)
        } else {
          setDeepLinkOrder(undefined)
          setDeepLinkStep(undefined)
          setDeepLinkSearchQuery(trimmed)
          if (hits.length > 1 && !exact) {
            toast({
              title: tParams("header.searchMultipleResults", { count: String(hits.length) }),
            })
          }
        }

        setActiveView("bitacora")
      } catch {
        toast({
          variant: "destructive",
          title: t("header.searchNoResults"),
        })
      }
    },
    [resolveSearchWorkshopIds, session, t, tParams]
  )


  if (session.loading || (session.profileMissing && !session.organizationId)) {
    return null
  }

  if (!session.isAuthenticated) {
    return null
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {mobileNavOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/50 lg:hidden app-mobile-overlay"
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
        <TopHeader
          onMenuClick={() => setMobileNavOpen(true)}
          onNavigate={setActiveView}
          onSearchOrder={handleHeaderOrderSearch}
        />
        <main className="flex-1 overflow-y-auto">
          <ViewTransition transitionKey={activeView}>
          {!allowedForView(activeView) ? (
            <AccessRestricted view={activeView} onGoSafe={goSafe} />
          ) : (
            <>
              {activeView === "dashboard" && (
                <ModuleErrorBoundary moduleName="Dashboard">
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
                </ModuleErrorBoundary>
              )}
              {activeView === "bitacora" &&
                (session.role === ROLE_DISTRIBUIDOR && session.operationalBranchId === null ? (
                  <div className="p-6">
                    <Card className="max-w-xl border-amber-300/70 bg-amber-50/50 dark:bg-amber-950/25">
                      <CardHeader>
                        <CardTitle>{t("dashboard.chooseBranchTitle")}</CardTitle>
                        <p className="text-sm text-muted-foreground">{t("dashboard.chooseBranchBitacora")}</p>
                      </CardHeader>
                      <CardContent />
                    </Card>
                  </div>
                ) : (
                  <ModuleErrorBoundary moduleName="Bitácora">
                  <BitacoraAdvancedView
                    organizationId={session.organizationId}
                    userId={session.userId}
                    branchId={(session.operationalBranchId ?? session.personaHomeBranchId)!}
                    role={session.role}
                    operatorId={session.operatorId ?? undefined}
                    operatorDisplayName={session.displayName}
                    showOrdersPanel
                    showCreateForm={false}
                    initialOrderId={deepLinkOrder}
                    initialStep={deepLinkStep}
                    initialSearchQuery={deepLinkSearchQuery}
                    onOrderConfirmed={() => {
                      setDeepLinkOrder(undefined)
                      setDeepLinkStep(undefined)
                      setDeepLinkSearchQuery(undefined)
                      setActiveView(
                        session.role === "DISTRIBUIDOR" || isAssignedOrdersRole(session.role)
                          ? "bitacora"
                          : "dashboard"
                      )
                    }}
                  />
                  </ModuleErrorBoundary>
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
                  <ModuleErrorBoundary moduleName="Nueva bitácora">
                  <BitacoraAdvancedView
                    organizationId={session.organizationId}
                    userId={session.userId}
                    branchId={(session.operationalBranchId ?? session.personaHomeBranchId)!}
                    role={session.role}
                    operatorId={session.operatorId ?? undefined}
                    operatorDisplayName={session.displayName}
                    showOrdersPanel={false}
                    showCreateForm
                    onOrderConfirmed={() => {
                      setDeepLinkOrder(undefined)
                      setDeepLinkStep(undefined)
                      setActiveView("bitacora")
                    }}
                  />
                  </ModuleErrorBoundary>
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
                <ModuleErrorBoundary moduleName="Inventario">
                <InventoryView
                  organizationId={session.organizationId}
                  userId={session.userId}
                  workshopLabel={session.displayBranchName}
                  userRole={session.role}
                />
                </ModuleErrorBoundary>
              ) : null}
              {activeView === "orders" && (
                <ModuleErrorBoundary moduleName="Pedidos">
                <OrdersView
                  organizationId={session.organizationId}
                  workshopId={(session.operationalBranchId ?? session.personaHomeBranchId)!}
                  workshopLabel={session.displayBranchName}
                  userRole={session.role}
                />
                </ModuleErrorBoundary>
              )}
              {activeView === "formulas" && (
                <ModuleErrorBoundary moduleName="Fórmulas">
                <FormulasView
                  organizationId={session.organizationId}
                  workshopId={session.operationalBranchId ?? session.personaHomeBranchId ?? undefined}
                />
                </ModuleErrorBoundary>
              )}
              {activeView === "reportes" && (() => {
                const reportWorkshopIds =
                  session.role === ROLE_DISTRIBUIDOR
                    ? session.corporateBranchFilter === "global"
                      ? session.branches.map((b) => b.id)
                      : session.operationalBranchId
                        ? [session.operationalBranchId]
                        : []
                    : session.personaHomeBranchId
                      ? [session.personaHomeBranchId]
                      : []
                const reportScopeLabel =
                  session.role === ROLE_DISTRIBUIDOR && session.corporateBranchFilter === "global"
                    ? t("reports.fullNetwork")
                    : session.displayBranchName

                if (reportWorkshopIds.length === 0) {
                  return (
                    <div className="p-6">
                      <Card className="max-w-xl border-amber-300/70 bg-amber-50/50">
                        <CardHeader>
                          <CardTitle>{t("dashboard.chooseBranchTitle")}</CardTitle>
                          <p className="text-sm text-muted-foreground">{t("dashboard.chooseBranchGlobal")}</p>
                        </CardHeader>
                        <CardContent />
                      </Card>
                    </div>
                  )
                }

                return (
                  <ModuleErrorBoundary moduleName="Reportes">
                    <ReportsView
                      organizationId={session.organizationId}
                      role={session.role}
                      workshopIds={reportWorkshopIds}
                      scopeLabel={reportScopeLabel}
                      organizationLogoUrl={session.organization.logo_url}
                      organizationName={
                        session.organization.custom_name?.trim() || DEFAULT_PLATFORM_NAME
                      }
                    />
                  </ModuleErrorBoundary>
                )
              })()}
              {activeView === "settings" && (
                <ModuleErrorBoundary moduleName="Configuración">
                <SettingsView />
                </ModuleErrorBoundary>
              )}
              {activeView === "profile" && (
                <ModuleErrorBoundary moduleName="Perfil">
                <ProfileView />
                </ModuleErrorBoundary>
              )}
            </>
          )}
          </ViewTransition>
        </main>
      </div>
    </div>
  )
}
