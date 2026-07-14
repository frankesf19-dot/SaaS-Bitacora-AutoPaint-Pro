"use client"

import { Component, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

type Props = {
  children: ReactNode
  moduleName: string
}

type State = {
  error: Error | null
}

/** Aísla fallos de un módulo sin derribar toda la app. */
export class ModuleErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error) {
    if (process.env.NODE_ENV === "development") {
      console.error(`[ModuleErrorBoundary:${this.props.moduleName}]`, error)
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-[40vh] flex items-center justify-center p-6">
          <div className="max-w-md w-full space-y-4 text-center rounded-xl border border-border bg-card p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-foreground">
              No se pudo cargar {this.props.moduleName}
            </h2>
            <p className="text-sm text-muted-foreground">
              {this.state.error.message || "Ocurrió un error inesperado en este módulo."}
            </p>
            <Button type="button" onClick={() => this.setState({ error: null })}>
              Reintentar
            </Button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
