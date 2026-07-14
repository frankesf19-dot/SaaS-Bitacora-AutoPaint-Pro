export const PENDING_CUSTOM_NAME_KEY = "pending_custom_name"
export const PENDING_PRIMARY_COLOR_KEY = "pending_primary_color"

export function writePendingBranding(custom_name: string | null, primary_color: string | null) {
  if (typeof window === "undefined") return
  try {
    if (custom_name?.trim()) {
      localStorage.setItem(PENDING_CUSTOM_NAME_KEY, custom_name.trim())
    } else {
      localStorage.removeItem(PENDING_CUSTOM_NAME_KEY)
    }
    if (primary_color?.trim()) {
      localStorage.setItem(PENDING_PRIMARY_COLOR_KEY, primary_color.trim())
    } else {
      localStorage.removeItem(PENDING_PRIMARY_COLOR_KEY)
    }
  } catch {
    /* quota or private mode */
  }
}

export function readPendingCustomName(): string | null {
  if (typeof window === "undefined") return null
  try {
    const value = localStorage.getItem(PENDING_CUSTOM_NAME_KEY)
    return value?.trim() ? value.trim() : null
  } catch {
    return null
  }
}

export function readPendingPrimaryColor(): string | null {
  if (typeof window === "undefined") return null
  try {
    const value = localStorage.getItem(PENDING_PRIMARY_COLOR_KEY)
    return value?.trim() ? value.trim() : null
  } catch {
    return null
  }
}

export function clearPendingBranding() {
  if (typeof window === "undefined") return
  try {
    localStorage.removeItem(PENDING_CUSTOM_NAME_KEY)
    localStorage.removeItem(PENDING_PRIMARY_COLOR_KEY)
  } catch {
    /* ignore */
  }
}
