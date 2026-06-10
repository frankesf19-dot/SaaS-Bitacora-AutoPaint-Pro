"use client"

import { Bell, Building2, ChevronDown, LogOut, Menu, Search, Shuffle } from "lucide-react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { ActiveView } from "@/components/app-sidebar"
import { LanguageSwitcher } from "@/components/language-switcher"
import { useTranslation } from "@/components/language-context"
import { useSession } from "@/components/session-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  ROLE_ADMINISTRADOR,
  ROLE_BITACORISTA,
  ROLE_DISTRIBUIDOR,
  ROLE_GERENTE,
  type UserRole,
} from "@/lib/session-types"
import { cn } from "@/lib/utils"
import { can } from "@/lib/permissions"
import { clearAppAuthenticated } from "@/lib/app-auth"

const VIEW_TITLE_KEYS: Record<ActiveView, { titleKey: string; subtitleKey: string }> = {
  dashboard: { titleKey: "header.dashboardTitle", subtitleKey: "header.dashboardSubtitle" },
  bitacora: { titleKey: "header.bitacoraTitle", subtitleKey: "header.bitacoraSubtitle" },
  "new-bitacora": { titleKey: "header.newBitacoraTitle", subtitleKey: "header.newBitacoraSubtitle" },
  inventory: { titleKey: "header.inventoryTitle", subtitleKey: "header.inventorySubtitle" },
  orders: { titleKey: "header.ordersTitle", subtitleKey: "header.ordersSubtitle" },
  formulas: { titleKey: "header.formulasTitle", subtitleKey: "header.formulasSubtitle" },
  settings: { titleKey: "header.settingsTitle", subtitleKey: "header.settingsSubtitle" },
}

const ROLE_MENU: Array<{ role: UserRole; titleKey: string; subtitleKey: string }> = [
  {
    role: ROLE_DISTRIBUIDOR,
    titleKey: "roles.distributorTitle",
    subtitleKey: "roles.distributorSubtitle",
  },
  {
    role: ROLE_GERENTE,
    titleKey: "roles.managerTitle",
    subtitleKey: "roles.managerSubtitle",
  },
  {
    role: ROLE_ADMINISTRADOR,
    titleKey: "roles.administratorTitle",
    subtitleKey: "roles.administratorSubtitle",
  },
  {
    role: ROLE_BITACORISTA,
    titleKey: "roles.logkeeperTitle",
    subtitleKey: "roles.logkeeperSubtitle",
  },
]

interface TopHeaderProps {
  activeView: ActiveView
  onMenuClick?: () => void
}

export function TopHeader({ activeView, onMenuClick }: TopHeaderProps) {
  const router = useRouter()
  const session = useSession()
  const { t } = useTranslation()
  const viewKeys = VIEW_TITLE_KEYS[activeView]
  const title = t(viewKeys.titleKey)
  const subtitle = t(viewKeys.subtitleKey)

  return (
    <header className="sticky top-0 z-30 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 lg:px-6 min-h-16 py-2 border-b border-border bg-background/90 backdrop-blur-md">
      {onMenuClick && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="lg:hidden shrink-0 size-11"
          onClick={onMenuClick}
          aria-label="Abrir menú"
        >
          <Menu className="w-5 h-5" />
        </Button>
      )}
      <div className="flex-1 min-w-0">
        <h1 className="text-base font-bold text-foreground leading-tight truncate">{title}</h1>
        <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
      </div>

      <div className="hidden sm:flex flex-col items-end mr-1 min-w-0 max-w-[200px] lg:max-w-xs">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground truncate w-full justify-end">
          <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="truncate">{session.displayBranchName}</span>
        </div>
        <p className="text-[10px] text-muted-foreground truncate w-full text-end">{t("header.activeSession")}</p>
      </div>

      <LanguageSwitcher />

      {/* Cambiar rol */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "hidden md:inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors text-xs font-semibold",
              "border-dashed border-primary/35 bg-primary/5 text-primary hover:bg-primary/10"
            )}
          >
            <Shuffle className="w-3.5 h-3.5" />
            {t("roles.roleLabel")}
            <Badge variant="outline" className={cn("text-[10px] h-5 px-1.5 border font-semibold", session.roleBadge.className)}>
              {session.roleBadge.shortLabel}
            </Badge>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <p className="text-[11px] text-muted-foreground px-2 py-1.5">{t("header.roleSwitchHint")}</p>
          <DropdownMenuRadioGroup
            value={session.role}
            onValueChange={(v) => session.setRole(v as UserRole)}
          >
            {ROLE_MENU.map((r) => (
              <DropdownMenuRadioItem key={r.role} value={r.role} className="flex flex-col items-start gap-0.5 py-2.5">
                <span className="font-semibold text-foreground leading-none">{t(r.titleKey)}</span>
                <span className="text-[11px] text-muted-foreground font-normal leading-snug">{t(r.subtitleKey)}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <div className="px-2 pt-1.5 pb-2 text-[11px] text-muted-foreground border-t mt-1 space-y-0.5">
            <p>{can(session.role, "sidebar.inventory") ? t("header.permInventory") : t("header.permInventoryNo")}</p>
            <p>{can(session.role, "bitacora.capture") ? t("header.permBitacora") : t("header.permBitacoraNo")}</p>
            <p>{can(session.role, "inventory.delete_product") ? t("header.permDelete") : t("header.permDeleteNo")}</p>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {session.role === ROLE_DISTRIBUIDOR && (
        <div className="hidden lg:flex items-center gap-1 text-[11px] text-muted-foreground max-w-[120px]">
          <span className="truncate">{t("header.site")}:</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-7 text-[11px] px-2 max-w-[100px]">
                <span className="truncate">
                  {session.corporateBranchFilter === "global" ? t("header.siteTotal") : session.branches.find((b) => b.id === session.corporateBranchFilter)?.name ?? "..."}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => session.setCorporateBranchFilter("global")}>{t("corporate.globalTotal")}</DropdownMenuItem>
              {session.branches.map((b) => (
                <DropdownMenuItem key={b.id} onClick={() => session.setCorporateBranchFilter(b.id)}>
                  {b.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <div className="relative hidden md:flex items-center">
        <Search className="absolute left-3 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          placeholder={t("header.searchOrders")}
          className="w-48 lg:w-56 pl-9 h-8 text-sm bg-secondary border-border focus-visible:ring-primary"
        />
      </div>

      <Button variant="ghost" size="icon" className="relative text-muted-foreground hover:text-foreground size-11 shrink-0">
        <Bell className="w-5 h-5" />
        <Badge className="absolute -top-0.5 -right-0.5 w-4 h-4 p-0 flex items-center justify-center bg-primary text-primary-foreground text-[10px] border-0">
          3
        </Badge>
        <span className="sr-only">{t("header.notifications")}</span>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-secondary transition-colors shrink-0"
          >
            <div className="w-8 h-8 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center">
              <span className="text-xs font-bold text-primary">{session.initials}</span>
            </div>
            <div className="hidden lg:block text-left min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-xs font-semibold text-foreground leading-tight truncate max-w-[120px]">{session.displayName}</p>
                <Badge variant="outline" className={cn("shrink-0 text-[9px] h-4 px-1 py-0 border font-semibold", session.roleBadge.className)}>
                  {session.roleBadge.shortLabel}
                </Badge>
              </div>
              <p className="text-[10px] text-muted-foreground truncate">{session.roleBadge.label}</p>
            </div>
            <ChevronDown className="w-3 h-3 text-muted-foreground hidden lg:block" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onClick={() => {
              clearAppAuthenticated()
              router.push("/login")
            }}
          >
            <LogOut className="mr-2 h-4 w-4" />
            {t("buttons.logout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
