"use client"

import { useEffect, useMemo, useState } from "react"
import { TriangleAlert } from "lucide-react"
import { deleteWorkshopAction } from "@/app/actions/workshops"
import { PinInput } from "@/components/pin-input"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "@/hooks/use-toast"
import { PIN_LENGTH, isValidPin } from "@/lib/auth-pin"
import { supabase } from "@/lib/supabase/client"
import type { Workshop } from "@/lib/workshops-store"
import { cn } from "@/lib/utils"

type DeleteWorkshopDialogProps = {
  workshop: Workshop | null
  onClose: () => void
  onDeleted: () => Promise<void>
}

export function DeleteWorkshopDialog({ workshop, onClose, onDeleted }: DeleteWorkshopDialogProps) {
  const [confirmName, setConfirmName] = useState("")
  const [distributorPin, setDistributorPin] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!workshop) {
      setConfirmName("")
      setDistributorPin("")
      setSubmitting(false)
    }
  }, [workshop])

  const canConfirmDelete = useMemo(() => {
    if (!workshop) return false
    return (
      confirmName.trim() === workshop.name.trim() &&
      isValidPin(distributorPin)
    )
  }, [confirmName, distributorPin, workshop])

  const handleClose = () => {
    if (submitting) return
    onClose()
  }

  const handleDelete = async () => {
    if (!workshop || !canConfirmDelete) return

    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) {
      toast({
        variant: "destructive",
        title: "Sesión expirada",
        description: "Vuelva a iniciar sesión e intente de nuevo.",
      })
      return
    }

    setSubmitting(true)
    try {
      const result = await deleteWorkshopAction(token, {
        workshopId: workshop.id,
        workshopName: confirmName.trim(),
        distributorPin,
      })

      if (!result.ok) {
        toast({
          variant: "destructive",
          title: "No se pudo eliminar",
          description: result.error,
        })
        return
      }

      toast({
        title: "Taller eliminado",
        description: "Taller eliminado correctamente.",
        className:
          "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })

      onClose()
      await onDeleted()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AlertDialog open={Boolean(workshop)} onOpenChange={(open) => !open && handleClose()}>
      <AlertDialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto gap-5 p-6">
        <AlertDialogHeader className="space-y-3 text-left">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              <TriangleAlert className="h-6 w-6" aria-hidden />
            </div>
            <div className="space-y-2 min-w-0">
              <AlertDialogTitle className="text-lg font-semibold text-destructive leading-snug">
                ¿Está seguro de eliminar el taller {workshop?.name}?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-destructive/90 leading-relaxed">
                Esta acción es irreversible y eliminará todo el inventario y bitácoras asociados.
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="delete-workshop-name" className="text-sm font-medium">
              Para confirmar, escriba el nombre del taller a continuación:
            </Label>
            <Input
              id="delete-workshop-name"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={workshop?.name ?? ""}
              autoComplete="off"
              className="h-11 text-base border-border/80 shadow-sm focus-visible:ring-destructive/30"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="delete-workshop-pin" className="text-sm font-medium">
              Introduce el PIN del Distribuidor
            </Label>
            <PinInput
              id="delete-workshop-pin"
              value={distributorPin}
              onChange={setDistributorPin}
              autoComplete="current-password"
              inputClassName="h-11 text-base focus-visible:ring-destructive/30"
            />
            <p className="text-xs text-muted-foreground">
              Debe ingresar su PIN de {PIN_LENGTH} dígitos como Distribuidor.
            </p>
          </div>
        </div>

        <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel
            disabled={submitting}
            className="h-11 w-full sm:w-auto text-base"
          >
            Cancelar
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={!canConfirmDelete || submitting}
            onClick={handleDelete}
            className={cn(
              "h-11 w-full sm:w-auto text-base font-semibold shadow-sm",
              "disabled:opacity-50"
            )}
          >
            {submitting ? "Eliminando…" : "Eliminar definitivamente"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
