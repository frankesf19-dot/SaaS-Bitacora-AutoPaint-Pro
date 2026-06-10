"use client"

import { LanguageProvider } from "@/components/language-context"
import { PageTransition } from "@/components/page-transition"
import { SessionProvider } from "@/components/session-provider"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <LanguageProvider>
      <SessionProvider>
        <PageTransition>{children}</PageTransition>
      </SessionProvider>
    </LanguageProvider>
  )
}
