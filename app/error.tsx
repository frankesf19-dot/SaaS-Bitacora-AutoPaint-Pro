"use client"

import { useEffect } from "react"
import { Button } from "@/components/ui/button"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="min-h-dvh bg-background flex items-center justify-center p-6">
      <div className="max-w-md w-full space-y-4 text-center">
        <h1 className="text-xl font-semibold text-foreground">No se pudo cargar la aplicación</h1>
        <p className="text-sm text-muted-foreground">
          Ocurrió un error al iniciar la interfaz. Puede deberse a una actualización reciente o a un problema de
          conexión.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={() => reset()}>
            Reintentar
          </Button>
          <Button type="button" variant="outline" onClick={() => window.location.assign("/login")}>
            Ir al login
          </Button>
        </div>
      </div>
    </div>
  )
}
