"use client"

import { LanguageProvider } from "@/components/language-context"
import { PageTransition } from "@/components/page-transition"
import { SessionProvider } from "@/components/session-provider"
import { Toaster } from "@/components/ui/toaster"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <LanguageProvider>
      <SessionProvider>
        <PageTransition>{children}</PageTransition>
        <Toaster />
      </SessionProvider>
    </LanguageProvider>
  )
}
