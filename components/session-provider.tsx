"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  type CorporateBranchFilter,
  type UserRole,
  ROLE_DISTRIBUIDOR,
} from "@/lib/session-types"
import { useTranslation } from "@/components/language-context"
import {
  fetchGerentes,
  fetchTeamMembers,
  fetchWorkshops,
  updateWorkshop,
  deleteWorkshop,
  type Workshop,
  type OrgGerente,
  type OrgTeamMember,
} from "@/lib/workshops-store"
import {
  fetchAuthProfile,
  getVerifiedSession,
  type ProfileFetchResult,
  signOut as supabaseSignOut,
  type AuthProfile,
} from "@/lib/app-auth"
import { clearSupabaseAuthStorage } from "@/lib/clear-auth-storage"
import {
  readSessionProfileCache,
  writeSessionProfileCache,
  type SessionProfileCache,
} from "@/lib/session-profile-cache"
import { loginUrlWithMessage, PROFILE_LOAD_ERROR_MESSAGE } from "@/lib/session-login-message"
import { createTeamMember as createTeamMemberAction } from "@/app/actions/create-team-member"
import { updateTeamMember as updateTeamMemberAction } from "@/app/actions/update-team-member"
import { deactivateTeamMember as deactivateTeamMemberAction } from "@/app/actions/deactivate-team-member"
import { ROLE_BADGE_STYLES } from "@/lib/role-badges"
import { getOrganizationBrandingAction } from "@/app/actions/branding"
import { listOrganizationTeamMembersAction } from "@/app/actions/team-members"
import { updateDisplayNameAction } from "@/app/actions/update-profile"
import { createWorkshopAction } from "@/app/actions/workshops"
import {
  readOrganizationBrandingCache,
  writeOrganizationBrandingCache,
  clearOrganizationBrandingCache,
} from "@/lib/organization-branding-cache"
import { clearPendingBranding } from "@/lib/pending-branding"
import { applyBrandTheme, resetBrandTheme } from "@/lib/brand-color"
import { BrandingTheme } from "@/components/branding-theme"
import { DocumentTitle } from "@/components/document-title"
import { DynamicFavicon } from "@/components/dynamic-favicon"
import type { CreatableTeamRole } from "@/lib/team-member-roles"
import type { Session } from "@supabase/supabase-js"
import { getSupabaseClient, isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from "@/lib/supabase"
import { safeNavigate } from "@/lib/safe-navigate"
import { AppLoading } from "@/components/app-loading"
import { ProfileMissingScreen } from "@/components/profile-missing-screen"

/** Solo cuenta el tiempo de fetch de perfil (no la verificación de sesión previa). */
const PROFILE_FETCH_FAILSAFE_MS = 12_000
const PROFILE_ATTEMPT_MS = 5_000
const PROFILE_MAX_ATTEMPTS = 1
const ORG_LOAD_TIMEOUT_MS = 10_000

const FILTER_KEY = "autopaint:corporate-filter:v1"

export type SessionOrganizationBranding = {
  custom_name: string | null
  primary_color: string | null
  logo_url: string | null
  /** true cuando ya se hidrató caché o se leyó organizations desde Supabase */
  ready: boolean
}

export interface AppSession {
  /** true mientras se resuelve Auth + perfil. */
  loading: boolean
  /** Texto de depuración bajo el spinner. */
  loadingPhase: string
  /** Auth válida pero sin fila en profiles. */
  profileMissing: boolean
  isAuthenticated: boolean
  organizationId: string
  userId: string
  /** Rol real desde public.profiles (Supabase Auth). */
  role: UserRole
  roleBadge: { label: string; shortLabel: string; className: string }
  corporateBranchFilter: CorporateBranchFilter
  setCorporateBranchFilter: (f: CorporateBranchFilter) => void
  personaHomeBranchId: string | null
  operationalBranchId: string | null
  displayBranchName: string
  displayName: string
  email: string
  initials: string
  operatorId: string | null
  branches: Workshop[]
  gerentes: OrgGerente[]
  teamMembers: OrgTeamMember[]
  organization: SessionOrganizationBranding
  patchOrganizationBranding: (patch: {
    custom_name?: string | null
    primary_color?: string | null
    logo_url?: string | null
  }) => void
  refreshBranches: () => Promise<void>
  refreshTeamMembers: () => Promise<void>
  refreshOrganizationBranding: () => Promise<void>
  refreshSession: () => Promise<void>
  updateDisplayName: (name: string) => Promise<{ ok: boolean; error?: string }>
  signOut: () => Promise<void>
  addTeamMember: (input: {
    displayName: string
    email: string
    pin: string
    role: CreatableTeamRole
    branchId: string
  }) => Promise<{ ok: boolean; reason?: string }>
  addBranch: (b: { name: string; cityLabel: string }) => Promise<{ ok: boolean; extraCost: boolean; reason?: string }>
  updateBranch: (
    id: string,
    patch: { name: string; cityLabel: string }
  ) => Promise<{ ok: boolean; reason?: string }>
  removeBranch: (id: string) => Promise<{ ok: boolean; reason?: string }>
  updateGerente: (
    id: string,
    patch: { name?: string; email?: string; branchId?: string; role?: CreatableTeamRole }
  ) => Promise<{ ok: boolean; reason?: string }>
  deactivateTeamMember: (id: string) => Promise<{ ok: boolean; reason?: string }>
}

const SessionCtx = createContext<AppSession | null>(null)

const ROLE_BADGE_KEYS: Record<UserRole, string> = {
  DISTRIBUIDOR: "roles.badgeDistributor",
  GERENTE: "roles.badgeManager",
  ADMINISTRADOR: "roles.badgeAdministrator",
  BITACORISTA: "roles.badgeLogkeeper",
  PINTOR: "roles.badgePainter",
  VISOR: "roles.badgeViewer",
}

import { resolveSessionInitials } from "@/lib/session-initials"

function isProfileDefinitelyMissing(
  result: Extract<ProfileFetchResult, { ok: false }>
): boolean {
  return result.kind === "not_found" || result.kind === "inactive"
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [loadingPhase, setLoadingPhase] = useState("Iniciando…")
  const [profileMissing, setProfileMissing] = useState(false)
  const [authSession, setAuthSession] = useState<Session | null>(null)
  const [organizationId, setOrganizationId] = useState("")
  const [userId, setUserId] = useState("")
  const [role, setRole] = useState<UserRole>(ROLE_DISTRIBUIDOR)
  const [displayName, setDisplayName] = useState("")
  const [userEmail, setUserEmail] = useState("")
  const [workshopId, setWorkshopId] = useState<string | null>(null)
  const [corporateBranchFilter, setCorporateFilterState] = useState<CorporateBranchFilter>("global")
  const [branches, setBranches] = useState<Workshop[]>([])
  const [gerentes, setGerentes] = useState<OrgGerente[]>([])
  const [teamMembers, setTeamMembers] = useState<OrgTeamMember[]>([])
  const [organizationLogoUrl, setOrganizationLogoUrl] = useState<string | null>(null)
  const [organizationCustomName, setOrganizationCustomName] = useState<string | null>(null)
  const [organizationPrimaryColor, setOrganizationPrimaryColor] = useState<string | null>(null)
  const [organizationBrandingReady, setOrganizationBrandingReady] = useState(false)
  const hydrateSeqRef = useRef(0)
  const activeUserIdRef = useRef("")
  const organizationIdRef = useRef("")
  const failsafeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const profileResolvePendingRef = useRef(false)
  const bootstrapDoneRef = useRef(false)

  const clearFailsafe = useCallback(() => {
    if (failsafeTimerRef.current) {
      clearTimeout(failsafeTimerRef.current)
      failsafeTimerRef.current = null
    }
  }, [])

  const breakLoading = useCallback(
    (reason: string, options?: { profileMissing?: boolean }) => {
      if (process.env.NODE_ENV === "development") {
        console.error("[Session] Fin de carga:", reason)
      }
      profileResolvePendingRef.current = false
      clearFailsafe()
      const shouldShowMissing =
        Boolean(options?.profileMissing) && !organizationIdRef.current
      if (shouldShowMissing) {
        setProfileMissing(true)
      } else {
        setProfileMissing(false)
      }
      setLoading(false)
    },
    [clearFailsafe]
  )

  const armFailsafe = useCallback(() => {
    clearFailsafe()
    failsafeTimerRef.current = setTimeout(() => {
      if (!profileResolvePendingRef.current) return
      breakLoading("time-out esperando perfil", { profileMissing: false })
    }, PROFILE_FETCH_FAILSAFE_MS)
  }, [breakLoading, clearFailsafe])

  function withProfileTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(message)), ms)
      promise.then(
        (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        (error) => {
          clearTimeout(timer)
          reject(error)
        }
      )
    })
  }

  useEffect(() => {
    organizationIdRef.current = organizationId
  }, [organizationId])

  const resetSessionState = useCallback(() => {
    hydrateSeqRef.current += 1
    activeUserIdRef.current = ""
    setAuthSession(null)
    setOrganizationId("")
    setUserId("")
    setBranches([])
    setGerentes([])
    setTeamMembers([])
    setOrganizationLogoUrl(null)
    setOrganizationCustomName(null)
    setOrganizationPrimaryColor(null)
    setOrganizationBrandingReady(false)
    resetBrandTheme()
    clearOrganizationBrandingCache()
    setDisplayName("")
    setUserEmail("")
    setWorkshopId(null)
    setRole(ROLE_DISTRIBUIDOR)
    setCorporateFilterState("global")
    setProfileMissing(false)
    setLoadingPhase("Iniciando…")
  }, [])

  const loadProfileWithRetry = useCallback(async (userId: string) => {
    let lastResult: Awaited<ReturnType<typeof fetchAuthProfile>> = {
      ok: false,
      kind: "timeout",
      message: PROFILE_LOAD_ERROR_MESSAGE,
      details: null,
    }

    for (let attempt = 0; attempt < PROFILE_MAX_ATTEMPTS; attempt += 1) {
      try {
        const result = await withProfileTimeout(
          fetchAuthProfile(userId),
          PROFILE_ATTEMPT_MS,
          "__profile_timeout__"
        )
        if (result.ok) return result
        lastResult = { ...result, message: PROFILE_LOAD_ERROR_MESSAGE }
      } catch (error) {
        lastResult = {
          ok: false,
          kind: "timeout",
          message: PROFILE_LOAD_ERROR_MESSAGE,
          details: error instanceof Error ? error.message : null,
        }
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300))
      }
    }
    return lastResult
  }, [])

  const applyCorporateFilterForProfile = useCallback(
    (profile: AuthProfile, workshops: Workshop[]) => {
      if (profile.role === ROLE_DISTRIBUIDOR) {
        try {
          const f = window.localStorage.getItem(FILTER_KEY)
          if (f === "global" || workshops.some((b) => b.id === f)) {
            setCorporateFilterState(f as CorporateBranchFilter)
          } else {
            setCorporateFilterState("global")
          }
        } catch {
          setCorporateFilterState("global")
        }
      } else if (profile.workshopId) {
        setCorporateFilterState(profile.workshopId)
      }
    },
    []
  )

  const loadOrgData = useCallback(async (orgId: string) => {
    const authSession = await getVerifiedSession()
    const token = authSession?.access_token

    const teamPromise = (async (): Promise<OrgTeamMember[]> => {
      if (token) {
        const result = await listOrganizationTeamMembersAction(token)
        if (result.ok) return result.members
        console.warn("[session] Cartera vía servidor:", result.error)
      }
      return fetchTeamMembers(orgId)
    })()

    const [wsResult, teamResult] = await Promise.allSettled([fetchWorkshops(orgId), teamPromise])
    const ws = wsResult.status === "fulfilled" ? wsResult.value : []
    const team = teamResult.status === "fulfilled" ? teamResult.value : []
    const gs = team
      .filter((m) => m.role === "GERENTE")
      .map(({ role: _role, ...g }) => g)
    if (wsResult.status === "rejected") {
      console.warn("[session] No se pudieron cargar sucursales:", wsResult.reason)
    }
    if (teamResult.status === "rejected") {
      console.warn("[session] No se pudo cargar la cartera de equipo:", teamResult.reason)
    }
    return { ws, gs, team }
  }, [])

  const applyOrganizationBrandingState = useCallback(
    (
      orgId: string,
      branding: {
        customName: string | null
        primaryColor: string | null
        logoUrl: string | null
      }
    ) => {
      setOrganizationCustomName(branding.customName)
      setOrganizationPrimaryColor(branding.primaryColor)
      setOrganizationLogoUrl(branding.logoUrl)
      if (branding.primaryColor) applyBrandTheme(branding.primaryColor)
      else resetBrandTheme()
      writeOrganizationBrandingCache(orgId, branding)
      if (branding.customName?.trim()) clearPendingBranding()
      setOrganizationBrandingReady(true)
    },
    []
  )

  const hydrateBrandingFromCache = useCallback(
    (orgId: string) => {
      const cached = readOrganizationBrandingCache(orgId)
      if (!cached) return false
      setOrganizationCustomName(cached.customName)
      setOrganizationPrimaryColor(cached.primaryColor)
      setOrganizationLogoUrl(cached.logoUrl)
      if (cached.primaryColor) applyBrandTheme(cached.primaryColor)
      setOrganizationBrandingReady(true)
      return true
    },
    []
  )

  const loadOrganizationBranding = useCallback(
    async (orgId: string) => {
      if (!orgId?.trim()) return
      try {
        const authSession = await getVerifiedSession()
        const token = authSession?.access_token
        if (!token) {
          setOrganizationBrandingReady(true)
          return
        }

        const result = await getOrganizationBrandingAction(token)
        if (!result.ok) {
          console.warn("[session] Identidad visual:", result.error)
          setOrganizationBrandingReady(true)
          return
        }

        applyOrganizationBrandingState(orgId, {
          customName: result.custom_name,
          primaryColor: result.primary_color,
          logoUrl: result.logo_url,
        })
      } catch (error) {
        console.warn("[session] No se pudo cargar identidad visual:", error)
        setOrganizationBrandingReady(true)
      }
    },
    [applyOrganizationBrandingState]
  )

  const patchOrganizationBranding = useCallback(
    (patch: {
      custom_name?: string | null
      primary_color?: string | null
      logo_url?: string | null
    }) => {
      const orgId = organizationIdRef.current
      if (!orgId) return
      const next = {
        customName:
          patch.custom_name !== undefined ? patch.custom_name : organizationCustomName,
        primaryColor:
          patch.primary_color !== undefined ? patch.primary_color : organizationPrimaryColor,
        logoUrl: patch.logo_url !== undefined ? patch.logo_url : organizationLogoUrl,
      }
      applyOrganizationBrandingState(orgId, next)
    },
    [
      applyOrganizationBrandingState,
      organizationCustomName,
      organizationPrimaryColor,
      organizationLogoUrl,
    ]
  )

  const applyProfileFields = useCallback(
    (profile: AuthProfile) => {
      activeUserIdRef.current = profile.id
      organizationIdRef.current = profile.organizationId
      setUserId(profile.id)
      setOrganizationId(profile.organizationId)
      setRole(profile.role)
      setDisplayName(profile.displayName)
      setUserEmail(profile.email)
      setWorkshopId(profile.workshopId)
      setProfileMissing(false)
      hydrateBrandingFromCache(profile.organizationId)
    },
    [hydrateBrandingFromCache]
  )

  const syncOrgDataInBackground = useCallback(
    async (profile: AuthProfile, seq: number) => {
      setLoadingPhase("Cargando sucursales…")
      try {
        const { ws, gs, team } = await withProfileTimeout(
          loadOrgData(profile.organizationId),
          ORG_LOAD_TIMEOUT_MS,
          "__org_timeout__"
        )
        if (seq !== hydrateSeqRef.current) return
        setBranches(ws)
        setGerentes(gs)
        setTeamMembers(team)
        applyCorporateFilterForProfile(profile, ws)
        hydrateBrandingFromCache(profile.organizationId)
        void loadOrganizationBranding(profile.organizationId)
        setLoadingPhase("Listo")
        writeSessionProfileCache({
          userId: profile.id,
          profile,
          branches: ws,
          gerentes: gs,
          teamMembers: team,
        })
      } catch {
        writeSessionProfileCache({
          userId: profile.id,
          profile,
          branches: [],
          gerentes: [],
          teamMembers: [],
        })
      }
    },
    [applyCorporateFilterForProfile, loadOrgData, loadOrganizationBranding, hydrateBrandingFromCache]
  )

  const applyCachedSession = useCallback(
    (cache: SessionProfileCache, session: Session) => {
      ++hydrateSeqRef.current
      setAuthSession(session)
      applyProfileFields(cache.profile)
      setBranches(cache.branches)
      setGerentes(cache.gerentes)
      setTeamMembers(cache.teamMembers)
      applyCorporateFilterForProfile(cache.profile, cache.branches)
      hydrateBrandingFromCache(cache.profile.organizationId)
      void loadOrganizationBranding(cache.profile.organizationId)
      setProfileMissing(false)
      profileResolvePendingRef.current = false
      clearFailsafe()
      setLoading(false)
    },
    [applyCorporateFilterForProfile, applyProfileFields, clearFailsafe, hydrateBrandingFromCache, loadOrganizationBranding]
  )

  const refreshProfileInBackground = useCallback(
    async (session: Session) => {
      if (!session?.user) return
      try {
        const result = await withProfileTimeout(
          fetchAuthProfile(session.user.id),
          PROFILE_ATTEMPT_MS,
          "__profile_timeout__"
        )
        if (!result.ok) {
          if (isProfileDefinitelyMissing(result) && !organizationIdRef.current) {
            setProfileMissing(true)
          }
          return
        }
        if (result.profile.id !== session.user.id) return
        applyProfileFields(result.profile)
        setProfileMissing(false)
        const seq = hydrateSeqRef.current
        void syncOrgDataInBackground(result.profile, seq)
      } catch {
        /* conservar datos en caché */
      }
    },
    [applyProfileFields, syncOrgDataInBackground]
  )

  const completeProfileSuccess = useCallback(
    (profile: AuthProfile, seq: number) => {
      if (seq !== hydrateSeqRef.current) return
      profileResolvePendingRef.current = false
      applyProfileFields(profile)
      clearFailsafe()
      setProfileMissing(false)
      setLoading(false)
      void syncOrgDataInBackground(profile, seq)
    },
    [applyProfileFields, clearFailsafe, syncOrgDataInBackground]
  )

  const revalidateProfile = useCallback(
    async (session: Session) => {
      const seq = ++hydrateSeqRef.current
      setAuthSession(session)
      setProfileMissing(false)
      setLoading(true)
      setLoadingPhase("Obteniendo perfil…")
      profileResolvePendingRef.current = true
      armFailsafe()

      try {
        const result = await loadProfileWithRetry(session.user.id)
        if (seq !== hydrateSeqRef.current) return false

        if (!result.ok) {
          if (isProfileDefinitelyMissing(result)) {
            profileResolvePendingRef.current = false
            breakLoading("perfil no encontrado", { profileMissing: true })
            return false
          }
          profileResolvePendingRef.current = false
          breakLoading("error o tiempo de espera al cargar perfil", { profileMissing: false })
          return false
        }

        completeProfileSuccess(result.profile, seq)
        return true
      } catch (error) {
        if (seq !== hydrateSeqRef.current) return false
        profileResolvePendingRef.current = false
        breakLoading(error instanceof Error ? error.message : "error desconocido", {
          profileMissing: false,
        })
        return false
      }
    },
    [armFailsafe, breakLoading, completeProfileSuccess, loadProfileWithRetry]
  )

  const revalidateProfileRef = useRef(revalidateProfile)
  revalidateProfileRef.current = revalidateProfile
  const applyCachedSessionRef = useRef(applyCachedSession)
  applyCachedSessionRef.current = applyCachedSession
  const refreshProfileInBackgroundRef = useRef(refreshProfileInBackground)
  refreshProfileInBackgroundRef.current = refreshProfileInBackground
  const breakLoadingRef = useRef(breakLoading)
  breakLoadingRef.current = breakLoading
  const resetSessionStateRef = useRef(resetSessionState)
  resetSessionStateRef.current = resetSessionState
  const clearFailsafeRef = useRef(clearFailsafe)
  clearFailsafeRef.current = clearFailsafe

  useEffect(() => {
    let mounted = true
    const client = getSupabaseClient()

    if (!client) {
      setLoading(false)
      return
    }

    if (!isSupabaseConfigured()) {
      setLoading(false)
      safeNavigate(
        loginUrlWithMessage("Configuración del servidor incompleta. Contacte al administrador.")
      )
      return
    }

    async function bootstrap(session: Session | null) {
      if (!mounted) return
      if (bootstrapDoneRef.current && organizationIdRef.current) return

      if (!session?.user) {
        clearFailsafeRef.current()
        resetSessionStateRef.current()
        setLoading(false)
        bootstrapDoneRef.current = true
        return
      }

      bootstrapDoneRef.current = true
      const cached = readSessionProfileCache(session.user.id)
      if (cached) {
        applyCachedSessionRef.current(cached, session)
        void refreshProfileInBackgroundRef.current(session)
        return
      }

      await revalidateProfileRef.current(session)
    }

    const { data: sub } = client.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return

      if (event === "INITIAL_SESSION") {
        setLoadingPhase("Verificando sesión…")
        await bootstrap(session)
        return
      }

      if (event === "TOKEN_REFRESHED") return

      if (event === "SIGNED_IN" && session?.user) {
        if (profileResolvePendingRef.current) return
        if (
          activeUserIdRef.current === session.user.id &&
          organizationIdRef.current
        ) {
          return
        }
        bootstrapDoneRef.current = true
        const cached = readSessionProfileCache(session.user.id)
        if (cached) {
          applyCachedSessionRef.current(cached, session)
          void refreshProfileInBackgroundRef.current(session)
          return
        }
        await revalidateProfileRef.current(session)
        return
      }

      if (session?.user) {
        if (session.user.id === activeUserIdRef.current && organizationIdRef.current) return
      } else if (event === "SIGNED_OUT") {
        bootstrapDoneRef.current = false
        clearFailsafeRef.current()
        clearSupabaseAuthStorage()
        resetSessionStateRef.current()
        setLoading(false)
      }
    })

    return () => {
      mounted = false
      clearFailsafeRef.current()
      sub.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!organizationId || role !== ROLE_DISTRIBUIDOR) return
    try {
      window.localStorage.setItem(FILTER_KEY, corporateBranchFilter)
    } catch {
      //
    }
  }, [corporateBranchFilter, organizationId, role])

  const refreshBranches = useCallback(async () => {
    if (!organizationId) return
    const { ws, gs, team } = await loadOrgData(organizationId)
    setBranches(ws)
    setGerentes(gs)
    setTeamMembers(team)
  }, [organizationId, loadOrgData])

  const refreshTeamMembers = useCallback(async () => {
    if (!organizationId) return
    const authSession = await getVerifiedSession()
    const token = authSession?.access_token
    let team: OrgTeamMember[] = []
    if (token) {
      const result = await listOrganizationTeamMembersAction(token)
      if (result.ok) {
        team = result.members
      } else {
        console.warn("[session] refreshTeamMembers:", result.error)
        team = await fetchTeamMembers(organizationId)
      }
    } else {
      team = await fetchTeamMembers(organizationId)
    }
    setTeamMembers(team)
    setGerentes(team.filter((m) => m.role === "GERENTE").map(({ role: _r, ...g }) => g))
  }, [organizationId])

  const refreshOrganizationBranding = useCallback(async () => {
    if (!organizationId) {
      setOrganizationLogoUrl(null)
      setOrganizationCustomName(null)
      setOrganizationPrimaryColor(null)
      setOrganizationBrandingReady(false)
      resetBrandTheme()
      return
    }
    await loadOrganizationBranding(organizationId)
  }, [organizationId, loadOrganizationBranding])

  const refreshSession = useCallback(async () => {
    const session = await getVerifiedSession()
    if (session?.user) {
      await revalidateProfile(session)
    }
  }, [revalidateProfile])

  const updateDisplayName = useCallback(async (name: string) => {
    const authSession = await getVerifiedSession()
    const token = authSession?.access_token
    if (!token) {
      return { ok: false, error: "Sesión no válida. Vuelva a iniciar sesión." }
    }
    const result = await updateDisplayNameAction(token, name)
    if (!result.ok) return { ok: false, error: result.error }
    setDisplayName(result.display_name)
    return { ok: true }
  }, [])

  const setCorporateBranchFilter = useCallback((f: CorporateBranchFilter) => {
    setCorporateFilterState(f)
  }, [])

  const personaHomeBranchId = workshopId
  const operationalBranchId =
    role === ROLE_DISTRIBUIDOR
      ? corporateBranchFilter === "global"
        ? null
        : corporateBranchFilter
      : workshopId

  const displayBranchName =
    role === ROLE_DISTRIBUIDOR && corporateBranchFilter === "global"
      ? t("corporate.globalView")
      : branches.find((b) => b.id === (operationalBranchId ?? corporateBranchFilter))?.name ??
        (workshopId ? branches.find((b) => b.id === workshopId)?.name : undefined) ??
        t("app.branch")

  const roleBadge = useMemo(
    () => ({
      ...ROLE_BADGE_STYLES[role],
      label: t(ROLE_BADGE_KEYS[role]),
    }),
    [role, t]
  )

  const addBranch = useCallback(
    async (b: { name: string; cityLabel: string }) => {
      const name = b.name.trim()
      const cityLabel = b.cityLabel.trim()
      if (!name || !cityLabel) return { ok: false, extraCost: false, reason: "Completa nombre y ciudad." }
      const duplicated = branches.some((row) => row.name.toLowerCase() === name.toLowerCase())
      if (duplicated) return { ok: false, extraCost: false, reason: "Ya existe un taller con ese nombre." }
      try {
        const client = getSupabaseClient()
        if (!client) {
          return { ok: false, extraCost: false, reason: SUPABASE_CONFIG_ERROR }
        }
        const { data: sessionData } = await client.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) {
          return { ok: false, extraCost: false, reason: "Sesión expirada. Inicie sesión de nuevo." }
        }
        const result = await createWorkshopAction(token, { name, cityLabel })
        if (!result.ok) {
          return { ok: false, extraCost: false, reason: result.error }
        }
        const ws = await fetchWorkshops(organizationId)
        setBranches(ws)
        return { ok: true, extraCost: false }
      } catch (e) {
        return { ok: false, extraCost: false, reason: e instanceof Error ? e.message : "Error al crear taller." }
      }
    },
    [branches, organizationId]
  )

  const updateBranch = useCallback(
    async (id: string, patch: { name: string; cityLabel: string }) => {
      const name = patch.name.trim()
      const cityLabel = patch.cityLabel.trim()
      if (!name || !cityLabel) return { ok: false, reason: "Completa nombre y ciudad." }
      const duplicated = branches.some(
        (row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase()
      )
      if (duplicated) return { ok: false, reason: "Ya existe otro taller con ese nombre." }
      try {
        await updateWorkshop(organizationId, id, { name, cityLabel })
        setBranches((prev) => prev.map((b) => (b.id === id ? { ...b, name, cityLabel } : b)))
        return { ok: true }
      } catch (e) {
        return { ok: false, reason: e instanceof Error ? e.message : "No se pudo guardar." }
      }
    },
    [branches, organizationId]
  )

  const removeBranch = useCallback(
    async (id: string) => {
      if (branches.length <= 1) return { ok: false, reason: "Debe existir al menos un taller activo." }
      if (!branches.some((b) => b.id === id)) return { ok: false, reason: "Taller no encontrado." }
      try {
        await deleteWorkshop(organizationId, id)
        const [ws, team] = await Promise.all([
          fetchWorkshops(organizationId),
          fetchTeamMembers(organizationId),
        ])
        setBranches(ws)
        setTeamMembers(team)
        setGerentes(team.filter((m) => m.role === "GERENTE").map(({ role: _r, ...g }) => g))
        if (corporateBranchFilter === id) setCorporateFilterState("global")
        return { ok: true }
      } catch (e) {
        return { ok: false, reason: e instanceof Error ? e.message : "No se pudo eliminar." }
      }
    },
    [branches, corporateBranchFilter, organizationId]
  )

  const addTeamMember = useCallback(
    async (input: {
      displayName: string
      email: string
      pin: string
      role: CreatableTeamRole
      branchId: string
    }) => {
      if (!organizationId) {
        return { ok: false, reason: "Sesión sin organización. Vuelva a iniciar sesión." }
      }
      if (!branches.some((b) => b.id === input.branchId)) {
        return { ok: false, reason: "La sucursal seleccionada no es válida." }
      }
      try {
        const client = getSupabaseClient()
        if (!client) {
          return { ok: false, reason: SUPABASE_CONFIG_ERROR }
        }
        const { data: sessionData } = await client.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) {
          return { ok: false, reason: "Sesión expirada. Inicie sesión de nuevo." }
        }
        const result = await createTeamMemberAction(token, input)
        if (!result.ok) {
          return { ok: false, reason: result.error }
        }
        await refreshTeamMembers()
        return { ok: true }
      } catch (e) {
        return {
          ok: false,
          reason: e instanceof Error ? e.message : "No se pudo registrar el integrante.",
        }
      }
    },
    [organizationId, branches, refreshTeamMembers]
  )

  const updateGerente = useCallback(
    async (
      id: string,
      patch: { name?: string; email?: string; branchId?: string; role?: CreatableTeamRole }
    ) => {
      const nextBranchId = patch.branchId
      if (nextBranchId !== undefined && !branches.some((b) => b.id === nextBranchId)) {
        return { ok: false, reason: "La sucursal indicada no existe." }
      }
      try {
        const client = getSupabaseClient()
        if (!client) {
          return { ok: false, reason: SUPABASE_CONFIG_ERROR }
        }
        const { data: sessionData } = await client.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) {
          return { ok: false, reason: "Sesión expirada. Inicie sesión de nuevo." }
        }
        const result = await updateTeamMemberAction(token, id, {
          displayName: patch.name,
          email: patch.email,
          branchId: patch.branchId,
          role: patch.role,
        })
        if (!result.ok) {
          return { ok: false, reason: result.error }
        }
        await refreshTeamMembers()
        return { ok: true }
      } catch (e) {
        return { ok: false, reason: e instanceof Error ? e.message : "No se pudo actualizar." }
      }
    },
    [branches, organizationId, refreshTeamMembers]
  )

  const deactivateTeamMember = useCallback(
    async (id: string) => {
      try {
        const client = getSupabaseClient()
        if (!client) {
          return { ok: false, reason: SUPABASE_CONFIG_ERROR }
        }
        const { data: sessionData } = await client.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) {
          return { ok: false, reason: "Sesión expirada. Inicie sesión de nuevo." }
        }
        const result = await deactivateTeamMemberAction(token, id)
        if (!result.ok) {
          return { ok: false, reason: result.error }
        }
        await refreshTeamMembers()
        return { ok: true }
      } catch (e) {
        return {
          ok: false,
          reason: e instanceof Error ? e.message : "No se pudo desactivar el integrante.",
        }
      }
    },
    [refreshTeamMembers]
  )

  const handleSignOut = useCallback(async () => {
    clearFailsafe()
    clearSupabaseAuthStorage()
    resetSessionState()
    await supabaseSignOut()
    setLoading(false)
    safeNavigate("/login")
  }, [clearFailsafe, resetSessionState])

  const value = useMemo<AppSession>(
    () => ({
      loading,
      loadingPhase,
      profileMissing,
      isAuthenticated: Boolean(authSession),
      organizationId,
      userId,
      role,
      roleBadge,
      corporateBranchFilter: role === ROLE_DISTRIBUIDOR ? corporateBranchFilter : workshopId ?? "global",
      setCorporateBranchFilter,
      personaHomeBranchId,
      operationalBranchId,
      displayBranchName,
      displayName,
      email: userEmail,
      initials: resolveSessionInitials({
        displayName,
        email: userEmail,
        isAuthenticated: Boolean(authSession),
      }),
      operatorId: role === "BITACORISTA" || role === "PINTOR" ? userId : null,
      branches,
      gerentes,
      teamMembers,
      organization: {
        custom_name: organizationCustomName,
        primary_color: organizationPrimaryColor,
        logo_url: organizationLogoUrl,
        ready: organizationBrandingReady,
      },
      patchOrganizationBranding,
      refreshBranches,
      refreshTeamMembers,
      refreshOrganizationBranding,
      refreshSession,
      updateDisplayName,
      signOut: handleSignOut,
      addTeamMember,
      addBranch,
      updateBranch,
      removeBranch,
      updateGerente,
      deactivateTeamMember,
    }),
    [
      loading,
      loadingPhase,
      profileMissing,
      authSession,
      organizationId,
      userId,
      role,
      roleBadge,
      corporateBranchFilter,
      setCorporateBranchFilter,
      personaHomeBranchId,
      operationalBranchId,
      displayBranchName,
      displayName,
      userEmail,
      branches,
      gerentes,
      teamMembers,
      organizationCustomName,
      organizationPrimaryColor,
      organizationLogoUrl,
      organizationBrandingReady,
      patchOrganizationBranding,
      refreshBranches,
      refreshTeamMembers,
      refreshOrganizationBranding,
      refreshSession,
      updateDisplayName,
      handleSignOut,
      addTeamMember,
      addBranch,
      updateBranch,
      removeBranch,
      updateGerente,
      deactivateTeamMember,
      workshopId,
    ]
  )

  if (loading) {
    return (
      <SessionCtx.Provider value={value}>
        <AppLoading debug={loadingPhase} />
      </SessionCtx.Provider>
    )
  }

  const showProfileMissing =
    profileMissing && !organizationId && Boolean(authSession)

  const profileLoadStalled =
    !loading && !organizationId && Boolean(authSession) && !profileMissing

  if (profileLoadStalled) {
    return (
      <SessionCtx.Provider value={value}>
        <AppLoading
          debug="No se pudo cargar el perfil. Compruebe la conexión o contacte al administrador."
        />
      </SessionCtx.Provider>
    )
  }
  if (showProfileMissing) {
    return (
      <SessionCtx.Provider value={value}>
        <ProfileMissingScreen userEmail={authSession?.user.email} onSignOut={handleSignOut} />
      </SessionCtx.Provider>
    )
  }

  return (
    <SessionCtx.Provider value={value}>
      <SessionBrandingEffects />
      {children}
    </SessionCtx.Provider>
  )
}

function SessionBrandingEffects() {
  const session = useSession()
  return (
    <>
      <BrandingTheme primaryColor={session.organization.primary_color} />
      <DocumentTitle customName={session.organization.custom_name} />
      <DynamicFavicon logoUrl={session.organization.logo_url} />
    </>
  )
}

export function useSession(): AppSession {
  const ctx = useContext(SessionCtx)
  if (!ctx) throw new Error("useSession debe usarse dentro de SessionProvider")
  return ctx
}
