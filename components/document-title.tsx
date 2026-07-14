"use client"

import { useEffect } from "react"
import { DEFAULT_PLATFORM_NAME } from "@/lib/organization-branding"

export function DocumentTitle({ customName }: { customName: string | null }) {
  useEffect(() => {
    const name = customName?.trim() || DEFAULT_PLATFORM_NAME
    document.title = `${name} - Bitácora`
  }, [customName])

  return null
}
