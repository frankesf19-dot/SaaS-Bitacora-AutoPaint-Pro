"use client"

import { FormEvent, useMemo, useState } from "react"
import { Building2, ChevronDown, LogOut, Menu, Search, User } from "lucide-react"
import { InventoryAlertsBell } from "@/components/inventory-alerts-bell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ActiveView } from "@/components/app-sidebar"
import { LanguageSwitcher } from "@/components/language-switcher"
import { useTranslation } from "@/components/language-context"
import { useSession } from "@/components/session-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ROLE_DISTRIBUIDOR } from "@/lib/session-types"
import type { UserRole } from "@/lib/session-types"
import { safeNavigate } from "@/lib/safe-navigate"
import { cn } from "@/lib/utils"

const ROLE_NAME_KEYS: Record<UserRole, string> = {
  DISTRIBUIDOR: "roles.nameDistributor",
  GERENTE: "roles.nameManager",
  ADMINISTRADOR: "roles.nameAdministrator",
  BITACORISTA: "roles.nameLogkeeper",
  PINTOR: "roles.namePainter",
  VISOR: "roles.nameViewer",
}

interface TopHeaderProps {
  onMenuClick?: () => void
  onNavigate?: (view: ActiveView) => void
  onSearchOrder?: (query: string) => void | Promise<void>
}

export function TopHeader({ onMenuClick, onNavigate, onSearchOrder }: TopHeaderProps) {
  const session = useSession()
  const { t } = useTranslation()
  const [searchQuery, setSearchQuery] = useState("")
  const [searching, setSearching] = useState(false)

  const userMenuSubtitle = useMemo(() => {
    const roleName = t(ROLE_NAME_KEYS[session.role])
    const branch =
      session.role === ROLE_DISTRIBUIDOR && session.corporateBranchFilter === "global"
        ? t("corporate.globalTotal")
        : session.displayBranchName
    return `${roleName} · ${branch}`
  }, [session.role, session.corporateBranchFilter, session.displayBranchName, t])

  const userDisplayName = useMemo(() => {
    const name = session.displayName.trim()
    if (name) return name
    const local = session.email.trim().split("@")[0]?.trim()
    return local || t("menu.profile")
  }, [session.displayName, session.email, t])

  const branchLabel =
    session.role === ROLE_DISTRIBUIDOR && session.corporateBranchFilter === "global"
      ? t("corporate.globalTotal")
      : session.displayBranchName

  const handleSearchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const query = searchQuery.trim()
    if (!query || !onSearchOrder || searching) return
    setSearching(true)
    try {
      await onSearchOrder(query)
      setSearchQuery("")
    } finally {
      setSearching(false)
    }
  }

  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 px-3 sm:px-5 lg:px-6 min-h-[4.25rem] py-3 border-b border-slate-100 bg-background">
      {/* Bloque izquierdo: sede */}
      <div className="flex items-center gap-2 shrink-0 min-w-0">
        {onMenuClick && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0 size-10 text-slate-600 hover:bg-slate-50"
            onClick={onMenuClick}
            aria-label="Abrir menú"
          >
            <Menu className="w-5 h-5" />
          </Button>
        )}

        {session.role === ROLE_DISTRIBUIDOR ? (
          <div className="flex items-center gap-2 min-w-0">
            <span className="hidden sm:inline text-[11px] font-medium text-muted-foreground whitespace-nowrap">
              {t("header.selectWorkshop")}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "inline-flex items-center gap-2 max-w-[9rem] sm:max-w-xs px-3 py-1.5 rounded-full",
                    "bg-slate-50 border border-primary/35 text-xs font-medium text-slate-700",
                    "hover:bg-primary/5 transition-colors"
                  )}
                >
                  <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">{branchLabel}</span>
                  <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                </button>
              </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuItem onClick={() => session.setCorporateBranchFilter("global")}>
                {t("corporate.globalTotal")}
              </DropdownMenuItem>
              {session.branches.map((b) => (
                <DropdownMenuItem key={b.id} onClick={() => session.setCorporateBranchFilter(b.id)}>
                  {b.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
        ) : (
          <div
            className={cn(
              "inline-flex items-center gap-2 max-w-[9rem] sm:max-w-xs px-3 py-1.5 rounded-full",
              "bg-slate-50 border border-primary/35 text-xs font-medium text-slate-700"
            )}
          >
            <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">{branchLabel}</span>
          </div>
        )}
      </div>

      {/* Bloque central: búsqueda */}
      <div className="flex-1 flex justify-center min-w-0 px-1 sm:px-4">
        <form onSubmit={handleSearchSubmit} className="relative w-full max-w-xl">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t("header.searchOrders")}
            disabled={searching || !onSearchOrder}
            aria-label={t("header.searchOrders")}
            className={cn(
              "w-full h-10 pl-10 pr-4 text-sm rounded-xl border-0 shadow-none",
              "bg-slate-50 text-slate-800 placeholder:text-slate-400",
              "ring-1 ring-slate-100 focus-visible:ring-slate-200 focus-visible:ring-offset-0"
            )}
          />
        </form>
      </div>

      {/* Bloque derecho: idioma, alertas, avatar */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <LanguageSwitcher compact />

        <InventoryAlertsBell />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex items-center justify-center w-9 h-9 rounded-full shrink-0",
                "bg-primary text-primary-foreground border border-primary/40 shadow-sm",
                "hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              )}
              aria-label={t("header.accountMenu")}
            >
              <span className="text-[11px] font-semibold tracking-tight">{session.initials}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal space-y-0.5 py-2.5">
              <p className="text-sm font-semibold text-foreground leading-snug">{userDisplayName}</p>
              <p className="text-xs text-muted-foreground font-normal leading-snug">{userMenuSubtitle}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => onNavigate?.("profile")}
              className="cursor-pointer"
            >
              <User className="mr-2 h-4 w-4" />
              {t("menu.profile")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="cursor-pointer text-destructive focus:text-destructive"
              onClick={async () => {
                await session.signOut()
                safeNavigate("/login")
              }}
            >
              <LogOut className="mr-2 h-4 w-4" />
              {t("buttons.logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
