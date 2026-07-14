"use client"

import { Button } from "@/components/ui/button"

type Props = {
  userEmail?: string | null
  onSignOut: () => void
}

export function ProfileMissingScreen({ userEmail, onSignOut }: Props) {
  return (
    <div className="min-h-dvh bg-background flex flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm text-muted-foreground max-w-md">
        La sesión de Auth es válida
        {userEmail ? ` (${userEmail})` : ""}, pero no se encontró un perfil en la base de datos.
      </p>
      <Button type="button" variant="destructive" onClick={onSignOut}>
        Perfil no encontrado. Cerrar sesión e intentar de nuevo
      </Button>
    </div>
  )
}
