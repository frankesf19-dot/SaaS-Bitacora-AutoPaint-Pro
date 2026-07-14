"use client"

import { useEffect } from "react"
import { applyBrandFavicon } from "@/lib/brand-favicon"

export function DynamicFavicon({ logoUrl }: { logoUrl: string | null }) {
  useEffect(() => {
    if (typeof window.__applyBrandFavicon === "function") {
      window.__applyBrandFavicon(logoUrl)
      return
    }
    applyBrandFavicon(logoUrl)
  }, [logoUrl])

  return null
}
