"use client"

import { ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { ActiveView } from "@/components/app-sidebar"
import { accessRestrictedRolesLabel } from "@/lib/permissions"

export function AccessRestricted({
  view,
  onGoSafe,
}: {
  view: ActiveView
  onGoSafe: () => void
}) {
  const roles = accessRestrictedRolesLabel(view)
  return (
    <div className="p-6 flex justify-center">
      <Card className="max-w-lg w-full border-destructive/30 bg-destructive/5">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2 text-destructive">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            Acceso restringido
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-muted-foreground">
          <p>
            Acceso restringido a <span className="font-semibold text-foreground">{roles}</span>.
          </p>
          <Button type="button" variant="secondary" onClick={onGoSafe}>
            Volver a un área autorizada
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
