const CACHE_VERSION = 1
const CACHE_PREFIX = "autopaint:org-branding:v1:"

export type OrganizationBrandingCache = {
  v: typeof CACHE_VERSION
  organizationId: string
  customName: string | null
  primaryColor: string | null
  logoUrl: string | null
  cachedAt: number
}

function cacheKey(organizationId: string) {
  return `${CACHE_PREFIX}${organizationId}`
}

export function readOrganizationBrandingCache(
  organizationId: string
): Omit<OrganizationBrandingCache, "v" | "cachedAt" | "organizationId"> | null {
  if (typeof window === "undefined" || !organizationId) return null
  try {
    const raw = localStorage.getItem(cacheKey(organizationId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as OrganizationBrandingCache
    if (parsed.v !== CACHE_VERSION || parsed.organizationId !== organizationId) return null
    return {
      customName: parsed.customName ?? null,
      primaryColor: parsed.primaryColor ?? null,
      logoUrl: parsed.logoUrl ?? null,
    }
  } catch {
    return null
  }
}

export function writeOrganizationBrandingCache(
  organizationId: string,
  data: {
    customName: string | null
    primaryColor: string | null
    logoUrl: string | null
  }
) {
  if (typeof window === "undefined" || !organizationId) return
  try {
    const entry: OrganizationBrandingCache = {
      v: CACHE_VERSION,
      organizationId,
      cachedAt: Date.now(),
      customName: data.customName,
      primaryColor: data.primaryColor,
      logoUrl: data.logoUrl,
    }
    localStorage.setItem(cacheKey(organizationId), JSON.stringify(entry))
  } catch {
    /* quota or private mode */
  }
}

export function clearOrganizationBrandingCache(organizationId?: string) {
  if (typeof window === "undefined") return
  try {
    if (organizationId) {
      localStorage.removeItem(cacheKey(organizationId))
      return
    }
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i)
      if (key?.startsWith(CACHE_PREFIX)) localStorage.removeItem(key)
    }
  } catch {
    /* ignore */
  }
}
