"use client"

import { usePathname } from "next/navigation"

/**
 * Re-monta el árbol en cada cambio de ruta y aplica la animación de entrada global (globals.css).
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <div key={pathname} className="page-transition-root min-h-dvh">
      {children}
    </div>
  )
}
