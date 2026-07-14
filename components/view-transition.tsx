"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

const EXIT_MS = 180
const ENTER_MS = 380

type Phase = "idle" | "exiting" | "entering"

interface ViewTransitionProps {
  transitionKey: string
  children: ReactNode
  className?: string
}

/**
 * Crossfade al cambiar de módulo (sidebar). Arranca visible (idle) para evitar pantalla en blanco.
 */
export function ViewTransition({ transitionKey, children, className }: ViewTransitionProps) {
  const [displayKey, setDisplayKey] = useState(transitionKey)
  const [frozenContent, setFrozenContent] = useState<ReactNode | null>(null)
  const [phase, setPhase] = useState<Phase>("idle")
  const displayedChildren = useRef(children)
  displayedChildren.current = children

  useEffect(() => {
    if (transitionKey === displayKey) return

    setFrozenContent(displayedChildren.current)
    setPhase("exiting")

    let enterTimer: ReturnType<typeof setTimeout> | undefined

    const exitTimer = setTimeout(() => {
      setDisplayKey(transitionKey)
      setFrozenContent(null)
      setPhase("entering")

      enterTimer = setTimeout(() => {
        setPhase("idle")
      }, ENTER_MS)
    }, EXIT_MS)

    return () => {
      clearTimeout(exitTimer)
      if (enterTimer) clearTimeout(enterTimer)
    }
  }, [transitionKey, displayKey])

  const showFrozen = phase === "exiting" && frozenContent !== null

  return (
    <div
      className={cn(
        "view-transition-shell min-h-full",
        phase === "exiting" && "view-transition-exit",
        phase === "entering" && "view-transition-enter",
        className
      )}
    >
      {showFrozen ? frozenContent : children}
    </div>
  )
}
