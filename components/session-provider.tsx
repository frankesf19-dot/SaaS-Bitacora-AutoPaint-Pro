"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import {
  type CorporateBranchFilter,
  type UserRole,
  isUserRole,
  LEGACY_DEMO_ROLE_MAP,
  ROLE_DISTRIBUIDOR,
} from "@/lib/session-types"
import {
  BRANCH_GDL,
  MOCK_BRANCHES,
  MOCK_OPERATORS,
  readDemoBranches,
  readGerentesDemo,
  seedInventoryForBranch,
  seedWasteLogsDemo,
  seedWorkOrdersForBranch,
  type MockBranch,
  writeDemoBranches,
  writeGerentesDemo,
  type DemoGerente,
} from "@/lib/multi-site-mock"
import { useTranslation } from "@/components/language-context"
import { migrateLegacyStorageToBranch, ensureBranchStoresSeeded } from "@/lib/branch-storage-bootstrap"
import { inventoryStorageKey, writeInventoryForBranch } from "@/lib/inventory-store"
import { workOrdersStorageKey, writeWasteLogsForBranch, writeWorkOrdersForBranch } from "@/lib/work-orders-store"

const DEMO_ROLE_KEY = "autopaint:demo-role:v2"
const DEMO_ROLE_KEY_LEGACY = "autopaint:demo-role:v1"
const DEMO_FILTER_KEY = "autopaint:demo-master-filter:v1"

const ROLE_BADGE: Record<
  UserRole,
  { label: string; shortLabel: string; className: string }
> = {
  DISTRIBUIDOR: {
    label: "Distribuidor · Control total",
    shortLabel: "DIST",
    className: "bg-indigo-600/15 text-indigo-800 dark:text-indigo-200 border-indigo-500/35",
  },
  GERENTE: {
    label: "Gerente · Taller y supervisión",
    shortLabel: "GTE",
    className: "bg-sky-600/15 text-sky-800 dark:text-sky-200 border-sky-500/40",
  },
  ADMINISTRADOR: {
    label: "Administrador · Inventario / almacén",
    shortLabel: "ADM",
    className: "bg-amber-500/15 text-amber-900 dark:text-amber-200 border-amber-500/45",
  },
  BITACORISTA: {
    label: "Bitacorista · Captura en piso",
    shortLabel: "BIT",
    className: "bg-emerald-600/15 text-emerald-900 dark:text-emerald-200 border-emerald-500/40",
  },
}

export interface DemoSession {
  role: UserRole
  setRole: (role: UserRole) => void
  roleBadge: (typeof ROLE_BADGE)[UserRole]
  corporateBranchFilter: CorporateBranchFilter
  setCorporateBranchFilter: (f: CorporateBranchFilter) => void
  /** Sede de la persona en sesión (etiqueta/perfil) */
  personaHomeBranchId: string
  /** null = distribuidor en vista global sin sede operativa seleccionada */
  operationalBranchId: string | null
  displayBranchName: string
  displayName: string
  initials: string
  operatorId: string | null
  branches: MockBranch[]
  gerentes: DemoGerente[]
  addGerente: (g: Omit<DemoGerente, "id">) => void
  addBranch: (b: { name: string; cityLabel: string }) => { ok: boolean; extraCost: boolean; reason?: string }
  updateBranch: (
    id: string,
    patch: { name: string; cityLabel: string }
  ) => { ok: boolean; reason?: string }
  removeBranch: (id: string) => { ok: boolean; reason?: string }
  updateGerente: (
    id: string,
    patch: { name?: string; email?: string; branchId?: string }
  ) => { ok: boolean; reason?: string }
  removeGerente: (id: string) => void
}

const SessionCtx = createContext<DemoSession | null>(null)

function profileForRole(role: UserRole): {
  name: string
  initials: string
  branchId: string
  operatorId: string | null
} {
  switch (role) {
    case ROLE_DISTRIBUIDOR:
      return {
        name: "María Cortés",
        initials: "MC",
        branchId: BRANCH_GDL,
        operatorId: null,
      }
    case "GERENTE":
      return {
        name: "Patricia Núñez",
        initials: "PN",
        branchId: BRANCH_GDL,
        operatorId: null,
      }
    case "ADMINISTRADOR":
      return {
        name: "Roberto Almazán",
        initials: "RA",
        branchId: BRANCH_GDL,
        operatorId: null,
      }
    case "BITACORISTA": {
      const op = MOCK_OPERATORS.find((o) => o.id === "op-carlos")!
      return {
        name: op.displayName,
        initials: op.displayName
          .split(" ")
          .map((x) => x[0])
          .join("")
          .slice(0, 2),
        branchId: op.branchId,
        operatorId: op.id,
      }
    }
  }
}

const ROLE_BADGE_KEYS: Record<UserRole, string> = {
  DISTRIBUIDOR: "roles.badgeDistributor",
  GERENTE: "roles.badgeManager",
  ADMINISTRADOR: "roles.badgeAdministrator",
  BITACORISTA: "roles.badgeLogkeeper",
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [role, setRoleState] = useState<UserRole>(ROLE_DISTRIBUIDOR)
  const [corporateBranchFilter, setCorporateFilterState] = useState<CorporateBranchFilter>("global")
  const [branches, setBranches] = useState<MockBranch[]>(() => readDemoBranches())
  const [gerentes, setGerentes] = useState<DemoGerente[]>(() => readGerentesDemo())
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    migrateLegacyStorageToBranch(BRANCH_GDL)
    ensureBranchStoresSeeded()
    try {
      const rawStored =
        window.localStorage.getItem(DEMO_ROLE_KEY) ?? window.localStorage.getItem(DEMO_ROLE_KEY_LEGACY) ?? ""
      const normalized = LEGACY_DEMO_ROLE_MAP[rawStored] ?? rawStored
      if (isUserRole(normalized)) {
        setRoleState(normalized)
        window.localStorage.setItem(DEMO_ROLE_KEY, normalized)
      }
      const f = window.localStorage.getItem(DEMO_FILTER_KEY)
      const storedBranches = readDemoBranches()
      setBranches(storedBranches)
      if (f === "global" || storedBranches.some((b) => b.id === f)) setCorporateFilterState(f as CorporateBranchFilter)
      setGerentes(readGerentesDemo())
    } catch {
      //
    }
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    window.localStorage.setItem(DEMO_ROLE_KEY, role)
  }, [role, hydrated])

  useEffect(() => {
    if (!hydrated) return
    window.localStorage.setItem(DEMO_FILTER_KEY, corporateBranchFilter)
  }, [corporateBranchFilter, hydrated])

  const setRole = useCallback((next: UserRole) => {
    setRoleState(next)
    if (next !== ROLE_DISTRIBUIDOR) {
      setCorporateFilterState(profileForRole(next).branchId)
      return
    }
    try {
      const f = window.localStorage.getItem(DEMO_FILTER_KEY)
      if (f === "global" || branches.some((b) => b.id === f)) setCorporateFilterState(f as CorporateBranchFilter)
      else setCorporateFilterState("global")
    } catch {
      setCorporateFilterState("global")
    }
  }, [branches])

  const setCorporateBranchFilter = useCallback((f: CorporateBranchFilter) => {
    setCorporateFilterState(f)
  }, [])

  const profile = profileForRole(role)

  const operationalBranchId =
    role === ROLE_DISTRIBUIDOR ? (corporateBranchFilter === "global" ? null : corporateBranchFilter) : profile.branchId

  const displayBranchName =
    role === ROLE_DISTRIBUIDOR && corporateBranchFilter === "global"
      ? t("corporate.globalView")
      : branches.find((b) => b.id === (operationalBranchId ?? corporateBranchFilter))?.name ??
        branches.find((b) => b.id === profile.branchId)?.name ??
        t("app.branch")

  const roleBadge = useMemo(
    () => ({
      ...ROLE_BADGE[role],
      label: t(ROLE_BADGE_KEYS[role]),
    }),
    [role, t]
  )

  const addGerente = useCallback((g: Omit<DemoGerente, "id">) => {
    const row: DemoGerente = {
      ...g,
      id: `ger-${Date.now()}`,
    }
    setGerentes((prev) => {
      const next = [...prev, row]
      writeGerentesDemo(next)
      return next
    })
  }, [])

  const addBranch = useCallback((b: { name: string; cityLabel: string }) => {
    const name = b.name.trim()
    const cityLabel = b.cityLabel.trim()
    if (!name || !cityLabel) return { ok: false, extraCost: false, reason: "Completa nombre y ciudad." }
    const duplicated = branches.some((row) => row.name.toLowerCase() === name.toLowerCase())
    if (duplicated) return { ok: false, extraCost: false, reason: "Ya existe un taller con ese nombre." }
    const id = `branch-${Date.now().toString(36)}`
    const nextBranch: MockBranch = {
      id,
      name,
      cityLabel,
      efficiencyScore: 70 + Math.round(Math.random() * 25),
    }
    const next = [...branches, nextBranch]
    setBranches(next)
    writeDemoBranches(next)
    if (typeof window !== "undefined") {
      if (window.localStorage.getItem(inventoryStorageKey(id)) === null) {
        writeInventoryForBranch(id, seedInventoryForBranch(id))
      }
      if (window.localStorage.getItem(workOrdersStorageKey(id)) === null) {
        writeWorkOrdersForBranch(id, seedWorkOrdersForBranch(id))
        writeWasteLogsForBranch(id, seedWasteLogsDemo(id))
      }
    }
    return { ok: true, extraCost: next.length > 20 }
  }, [branches])

  const updateBranch = useCallback(
    (id: string, patch: { name: string; cityLabel: string }) => {
      const name = patch.name.trim()
      const cityLabel = patch.cityLabel.trim()
      if (!name || !cityLabel) return { ok: false, reason: "Completa nombre y ciudad." }
      const duplicated = branches.some(
        (row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase()
      )
      if (duplicated) return { ok: false, reason: "Ya existe otro taller con ese nombre." }
      const next = branches.map((b) => (b.id === id ? { ...b, name, cityLabel } : b))
      if (!next.some((b) => b.id === id)) return { ok: false, reason: "Taller no encontrado." }
      setBranches(next)
      writeDemoBranches(next)
      return { ok: true }
    },
    [branches]
  )

  const removeBranch = useCallback(
    (id: string) => {
      if (branches.length <= 1) return { ok: false, reason: "Debe existir al menos un taller activo." }
      if (!branches.some((b) => b.id === id)) return { ok: false, reason: "Taller no encontrado." }
      const next = branches.filter((b) => b.id !== id)
      setBranches(next)
      writeDemoBranches(next)
      setGerentes((prev) => {
        const gnext = prev.filter((g) => g.branchId !== id)
        writeGerentesDemo(gnext)
        return gnext
      })
      if (corporateBranchFilter === id) setCorporateFilterState("global")
      return { ok: true }
    },
    [branches, corporateBranchFilter]
  )

  const updateGerente = useCallback(
    (id: string, patch: { name?: string; email?: string; branchId?: string }) => {
      const nextBranchId = patch.branchId
      if (nextBranchId !== undefined && !branches.some((b) => b.id === nextBranchId)) {
        return { ok: false, reason: "La sucursal indicada no existe." }
      }
      const name = patch.name !== undefined ? patch.name.trim() : undefined
      const email = patch.email !== undefined ? patch.email.trim() : undefined
      if (name !== undefined && !name) return { ok: false, reason: "El nombre no puede quedar vacío." }
      if (email !== undefined && !email) return { ok: false, reason: "El correo no puede quedar vacío." }
      setGerentes((prev) => {
        const idx = prev.findIndex((g) => g.id === id)
        if (idx < 0) return prev
        const cur = prev[idx]!
        const updated: DemoGerente = {
          ...cur,
          name: name ?? cur.name,
          email: email ?? cur.email,
          branchId: nextBranchId ?? cur.branchId,
        }
        const next = [...prev.slice(0, idx), updated, ...prev.slice(idx + 1)]
        writeGerentesDemo(next)
        return next
      })
      return { ok: true }
    },
    [branches]
  )

  const removeGerente = useCallback((id: string) => {
    setGerentes((prev) => {
      const next = prev.filter((g) => g.id !== id)
      writeGerentesDemo(next)
      return next
    })
  }, [])

  const value = useMemo<DemoSession>(
    () => ({
      role,
      setRole,
      roleBadge,
      corporateBranchFilter: role === ROLE_DISTRIBUIDOR ? corporateBranchFilter : profile.branchId,
      setCorporateBranchFilter,
      personaHomeBranchId: profile.branchId,
      operationalBranchId,
      displayBranchName,
      displayName: profile.name,
      initials: profile.initials,
      operatorId: profile.operatorId,
      branches,
      gerentes,
      addGerente,
      addBranch,
      updateBranch,
      removeBranch,
      updateGerente,
      removeGerente,
    }),
    [
      role,
      setRole,
      corporateBranchFilter,
      setCorporateBranchFilter,
      operationalBranchId,
      displayBranchName,
      profile.branchId,
      profile.name,
      profile.initials,
      profile.operatorId,
      branches,
      gerentes,
      addGerente,
      addBranch,
      updateBranch,
      removeBranch,
      updateGerente,
      removeGerente,
      roleBadge,
      t,
    ]
  )

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>
}

export function useSession(): DemoSession {
  const ctx = useContext(SessionCtx)
  if (!ctx) throw new Error("useSession debe usarse dentro de SessionProvider")
  return ctx
}
