"use client"

import { useEffect } from "react"
import { applyBrandTheme, resetBrandTheme } from "@/lib/brand-color"

export function BrandingTheme({ primaryColor }: { primaryColor: string | null }) {
  useEffect(() => {
    if (primaryColor) {
      applyBrandTheme(primaryColor)
    } else {
      resetBrandTheme()
    }
  }, [primaryColor])

  return null
}
