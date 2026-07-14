import type { AuthProfile } from "@/lib/app-auth"
import type { OrgGerente, OrgTeamMember, Workshop } from "@/lib/workshops-store"

const CACHE_VERSION = 1
const CACHE_PREFIX = "autopaint:session-profile:v1:"
const MAX_AGE_MS = 12 * 60 * 60 * 1000

export type SessionProfileCache = {
  v: typeof CACHE_VERSION
  userId: string
  profile: AuthProfile
  branches: Workshop[]
  gerentes: OrgGerente[]
  teamMembers: OrgTeamMember[]
  cachedAt: number
}

function cacheKey(userId: string) {
  return `${CACHE_PREFIX}${userId}`
}

export function readSessionProfileCache(userId: string): SessionProfileCache | null {
  if (typeof window === "undefined" || !userId) return null
  try {
    const raw = sessionStorage.getItem(cacheKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as SessionProfileCache
    if (parsed.v !== CACHE_VERSION || parsed.userId !== userId || !parsed.profile?.organizationId) {
      return null
    }
    if (Date.now() - parsed.cachedAt > MAX_AGE_MS) {
      sessionStorage.removeItem(cacheKey(userId))
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function writeSessionProfileCache(payload: Omit<SessionProfileCache, "v" | "cachedAt">) {
  if (typeof window === "undefined" || !payload.userId) return
  try {
    const entry: SessionProfileCache = {
      v: CACHE_VERSION,
      cachedAt: Date.now(),
      ...payload,
    }
    sessionStorage.setItem(cacheKey(payload.userId), JSON.stringify(entry))
  } catch {
    /* quota or private mode */
  }
}

export function clearSessionProfileCache(userId?: string) {
  if (typeof window === "undefined") return
  try {
    if (userId) {
      sessionStorage.removeItem(cacheKey(userId))
      return
    }
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(CACHE_PREFIX)) sessionStorage.removeItem(key)
    }
  } catch {
    /* ignore */
  }
}
