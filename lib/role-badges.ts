import type { UserRole } from "@/lib/session-types"

/** Estilos de badge por rol (header, tablas, etc.) */
export const ROLE_BADGE_STYLES: Record<UserRole, { shortLabel: string; className: string }> = {
  DISTRIBUIDOR: {
    shortLabel: "DIST",
    className: "bg-indigo-600/15 text-indigo-800 dark:text-indigo-200 border-indigo-500/35",
  },
  GERENTE: {
    shortLabel: "GTE",
    className: "bg-sky-600/15 text-sky-800 dark:text-sky-200 border-sky-500/40",
  },
  ADMINISTRADOR: {
    shortLabel: "ADM",
    className: "bg-amber-500/15 text-amber-900 dark:text-amber-200 border-amber-500/45",
  },
  BITACORISTA: {
    shortLabel: "BIT",
    className: "bg-emerald-600/15 text-emerald-900 dark:text-emerald-200 border-emerald-500/40",
  },
  PINTOR: {
    shortLabel: "PIN",
    className: "bg-violet-600/15 text-violet-900 dark:text-violet-200 border-violet-500/40",
  },
  VISOR: {
    shortLabel: "VIS",
    className: "bg-slate-600/15 text-slate-800 dark:text-slate-200 border-slate-500/40",
  },
}
