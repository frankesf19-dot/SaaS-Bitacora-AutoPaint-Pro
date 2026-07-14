"use client"

import { useEffect, useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import {
  LayoutDashboard,
  ClipboardList,
  FilePlus2,
  Package,
  ChevronLeft,
  ChevronRight,
  Settings,
  ShoppingCart,
  FlaskConical,
  FileBarChart,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useTranslation } from "@/components/language-context"
import { useSession } from "@/components/session-provider"
import { can, sidebarPermissionForView } from "@/lib/permissions"
import { DEFAULT_PLATFORM_NAME } from "@/lib/organization-branding"
import { readPendingCustomName } from "@/lib/pending-branding"
import { initialsFromBrandName } from "@/lib/session-initials"
import type { UserRole } from "@/lib/session-types"

export type ActiveView =
  | "dashboard"
  | "bitacora"
  | "new-bitacora"
  | "inventory"
  | "orders"
  | "formulas"
  | "reportes"
  | "settings"
  | "profile"

interface AppSidebarProps {
  activeView: ActiveView
  onNavigate: (view: ActiveView) => void
  mobileOpen?: boolean
  onMobileClose?: () => void
}

function viewAllowed(role: UserRole, id: ActiveView): boolean {
  return can(role, sidebarPermissionForView(id))
}

const SIDEBAR_VIEW_ORDER: ActiveView[] = [
  "dashboard",
  "bitacora",
  "new-bitacora",
  "formulas",
  "inventory",
  "orders",
  "reportes",
]

/** Primera vista del menú lateral permitida para el rol (orden del sidebar). */
export function firstSidebarViewForRole(role: UserRole): ActiveView {
  return SIDEBAR_VIEW_ORDER.find((view) => viewAllowed(role, view)) ?? "dashboard"
}

const NAV_ITEMS_BASE: Array<{
  id: ActiveView
  labelKey: string
  icon: typeof LayoutDashboard
  badge: string | null
}> = [
  { id: "dashboard", labelKey: "menu.dashboard", icon: LayoutDashboard, badge: null },
  { id: "bitacora", labelKey: "menu.bitacora", icon: ClipboardList, badge: null },
  { id: "new-bitacora", labelKey: "menu.newBitacora", icon: FilePlus2, badge: null },
  { id: "formulas", labelKey: "menu.formulas", icon: FlaskConical, badge: null },
  { id: "inventory", labelKey: "menu.inventory", icon: Package, badge: null },
  { id: "orders", labelKey: "menu.orders", icon: ShoppingCart, badge: null },
  { id: "reportes", labelKey: "menu.reportes", icon: FileBarChart, badge: null },
]

export function AppSidebar({
  activeView,
  onNavigate,
  mobileOpen = false,
  onMobileClose,
}: AppSidebarProps) {
  const [collapsed, setCollapsed] = useState(false)
  const session = useSession()
  const { t } = useTranslation()
  const [pendingName, setPendingName] = useState<string | null>(null)

  useEffect(() => {
    setPendingName(readPendingCustomName())
  }, [session.organization.custom_name, session.organization.ready])

  const productName = useMemo(() => {
    const fromSession = session.organization.custom_name?.trim()
    if (fromSession) return fromSession
    if (pendingName) return pendingName
    return DEFAULT_PLATFORM_NAME
  }, [session.organization.custom_name, pendingName])

  const productNameClass = useMemo(() => {
    const len = productName.length
    if (len > 28) return "text-[10px] leading-snug"
    if (len > 22) return "text-[11px] leading-snug"
    if (len > 18) return "text-xs leading-snug"
    return "text-sm leading-tight"
  }, [productName])

  const brandInitials = useMemo(() => initialsFromBrandName(productName), [productName])

  const brandingPending = Boolean(session.organizationId) && !session.organization.ready

  const visibleNav = useMemo(
    () => NAV_ITEMS_BASE.filter((item) => viewAllowed(session.role, item.id)),
    [session.role]
  )

  const settingsAllowed = can(session.role, "sidebar.settings")

  const nav = (item: (typeof NAV_ITEMS_BASE)[number]) => {
    const Icon = item.icon
    const active = activeView === item.id
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onNavigate(item.id)
          onMobileClose?.()
        }}
        className={cn(
          "w-full flex items-center gap-3 px-3 py-3 min-h-11 rounded-md text-sm font-medium transition-all duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-primary/10 text-primary border border-primary/20"
            : "text-muted-foreground hover:bg-primary/5 hover:text-primary",
          collapsed && "lg:justify-center lg:px-0 lg:py-2.5"
        )}
        aria-current={active ? "page" : undefined}
      >
        <Icon className="w-5 h-5 shrink-0" />
        <span className={cn("flex-1 text-left", collapsed && "lg:hidden")}>{t(item.labelKey)}</span>
        {item.badge && (
          <Badge className={cn("bg-primary/15 text-primary border-primary/20 text-xs px-1.5 py-0 h-5", collapsed && "lg:hidden")}>
            {item.badge}
          </Badge>
        )}
      </button>
    )
  }

  return (
    <aside
      className={cn(
        "flex flex-col h-dvh border-r border-border shrink-0 bg-sidebar z-50",
        "fixed inset-y-0 left-0 w-[min(17rem,88vw)] transition-transform duration-300 ease-out",
        "lg:sticky lg:top-0 lg:translate-x-0 lg:w-auto",
        mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        collapsed ? "lg:w-16" : "lg:w-60"
      )}

    >
      {/* Logo */}
      <div
        className={cn(
          "flex items-center gap-3 px-4 py-4 border-b border-border",
          collapsed && "lg:justify-center lg:px-0 lg:py-5"
        )}
      >
        <div
          className={cn(
            "flex items-center justify-center w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 shrink-0 overflow-hidden"
          )}
        >
          {session.organization.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={session.organization.logo_url}
              alt=""
              className="max-w-[85%] max-h-[85%] w-auto h-auto object-contain"
            />
          ) : (
            <span className="text-[11px] font-semibold tracking-tight text-primary">{brandInitials}</span>
          )}
        </div>
        <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
          <p
            className={cn(
              "font-semibold text-foreground line-clamp-2 transition-opacity",
              productNameClass,
              brandingPending && "opacity-60 animate-pulse"
            )}
          >
            {productName}
          </p>
          <p className="text-xs text-muted-foreground truncate">{t("app.tagline")}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="lg:hidden shrink-0 size-11"
          onClick={onMobileClose}
          aria-label={t("buttons.close")}
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      {/* Nav: solo rutas permitidas por rol (sin candados visibles) */}
      <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto">{visibleNav.map(nav)}</nav>

      {/* Bottom */}
      <div className="px-2 py-3 border-t border-border space-y-1">
        {settingsAllowed && (
          <button
            type="button"
            onClick={() => {
              onNavigate("settings")
              onMobileClose?.()
            }}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-3 min-h-11 rounded-md text-sm font-medium transition-all duration-150",
              activeView === "settings"
                ? "bg-primary/10 text-primary border border-primary/20"
                : "text-muted-foreground hover:bg-primary/5 hover:text-primary",
              collapsed && "lg:justify-center lg:px-0 lg:py-2.5"
            )}
          >
            <Settings className="w-5 h-5 shrink-0" />
            <span className={cn("flex-1 text-left", collapsed && "lg:hidden")}>{t("menu.settings")}</span>
          </button>
        )}
      </div>

      {/* Collapse Toggle — solo escritorio ancho */}
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setCollapsed(!collapsed)}
        className={cn(
          "hidden lg:flex absolute -right-3 top-20 w-6 h-6 rounded-full border border-border bg-sidebar text-muted-foreground hover:text-foreground hover:bg-secondary z-10"
        )}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
      </Button>
    </aside>
  )
}
